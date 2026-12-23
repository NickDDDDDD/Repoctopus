// Offline aggregation. Keep the package, task and execution mode attached to every observation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cases, groups, hash, median, read, save } from './metrics.mjs';
import { inspectRun } from './insights.mjs';

const modes = ['fixture', 'codex', 'autonomous'];
const scenarios = [
  ['bugfix', '单仓缺陷', null, 'bugfix'],
  ['default', '多仓功能', 'default', 'default'],
  ['shape', '审批前修改、要求修改与重新审批', 'shape'],
  ['repair', '验收拒绝后返工', 'repair', 'repair'],
  ['dirty', '保留已有修改', 'offline', 'dirty'],
  ['upstream', '远端 main 推进', 'upstream', 'upstream'],
  ['merge', '合入上游并保留同事改动', null, 'merge'],
  ['scope', '拒绝无关改动并返工', null, 'scope'],
  ['workspace', '工作区验收与归档，无需提交', 'workspace'],
  ['local', '禁用 Git 传输', 'local'],
  ['unpublished', '业务提交未推送', 'unpublished'],
  ['resume', '跨 Agent 会话恢复', null, 'resume'],
  ['knowledge', '主动读取团队指导并检索知识库', null, 'knowledge'],
  ['team', '团队扩展', 'team', 'team'],
  ['alias', '搜索别名', 'alias'],
  ['pagination', '分页契约', 'pagination'],
  ['contract', '字段迁移', 'contract'],
];
const friction = [
  'cli',
  'failedCalls',
  'protocolErrors',
  'corrections',
  'resetTasks',
  'shell',
  'shellFailures',
  'nonzero',
];
const costs = ['durationMs', 'tokens'];
const lowerIsBetter = [...friction, ...costs];
// Display maintenance indicators separately. A wording change can add bytes without adding a step.
const proxies = Object.assign({}, ...groups.slice(2).map(([, fields]) => fields));
const metrics = [
  ...lowerIsBetter,
  'agentGit',
  'mainQueries',
  'repeatedRefQueries',
  'fileReads',
  'repeatedFileReads',
  'repeatedInstructions',
  'repeatedEnvelopes',
  'repeatedInstructionBytes',
  'repeatedEnvelopeBytes',
  'judgeGit',
  'internalGit',
  'projectGit',
  'observedGit',
  'inputTokens',
  'cachedTokens',
  'uncachedTokens',
  'outputTokens',
  'cacheHitPercent',
  'toolOutputBytes',
  'repeatedOutputBytes',
  'responseBytes',
  'inlineSkillBytes',
  'runtimeGit',
  'runtimeOpenSpec',
  ...Object.keys(proxies),
];
const failedKeys = (obj) =>
  Object.entries(obj ?? {})
    .filter(([, v]) => v === false)
    .map(([k]) => k);

function collect(dirs) {
  const groups = new Map(),
    invocations = new Set();
  let candidate;
  function add(digest, key, identity, samples) {
    assert(digest && (!candidate || candidate === digest), 'Cannot pool different packages');
    candidate = digest;
    const group = groups.get(key) ?? { identity, samples: [] };
    assert.deepEqual(group.identity, identity, 'Cannot pool different conditions for ' + key);
    group.samples.push(...samples);
    groups.set(key, group);
  }
  for (const dir of dirs) {
    const file = (name) => path.join(dir, name);
    if (fs.existsSync(file('skill.json'))) {
      const raw = read(file('skill.json'));
      const run = inspectRun(dir);
      if (raw.invocationId) {
        assert(!invocations.has(raw.invocationId), 'Duplicate invocation');
        invocations.add(raw.invocationId);
      }
      const m = run.metrics;
      const failures = [
        ...failedKeys(raw.checks),
        ...Object.entries(raw.repositories ?? {}).flatMap(([repo, checks]) =>
          failedKeys(checks).map((k) => repo + '.' + k),
        ),
      ];
      const gaps = [...run.quality.issues];
      if (!run.identity.prompt || !run.identity.judge || !run.identity.model || !raw.invocationId)
        gaps.push('missing-identity');
      if (!raw.checks || (run.coverage.uncovered.length && raw.passed))
        gaps.push('incomplete-judgement');
      if (raw.checks?.skills === false)
        failures.push(...failedKeys(raw.skillEvidence?.checks).map((k) => 'verify.' + k));
      add(raw.candidate, 'autonomous/' + raw.scenario, run.identity, [
        {
          passed: raw.passed && !failures.length,
          gaps,
          stage: raw.failure ?? (failures.length ? 'judge' : 'complete'),
          failures,
          metrics: m,
        },
      ]);
      continue;
    }
    const report = read(file('report.json'));
    const { plan, rows, samples } = report;
    assert.equal(read(file('receipt.json')).reportHash, hash(report), 'Report hash mismatch');
    assert.deepEqual(
      rows.map((r) => r.id),
      plan.ids,
    );
    assert(
      plan.harness &&
        plan.environment &&
        plan.ids.length &&
        samples.length === plan.ids.length * plan.count,
    );
    assert.equal(
      report.passed,
      samples.every((s) => s.passed),
      'Inconsistent package verdict',
    );
    for (const row of rows) {
      const key = row.kind + '/' + row.id;
      assert(!groups.has(key), 'Duplicate package case ' + key);
      assert.equal(row.kind, cases[row.id][4] ? 'codex' : 'fixture');
      const group = samples.filter((s) => s.id === row.id);
      assert(
        group.length &&
          group.length === plan.count &&
          group.filter((s) => s.passed).length === row.passed,
      );
      add(
        plan.candidate.digest,
        key,
        { harness: plan.harness, environment: plan.environment, model: plan.model },
        group.map((s) => ({
          passed: s.passed,
          stage: s.stage,
          failures: failedKeys(s.grade),
          gaps: [],
          metrics: {
            ...s.metrics,
            durationMs: s.metrics.wallMs,
            runtimeGit: s.metrics.git,
            runtimeOpenSpec: s.metrics.openspec,
          },
        })),
      );
    }
  }
  const rows = {};
  for (const [key, { identity, samples }] of groups) {
    const passed = samples.filter((s) => s.passed);
    rows[key] = {
      identity,
      n: samples.length,
      passed: passed.length,
      gaps: [...new Set(samples.flatMap((s) => s.gaps))],
      failures: samples
        .filter((s) => !s.passed)
        .map((s) => ({ stage: s.stage, checks: s.failures })),
      metrics: Object.fromEntries(metrics.map((k) => [k, median(passed.map((s) => s.metrics[k]))])),
    };
  }
  return { candidate, rows };
}

