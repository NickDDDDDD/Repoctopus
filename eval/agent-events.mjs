// Project events onto a small diagnostic schema. Never persist command bodies, prompts or raw output.
import fs from 'node:fs';
import path from 'node:path';

const label = (s) => (typeof s === 'string' && /^[\w.-]{1,80}$/.test(s) ? s : 'unknown');
const operation =
  /\b(?:repoctopus(?:\.js)?['"]?\s+(?:run|project|skill)\s+(?:start|next|locate|decide|status|archive|resume|review|get|preview)|git(?:\.exe)?(?:\s+-C\s+\S+)?\s+(?:add|commit|push|diff|log|show|branch|status|rev-parse|switch|ls-files)|spawnSync|execFileSync|execFile|node|openspec|Get-Content|Set-Content|Get-FileHash|Test-Path|apply_patch|rg|cat)\b/gi;
const failureCodes =
  /\b(?:EPERM|EACCES|ENOENT|ENOTFOUND|ETIMEDOUT|EPIPE|ECONNREFUSED|SyntaxError|TypeError|CommandNotFoundException)\b/i;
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
    record.operations = [...command.matchAll(operation)].slice(0, 24).map((m) =>
      m[0]
        .replace(/repoctopus\.js/i, 'repoctopus')
        .replace(/\s+-C\s+\S+\s+/i, ' ')
        .replace(/['"]/g, ''),
    );
    if (/\bnpm(?:\.cmd)?\b[^\r\n;&|]*?\brun\s+verify\b/i.test(command))
      record.operations.push('npm run verify');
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

export function recordAgentEvents(stdout, file, role, invocation = {}) {
  const calls = new Map();
  const diagnostics = [];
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
    if (event?.type === 'turn.completed') usage = event.usage;
    if (event?.type === 'thread.started') thread = event.thread_id;
    const item = event?.item;
    if (item?.type === 'mcp_tool_call' && item.server === 'trial' && item.tool === 'shell') {
      item.command = item.arguments?.command;
      const output = item.result?.content?.[0]?.text ?? '';
      const prefix = /^exit=(-?\d+)\n/.exec(output);
      if (prefix) {
        item.exit_code = Number(prefix[1]);
        item.aggregated_output = output.slice(prefix[0].length);
      }
    }
    if (item?.type === 'error' || event?.type === 'turn.failed' || event?.type === 'error') {
      const message = String(item?.message ?? event?.error?.message ?? event?.message ?? '');
      diagnostics.push({
        source: label(event.type),
        code: message.match(failureCodes)?.[0] ?? 'unknown',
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
    if (Number.isFinite(item.duration_ms) && item.duration_ms >= 0) {
      row.durationMs = item.duration_ms;
      row.timeSource = 'agent';
    }
    if (
      complete &&
      code === 0 &&
      row.operations?.includes('npm run verify') &&
      /(?:^|\n)team-verify: web-front=20 backend=20\r?(?:\n|$)/.test(item.aggregated_output ?? '')
    )
      row.teamVerifyPassed = true;
    if (failed && complete) {
      const output = String(item.aggregated_output ?? item.error?.message ?? '');
      row.error = output.match(failureCodes)?.[0] ?? 'unknown';
      if (/spawnSync git EPERM/i.test(output)) row.error = 'spawnSync git EPERM';
    }
    calls.set(id, row);
  }
  const tools = [...calls.values()];
  if (invocation.error || (invocation.exitCode != null && invocation.exitCode !== 0)) {
    for (const row of tools) if (row.status === 'incomplete') row.status = 'interrupted';
  }
  fs.writeFileSync(file, tools.map((row) => JSON.stringify(row) + '\n').join(''));
  return { tools, usage, answer, thread, invalidLines, diagnostics };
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
  records.forEach((record, index) =>
    rows.push({ ...record, kind: 'runtime', invocationId, sequence: index + 1 }),
  );
  fs.writeFileSync(file, rows.map((row) => JSON.stringify(row) + '\n').join(''));
}
