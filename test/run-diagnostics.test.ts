import { expect, it } from 'vitest';
import { formatRunDiagnostics } from '../domains/trajectory/run-diagnostics.js';
import { createWorkflowObservationEnvelopes } from '../domains/trajectory/observation.js';
import {
  createEmptyChangeProjection,
  reduceChangeProjection,
} from '../domains/trajectory/projection.js';
import type { TrajectoryEvent } from '../domains/trajectory/types.js';
import {
  decodeObservationOtlpJson,
  encodeObservationOtlpJson,
} from '../app/desktop/host/otlp-envelope-codec.js';
import { ProjectionJournalStore } from '../app/desktop/host/projection-journal-store.js';
import { temporaryDirectory, removeTemporaryDirectory } from './helpers/fixtures.js';

const scope = {
  workspaceId: 'private-workspace',
  changeId: 'private-change',
  workflowVersion: '8.8.8',
};
function event(
  sequence: number,
  type: TrajectoryEvent['type'],
  data: Record<string, unknown>,
): TrajectoryEvent {
  return {
    schemaVersion: 1,
    type,
    sequence,
    eventId: 'event-' + sequence,
    runId: 'private-run',
    stateVersion: sequence,
    timestamp: new Date(1800000000000 + sequence).toISOString(),
    compositionDigest: 'composition',
    data,
  };
}
const start = event(1, 'run.started', { phase: 'verify', runtimeVersion: '1.27.3' });

it('exports only canonical choices and report-local correlations, even from a contaminated restored snapshot', () => {
  const facts = [
    start,
    rollback(2),
    event(3, 'work.created', {
      phase: 'build',
      workId: 'private-next',
      attempt: 2,
      workKind: 'build.plan',
    }),
  ];
  const change = project(wire(facts)).changes[0]!;
  change.buildStrategy = { executionMode: 'autonomous', tddMode: 'tdd', isolation: 'worktree' };
  const report = formatRunDiagnostics(change);
  for (const fact of [
    '1.27.3',
    'build',
    'running',
    'pending',
    'build.plan',
    'autonomous',
    'tdd',
    'worktree',
    'implementation-failed',
    'verify',
    'Attempt-1',
    'Gate-1',
    'Work-1',
    'Work-2',
    'blocked',
  ])
    expect(report).toContain(fact);
  expect(report).toContain('verify.failed');
  expect(report).toContain('#2');
  expect(report).toContain('checkEpoch 7');
  expect(report).not.toContain('private-');
  const injection = 'private-injection\n# Markdown [link](https://private.invalid)';
  Object.assign(change.currentWork!, { workKind: injection, state: injection });
  Object.assign(change.lifecycle!, { reason: injection, status: injection, phase: injection });
  Object.assign(change.diagnostics!, { runtimeVersion: injection });
  for (const fact of change.diagnostics!.recent)
    Object.assign(fact, {
      kind: injection,
      reason: injection,
      phase: injection,
      action: injection,
      gate: injection,
    });
  const safe = formatRunDiagnostics(change);
  expect(safe).not.toMatch(/private-|https:|Markdown/);
  expect(Buffer.byteLength(safe)).toBeLessThan(4096);
});

it('marks missing legacy history and the current sequence gap without inventing a Runtime version', () => {
  const events = wire([event(1, 'run.started', { phase: 'verify' }), rollback(2), rollback(3)]);
  const change = project([events[0]!, events[2]!]).changes[0]!;
  delete change.diagnostics;
  const report = formatRunDiagnostics(change);
  expect(report).toContain('Runtime 版本：未知');
  expect(report).toContain('历史起点未确认');
  expect(report).toContain('sequence-gap');
  expect(report).not.toContain('8.8.8');
});

it('distinguishes a missing Evidence observation from a rejected Gate and clears the wait on a later continuation', () => {
  const missing = event(2, 'continuation.selected', {
    workId: 'private-source',
    continuation: 'reobserve',
    reason: 'evidence-observation-unavailable',
  });
  const report = formatRunDiagnostics(project(wire([start, missing])).changes[0]!);
  expect(report).toContain('evidence-observation-unavailable');
  expect(report).toContain('Evidence：unavailable');
  expect(report).not.toContain('Gate-1');
  expect(report).not.toContain('implementation-failed');
  const clear = event(3, 'continuation.selected', {
    workId: 'private-source',
    continuation: 'execute',
    reason: 'work-unclaimed',
  });
  expect(formatRunDiagnostics(project(wire([start, missing, clear])).changes[0]!)).toContain(
    '当前阻塞或等待：未观测到',
  );
});

