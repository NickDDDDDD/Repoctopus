import type { ProjectedChange } from './projection.js';

import {
  allowed,
  DIAGNOSTIC_ACTIONS,
  GATE_REASONS,
  DIAGNOSTIC_RECENT_LIMIT,
  diagnosticsFromSnapshot,
  DIAGNOSTIC_EVENTS,
  DIAGNOSTIC_PHASES,
  DIAGNOSTIC_REASONS,
  DIAGNOSTIC_TRANSITIONS,
  nonnegative,
  runtimeVersion,
  type DiagnosticFact,
} from './diagnostic-facts.js';

const UNKNOWN = '未知';
export const WORK_KINDS = [
  'change.intake',
  'specification.plan',
  'build.configure',
  'build.plan',
  'build.execute',
  'build.check',
  'evidence.verify',
  'specification.close',
  'delivery.publish',
] as const;
function alias(prefix: string) {
  const ids = new Map<string, string>();
  return (id: unknown) => {
    if (typeof id !== 'string' || !id) return null;
    if (!ids.has(id)) ids.set(id, prefix + '-' + (ids.size + 1));
    return ids.get(id)!;
  };
}
function availability(reason: unknown, gate: unknown) {
  if (gate === 'satisfied') return 'available';
  if (
    [
      'evidence-unavailable',
      'evidence-observation-unavailable',
      'evidence-provider-unavailable',
    ].includes(String(reason))
  )
    return 'unavailable';
  if (
    ['evidence-drift', 'declared-input-changed', 'receipt-input-changed'].includes(String(reason))
  )
    return 'stale';
  if (
    reason === 'implementation-failure' ||
    reason === 'implementation-failed' ||
    reason === 'verify-repair'
  )
    return 'available';
  return UNKNOWN;
}

/** One alias table per report, shared by the snapshot and the trajectory. */
export function diagnosticFormatter() {
  const workRef = alias('Work');
  const attemptRef = alias('Attempt');
  const gateRef = alias('Gate');
  const factLine = (fact: DiagnosticFact) => {
    const from = allowed(fact.from, DIAGNOSTIC_PHASES);
    const phase = allowed(fact.phase, DIAGNOSTIC_PHASES);
    const sequence = nonnegative(fact.sequence);
    const epoch = nonnegative(fact.checkEpoch);
    return [
      sequence !== null ? '`#' + sequence + '`' : null,
      allowed(fact.kind, DIAGNOSTIC_EVENTS) ?? UNKNOWN,
      allowed(fact.transition, DIAGNOSTIC_TRANSITIONS),
      epoch !== null ? 'checkEpoch ' + epoch : null,
      from && phase && from !== phase ? from + ' → ' + phase : phase,
      allowed(fact.action, DIAGNOSTIC_ACTIONS),
      allowed(fact.reason, DIAGNOSTIC_REASONS),
      allowed(fact.gateReason, GATE_REASONS),
      workRef(fact.workId),
      attemptRef(fact.attemptId),
      gateRef(fact.gateId),
      allowed(fact.gate, ['blocked', 'satisfied', 'failed']),
    ]
      .filter(Boolean)
      .join(' · ');
  };
  return { workRef, attemptRef, gateRef, factLine };
}

export function formatRunDiagnostics(change: ProjectedChange): string {
  const { workRef, attemptRef, gateRef, factLine } = diagnosticFormatter();
  const diagnostics = change.diagnostics ?? diagnosticsFromSnapshot(change);
  const work = change.currentWork;
  const workLine =
    work &&
    [
      workRef(work.workId),
      allowed(work.workKind, WORK_KINDS) ?? UNKNOWN,
      allowed(work.state, [
        'pending',
        'running',
        'waiting',
        'blocked',
        'rework',
        'completed',
        'failed',
        'not-reported',
      ]) ?? UNKNOWN,
      Number.isSafeInteger(work.attempt) && work.attempt !== null && work.attempt >= 0
        ? '执行次数 ' + work.attempt
        : null,
      allowed(work.continuation, [
        'execute',
        'reobserve',
        'ask',
        'wait',
        'reconcile',
        'awaiting-correction',
        'done',
      ]),
    ]
      .filter(Boolean)
      .join(' · ');
  const strategy = change.buildStrategy;
  const strategyLine =
    strategy &&
    [
      allowed(strategy.executionMode, ['autonomous', 'subagent-driven-development']),
      allowed(strategy.tddMode, ['tdd', 'direct']),
      allowed(strategy.isolation, ['current', 'branch', 'worktree']),
    ]
      .map((value) => value ?? UNKNOWN)
      .join(' · ');
  const lifecycle = change.lifecycle;
  const status = allowed(lifecycle?.status, [
    'running',
    'waiting',
    'blocked',
    'completed',
    'failed',
    'migration_required',
  ]);
  let wait = '未观测到';
  if (change.workspaceReconciliationRequired) wait = 'reconciliation-required';
  else if (diagnostics.wait) wait = factLine(diagnostics.wait);
  else if (status === 'waiting' || status === 'blocked' || status === 'migration_required') {
    wait = allowed(lifecycle?.reason, DIAGNOSTIC_REASONS) ?? UNKNOWN;
  }
  const verify = diagnostics.latestVerify;
  const evidence = change.evidence.at(-1);
  const gate = allowed(verify ? verify.gate : evidence?.gateStatus, [
    'blocked',
    'failed',
    'satisfied',
    'pending',
    'not-evaluated',
  ]);
  const evidenceLine = [
    availability(allowed(verify?.gateReason, GATE_REASONS) ?? verify?.reason, gate),
    attemptRef(verify ? verify.attemptId : evidence?.attemptId),
    gateRef(verify ? verify.gateId : evidence?.gateId),
    gate,
    !verify &&
      allowed(evidence?.status, [
        'passed',
        'failed',
        'incomplete',
        'blocked',
        'running',
        'completed',
        'superseded',
        'passed_with_warnings',
      ]),
  ]
    .filter(Boolean)
    .join(' · ');
  const missing = change.health.telemetry.reasons
    .map((reason) =>
      allowed(reason.code, [
        'sequence-gap',
        'receiver-error',
        'telemetry-stale',
        'telemetry-catching-up',
      ]),
    )
    .filter(Boolean);
  const version = runtimeVersion(diagnostics.runtimeVersion);
  const lines = [
    '## Run 诊断摘要',
    '- Runtime 版本：' + (version ? version + '（启动时）' : UNKNOWN),
    '- 阶段：' + (allowed(lifecycle?.phase ?? change.phase, DIAGNOSTIC_PHASES) ?? UNKNOWN),
    '- Run 状态：' + (status ?? UNKNOWN),
    '- 当前 Work：' + (workLine ?? '未观测到'),
    '- 已批准策略：' + (strategyLine ?? '未观测到'),
    '- 当前阻塞或等待：' + wait,
    '- Evidence：' + evidenceLine,
    '- 首个已知异常：' +
      (diagnostics.firstAnomaly ? factLine(diagnostics.firstAnomaly) : '未观测到'),
    '- 观测覆盖：' +
      [
        diagnostics.sawStart ? '已观测 Run 起点' : '历史起点未确认',
        ...(diagnostics.recentTrimmed ? ['近期窗口已裁剪'] : []),
        ...new Set(missing),
      ].join(' · '),
    '',
    '### 近期变化',
    '',
  ];
  const recent = diagnostics.recent.slice(-DIAGNOSTIC_RECENT_LIMIT).map(factLine);
  return [...lines, ...(recent.length ? recent : ['未观测到']).map((line) => '- ' + line)].join(
    '\n',
  );
}
