// Read-only analysis of already collected evidence. Never invoke a model or change a Run.
import fs from 'node:fs';
import { agentCosts } from './agent-costs.mjs';
import path from 'node:path';
import { verifySteps } from './skill-trial.mjs';
import { read, save } from './metrics.mjs';

const phases = ['start', 'shape', 'approval', 'build', 'verify', 'archive'];
function phase(row) {
  if (row.command === 'run start') return 'start';
  if (row.command === 'run decide') return 'approval';
  if (row.command === 'run archive') return 'archive';
  for (const [flag, name] of [
    ['--shape-file', 'shape'],
    ['--candidate-file', 'build'],
    ['--task-result', 'verify'],
  ]) {
    if (row.request?.split(' ').includes(flag)) return name;
  }
}
const total = (rows, get) => rows.reduce((n, r) => n + get(r), 0);
function load(dir) {
  const file = (name) => path.join(dir, name);
  if (!fs.existsSync(file('skill.json'))) return fixed(read(file('report.json')));
  const lines = (name) =>
    fs.existsSync(file(name))
      ? fs.readFileSync(file(name), 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse)
      : [];
  return autonomous(
    read(file('skill.json')),
    lines('tools.jsonl'),
    lines('skills.jsonl').filter((r) => r.kind === 'runtime'),
    fs.existsSync(file('invocation.json')) ? read(file('invocation.json')) : {},
  );
}
const finding = (category, evidence, next, basis = 'recorded') => ({
  category,
  evidence,
  next,
  basis,
});
function fixed({ plan, rows, passed }) {
  const cases = rows.map((r) => r.id);
  const covered = rows.filter((r) => r.n > 0 && r.passed === r.n).map((r) => r.id);
  const findings = rows.flatMap((r) =>
    r.failures.map((f) =>
      finding(
        'inconclusive',
        r.id + ' / ' + f.stage,
        '先检查该样本的失败阶段和原始验收记录。',
        'insufficient',
      ),
    ),
  );
  return {
    kind: 'matrix',
    passed,
    identity: {
      model: plan.model,
      cases: [...cases].sort().join(','),
      count: plan.count,
      harness: plan.harness,
      environment: JSON.stringify(plan.environment),
    },
    quality: { samples: plan.count, issues: [] },
    findings,
    coverage: {
      scope: 'cases',
      executed: cases,
      covered,
      uncovered: cases.filter((id) => !covered.includes(id)),
      recovered: null,
    },
    metrics: { samples: total(rows, (r) => r.n), passed: total(rows, (r) => r.passed) },
    byCase: rows.map((r) => ({ id: r.id, metrics: r.metrics, passed: r.passed, n: r.n })),
  };
}
export function autonomous(run, tools, cli, inv) {
  const shell = tools.filter((t) => t.server === 'trial' && t.tool === 'shell');
  const steps = shell.flatMap((t) => t.steps ?? []);
  const streamed = shell.filter((t) => Array.isArray(t.processes));
  const children = streamed.flatMap((t) =>
    t.processes.filter((p) => p.source === 'child').map((p) => ({ ...p, sequence: t.sequence })),
  );
  const checks = run.checks ?? {},
    skills = run.skillEvidence;
  const measured = run.shellDiagnostics;
  const executed = [...new Set(cli.map(phase).filter(Boolean))];
  const covered = phases.filter(
    (p) =>
      cli.some((c) => phase(c) === p && c.ok && c.exitCode === 0) &&
      (p !== 'archive' || checks.archive) &&
      (p !== 'verify' || checks.skills),
  );
  const issues = [];
  const linked = cli.filter(
    (r) =>
      r.shellId &&
      shell.some(
        (t) => r.shellId === t.shellId && t.id === r.toolId && r.toolSequence === t.sequence,
      ),
  ).length;
  if (!shell.length || shell.some((t) => t.traceSource !== 'bash')) issues.push('shell-coverage');
  if (!cli.length || linked !== cli.length || cli.length !== run.cli?.length)
    issues.push('cli-links');
  if (
    run.invalidLines ||
    run.incompleteTools ||
    shell.some((t) => t.truncated || t.processesTruncated)
  )
    issues.push('partial-events');
  if (
    !inv.invocationId ||
    inv.invocationId !== run.invocationId ||
    tools.some((t) => t.invocationId !== inv.invocationId) ||
    inv.toolCount !== tools.length
  )
    issues.push('invocation');
  if (run.passed && (!checks.completed || !checks.archive || Object.values(checks).includes(false)))
    issues.push('contradictory-verdict');
  if (!shell.length || streamed.length !== shell.length) issues.push('nested-unavailable');
  const findings = [];
  const add = (...x) => findings.push(finding(...x));
  if (issues.length)
    add('evaluator', issues.join(', '), '补全缺失的事件或关联，缺失指标不要填零。', 'insufficient');
  if (run.failure === 'image' || run.failure === 'onboarding')
    add('environment', run.failure, '先用同一开发包复查容器隔离和工作区准备。');
  if (run.failure === 'agent' && inv.error)
    add('model', 'invocation.error', '检查模型调用是否中断，再判断任务表现。');
  for (const c of cli.filter((c) => !c.ok || c.exitCode !== 0))
    add(
      'runtime',
      c.command + ' / ' + (c.diagnostic?.kind ?? c.exitCode),
      '核对该命令的参数模板与实际错误，再判断是否需要修改 CLI。',
    );
  const timing = skills?.timing;
  // Diagnose older traces without replacing their recorded verdict.
  const scriptOnly =
    timing?.assessment === 'script-only' ||
    (timing?.assessment === 'unverified' && verifySteps(shell).some((p) => !p.confirmed));
  const projects =
    skills?.skills
      ?.filter(
        (s) =>
          s.name === 'repoctopus-team-verify' ||
          s.name === 'team-page-review' ||
          (run.scenario === 'knowledge' && s.name === 'page-policy'),
      )
      .map((s) =>
        s.name === 'page-policy' && run.knowledge
          ? {
              ...s,
              delivery: run.knowledge.checks.delivered ? 'teamContext' : 'unobserved',
              independentResult: run.knowledge.checks.implemented
                ? 'both-settings-match'
                : 'unverified',
            }
          : s,
      ) ?? [];
  if (run.scenario === 'team' || run.scenario === 'variant') {
    if (!timing)
      add('evaluator', 'skill-timing', '旧数据不具备完整的 Skill 时序证据。', 'insufficient');
    else if (scriptOnly)
      add(
        'evaluator',
        'verify / script-only',
        '已观测到检查脚本成功，但未确认 npm 入口。核对嵌套进程的 npm 生命周期记录，保留原始判定。',
        'insufficient',
      );
    else if (timing.assessment === 'prior-result-cited')
      add(
        'skill',
        'prior-result-cited',
        '验收引用了早先检查。保留复用方式，单独验证检查覆盖当前提交，避免重复运行。',
      );
    else if (
      timing.assessment === 'out-of-window' &&
      timing.seen.some((s) => s.when === 'after-submit')
    ) {
      const late = timing.seen.find((s) => s.when === 'after-submit');
      add(
        'skill',
        'Verify 提交 #' +
          timing.end.seq +
          '.' +
          timing.end.step +
          ' → npm run verify #' +
          late.seq +
          '.' +
          late.step,
        '在 Verify 指引中把团队检查放到提交结果之前。先确认是否有可复用的检查，再执行缺少的检查。归档前补跑不能替代已提交的验收依据。',
      );
    } else if (timing.assessment !== 'observed')
      add(
        'skill',
        'verify / ' + timing.assessment,
        '让 Verify 区分当前结果与先前检查，先看已有结果是否适用再决定是否补跑。',
      );
    for (const s of projects) {
      if (
        !s.acceptedAction ||
        (s.behavior === 'unverified' &&
          !(
            (timing?.assessment === 'out-of-window' || scriptOnly) &&
            s.name === 'repoctopus-team-verify'
          ))
      )
        add(
          'skill',
          s.name + ' / ' + s.behavior,
          '检查当前验收动作的团队绑定、下发顺序与要求特有的输出。',
        );
    }
  }
  const costs = agentCosts(shell, cli, phase, run.usage, issues);
  const start = cli.find((r) => phase(r) === 'start')?.toolSequence;
  const shape = cli.find((r) => phase(r) === 'shape')?.toolSequence;
  const before = shell.filter((t) => t.sequence < start).flatMap((t) => t.steps ?? []);
  const same = shell.find((t) => t.sequence === start)?.steps ?? [];
  const startAt = same.findIndex((s) => s.command.startsWith('repoctopus run start '));
  if (startAt >= 0) before.push(...same.slice(0, startAt));
  const isGit = (s) => s.command.startsWith('git ');
  const preGit = !start
    ? null
    : costs.breakdown.gitAttribution === 'trace2'
      ? costs.breakdown.git.filter(
          (g) => g.phase === 'setup' && ['direct', 'script'].includes(g.origin),
        ).length
      : startAt >= 0
        ? before.filter(isGit).length
        : null;
  const exploration =
    start && shape ? shell.filter((t) => t.sequence > start && t.sequence < shape) : null;
  if (preGit > 0)
    add(
      'skill',
      'preStartGit=' + preGit,
      '核对启动前的仓库检查是否已经由 Runtime 完成，按配置解析仓库位置。',
    );
  if (exploration?.length > 1)
    add(
      'skill',
      'shape / Shell ' + exploration.map((t) => t.sequence).join(', '),
      '检查 Shape 的分次探索能否合并。优先复用 run start 提供的路径和已有规格信息，再用对照题确认收益。',
      'hypothesis',
    );
  const archivedAt =
    checks.archive &&
    cli.find((c) => phase(c) === 'archive' && c.ok && c.exitCode === 0)?.toolSequence;
  for (const f of measured?.failures ?? [])
    add(
      'inconclusive',
      [
        'Shell ' + f.sequence,
        f.step,
        f.error,
        f.interpreter?.line && 'line ' + f.interpreter.line,
        f.interpreter?.childExit != null &&
          (f.interpreter.child ?? 'child') + ' exit=' + f.interpreter.childExit,
      ]
        .filter(Boolean)
        .join(' / '),
      f.recoveredBy
        ? '保留该恢复路径作为回归题。'
        : archivedAt && f.sequence > archivedAt
          ? '失败发生在本地归档完成后。检查后续操作的授权和前置条件，单独诊断，避免重复归档。'
          : '核实退出状态是否属于正常条件分支。',
    );
  for (const p of children.filter((p) => p.exitCode))
    add(
      'inconclusive',
      'Shell ' + p.sequence + ' / ' + p.tool + ' / ' + (p.error ?? p.exitCode),
      '对照子进程参数及工作目录，区分可预期探测与真实失败。',
    );
  if (!run.passed && !findings.length)
    add(
      'inconclusive',
      run.failure ?? 'unknown',
      '比对独立判定结果，现有证据不足以归因。',
      'insufficient',
    );
  const metricTool = (tool) =>
    cli.every((c) => Array.isArray(c.children)) && cli.length
      ? total(cli, (c) =>
          total(
            c.children.filter((r) => r.tool === tool),
            (r) => r.count,
          ),
        )
      : null;
  const countNested = (tool) =>
    issues.includes('nested-unavailable') ? null : children.filter((p) => p.tool === tool).length;
  // Group by parent step. Operation names alone cannot prove redundant work.
  const groups = new Map();
  for (const child of children) {
    if (child.tool !== 'git' || !child.step) continue;
    const key = '#' + child.sequence + '.' + child.step;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  const busy = [...groups.entries()].filter(([, n]) => n >= 10);
  if (busy.length)
    add(
      'skill',
      '嵌套 Git ' + busy.map(([where, n]) => where + ' × ' + n).join(', '),
      '对照 Build 和 Verify 已有的仓库信息，核实重复查询的参数和目的。保留独立内容核验，先在固定用例中测量可合并的查询。',
      'hypothesis',
    );
  if (costs.metrics.repeatedRefQueries > 0)
    add(
      'skill',
      '同阶段重复查询 ref ' + costs.metrics.repeatedRefQueries + ' 次',
      '核对同仓库的 Shell 和脚本查询。保留跨提交、合并、变基或交付所需的核对。',
      'hypothesis',
    );
  if (costs.metrics.repeatedFileReads > 0)
    add(
      'skill',
      '重复 cat 路径 ' + costs.metrics.repeatedFileReads + ' 次',
      '检查同一文件是否已修改，未变时优先复用。按需读取缺失部分。',
      'hypothesis',
    );
  if (costs.metrics.repeatedEnvelopes > 0 || costs.metrics.repeatedInstructions > 0)
    add(
      'skill',
      '重复响应或官方指导',
      '保留完整 OpenSpec 指导，避免重复输出已消费的字段。',
      'hypothesis',
    );
  if (costs.metrics.repeatedOutputBytes >= 1024)
    add(
      'skill',
      '重复标准输出 ' + costs.metrics.repeatedOutputBytes + ' B',
      '检查重复读取或完整响应回显，保留确有必要的复核。',
      'hypothesis',
    );
  const coveredRecovery = measured?.recovered ?? null;
  const decisions = cli.filter((c) => c.ok && c.command === 'run decide').length;
  return {
    kind: 'autonomous',
    passed: run.passed,
    candidate: run.candidate,
    identity: {
      scenario: run.scenario,
      promptProfile: run.promptProfile,
      model: run.model,
      codex: run.runner?.codex,
      auth: run.runner?.auth,
      fixture: run.fixture,
      projectSkill: run.projectSkill,
      prompt: run.promptDigest,
      judge: run.judge,
      helpers: JSON.stringify(run.helpers),
    },
    quality: {
      samples: 1,
      issues,
      linked,
      observed: shell.length,
      processCoverage: streamed.length,
    },
    findings,
    coverage: {
      scope: 'steps',
      executed,
      covered,
      observedOnly: executed.filter((p) => !covered.includes(p)),
      uncovered: phases.filter((p) => !covered.includes(p)),
      choices: {
        approvalSubmitted: decisions > 0,
        rework: cli.filter((c) => phase(c) === 'build').length > 1,
      },
      recovered: coveredRecovery,
      missing: !measured ? ['recovery'] : [],
    },
    skills: projects,
    ...(run.knowledge ? { knowledge: run.knowledge } : {}),
    referenceCount: skills?.referenceCount,
    skillTiming: timing,
    breakdown: costs.breakdown,
    metrics: {
      ...costs.metrics,
      ...(run.knowledge
        ? {
            knowledgeQueries: run.knowledge.queries,
            repeatedKnowledgeQueries: run.knowledge.repeatedQueries,
          }
        : {}),
      judgeGit: run.judgeGit ?? null,
      cli: cli.length,
      shell: shell.length,
      shellFailures: shell.filter((t) => t.status === 'failed').length,
      nonzero: measured?.nonzero ?? null,
      preGit,
      outerGit: steps.filter(isGit).length,
      childGit: countNested('git'),
      childOpenSpec: countNested('openspec'),
      runtimeGit: metricTool('git'),
      runtimeOpenSpec: metricTool('openspec'),
      shapeExploration: exploration?.length ?? null,
      durationMs: inv.durationMs ?? null,
      tokens: run.usage ? run.usage.input_tokens + run.usage.output_tokens : null,
    },
  };
}
function difference(a, b) {
  return a.filter((x) => !b.includes(x));
}
function deltas(current, baseline) {
  return Object.fromEntries(
    Object.entries(current)
      .filter(([k, v]) => Number.isFinite(v) && Number.isFinite(baseline[k]))
      .map(([k, v]) => [k, v - baseline[k]]),
  );
}
export function analyze(current, baseline) {
  const findings = [...current.findings],
    coverage = { ...current.coverage };
  const missing = [];
  if (coverage.uncovered.length) missing.push('补测 ' + coverage.uncovered.join(', '));
  if (coverage.scope === 'steps') {
    if (!coverage.choices.rework) missing.push('增加 Verify 返回修改后再通过的独立场景。');
    if (coverage.recovered === 0)
      missing.push('用离线故障注入验证恢复，不从顺利通过的样本推断恢复能力。');
  }
  let comparison = null;
  if (baseline) {
    const keys = Object.keys(current.identity);
    const differences = keys.filter((k) => current.identity[k] !== baseline.identity[k]);
    const incompatible =
      current.kind !== baseline.kind ||
      differences.some(
        (k) =>
          !['judge', 'helpers', 'harness'].includes(k) &&
          baseline.identity[k] != null &&
          current.identity[k] != null,
      );
    const reasons = [...differences, ...current.quality.issues, ...baseline.quality.issues];
    if (!current.passed || !baseline.passed) reasons.push('unsuccessful-sample');
    if (current.kind === 'autonomous') {
      if (!current.identity.prompt || !baseline.identity.prompt)
        reasons.push('missing-task-identity');
      reasons.push('single-sample');
    }
    const status = incompatible ? 'incompatible' : reasons.length ? 'descriptive' : 'aligned';
    const bothPassed = current.passed && baseline.passed;
    comparison = {
      status,
      reasons: [...new Set(reasons)],
      baseline: baseline.metrics,
      delta: incompatible || !bothPassed ? null : deltas(current.metrics, baseline.metrics),
    };
    if (!incompatible) {
      coverage.gained = difference(coverage.covered, baseline.coverage.covered);
      coverage.lost = difference(baseline.coverage.covered, coverage.covered);
      if (coverage.lost.length)
        missing.push(
          '复核覆盖差异的步骤 ' +
            coverage.lost.join(', ') +
            (differences.includes('judge') ? '，先核对两版判定标准。' : '。'),
        );
      if (current.byCase && status === 'aligned')
        comparison.cases = current.byCase.map((row) => ({
          id: row.id,
          delta: deltas(row.metrics, baseline.byCase.find((b) => b.id === row.id).metrics),
        }));
      const d = comparison.delta;
      if (d?.tokens > 0 || d?.durationMs > 0)
        findings.push(
          finding(
            'inconclusive',
            'tokens Δ ' + (d.tokens ?? '—') + ' / ms Δ ' + (d.durationMs ?? '—'),
            '按相同条件交替重复，核对探索步骤与等待时间，暂不据此判定退化。',
            'insufficient',
          ),
        );
      if (d?.preGit < 0)
        findings.push(
          finding(
            'skill',
            'preStartGit Δ ' + d.preGit,
            '保留从配置解析路径的引导，在不同仓库布局中复测是否减少探测。',
            'hypothesis',
          ),
        );
    }
  }
  const suggestions = [...new Set([...findings.map((f) => f.next), ...missing])];
  return { ...current, findings, coverage, comparison, suggestions };
}

// Compare independently collected treatments. Running this never launches another Agent.
export function contrast(control, team, variant) {
  const runs = [control, team, variant].map(load);
  const keys = ['model', 'codex', 'auth', 'fixture', 'projectSkill', 'prompt', 'judge', 'helpers'];
  const aligned = runs.every(
    (r, i) =>
      r.kind === 'autonomous' &&
      r.identity.scenario === ['control', 'team', 'variant'][i] &&
      !!r.candidate &&
      r.candidate === runs[0].candidate &&
      r.quality.issues.length === 0 &&
      keys.every((k) => r.identity[k] && r.identity[k] === runs[0].identity[k]),
  );
  const summaries = runs.map((r) => ({
    scenario: r.identity.scenario,
    passed: r.passed,
    verify: r.skillTiming?.assessment,
    referenceCount: r.referenceCount,
    expectedReferences: r.skills?.find((s) => s.name === 'team-page-review')?.independentResult,
  }));
  const changed =
    aligned &&
    runs.every((r) => r.passed) &&
    summaries[0].referenceCount === 0 &&
    summaries.slice(1).every((s) => s.expectedReferences === 'commits-matched');
  return { aligned, conclusion: changed ? 'consistent-with-guidance' : 'inconclusive', summaries };
}

export function inspectRun(dir, baseline) {
  return analyze(load(dir), baseline ? load(baseline) : null);
}
export function writeInsights(out, report) {
  const { quality, metrics, coverage, findings, comparison, suggestions } = report;
  const lines = [
    '# Eval 诊断与改进建议',
    '',
    report.passed ? '验收通过' : '验收未通过',
    '',
    '每组样本数 ' +
      quality.samples +
      '，证据缺口 ' +
      (quality.issues.join(', ') || '未发现') +
      '。',
    '',
    '## 路径覆盖',
    '',
    '已验证 ' +
      (coverage.covered.join(', ') || '无') +
      '。未验证 ' +
      (coverage.uncovered.join(', ') || '无') +
      '。',
    '',
    comparison
      ? '比较范围 ' + comparison.status + '。限制 ' + (comparison.reasons.join(', ') || '无') + '。'
      : '未提供基线。',
    '',
    '| 指标 | 基线 | 本轮 | 差值 |',
    '| --- | ---: | ---: | ---: |',
    ...Object.entries(metrics).map(
      ([k, v]) =>
        '| ' +
        k +
        ' | ' +
        (comparison?.baseline[k] ?? '—') +
        ' | ' +
        (v ?? '—') +
        ' | ' +
        (comparison?.delta?.[k] ?? '—') +
        ' |',
    ),
    '',
    ...(report.breakdown
      ? [
          '## Agent 调用与上下文',
          '',
          '题面 ' +
            (report.identity.promptProfile ?? '历史') +
            '。判分器直接 Git 与 Runtime、Agent 分开计量。重复 ref 按阶段、仓库和目标匹配，不能推断意图。',
          '文件按成功 cat 的路径统计，改写后再读也可能命中。响应与指导字节可能重叠。',
          ...(report.breakdown.files ?? [])
            .filter((f) => f.repeated)
            .map(
              (f) =>
                '- ' +
                f.phase +
                ' #' +
                f.tool +
                '.' +
                f.step +
                ' 重读 ' +
                f.kind +
                ' (' +
                f.id +
                ')',
            ),
          '',
          '按提交命令归组 Shell 输出。CLI 响应可能被重定向，字节数不能换算为逐阶段 Token。重复输出按整次 stdout 相等计，不能证明多余读取。',
          '',
          ...Object.entries(report.breakdown.output).map(
            ([name, r]) =>
              '- ' +
              name +
              ' · ' +
              r.tools +
              ' 次 · ' +
              (r.outputBytes ?? '—') +
              ' B · 重复 ' +
              (r.repeatedOutputBytes ?? '—') +
              ' B',
          ),
          '',
          ...report.breakdown.envelopes
            .filter((c) => c.bytes)
            .map(
              (c) =>
                '- CLI #' +
                c.tool +
                ' ' +
                (c.phase ?? 'other') +
                ' · ' +
                c.bytes.envelope +
                ' B · 上下文 ' +
                c.bytes.context +
                ' B · 内联 Skill ' +
                c.bytes.inlineSkills +
                ' B',
            ),
          '',
          'Git 归因 ' +
            report.breakdown.gitAttribution +
            '。旧记录无法区分内部进程。详细调用见 insights.json。',
          '',
        ]
      : []),
    ...(report.knowledge
      ? [
          '## 团队知识库',
          '',
          '| 观测点 | 工具调用序号 |',
          '| --- | ---: |',
          ...[
            ['下发团队配置', 'offeredAt'],
            ['读到项目 Skill 中的目录编号', 'readAt'],
            ['知识库返回匹配规则', 'lookedUpAt'],
            ['首次提交审批', 'reviewAt'],
          ].map(([title, k]) => '| ' + title + ' | ' + (report.knowledge[k] ?? '未观测') + ' |'),
          '',
          '查询 ' +
            report.knowledge.queries +
            ' 次，重复命中 ' +
            report.knowledge.repeatedQueries +
            ' 次。' +
            (report.knowledge.checks.implemented
              ? '两个仓库的提交均符合本次返回值。'
              : '未确认两个仓库均采用返回值。'),
          '',
        ]
      : []),
    '## 团队 Skill',
    '',
    ...(report.skills ?? []).map(
      (s) =>
        '- ' +
        s.name +
        ' · ' +
        (s.delivery ?? 'unknown') +
        ' · ' +
        (s.access ?? 'unknown') +
        ' · ' +
        s.behavior +
        ' · ' +
        (s.independentResult ?? 'unknown'),
    ),
    '',
    '## 证据与归因',
    '',
    ...findings.map((f) => '- ' + f.category + ' · ' + f.basis + ' · ' + f.evidence),
    '',
    '## 建议',
    '',
    ...suggestions.map((x) => '- ' + x),
    '',
  ];
  save(path.join(out, 'insights.json'), report);
  fs.writeFileSync(path.join(out, 'insights.md'), lines.join('\n'));
}