it('keeps the newest evidence and earliest known anomaly when independent Evidence batches arrive out of order', () => {
  const initial = wire([start])[0]!;
  const gate = (n: number, gateStatus: string) => ({
    ...initial,
    envelopeId: `sha256:${String(n).padStart(64, '0')}` as const,
    identity: { ...initial.identity, sequence: 2, eventId: 'gate-' + n },
    eventType: 'evidence.gate.evaluated',
    observedAt: new Date(1800000000000 + n).toISOString(),
    correlation: {
      ...initial.correlation,
      evidenceAttemptId: 'private-' + n,
      gateId: 'private-gate-' + n,
    },
    attributes: { gateStatus },
  });
  const change = project([initial, gate(6, 'satisfied'), gate(4, 'blocked'), gate(2, 'blocked')])
    .changes[0]!;
  const report = formatRunDiagnostics(change);
  expect(report.split('\n').find((line) => line.startsWith('- Evidence'))).toContain('satisfied');
  expect(change.diagnostics?.firstAnomaly?.attemptId).toBe('private-2');
});

it('never attaches a previous successful Gate to unavailable inputs on a later Verify', () => {
  const accepted = event(2, 'change.lifecycle.transitioned', {
    observationKind: 'verify-gate-satisfied',
    observation: {
      kind: 'verify-gate-satisfied',
      workId: 'private-source',
      attemptId: 'private-a',
      bundleId: 'private-g',
    },
    changeLifecycleTransition: {
      transitionId: 'verify.satisfied',
      from: { phase: 'verify' },
      to: { phase: 'archive', status: 'running' },
    },
  });
  const missing = event(3, 'continuation.selected', {
    phase: 'verify',
    continuation: 'reobserve',
    reason: 'evidence-observation-unavailable',
  });
  const change = project(wire([start, accepted, missing])).changes[0]!;
  change.evidence.push({
    attemptId: 'private-a',
    gateId: 'private-g',
    gateStatus: 'satisfied',
    status: 'completed',
    artifacts: [],
    latestObservedAt: accepted.timestamp,
  });
  const line = formatRunDiagnostics(change)
    .split('\n')
    .find((text) => text.startsWith('- Evidence'));
  expect(line).toBe('- Evidence：unavailable');
});

it('keeps an available historical fallback from before a snapshot upgrade as later facts arrive', () => {
  const [initial, fallback, late] = wire([
    start,
    rollback(2),
    event(3, 'work.created', { phase: 'build', workId: 'private-next' }),
  ]);
  const restored = project([initial!, fallback!]);
  delete restored.changes[0]!.diagnostics;
  const upgraded = reduceChangeProjection(restored, late!).snapshot;
  const report = formatRunDiagnostics(upgraded.changes[0]!);
  expect(report).toContain('历史起点未确认');
  expect(report).toContain('fallback');
  expect(report).toMatch(/首个已知异常：.*fallback/);
});

it('preserves the initial Verify rejection alongside an earlier unrelated Work submission rejection', () => {
  const unrelated = event(2, 'work.outcome-rejected', {
    phase: 'build',
    reasonCode: 'output-invalid',
  });
  const report = formatRunDiagnostics(
    project(
      wire([
        start,
        unrelated,
        rollback(3),
        ...Array.from({ length: 12 }, (_, i) => rollback(i + 4)),
      ]),
    ).changes[0]!,
  );
  const first = report.split('\n').find((text) => text.startsWith('- 首个已知异常'));
  expect(first).toContain('#3');
  expect(first).toContain('implementation-failed');
});

it('retains a confirmed Gate and its cause while reporting the independent reobserve reason', () => {
  const deferred = event(2, 'continuation.selected', {
    workId: 'private-source',
    reason: 'evidence-observation-unavailable',
    continuation: 'reobserve',
    observedVerifyGate: {
      attemptId: 'private-a',
      bundleId: 'private-b',
      status: 'blocked',
      failureKind: 'implementation',
    },
  });
  const report = formatRunDiagnostics(project(wire([start, deferred])).changes[0]!);
  expect(report).toMatch(/首个已知异常：.*implementation-failure.*Attempt-1.*Gate-1.*blocked/u);
  expect(report).toMatch(/当前阻塞或等待：.*evidence-observation-unavailable/u);
  expect(report).toContain('Evidence：available');
  expect(JSON.stringify(wire([start, deferred], false))).not.toContain('private-b');
});