export function assessChange(before, after) {
  if (!before || !after) return { verdict: before ? '缺少复测' : '新增覆盖' };
  const differences = Object.keys({ ...before.identity, ...after.identity }).filter(
    (k) => JSON.stringify(before.identity[k]) !== JSON.stringify(after.identity[k]),
  );
  const reasons = [...new Set([...differences, ...before.gaps, ...after.gaps])];
  if (before.n !== after.n) reasons.push('sample-count');
  const comparable = !reasons.length;
  if (!before.n || !after.n || !comparable) return { verdict: '证据不足', reasons };
  if (after.passed < before.passed) return { verdict: '质量退化' };
  if (after.passed > before.passed)
    return { verdict: after.passed === after.n ? '质量改善' : '改善但仍失败' };
  if (after.passed < after.n) return { verdict: '仍有失败' };
  const missingMetrics = lowerIsBetter.filter(
    (k) => Number.isFinite(before.metrics[k]) !== Number.isFinite(after.metrics[k]),
  );
  if (missingMetrics.length)
    return { verdict: '证据不足', reasons: missingMetrics.map((k) => 'missing-' + k) };
  const up = [],
    down = [],
    delta = {};
  for (const k of metrics) {
    const a = before.metrics[k],
      b = after.metrics[k];
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    delta[k] = b - a;
    if (!lowerIsBetter.includes(k) || Math.abs(b - a) <= (costs.includes(k) ? a * 0.1 : 0))
      continue;
    (b > a ? up : down).push(k);
  }
  const verdict =
    before.n < 2
      ? '单轮观察'
      : !lowerIsBetter.some((k) => k in delta)
        ? '仅质量可比'
        : up.length && down.length
          ? '有取舍'
          : up.length
            ? '负优化'
            : down.length
              ? '正优化'
              : '未见明显变化';
  const maintenance = Object.keys(proxies)
    .filter((k) => delta[k])
    .map((k) => proxies[k] + ' ' + (delta[k] > 0 ? '+' : '') + delta[k]);
  return { verdict, delta, up, down, maintenance };
}

export function workflowReport(dirs, baselines = []) {
  const current = collect(dirs),
    baseline = collect(baselines);
  const keys = new Set([...Object.keys(current.rows), ...Object.keys(baseline.rows)]);
  const matrix = scenarios.map(([id, title, fixed, agent]) => {
    const cells = {};
    for (const [mode, task] of [
      ['fixture', fixed],
      ['codex', fixed],
      ['autonomous', agent],
    ]) {
      if (!task || (mode !== 'autonomous' && Boolean(cases[task][4]) !== (mode === 'codex')))
        continue;
      const key = mode + '/' + task;
      cells[mode] = key;
      keys.add(key);
    }
    return { id, title, cells };
  });
  const rows = [...keys].map((key) => {
    const before = baseline.rows[key],
      after = current.rows[key];
    const change = baselines.length && (before || after) ? assessChange(before, after) : null;
    return { key, before, after, change };
  });
  const regressions = rows.filter((r) => r.change?.verdict === '质量退化').map((r) => r.key);
  const failed = rows.filter((r) => r.after && r.after.passed !== r.after.n).map((r) => r.key);
  const missing = rows.filter((r) => !r.after).map((r) => r.key);
  return {
    candidate: current.candidate,
    baseline: baseline.candidate,
    regressions,
    failed,
    missing,
    matrix,
    rows,
  };
}

