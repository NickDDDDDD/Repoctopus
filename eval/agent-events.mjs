import { projectCommand, explain, streamInfo } from './shell-diagnostics.mjs';
import fs from 'node:fs';
import path from 'node:path';

const label = (s) => (typeof s === 'string' && /^[\w.-]{1,80}$/.test(s) ? s : 'unknown');
const paths = /(?:^|[\\/\s'"])([\w.-]+)[\\/]SKILL\.md\b/gi;

function describe(item) {
  const type = label(item.type);
  const record = { type };
  if (item.id !== undefined) record.id = label(item.id);
  const command = typeof item.command === 'string' ? item.command : '';
  if (command) {
    const targets = command.match(
      /\b(?:web-front|backend|workspace|settings\.json|proposal\.md|tasks\.md|spec\.md|design\.md|SKILL\.md)\b/gi,
    );
    if (targets) record.targets = [...new Set(targets.map((t) => t.toLowerCase()))];
    record.command = projectCommand(command);
    record.traceSource = 'request-only';
    if (/\b(?:Get-Content|cat|type|readFileSync|readFile|more|ReadAllText)\b/i.test(command)) {
      record.skillReadCandidates = [...command.matchAll(paths)].map((m) => label(m[1]));
    }
  }
  if (item.tool) record.tool = label(item.tool);
  if (item.server) record.server = label(item.server);
  if (
    type === 'skill_call' ||
    type === 'skill_invocation' ||
    /^(?:skill|invoke_skill)$/i.test(item.tool ?? '')
  ) {
    record.invokedSkill = label(
      item.arguments?.skill ?? item.arguments?.name ?? item.name ?? item.skill,
    );
  }
  if (type === 'file_change') {
    record.changes = (Array.isArray(item.changes) ? item.changes : []).map((c) => ({
      kind: label(c.kind),
      file: /(?:^|[\\/])(?:settings\.json|tasks\.md|proposal\.md|design\.md|spec\.md)$/i.test(
        c.path,
      )
        ? path.win32.basename(c.path)
        : 'other',
    }));
  }
  return record;
}

export function recordAgentEvents(stdout, file, role, invocation = {}, observations = new Map()) {
  const calls = new Map();
  const diagnostics = [];
  const turns = [];
  let usage = null,
    answer,
    thread,
    invalidLines = 0;
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      invalidLines++;
      continue;
    }
    if (event?.type === 'turn.completed' && event.usage) {
      turns.push(
        Object.fromEntries(
          ['input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens']
            .filter((k) => Number.isSafeInteger(event.usage[k]) && event.usage[k] >= 0)
            .map((k) => [k, event.usage[k]]),
        ),
      );
      usage = Object.fromEntries(
        Object.keys(turns[0])
          .filter((k) => turns.every((t) => k in t))
          .map((k) => [k, turns.reduce((sum, t) => sum + t[k], 0)]),
      );
    }
    if (event?.type === 'thread.started') thread = event.thread_id;
    const item = event?.item;
    let observation;
    if (item?.type === 'mcp_tool_call' && item.server === 'trial' && item.tool === 'shell') {
      item.command = item.arguments?.command;
      const output = item.result?.content?.[0]?.text ?? '';
      const prefix = /^exit=(-?\d+)\n(?:eval-shell=([\w-]+)\n)?/.exec(output);
      if (prefix) {
        observation = observations.get(prefix[2]);
        item.exit_code = Number(prefix[1]);
        item.aggregated_output = output.slice(prefix[0].length);
      }
    }
    if (item?.type === 'error' || event?.type === 'turn.failed' || event?.type === 'error') {
      const message = String(item?.message ?? event?.error?.message ?? event?.message ?? '');
      diagnostics.push({
        source: label(event.type),
        code: streamInfo(message)?.code ?? 'unknown',
      });
      continue;
    }
    if (!item || typeof item.type !== 'string') continue;
    if (item.type === 'agent_message') {
      if (event.type === 'item.completed') answer = item.text;
      continue;
    }
    if (
      !['item.started', 'item.completed'].includes(event.type) ||
      ['reasoning', 'todo_list', 'plan'].includes(item.type)
    )
      continue;
    const id = item.id ?? item.call_id ?? item.tool_call_id ?? Symbol();
    const prev = calls.get(id);
    const row = { sequence: prev?.sequence ?? calls.size + 1, role, ...prev, ...describe(item) };
    if (invocation.invocationId) row.invocationId = invocation.invocationId;
    if (typeof id === 'string') row.id = label(id);
    const observed = event.observedMs;
    if (Number.isFinite(observed) && observed >= 0) {
      if (event.type === 'item.started') row.startMs = observed;
      else {
        row.endMs = observed;
        if (row.startMs != null && observed >= row.startMs) {
          row.durationMs = observed - row.startMs;
          row.timeSource = 'capture';
        }
      }
    }
    const complete = event.type === 'item.completed';
    const code = Number.isInteger(item.exit_code) ? item.exit_code : null;
    const failed =
      (code !== null && code !== 0) ||
      ['failed', 'error', 'declined'].includes(item.status) ||
      !!item.error;
    row.status = !complete ? 'incomplete' : failed ? 'failed' : 'completed';
    row.exitCode = code;
    if (observation) {
      Object.assign(row, observation, {
        traceSource: 'bash',
        operations: observation.steps.map((s) => s.command),
      });
      delete row.targets;
      delete row.skillReadCandidates;
      const candidates = observation.steps.flatMap((s) =>
        s.exitCode === 0 ? (s.skillReadCandidates ?? []) : [],
      );
      if (candidates.length) row.skillReadCandidates = candidates;
    } else if (complete && typeof item.aggregated_output === 'string')
      row.combined = streamInfo(item.aggregated_output);
    if (Number.isFinite(item.duration_ms) && item.duration_ms >= 0) {
      row.durationMs = item.duration_ms;
      row.timeSource = 'agent';
    }
    if (
      complete &&
      code === 0 &&
      (observation
        ? row.steps.some(
            (s) => s.exitCode === 0 && /^npm (?:--prefix \S+ )?run verify\b/.test(s.command),
          )
        : /\bnpm(?:\.cmd)?\b[^\r\n;&|]*?\brun\s+verify\b/i.test(item.command ?? '')) &&
      /(?:^|\n)team-verify: web-front=20 backend=20\r?(?:\n|$)/.test(item.aggregated_output ?? '')
    )
      row.teamVerifyPassed = true;
    if (failed && complete) {
      if (!row.combined && item.error?.message) row.combined = streamInfo(item.error.message);
      explain(row);
    }
    calls.set(id, row);
  }
  const tools = [...calls.values()];
  if (invocation.error || (invocation.exitCode != null && invocation.exitCode !== 0)) {
    for (const row of tools) if (row.status === 'incomplete') row.status = 'interrupted';
  }
  fs.writeFileSync(file, tools.map((row) => JSON.stringify(row) + '\n').join(''));
  return { tools, usage, turns, answer, thread, invalidLines, diagnostics };
}