it('keeps satisfied Evidence available while protected acceptance waits for another observation', () => {
  const deferred = event(2, 'continuation.selected', {
    workId: 'private-source',
    reason: 'evidence-observation-unavailable',
    continuation: 'reobserve',
    observedVerifyGate: {
      attemptId: 'private-a',
      bundleId: 'private-b',
      status: 'satisfied',
      failureKind: 'none',
    },
  });
  const report = formatRunDiagnostics(project(wire([start, deferred])).changes[0]!);
  expect(report).toMatch(/当前阻塞或等待：.*evidence-observation-unavailable/u);
  expect(report).toContain('Evidence：available · Attempt-1 · Gate-1 · satisfied');
});

it('preserves the reported decision when a legacy Verify Gate lacks report correlation', () => {
  for (const [kind, decision] of [
    ['verify-gate-satisfied', 'satisfied'],
    ['verify-gate-rejected', 'blocked'],
  ]) {
    const transition = event(2, 'change.lifecycle.transitioned', {
      observationKind: kind,
      phase: 'verify',
      toStatus: 'running',
    });
    const report = formatRunDiagnostics(project(wire([start, transition], false)).changes[0]!);
    expect(report.split('\n').find((line) => line.startsWith('- Evidence'))).toContain(decision);
    expect(report).not.toContain('Gate-1');
  }
});

it('retains the reconciliation blocker after recovery clears the current wait', () => {
  const drift = event(2, 'recovery.reconciled', { workspaceReconciliationRequired: true });
  const recovered = event(3, 'run.resumed', {
    workspaceReconciliationRequired: false,
    authorizedBranchRebind: { result: 'dispatched' },
  });
  const report = formatRunDiagnostics(project(wire([start, drift, recovered])).changes[0]!);
  expect(report).toMatch(/首个已知异常：.*reconciliation-required/u);
  expect(report).toContain('当前阻塞或等待：未观测到');
  const old = wire([start, drift]);
  const local = old[1]!;
  const healthOnly = {
    ...local,
    attributes: { healthStatus: 'blocked', healthReason: 'reconciliation-required' },
  };
  expect(formatRunDiagnostics(project([old[0]!, healthOnly]).changes[0]!)).toMatch(
    /当前阻塞或等待：.*reconciliation-required/u,
  );
});

it('reports a trimmed recent window independently of observing the Run start', () => {
  const report = formatRunDiagnostics(
    project(wire([start, ...Array.from({ length: 12 }, (_, i) => rollback(i + 2))])).changes[0]!,
  );
  expect(report).toMatch(/观测覆盖：.*已观测 Run 起点.*近期窗口已裁剪/u);
  expect(report).toContain('Runtime 版本：1.27.3（启动时）');
});

