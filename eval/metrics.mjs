import { purposes } from './operations.cjs';
import { phases, dimensions } from './timing.mjs';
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
    'insights.mjs',
    'agent-costs.mjs',
    'subject.mjs',
    'agent-events.mjs',
    'docker.mjs',
    'login.mjs',
    'read-observer.mjs',
    'shell-diagnostics.mjs',
    'container/Dockerfile',
    'container/capture.mjs',
    'container/proxy.mjs',
    'operations.cjs',
    'trace.cjs',
    'timing.cjs',
    'timing.mjs',
    'report.mjs',
    '../package-lock.json',
    'controls.mjs',
    'collector.mjs',
    '../scripts/multirepo-package-server.mjs',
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
export const groups = [
  [
    '执行效率',
    {
      wallMs: '全程 ms',
      cliMs: 'CLI ms',
      childMs: '子进程并集 ms',
      runtimeMs: '进程内余量 ms',
      launchMs: '进程外余量 ms',
      git: 'Git',
      openspec: 'OpenSpec',
    },
  ],
  [
    '工作流摩擦',
    {
      decisions: '决策',
      diagnostics: '诊断调用',
      failedCalls: '失败调用',
      protocolErrors: '错误响应',
      blocks: '阻塞响应',
      recoveryCalls: '额外恢复调用',
      resetTasks: '误重开任务',
      corrections: '需要纠正',
      correctionLoops: '连续纠正',
      guided: '直接沿用命令',
      suggestions: '建议命令',
      extraParameters: '额外参数',
      placeholders: '模板占位符',
      skillDeclarations: '阅读声明',
    },
  ],
  [
    '维护成本代理',
    {
      responseBytes: '响应 B',
      skillBytes: 'Skill B',
      templateBytes: '模板 B',
      templateFields: '模板字段',
      strictValidations: '严格校验',
      stateWrites: '状态文件写入',
      cursorWrites: '游标写入',
    },
  ],
];
const keys = groups.flatMap(([, columns]) => Object.keys(columns));
// Attribution requires the same six matching phases as timing. No guessing
// from repeated "next" calls or totals from older traces.
export function phaseOperations(span) {
  if (span.length !== phases.length || span.some((t) => t.operations == null)) return null;
  return span.flatMap((t, i) => {
    const totals = { git: 0, openspec: 0 },
      seen = new Set();
    assert(Array.isArray(t.operations), 'invalid operation log');
    const records = t.operations.map(({ tool, command, count, ms }) => {
      assert(
        typeof tool === 'string' &&
          typeof command === 'string' &&
          Object.hasOwn(totals, tool) &&
          Object.hasOwn(purposes[tool], command),
        'unknown operation label',
      );
      const key = tool + ' ' + command;
      assert(!seen.has(key), 'duplicate operation');
      seen.add(key);
      assert(
        Number.isSafeInteger(count) && count > 0 && Number.isSafeInteger(ms) && ms >= 0,
        'invalid operation measurement',
      );
      totals[tool] += count;
      return { phase: phases[i], tool, command, count, ms };
    });
    assert(totals.git === t.git && totals.openspec === t.openspec, 'operation count mismatch');
    return records;
  });
}