export function recordSkillEvents(file, tools, invocationId, records = [], provided = []) {
  // Tool sequence and Runtime observations are different clocks. Do not infer their interleaving.
  const rows = provided.map((skill) => ({ kind: 'provided', skill, invocationId }));
  for (const tool of tools) {
    const link = {
      invocationId,
      toolSequence: tool.sequence,
      toolId: tool.id,
      status: tool.status,
    };
    for (const skill of tool.skillReadCandidates ?? [])
      rows.push({ ...link, kind: 'read-candidate', skill });
    if (tool.invokedSkill) rows.push({ ...link, kind: 'invocation', skill: tool.invokedSkill });
  }
  const links = new Map(tools.filter((t) => t.shellId).map((t) => [t.shellId, t]));
  const cli = [];
  records.forEach((record, index) => {
    const tool = links.get(record.shellId);
    const link = tool ? { toolId: tool.id, toolSequence: tool.sequence } : {};
    const { command, request, exitCode, phase, diagnostic } = record;
    cli.push({ ...link, command, request, phase, exitCode, diagnostic });
    rows.push({
      ...record,
      kind: 'runtime',
      invocationId,
      sequence: index + 1,
      ...link,
    });
  });
  fs.writeFileSync(file, rows.map((row) => JSON.stringify(row) + '\n').join(''));
  return cli;
}

// The CLI observer still sees the envelope when the tool redirects stderr.
// Require a unique match before assigning that failure to a Shell step.
export function recordAutonomousEvents(dir, tools, invocationId, records) {
  const cli = recordSkillEvents(path.join(dir, 'skills.jsonl'), tools, invocationId, records);
  for (const tool of tools) {
    if (!tool.shellId || tool.error !== 'unknown' || tool.truncated) continue;
    const step = tool.steps?.at(-1);
    if (!step || step.exitCode !== tool.exitCode) continue;
    const matches = cli.filter(
      (c) =>
        c.toolSequence === tool.sequence &&
        c.exitCode === step.exitCode &&
        c.diagnostic &&
        step.command.startsWith('repoctopus ' + c.command + ' '),
    );
    if (matches.length !== 1) continue;
    const diagnostic = matches[0].diagnostic;
    step.diagnostic = diagnostic;
    tool.error = diagnostic.kind;
    tool.errorSummary = [step.command, diagnostic.excerpt, 'exit=' + tool.exitCode].join(' | ');
  }
  fs.writeFileSync(
    path.join(dir, 'tools.jsonl'),
    tools.map((t) => JSON.stringify(t) + '\n').join(''),
  );
  return cli;
}
