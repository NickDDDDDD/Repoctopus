import { isDeepStrictEqual } from 'node:util';
import { CHANGE_RUN_STATUSES } from '../change-lifecycle/transition.js';
import {
  allowed,
  DIAGNOSTIC_PHASES,
  DIAGNOSTIC_REASONS,
  nonnegative,
  observeRunDiagnostics,
  runtimeVersion,
  type ProjectedRunDiagnostics,
} from './diagnostic-facts.js';
import { createObservationEnvelope } from './observation.js';
import { diagnosticFormatter, WORK_KINDS } from './run-diagnostics.js';
import type { TrajectoryEvent } from './types.js';

export type LocalSource =
  | { text: string }
  | { problem: '缺失' | '超过读取上限' | '读取失败或已变动' };
type Fields = Record<string, unknown>;
const unknown = '未知';
function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {};
}
function choice(value: unknown, values: readonly string[]) {
  return allowed(value, values) ?? unknown;
}
function count(value: unknown) {
  return Array.isArray(value) ? value.length : unknown;
}
function counter(value: unknown) {
  return nonnegative(value) ?? unknown;
}

// Parse only diagnostic facts. A damaged or newer Run must never need recovery to be inspected.
function snapshot(source: LocalSource, label: string, runId: string, gaps: Set<string>): Fields {
  if ('problem' in source) {
    gaps.add(label + source.problem);
    return {};
  }
  let data: Fields;
  try {
    data = fields(JSON.parse(source.text));
  } catch {
    gaps.add(label + '损坏');
    return {};
  }
  if (data.runId !== runId) {
    if (label === 'Run') throw new Error('Run identity mismatch');
    gaps.add(label + '身份不一致');
    return {};
  }
  if (data.schemaVersion !== 1 || nonnegative(data.stateVersion) === null) {
    gaps.add(label + '格式异常');
    return {};
  }
  return data;
}

// Compare the shared fields written by checkpointFor, without rendering their contents.
function matchesCheckpoint(state: Fields, checkpoint: Fields): boolean {
  const expected = {
    stateVersion: state.stateVersion,
    workflowDigest: state.workflowDigest,
    projectSnapshotDigest: state.projectSnapshotDigest,
    compositionDigest: fields(state.composition).compositionDigest,
    runStatus: state.changeLifecycle ? state.status : undefined,
    changeLifecycle: state.changeLifecycle,
    workExecution: state.workExecution,
    acceptedEvidenceBundleIds: state.acceptedEvidenceBundleIds,
    skillUsageSnapshots: state.skillUsageSnapshots ?? [],
    specificationUsageSnapshot: state.specificationUsageSnapshot,
  };
  return Object.entries(expected).every(([key, value]) =>
    isDeepStrictEqual(checkpoint[key], value),
  );
}

function history(source: LocalSource, runId: string, gaps: Set<string>) {
  const facts: ProjectedRunDiagnostics = {
    sawStart: false,
    runtimeVersion: null,
    firstAnomaly: null,
    recent: [],
    latestVerify: null,
    wait: null,
  };
  const seen = new Set<string>();
  let sequence = 0;
  let version: number | null = null;
  let valid = 0;
  let damaged = 0;
  let first: ProjectedRunDiagnostics['firstAnomaly'] = null;
  if ('problem' in source) gaps.add('轨迹' + source.problem);
  else {
    if (!source.text.endsWith('\n')) gaps.add('轨迹末行可能截断');
    for (const line of source.text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line) as TrajectoryEvent;
        if (
          event.runId !== runId ||
          event.schemaVersion !== 1 ||
          typeof event.type !== 'string' ||
          typeof event.eventId !== 'string' ||
          !event.eventId.trim() ||
          seen.has(event.eventId) ||
          typeof event.timestamp !== 'string' ||
          !Number.isFinite(Date.parse(event.timestamp)) ||
          nonnegative(event.sequence) === null ||
          event.sequence <= sequence ||
          nonnegative(event.stateVersion) === null ||
          fields(event.data) !== event.data
        ) {
          damaged++;
          continue;
        }
        const envelope = createObservationEnvelope(event);
        if (event.sequence !== sequence + 1) gaps.add('轨迹序号不连续');
        observeRunDiagnostics(facts, envelope);
        // The dashboard prioritizes Verify failures. Preserve the first failure in file order here.
        first ??= facts.firstAnomaly;
        seen.add(event.eventId);
        sequence = event.sequence;
        version = event.stateVersion;
        valid++;
      } catch {
        damaged++;
      }
    }
  }
  if (damaged) gaps.add('轨迹损坏、重复或身份不符，已跳过 ' + damaged + ' 条');
  if (!facts.sawStart) gaps.add('未确认轨迹起点');
  if (facts.recentTrimmed) gaps.add('近期变化已截断');
  return { facts, first, sequence, version, valid };
}

export interface LocalRunInput {
  runId: string;
  state: LocalSource;
  checkpoint: LocalSource;
  trajectory: LocalSource;
  pending: boolean;
  cli: string;
  node: string;
  platform: string;
  arch: string;
}

