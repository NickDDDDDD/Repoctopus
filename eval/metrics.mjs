import assert from 'node:assert/strict';
import { controls } from './controls.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
export const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
export const save = (f, obj) => fs.writeFileSync(f, JSON.stringify(obj, null, 2) + '\n');
export const hash = (x) =>
  createHash('sha256')
    .update(Buffer.isBuffer(x) ? x : JSON.stringify(x))
    .digest('hex');
export const digest = (f) => 'sha256:' + hash(fs.readFileSync(f));
export const cases = read(path.join(import.meta.dirname, 'cases.json'));
export const root = path.dirname(import.meta.dirname);
export function harness() {
  const files = [
    'cases.json',
    'metrics.mjs',
    'cli.mjs',
    'subject.mjs',
    'trace.cjs',
    'report.mjs',
    '../package-lock.json',
    'controls.mjs',
    'collector.mjs',
    '../scripts/multirepo-package-server.mjs',
    '../scripts/interrupt-design-submission.mjs',
    '../scripts/upgrade-policy.mjs',
    ...[
      'windows-multirepo-package-e2e',
      'multirepo-package-host',
      'measure-package-workflow',
      'package-e2e-process',
      'package-e2e-command',
      'release-policy',
    ].map((n) => '../scripts/' + n + '.mjs'),
  ];
  return hash(files.map((f) => [f, digest(path.join(import.meta.dirname, f))]));
}
export function cost(prices, usage) {
  if (!prices || !usage || !Number.isFinite(usage.cached)) return null;
  const { input, cached, output } = usage;
  assert(
    [input, cached, output].every((x) => Number.isSafeInteger(x) && x >= 0) && cached <= input,
  );
  return Number(
    (
      ((input - cached) * prices.input + cached * prices.cached + output * prices.output) /
      1e6
    ).toFixed(6),
  );
}
export function score(n, c, k = n) {
  assert(
    Number.isInteger(n) &&
      Number.isInteger(c) &&
      Number.isInteger(k) &&
      n >= k &&
      k > 0 &&
      c >= 0 &&
      n >= c,
  );
  let miss = 1;
  for (let i = 0; i < k; i++) miss *= Math.max(0, n - c - i) / (n - i);
  return { successRate: c / n, passAtK: 1 - miss, passAll: c === n ? 1 : 0 };
}
export function median(xs) {
  if (!xs.length || !xs.every(Number.isFinite)) return null;
  const a = xs.toSorted((x, y) => x - y);
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2;
}
export function sample(plan, id, dir) {
  const [scenario, , , , agent] = cases[id],
    recovery = scenario.startsWith('recover-');
  const file = (name) => path.join(dir, name);
  const raw = {};
  for (const name of fs.readdirSync(dir).sort()) {
    if (!fs.statSync(file(name)).isFile()) continue;
    raw[name] = digest(file(name));
  }
  const { exit } = read(file('execution.json'));
  const r = raw['receipt.json'] ? read(file('receipt.json')) : {};
  const legacy = id === 'legacy';
  const m = r.measurement;
  const ok = exit === 0 && r.status === 'passed';
  const end = ['end', 'submitted'].includes(id);
  const grade = {
    package: r.candidate?.digest === plan.candidate.digest,
    scenario: legacy
      ? r.checks?.some((x) => x.id === 'terminal-recovery') === true
      : r.scenario === scenario,
    workflow: r.finalStatus === (end ? 'manually_ended' : 'completed') && !!r.runId,
    checks:
      Array.isArray(r.checks) &&
      r.checks.length > 0 &&
      r.checks.every((x) => x.status === 'passed'),
    target: legacy
      ? r.checks?.some((x) => x.id === 'git-push-response-loss') === true
      : recovery
        ? r.releases?.[0]?.digest === plan.legacy
        : m?.throughLocalArchive === true &&
          m.cliCalls === 6 &&
          m.failedCliCalls === 0 &&
          r.archiveHostClaims === 0 &&
          r.checks?.some((x) => x.id === 'local-archive'),
  };
  const t = r.archiveMetrics;
  let tokens = null,
    cached = null;
  if (agent && ok) {
    const [b, v] = ['builder', 'reviewer'].map((role) => read(file('subject-' + role + '.json')));
    tokens = [b, v].reduce((n, x) => n + x.usage.input_tokens + x.usage.output_tokens, 0);
    cached = [b, v].reduce((n, x) => n + x.usage.cached_input_tokens, 0);
    const logs = read(file('archive-logs.json')).filter((x) => x.run === r.runId);
    grade.collector =
      logs.length > 0 &&
      logs.every(
        (x) => x.agent === t?.agentHost && x.tokens === tokens && x.lines === t?.codeLines?.changed,
      );
    grade.independence = !!b.thread && b.thread !== v.thread;
    grade.telemetry =
      t?.agentHost === 'codex' && t.totalTokens === tokens && t.codeLines?.added === 2;
  }
  const trace = raw['trace.jsonl']
    ? fs
        .readFileSync(file('trace.jsonl'), 'utf8')
        .trim()
        .split(/\r?\n/)
        .map((x) => JSON.parse(x))
    : [];
  const start = trace.findIndex((x) => x.command === 'start'),
    stop = trace.findIndex((x) => x.command === 'archive');
  const span = start >= 0 && stop > start ? trace.slice(start, stop + 1) : [];
  const sum = (key) => (span.length === m?.cliCalls ? span.reduce((n, x) => n + x[key], 0) : null);
  const control = controls({ id, ok, raw, file, m, trace, grade, plan, r });
  const passed = ok && Object.values(grade).every(Boolean);
  const estimatedCost = cost(plan.prices, control.usage);
  return {
    id,
    passed,
    rawHash: hash(raw),
    grade,
    stage: r.failure?.stage ?? (passed ? 'complete' : 'validation'),
    status: r.finalStatus ?? null,
    metrics: {
      ...control,
      estimatedCost,
      wallMs: legacy || recovery ? r.durationMs : (m?.wallMs ?? null),
      cli: m?.cliCalls ?? (trace.length || null),
      diagnostics: m?.diagnosticCalls ?? null,
      git: m ? sum('git') : control.allGit,
      openspec: m ? sum('openspec') : control.allOpenSpec,
      archiveGit: span.at(-1)?.git ?? null,
      archiveOpenSpec: span.at(-1)?.openspec ?? null,
      tokens,
      cached,
      lines: t?.codeLines?.changed ?? null,
      agentHost: t?.agentHost ?? null,
    },
  };
}
export function summarize(plan, samples) {
  const rows = plan.ids.map((id) => {
    const group = samples.filter((s) => s.id === id);
    assert.equal(group.length, plan.count);
    const successes = group.filter((s) => s.passed);
    const metrics = Object.fromEntries(
      [
        'wallMs',
        'cli',
        'decisions',
        'retries',
        'diagnostics',
        'git',
        'openspec',
        'archiveGit',
        'archiveOpenSpec',
        'estimatedCost',
        'tokens',
        'cached',
        'lines',
      ].map((k) => [k, median(successes.map((x) => x.metrics[k]))]),
    );
    return {
      id,
      kind:
        id === 'legacy'
          ? 'legacy'
          : cases[id][4]
            ? 'codex'
            : cases[id][0].startsWith('recover-')
              ? 'recovery'
              : 'fixture',
      passed: successes.length,
      n: group.length,
      ...score(group.length, successes.length),
      metrics,
    };
  });
  return {
    schema: 1,
    plan,
    rows,
    samples,
    passed: samples.every((x) => x.passed),
  };
}
export function compare(base, candidate) {
  for (const k of ['harness', 'environment', 'count', 'legacy', 'model', 'ids', 'prices'])
    assert.deepEqual(base.plan[k], candidate.plan[k], '不可比 ' + k);
  return candidate.rows.map((row, i) => {
    const old = base.rows[i];
    assert.equal(old.id, row.id);
    const deltas = {},
      changes = [];
    for (const k of [
      'wallMs',
      'tokens',
      'estimatedCost',
      'cli',
      'decisions',
      'diagnostics',
      'retries',
      'git',
      'openspec',
    ]) {
      const a = old.metrics[k],
        b = row.metrics[k];
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      deltas[k] = Number((b - a).toFixed(6));
      if (Math.abs(b - a) > (['wallMs', 'tokens', 'estimatedCost'].includes(k) ? a * 0.1 : 0))
        changes.push(Math.sign(b - a));
    }
    const slower = changes.includes(1),
      faster = changes.includes(-1);
    const verdict =
      row.passed < old.passed
        ? '质量退化'
        : row.passed > old.passed
          ? slower
            ? '质量改善但成本上升'
            : '质量改善'
          : row.passed < row.n
            ? '仍有失败'
            : !Object.keys(deltas).length
              ? '仅质量可比'
              : slower && faster
                ? '成本权衡'
                : slower
                  ? '成本上升'
                  : faster
                    ? '成本下降'
                    : '未见明显变化';
    return {
      id: row.id,
      verdict,
      deltas,
      before: old.passed,
      after: row.passed,
    };
  });
}
