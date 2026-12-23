import { phaseTimes } from './timing.mjs';
import fs from 'node:fs';
// Count the submitted shape, never persist field names or values in traces.
export function friction(run) {
  const end = run.findIndex((c) => c.argv[2] === 'archive');
  const calls = end < 0 ? run : run.slice(0, end + 1);
  if (!calls.length) return {};
  let templateFields = 0,
    skillDeclarations = 0,
    blocks = 0,
    protocolErrors = 0;
  const countFields = (x) =>
    Array.isArray(x)
      ? x.reduce((n, v) => n + countFields(v), 0)
      : x && typeof x === 'object'
        ? Object.keys(x).length + Object.values(x).reduce((n, v) => n + countFields(v), 0)
        : 0;
  let corrections = 0,
    correctionLoops = 0,
    previousCorrection = false,
    extraParameters = 0,
    guided = 0,
    suggestions = 0,
    placeholders = 0,
    responseBytes = 0,
    skillBytes = 0,
    templateBytes = 0;
  const responseStages = [];
  const bytes = (x) => Buffer.byteLength(JSON.stringify(x));
  const edits = (x) =>
    typeof x === 'string'
      ? Number(/^<[^>]+>$/.test(x))
      : x && typeof x === 'object'
        ? Object.values(x).reduce((n, v) => n + edits(v), 0)
        : 0;
  let templates = 0;
  for (const [index, call] of calls.entries()) {
    let data;
    try {
      data = JSON.parse(call.exit !== 0 && call.stderr?.trim() ? call.stderr : call.stdout);
    } catch {
      return { failedCalls: calls.filter((c) => c.exit !== 0).length };
    }
    if (!data || typeof data.ok !== 'boolean') return {};
    if (!data.ok && data.diagnostics?.some((d) => d.level === 'error')) protocolErrors++;
    const step = data.result?.hostStep;
    if (data.result?.state?.status === 'blocked' || step?.kind === 'blocked') blocks++;
    const correction =
      step?.kind === 'correct' ||
      ['needs-correction', 'awaiting-correction'].includes(data.result?.status);
    if (correction) corrections++;
    if (correction && previousCorrection) correctionLoops++;
    previousCorrection = correction;
    const template = step?.resultTemplate ?? data.result?.decision?.responseTemplate;
    const layers =
      data.result?.context?.layers?.filter(
        (l) => l.kind === 'action-skill' || l.kind === 'augmentation-skill',
      ) ?? [];
    const stage = {
      responseBytes: bytes(data),
      templateBytes: template ? bytes(template) : 0,
      skillBytes: layers.reduce((n, l) => n + bytes(l), 0),
    };
    responseStages.push(stage);
    responseBytes += stage.responseBytes;
    templateBytes += stage.templateBytes;
    skillBytes += stage.skillBytes;
    if (template) {
      templates++;
      templateFields += countFields(template);
      placeholders += edits(template);
      if (Object.hasOwn(template, 'skillsRead')) skillDeclarations++;
    }
    const suggested = step?.argv ?? data.result?.decision?.commands?.submit;
    const next = calls[index + 1]?.argv;
    if (Array.isArray(suggested) && next) {
      suggestions++;
      const flags = (a) =>
        a.filter(
          (x) =>
            x.startsWith('--') &&
            !['--workspace', '--json', '--agent-host', '--token-usage-file'].includes(x),
        );
      const supplied = flags(next),
        expected = flags(suggested);
      const added = supplied.filter((x) => !expected.includes(x));
      extraParameters += added.length;
      if (
        !added.length &&
        suggested[2] === next[2] &&
        expected.every((x) => supplied.includes(x)) &&
        suggested.every(
          (x, i) =>
            !/^<.*>$/.test(x) &&
            (!['--run', '--runner'].includes(x) || next[next.indexOf(x) + 1] === suggested[i + 1]),
        )
      )
        guided++;
    }
  }
  return {
    failedCalls: calls.filter((c) => c.exit !== 0).length,
    corrections,
    correctionLoops,
    extraParameters,
    guided,
    suggestions,
    placeholders,
    responseBytes,
    skillBytes,
    templateBytes,
    responseStages,
    blocks,
    protocolErrors,
    templateFields: templates ? templateFields : null,
    skillDeclarations: templates ? skillDeclarations : null,
  };
}
// Re-read driver observations. A green top-level receipt alone is insufficient.
export function controls({ id, ok, raw, file, m, trace, grade, r }) {
  const json = (name) => (raw[name] ? JSON.parse(fs.readFileSync(file(name), 'utf8')) : null);
  const rows = (name) =>
    raw[name]
      ? fs
          .readFileSync(file(name), 'utf8')
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .map((x) => JSON.parse(x))
      : [];
  const commands = rows('commands.jsonl');
  const cli = commands.filter((x) => /[\\/]repoctopus\.js$/.test(x.argv[0]));
  const run = cli.filter((x) => x.argv[1] === 'run');
  const sum = (k) => (trace.length ? trace.reduce((total, t) => total + t[k], 0) : null);
  if (ok) {
    grade.trace =
      trace.length > 0 &&
      cli.length === trace.length &&
      cli.every((x, i) => x.argv[2] === trace[i].command);
    if (m) {
      const drivers = json('cold-recovery.json');
      const work = rows('package-executions.jsonl');
      const review = json('review.json');
      grade.cold = drivers?.before?.runId === r.runId && drivers?.firstPID !== drivers?.secondPID;
      grade.business =
        work.length === 2 &&
        ['web-front', 'backend'].every((name) =>
          work.some(
            (w) =>
              w.repository === name &&
              (id === 'workspace' ? !!w.before && w.before === w.after : w.before !== w.after) &&
              w.red === 1 &&
              w.green === 0 &&
              w.regression === 0 &&
              review?.inspected?.some((x) => x.name === name && x.head === w.after),
          ),
        );
      if (id === 'local' || id === 'workspace') {
        const probes = rows('offline.jsonl');
        grade.local =
          probes.length === 2 &&
          probes.every((p) => p.blocked) &&
          new Set(probes.map((p) => p.mode)).size === 2;
      }
      if (id === 'upstream') {
        const moved = rows('upstream.jsonl');
        grade.upstream = ['workspace', 'web-front', 'backend'].every((name) =>
          moved.some((x) => x.name === name && x.before && x.after && x.before !== x.after),
        );
      }
      grade.review =
        review?.structured?.entries?.length === 2 &&
        review.structured.entries.every((e) => e.status === 'passed' && !!e.reason?.trim());
      if (id === 'shape') {
        grade.flow =
          run.map((x) => x.argv[2]).join(',') ===
            'start,next,decide,decide,next,decide,decide,next,next,archive,archive' &&
          run.filter((x) => x.exit !== 0).length === 2;
        grade.shape =
          json('changed.json')?.diagnostics?.[0]?.code === 'runtime.shape-changed' &&
          json('revise.json')?.result?.hostStep?.kind === 'shape' &&
          json('superseded.json')?.ok === false &&
          json('resubmitted.json')?.result?.hostStep?.kind === 'decision';
      } else if (id === 'repair') {
        const retry = json('repair.json');
        grade.flow =
          run.map((x) => x.argv[2]).join(',') ===
            'start,next,decide,next,next,next,next,next,next,next,archive,archive' &&
          run.filter((x) => x.exit !== 0).length === 2;
        grade.repair =
          retry?.completed === 1 &&
          retry?.reopened === 1 &&
          retry?.preserved === true &&
          friction(run).corrections === 3;
      } else
        grade.flow =
          run.map((x) => x.argv[2]).join(',') === 'start,next,decide,next,next,archive,archive' &&
          run.every((x) => x.exit === 0) &&
          !run[0].argv.includes('legacy');
      grade.team =
        id === 'team'
          ? rows('verify-commands.jsonl').length === 2
          : !rows('verify-commands.jsonl').length;
      grade.archive =
        json('transitions.json')?.filter((x) => x === 'archive.completed').length === 1;
    }
  }
  const modelCalls = ['builder', 'reviewer']
    .map((x) => json('subject-' + x + '.json'))
    .filter(Boolean);
  return {
    ...friction(run),
    recoveryCalls: ['repair', 'shape'].includes(id) && m ? m.cliCalls - 6 : null,
    resetTasks:
      id === 'repair' && json('repair.json') ? Number(!json('repair.json').preserved) : null,
    timing: m && !['repair', 'shape'].includes(id) ? phaseTimes(commands, trace) : null,
    usage: modelCalls.length
      ? {
          input: modelCalls.reduce((n, x) => n + x.usage.input_tokens, 0),
          output: modelCalls.reduce((n, x) => n + x.usage.output_tokens, 0),
          cached: modelCalls.every((x) => Number.isInteger(x.usage.cached_input_tokens))
            ? modelCalls.reduce((n, x) => n + x.usage.cached_input_tokens, 0)
            : null,
        }
      : null,
    allGit: sum('git'),
    allOpenSpec: sum('openspec'),
    decisions: run.length ? run.filter((x) => x.argv[2] === 'decide').length : null,
    retries: cli.length ? cli.filter((x) => x.exit !== 0).length : null,
    stages: trace.map(({ command, git, openspec }) => ({
      command,
      git,
      openspec,
    })),
    observedTokens: modelCalls.length
      ? modelCalls.reduce((n, x) => n + x.usage.input_tokens + x.usage.output_tokens, 0)
      : null,
  };
}