export function summarizeOperations(samples) {
  if (!samples.length || samples.some((x) => !x.metrics.operations)) return null;
  const data = new Map();
  for (const [i, sample] of samples.entries())
    for (const op of sample.metrics.operations) {
      const { phase, tool, command } = op,
        key = [phase, tool, command].join('/');
      if (!data.has(key))
        data.set(key, {
          phase,
          tool,
          command,
          purpose: purposes[tool][command],
          counts: Array(samples.length).fill(0),
          times: Array(samples.length).fill(0),
        });
      const row = data.get(key);
      row.counts[i] = op.count;
      row.times[i] = op.ms;
    }
  return [...data.values()]
    .map(({ counts, times, ...row }) => ({
      ...row,
      count: median(counts),
      ms: median(times),
      samples: counts.filter(Boolean).length,
    }))
    .sort(
      (a, b) =>
        phases.indexOf(a.phase) - phases.indexOf(b.phase) ||
        a.tool.localeCompare(b.tool) ||
        a.command.localeCompare(b.command),
    );
}
export function sample(plan, id, dir) {
  const [scenario, , , , agent] = cases[id];
  const file = (name) => path.join(dir, name);
  const raw = {};
  for (const name of fs.readdirSync(dir).sort()) {
    if (!fs.statSync(file(name)).isFile()) continue;
    raw[name] = digest(file(name));
  }
  const { exit } = read(file('execution.json'));
  const r = raw['receipt.json'] ? read(file('receipt.json')) : {};
  const m = r.measurement;
  const ok = exit === 0 && r.status === 'passed';
  const grade = {
    package: r.candidate?.digest === plan.candidate.digest,
    scenario: r.scenario === scenario,
    workflow: r.finalStatus === 'completed' && !!r.runId,
    checks:
      Array.isArray(r.checks) &&
      r.checks.length > 0 &&
      r.checks.every((x) => x.status === 'passed'),
    target:
      m?.throughLocalArchive === true &&
      m.cliCalls === (id === 'repair' ? 11 : id === 'shape' ? 10 : 6) &&
      m.failedCliCalls === (['repair', 'shape'].includes(id) ? 2 : 0) &&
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
  const sum = (key) =>
    span.length && span.length === m?.cliCalls && span.every((x) => Number.isFinite(x[key]))
      ? span.reduce((n, x) => n + x[key], 0)
      : null;
  const control = controls({ id, ok, raw, file, m, trace, grade, plan, r });
  const cliMs =
    control.timing?.reduce((n, t) => n + t.cliMs, 0) ??
    (['repair', 'shape'].includes(id) ? (m?.cliMs ?? null) : null);
  const processMs = sum('processMs'),
    childMs = sum('childMs');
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
      operations: control.timing ? phaseOperations(span) : null,
      ...control,
      cliMs,
      childMs,
      runtimeMs: processMs != null && childMs != null ? processMs - childMs : null,
      launchMs: cliMs != null && processMs != null ? cliMs - processMs : null,
      stateWrites: sum('stateWrites'),
      cursorWrites: sum('cursorWrites'),
      strictValidations: sum('strictValidations'),
      estimatedCost,
      wallMs: m?.wallMs ?? null,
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
        ...keys,
        'cli',
        'archiveGit',
        'archiveOpenSpec',
        'estimatedCost',
        'tokens',
        'cached',
        'lines',
      ].map((k) => [k, median(successes.map((x) => x.metrics[k]))]),
    );
    const timing =
      successes.length && successes.every((x) => x.metrics.timing)
        ? [...phases, 'Total'].map((phase, i) => ({
            phase,
            ...Object.fromEntries(
              dimensions.map((k) => [
                k,
                median(
                  successes.map(({ metrics }) =>
                    i === phases.length
                      ? metrics.timing.reduce((sum, t) => sum + t[k], 0)
                      : metrics.timing[i][k],
                  ),
                ),
              ]),
            ),
          }))
        : null;
    return {
      id,
      operations: summarizeOperations(successes),
      timing,
      kind: cases[id][4] ? 'codex' : 'fixture',
      failures: group
        .filter((s) => !s.passed)
        .map((s) => ({
          stage: s.stage,
          failedCalls: s.metrics?.failedCalls ?? null,
          errors: s.metrics?.protocolErrors ?? null,
        })),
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
  for (const k of ['harness', 'environment', 'count', 'model', 'ids', 'prices'])
    assert.deepEqual(base.plan[k], candidate.plan[k], '不可比 ' + k);
  return candidate.rows.map((row, i) => {
    const old = base.rows[i];
    assert.equal(old.id, row.id);
    const deltas = {},
      changes = [];
    for (const k of [...keys, 'tokens', 'estimatedCost', 'cli']) {
      const a = old.metrics[k],
        b = row.metrics[k];
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      deltas[k] = Number((b - a).toFixed(6));
      // Component timings explain total time, they do not cast independent votes.
      if (k.endsWith('Ms') && k !== 'wallMs') continue;
      // Recommendation coverage is a benefit. The denominator is context,
      // and adding more steps alone must never improve a verdict.
      if (k === 'suggestions') continue;
      if (k === 'guided') {
        if (old.metrics.suggestions === row.metrics.suggestions && a !== b)
          changes.push(Math.sign(a - b));
        continue;
      }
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