export function writeWorkflow(out, report) {
  const status = (r) =>
    r
      ? (r.passed === r.n ? '通过 ' : '失败 ') + r.passed + '/' + r.n + (r.gaps.length ? ' *' : '')
      : '未测';
  const lines = [
    '# Repoctopus 工作流质量',
    '',
    '当前包 `' + report.candidate + '`',
    ...(report.baseline ? ['', '基线包 `' + report.baseline + '`'] : []),
    '',
    (report.baseline
      ? '可比场景的质量退化 ' + (report.regressions.join('、') || '未检出')
      : '未提供基线') +
      '。当前失败 ' +
      (report.failed.join('、') || '无') +
      '。未测 ' +
      report.missing.length +
      ' 项。',
    '',
    '| 场景 | 固定脚本 | 受控模型 | 自主 Agent |',
    '| --- | --- | --- | --- |',
  ];
  for (const { title, cells } of report.matrix) {
    lines.push(
      '| ' +
        title +
        ' | ' +
        modes
          .map((mode) =>
            cells[mode] ? status(report.rows.find((r) => r.key === cells[mode]).after) : '—',
          )
          .join(' | ') +
        ' |',
    );
  }
  lines.push(
    '',
    '— 表示未设置该组合。星号表示观测不完整。脚本跨进程恢复不代表跨 Agent 会话恢复。',
    '',
    '## 逐项结果',
    '',
    '| 场景 | 基线 | 当前 | 结论 | 失败阶段、检查或比较限制 |',
    '| --- | --- | --- | --- | --- |',
  );
  for (const { key, before, after, change } of report.rows) {
    if (!before && !after) continue;
    const problems = (label, row) =>
      (row?.failures ?? []).map((f) => label + ' ' + [f.stage, ...f.checks].join(' / '));
    const evidence = [
      ...problems('基线', before),
      ...problems('当前', after),
      ...(change?.reasons ?? after?.gaps ?? []),
    ];
    if (change?.maintenance?.length) evidence.push('维护指标 ' + change.maintenance.join('、'));
    if (change?.up?.length) evidence.push('增加 ' + change.up.join(', '));
    if (change?.down?.length) evidence.push('减少 ' + change.down.join(', '));
    lines.push(
      '| ' +
        [
          key,
          status(before),
          status(after),
          change?.verdict ?? '—',
          evidence.join('、') || '—',
        ].join(' | ') +
        ' |',
    );
  }
  lines.push(
    '',
    '## 成功样本中位数',
    '',
    '各列按基线 → 当前排列。单轮只观察成本，不判定提速。不同运行方式的耗时范围不同。',
    'bench 的成本判断包含响应大小等维护指标。这里单列这些指标，避免把文案增减直接判为工作流正负优化。',
    '',
    'Agent Git 包含直接调用和普通脚本。观测 Git 还包括内部维护和项目脚本，不含 Runtime。旧版记录的观测范围不同，不能直接推算主动调用降幅。',
    '',
    '| 场景 | CLI | Shell | Shell 失败 | Agent Git | 查询 main | 重复 ref | 重读文件 | 重复指导 | 重复响应 | 判分 Git | 内部 Git | 项目脚本 Git | 观测 Git | Runtime Git | OpenSpec | 毫秒 | Token | 未缓存输入 |',
    '|' + ' --- |'.repeat(19),
  );
  for (const { key, before, after } of report.rows) {
    if (!before && !after) continue;
    const value = (row, k) =>
      Number.isFinite(row?.metrics[k]) ? Number(row.metrics[k].toFixed(1)) : '—';
    lines.push(
      '| ' +
        key +
        ' | ' +
        [
          'cli',
          'shell',
          'shellFailures',
          'agentGit',
          'mainQueries',
          'repeatedRefQueries',
          'repeatedFileReads',
          'repeatedInstructions',
          'repeatedEnvelopes',
          'judgeGit',
          'internalGit',
          'projectGit',
          'observedGit',
          'runtimeGit',
          'runtimeOpenSpec',
          'durationMs',
          'tokens',
          'uncachedTokens',
        ]
          .map((k) => [value(before, k), value(after, k)].join(' → '))
          .join(' | ') +
        ' |',
    );
  }
  save(path.join(out, 'workflow.json'), report);
  fs.writeFileSync(path.join(out, 'workflow.md'), lines.join('\n') + '\n');
}