it('shows a pending verification input as a current blocker and retains it in history after Build validation', () => {
  const open = event(1, 'run.started', { phase: 'build' });
  const pending = event(2, 'change.lifecycle.transitioned', {
    changeLifecycleTransition: {
      transitionId: 'build.verification-blocked',
      from: { phase: 'build', status: 'running' },
      to: { phase: 'build', status: 'blocked' },
    },
  });
  const ready = event(3, 'change.lifecycle.transitioned', {
    changeLifecycleTransition: {
      transitionId: 'build.validated',
      from: { phase: 'build', status: 'blocked' },
      to: { phase: 'verify', status: 'running' },
    },
  });
  expect(formatRunDiagnostics(project(wire([open, pending])).changes[0]!)).toMatch(
    /当前阻塞或等待：.*verification-input-pending/u,
  );
  const readyReport = formatRunDiagnostics(project(wire([open, pending, ready])).changes[0]!);
  expect(readyReport).toContain('首个已知异常：未观测到');
  expect(readyReport).toContain('build.verification-blocked');
  expect(
    formatRunDiagnostics(project(wire([open, pending, ready, rollback(4)])).changes[0]!),
  ).toMatch(/首个已知异常：.*#4.*implementation-failed/u);
});

it('does not turn an expected human approval into the first Run anomaly', () => {
  const normal = event(2, 'continuation.selected', {
    continuation: 'ask',
    reason: 'human-decision',
  });
  const report = formatRunDiagnostics(project(wire([start, normal])).changes[0]!);
  expect(report).toContain('首个已知异常：未观测到');
});

it('projects Verify infrastructure recovery independently of a Gate and preserves an observed Gate when explicitly available', () => {
  const retryData = {
    observationKind: 'runtime-recovery-decision',
    changeLifecycleTransition: {
      transitionId: 'verify.retry',
      from: { phase: 'verify', status: 'running' },
      to: { phase: 'verify', status: 'running' },
      recovery: { action: 'retry-infrastructure', reasonCode: 'evidence-provider-unavailable' },
    },
  };
  const report = (extra: Record<string, unknown>) =>
    formatRunDiagnostics(
      project(wire([start, event(2, 'change.lifecycle.transitioned', { ...retryData, ...extra })]))
        .changes[0]!,
    );
  expect(report({})).toContain('Evidence：unavailable');
  expect(report({})).not.toContain('Gate-1');
  expect(
    report({ observedVerifyGate: { attemptId: 'private-e', bundleId: 'private-b' } }),
  ).toContain('Gate-1');
});

it('preserves a scoped but unclassified rejected Gate as an unknown cause', () => {
  const details = wire([start])[0]!;
  const scoped = {
    ...details,
    eventType: 'evidence.gate.evaluated',
    envelopeId: `sha256:${'1'.repeat(64)}` as const,
    correlation: { ...details.correlation, evidenceAttemptId: 'private-A', gateId: 'private-G' },
    attributes: { gateStatus: 'blocked', outcome: 'failed' },
  };
  const report = formatRunDiagnostics(project([details, scoped]).changes[0]!);
  expect(report).toContain('Attempt-1');
  expect(report).toContain('Gate-1');
  expect(report).toContain('blocked');
  expect(report).not.toContain('implementation-failed');
});
function rollback(sequence: number, reasonCode = 'implementation-failed') {
  return event(sequence, 'change.lifecycle.transitioned', {
    observationKind: 'runtime-recovery-decision',
    changeLifecycleTransition: {
      transitionId: 'verify.failed',
      from: { phase: 'verify', status: 'running', checkEpoch: 7 },
      to: { phase: 'build', status: 'running', checkEpoch: 8 },
      work: { workId: 'private-next', kind: 'build.plan' },
      recovery: { reasonCode, action: 'revise-implementation' },
    },
    verifyRepair: {
      attemptId: 'private-attempt-' + sequence,
      bundleId: 'private-gate-' + sequence,
    },
    executionRetirement: { retiredWorkId: 'private-source' },
  });
}
function wire(events: TrajectoryEvent[], desktop = true) {
  const envelopes = createWorkflowObservationEnvelopes(events, events, scope);
  return decodeObservationOtlpJson(
    encodeObservationOtlpJson(envelopes, 'log', { includeDesktopDiagnostics: desktop }),
  );
}
const project = (events: ReturnType<typeof wire>) =>
  events.reduce(
    (previous, item) => reduceChangeProjection(previous, item).snapshot,
    createEmptyChangeProjection(),
  );

it('isolates producer version and Verify correlations to the Desktop destination', () => {
  const events = [start, rollback(2)];
  const local = JSON.stringify(wire(events));
  expect(local).toContain('1.27.3');
  expect(local).toContain('private-attempt-2');
  const remote = JSON.stringify(wire(events, false));
  expect(remote).not.toContain('1.27.3');
  expect(remote).not.toContain('private-attempt-2');
  expect(remote).not.toContain('private-gate-2');
});

it('retains the first scoped Verify rejection across a bounded recent window and journal compaction', async () => {
  const events = wire([start, ...Array.from({ length: 30 }, (_, i) => rollback(i + 2))]);
  const state = project([...events].reverse());
  const dir = await temporaryDirectory('repoctopus-diagnostics-');
  try {
    const store = await ProjectionJournalStore.open(dir, createEmptyChangeProjection(), {
      maxBytes: 1024,
      maxEntries: 2,
    });
    await store.append(events, state);
    await store.close(state);
    const reopened = await ProjectionJournalStore.open(dir, createEmptyChangeProjection());
    const replay = events.reduce(
      (p, item) => reduceChangeProjection(p, item).snapshot,
      reopened.snapshot,
    );
    await reopened.close(replay);
    const diagnostics = replay.changes[0]?.diagnostics;
    expect(diagnostics?.runtimeVersion).toBe('1.27.3');
    expect(diagnostics?.firstAnomaly).toMatchObject({
      reason: 'implementation-failed',
      attemptId: 'private-attempt-2',
      gateId: 'private-gate-2',
    });
    expect(diagnostics?.recent.length).toBeLessThanOrEqual(12);
    expect(diagnostics?.recent.at(-1)?.attemptId).toBe('private-attempt-31');
    expect(diagnostics?.recent.some((fact) => fact.attemptId === 'private-attempt-2')).toBe(false);
  } finally {
    await removeTemporaryDirectory(dir);
  }
});