// No serialization of input objects or fallback to raw strings, including reasons and errors.
export function formatIssueReport(input: LocalRunInput): string {
  const gaps = new Set<string>();
  const state = snapshot(input.state, 'Run', input.runId, gaps);
  const checkpoint = snapshot(input.checkpoint, '检查点', input.runId, gaps);
  const { facts, first, sequence, version, valid } = history(input.trajectory, input.runId, gaps);
  if (!state.runId && !checkpoint.runId && !valid) throw new Error('No identifiable Run data');
  if (input.pending) gaps.add('存在未完成的状态转换，未尝试恢复');
  if (
    checkpoint.runId &&
    (checkpoint.trajectoryOffset !== sequence ||
      (state.runId && !matchesCheckpoint(state, checkpoint)) ||
      (valid && checkpoint.stateVersion !== version))
  )
    gaps.add('检查点与状态或轨迹不一致');
  if (state.runId && valid && version !== state.stateVersion) gaps.add('状态与轨迹版本不一致');
  const lifecycle = fields(state.changeLifecycle);
  const work = fields(lifecycle.currentWork);
  const execution = fields(state.workExecution);
  const wait = fields(lifecycle.waitCondition);
  const blocker = fields(lifecycle.blocker);
  const build = fields(lifecycle.buildProtocol);
  const strategy = fields(build.strategy);
  const repair = fields(build.verifyRepair);
  const invalidation = fields(lifecycle.verificationInvalidation);
  const { workRef, attemptRef, gateRef, factLine } = diagnosticFormatter();
  const status = choice(state.status, CHANGE_RUN_STATUSES);
  const phase = choice(lifecycle.phase, DIAGNOSTIC_PHASES);
  if (status === unknown || phase === unknown) gaps.add('阶段或状态缺失或无法识别');
  const current = workRef(work.workId);
  const last = workRef(execution.workId);
  const reason = (value: unknown) => choice(value, DIAGNOSTIC_REASONS);
  const mode = choice(strategy.executionMode, ['autonomous', 'subagent-driven-development']);
  const os = choice(input.platform, [
    'win32',
    'linux',
    'darwin',
    'freebsd',
    'openbsd',
    'aix',
    'sunos',
    'android',
  ]);
  const arch = choice(input.arch, ['x64', 'arm64', 'ia32', 'arm', 'ppc64', 's390x', 'riscv64']);
  const executionStatus = choice(execution.status, [
    'claimed',
    'context-delivered',
    'invoking',
    'submitted',
    'unknown',
    'not-executed',
    'outcome',
    'validated',
  ]);
  const waiting = choice(wait.kind, ['human-decision', 'retry', 'external-fact']);
  const blocked =
    state.reconciliationRequired === true
      ? 'reconciliation-required'
      : lifecycle.blocker
        ? reason(blocker.code)
        : '未观测到';
  const policy = [
    mode,
    choice(strategy.tddMode, ['tdd', 'direct']),
    choice(strategy.isolationIntent, ['current', 'branch', 'worktree']),
  ].join(' · ');
  const buildStatus = choice(build.status, ['active', 'ready-for-verify', 'suspended-for-design']);
  const completed = count(build.packageCompletions);
  const planned = count(fields(build.plan).packages);
  const scope = fields(repair.scope);
  const invalidated = [
    choice(invalidation.kind, ['evidence-gate-blocked', 'implementation-drift']),
    reason(invalidation.reason),
    attemptRef(invalidation.attemptId),
    gateRef(invalidation.bundleId),
  ]
    .filter(Boolean)
    .join(' · ');
  const recent = facts.recent.map((fact) => '- ' + factLine(fact)).join('\n');
  const cli = runtimeVersion(input.cli) ?? unknown;
  const node = runtimeVersion(input.node) ?? unknown;

  return `## 问题描述

- 复现步骤：
- 预期表现：
- 实际表现：

## Repoctopus Run 诊断

- 当前环境：CLI ${cli} · Node ${node} · ${os} / ${arch}
- 启动时 Runtime：${facts.runtimeVersion ?? unknown}
- 阶段与状态：${phase} · ${status} · checkEpoch ${counter(lifecycle.checkEpoch)}
- 当前 Work：${current ? current + ' · ' + choice(work.kind, WORK_KINDS) : '未观测到'}
- 最近执行：${last ? `${last} · 第 ${counter(execution.attempt)} 次 · ${executionStatus}` : '未观测到'}
- 等待：${lifecycle.waitCondition ? waiting + ' · ' + reason(wait.reason) : '未观测到'}
- 阻塞：${blocked}

### 构建与验证

- 构建策略：${build.strategy ? policy : '未观测到'}
- 构建状态：${lifecycle.buildProtocol ? `${buildStatus} · 工作包完成记录 ${completed} / ${planned} · 失效记录 ${count(build.invalidations)}` : '未观测到'}
- 已接受证据包：${count(state.acceptedEvidenceBundleIds)}
- 最近验证：${facts.latestVerify ? factLine(facts.latestVerify) : '未观测到'}
- 验证失效：${lifecycle.verificationInvalidation ? invalidated : '未观测到'}
- 验证修复：${build.verifyRepair ? `失败节点 ${count(scope.failedNodeIds)} · 受影响工作包 ${count(scope.affectedPackageIds)} · 保留完成记录 ${count(repair.retained)}` : '未观测到'}

### 数据覆盖与异常

- 状态版本：${counter(state.stateVersion)} · 检查点版本 ${counter(checkpoint.stateVersion)} · 检查点序号 ${counter(checkpoint.trajectoryOffset)}
- 有效轨迹：${valid} 条 · 最后序号 ${sequence || unknown}
- 数据缺口：${[...gaps].join('；') || '未发现'}
- 首个已知异常：${first ? factLine(first) : '未观测到'}

### 近期变化

${recent || '- 未观测到'}

> 代号仅在本报告中有效。分享前请复核，补充说明时请勿粘贴凭据、私有路径或原始日志。
`;
}
