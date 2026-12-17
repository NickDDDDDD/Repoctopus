import { RECOVERY_TRANSITIONS } from './recovery-transitions.js';
import type { ObservationEnvelope } from './observation.js';
import type { ProjectedChange } from './projection.js';

export const DIAGNOSTIC_PHASES = ['shape', 'open', 'design', 'build', 'verify', 'archive'] as const;
export const DIAGNOSTIC_ACTIONS = [
  'revise-design',
  'revise-plan',
  'revise-implementation',
  'continue-build',
  'invalidate-evidence',
  'retry-infrastructure',
  'reconcile-external',
] as const;
export const DIAGNOSTIC_REASONS = [
  'implementation-failure',
  'evidence-drift',
  'evidence-unavailable',
  'implementation-failed',
  'requirements-changed',
  'design-changed',
  'tasks-changed',
  'approval-authority-changed',
  'validation-observation-changed',
  'package-not-completable',
  'plan-constraint-changed',
  'authorization-envelope-expanded',
  'command-shape-changed',
  'outcome-rejected',
  'execution-interrupted',
  'external-result-unknown',
  'declared-input-changed',
  'receipt-input-changed',
  'evidence-provider-unavailable',
  'planning-presentation-required',
  'open-observation-unavailable',
  'evidence-observation-unavailable',
  'reconciliation-required',
  'work-failed',
  'outcome-processing-error',
  'workspace-dirty',
  'workspace-unpublished',
  'workspace-branch-mismatch',
  'workspace-unauthorized-change',
  'workspace-non-fast-forward',
  'workspace-observation-failed',
  'workspace-identity-drift',
  'workspace-read-input-stale',
  'output-invalid',
  'implementation',
  'planning',
  'evidence-infrastructure',
  'verify-repair',
  'verification-input-pending',
  'retry-exhausted',
  'planning-invalid',
  'publication-incomplete',
  'migration-required',
  'shape-approval',
  'open-approval',
  'design-approval',
  'workspace-intent',
  'build-plan',
  'human-decision',
  'retry',
  'external-fact',
  'checkpoint-superseded-unresolved',
  'retry-policy-blocked',
  'host-result-unknown',
  'content-missing-or-corrupt',
  'publication-checkpoint-stale',
  'project-drift',
] as const;
export function allowed<T extends string>(value: unknown, values: readonly T[]): T | null {
  return values.includes(value as T) ? (value as T) : null;
}
export function runtimeVersion(value: unknown): string | null {
  return typeof value === 'string' &&
    value.length <= 40 &&
    /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}(?:-(?:alpha|beta|rc)\.\d{1,6})?$/u.test(value)
    ? value
    : null;
}
const VERIFY_REASONS = [
  'evidence-drift',
  'evidence-unavailable',
  'declared-input-changed',
  'receipt-input-changed',
  'evidence-provider-unavailable',
  'evidence-observation-unavailable',
] as const;
export const DIAGNOSTIC_TRANSITIONS = [
  ...Object.values(RECOVERY_TRANSITIONS),
  'shape-proposed',
  'shape-approved',
  'shape-revision',
  'tasks-submitted',
  'tasks-reviewed',
  'tasks-rework',
  'verify.failed',
  'verify.retry',
  'verify.await-repair-decision',
  'verify.satisfied',
  'verify.semantic-plan-drift',
  'build.check-rejected',
  'build.verification-blocked',
  'build.retry-exhausted',
  'build.binding-retry',
  'build.plan-retry',
  'build.plan-rejected',
  'build.semantic-plan-drift',
  'open.invalid',
  'open.repair-required',
  'design.invalid',
  'design.revision-requested',
  'archive.reverify',
  'archive.planning-drift',
  'archive.publication-blocked',
  'archive.specification-conflict',
] as const;
export function nonnegative(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
export const GATE_REASONS = [
  'implementation-failure',
  'evidence-drift',
  'evidence-unavailable',
] as const;
export interface BranchHandoff {
  role: 'business' | 'specification';
  repositoryId: string;
  sourceBranch: string;
  targetBranch: string;
  publishedOid: string;
}

// Desktop-only data. Select fields instead of forwarding policy, URLs or MR bodies.
export function handoffBranches(value: unknown): BranchHandoff[] {
  if (!Array.isArray(value)) return [];
  const result: BranchHandoff[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return [];
    const { role, repositoryId, sourceBranch, targetBranch, publishedOid } =
      item as Partial<BranchHandoff>;
    if (
      (role !== 'business' && role !== 'specification') ||
      !repositoryId ||
      !sourceBranch ||
      !targetBranch ||
      [repositoryId, sourceBranch, targetBranch].some(
        (x) => typeof x !== 'string' || x.length > 1024 || /[\s:]/u.test(x),
      ) ||
      typeof publishedOid !== 'string' ||
      !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(publishedOid)
    )
      return [];
    result.push({ role, repositoryId, sourceBranch, targetBranch, publishedOid });
  }
  return result;
}
export interface DesktopDiagnosticDetails {
  branchHandoff?: BranchHandoff[];
  gateReason?: (typeof GATE_REASONS)[number];
  sourceEpoch?: number;
  runtimeVersion?: string;
  reason?: string;
  action?: string;
  sourceWorkId?: string;
  attemptId?: string;
  gateId?: string;
  gate?: 'blocked' | 'satisfied';
}
export const DIAGNOSTIC_EVENTS = [
  'transition',
  'fallback',
  'recovery',
  'verify-gate',
  'continuation',
  'work-rejected',
  'evidence-gate',
  'wait',
] as const;
export interface DiagnosticFact {
  gateReason?: (typeof GATE_REASONS)[number];
  sequence: number | null;
  observedTime: number | null;
  checkEpoch: number | null;
  transition: string | null;
  kind: (typeof DIAGNOSTIC_EVENTS)[number];
  from: string | null;
  phase: string | null;
  reason: string | null;
  action: string | null;
  workId: string | null;
  attemptId: string | null;
  gateId: string | null;
  gate: string | null;
}
export interface ProjectedRunDiagnostics {
  sawStart: boolean;
  recentTrimmed?: boolean;
  runtimeVersion: string | null;
  firstAnomaly: DiagnosticFact | null;
  recent: DiagnosticFact[];
  latestVerify: DiagnosticFact | null;
  wait: DiagnosticFact | null;
}
function reference(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 ? value : null;
}
export const DIAGNOSTIC_RECENT_LIMIT = 8;

/** Upgrade from a compacted snapshot without claiming its receive history was complete. */
export function diagnosticsFromSnapshot(change: ProjectedChange): ProjectedRunDiagnostics {
  const recoveryFact = (recovery: ProjectedChange['recoveries'][number]): DiagnosticFact => ({
    kind: recovery.kind === 'handoff' ? 'recovery' : recovery.kind,
    from: allowed(recovery.fromPhase, DIAGNOSTIC_PHASES),
    phase: allowed(recovery.toPhase, DIAGNOSTIC_PHASES),
    reason: allowed(recovery.findingKind, DIAGNOSTIC_REASONS),
    observedTime: Number.isFinite(Date.parse(recovery.observedAt))
      ? Date.parse(recovery.observedAt)
      : null,
    sequence: null,
    checkEpoch: null,
    transition: null,
    action: null,
    workId: null,
    attemptId: null,
    gateId: null,
    gate: null,
  });
  const earliest = change.recoveries.find((item) => item.kind === 'fallback');
  return {
    sawStart: false,
    recentTrimmed: change.recoveries.length > DIAGNOSTIC_RECENT_LIMIT,
    runtimeVersion: null,
    firstAnomaly: earliest ? recoveryFact(earliest) : null,
    recent: change.recoveries.slice(-DIAGNOSTIC_RECENT_LIMIT).map(recoveryFact),
    latestVerify: null,
    wait: null,
  };
}
function isVerifyAnomaly(fact: DiagnosticFact): boolean {
  return (
    fact.gate !== null ||
    fact.from === 'verify' ||
    fact.phase === 'verify' ||
    allowed(fact.reason, VERIFY_REASONS) !== null
  );
}
function earlierRelevant(fact: DiagnosticFact, retained: DiagnosticFact | null): boolean {
  if (!retained) return true;
  if (isVerifyAnomaly(fact) !== isVerifyAnomaly(retained)) return isVerifyAnomaly(fact);
  return compareObserved(fact, retained) < 0;
}
function compareObserved(left: DiagnosticFact, right: DiagnosticFact): number {
  // Evidence sequence numbers restart per Attempt. Compare observed times across streams.
  return (
    (left.observedTime ?? 0) - (right.observedTime ?? 0) ||
    (left.sequence ?? 0) - (right.sequence ?? 0)
  );
}

export function projectRunDiagnostics(
  change: ProjectedChange,
  envelope: ObservationEnvelope,
): void {
  const diagnostics = (change.diagnostics ??= diagnosticsFromSnapshot(change));
  observeRunDiagnostics(diagnostics, envelope, change.lifecycle?.phase);
}

export function observeRunDiagnostics(
  diagnostics: ProjectedRunDiagnostics,
  envelope: ObservationEnvelope,
  currentPhase?: string,
): void {
  const { eventType, correlation, attributes, desktopDiagnostics: details } = envelope;
  if (eventType === 'run.started') {
    diagnostics.sawStart = envelope.identity.sequence === 1;
    diagnostics.runtimeVersion = runtimeVersion(details?.runtimeVersion);
    return;
  }
  const from = allowed(attributes.fromPhase, DIAGNOSTIC_PHASES);
  const phase = allowed(correlation.phase, DIAGNOSTIC_PHASES);
  const reconciliationBlocked =
    eventType === 'recovery.reconciled' &&
    (attributes.workspaceReconciliationRequired === true || attributes.healthStatus === 'blocked');
  const reason =
    (reconciliationBlocked ? 'reconciliation-required' : null) ??
    allowed(details?.reason, DIAGNOSTIC_REASONS) ??
    allowed(attributes.reasonCode, DIAGNOSTIC_REASONS) ??
    allowed(attributes.findingKind, DIAGNOSTIC_REASONS) ??
    allowed(attributes.healthReason, DIAGNOSTIC_REASONS);
  const action = allowed(details?.action, DIAGNOSTIC_ACTIONS);
  const legacyVerify = eventType === 'change.lifecycle.transitioned' && attributes.observationKind;
  const legacyGate =
    legacyVerify === 'verify-gate-rejected'
      ? 'blocked'
      : legacyVerify === 'verify-gate-satisfied'
        ? 'satisfied'
        : null;
  const gate = allowed(details?.gate ?? attributes.gateStatus ?? legacyGate, [
    'blocked',
    'satisfied',
    'failed',
  ] as const);
  const transition = eventType === 'change.lifecycle.transitioned';
  const fallback =
    transition &&
    from !== null &&
    phase !== null &&
    DIAGNOSTIC_PHASES.indexOf(from) > DIAGNOSTIC_PHASES.indexOf(phase);
  const waiting =
    transition &&
    ['waiting', 'blocked', 'migration_required'].includes(String(attributes.toStatus));
  let kind: DiagnosticFact['kind'];
  if (transition) {
    diagnostics.wait = null;
    if (fallback) kind = 'fallback';
    else if (gate) kind = 'verify-gate';
    else if (action) kind = 'recovery';
    else if (waiting) kind = 'wait';
    else kind = 'transition';
  } else if (eventType === 'continuation.selected') {
    diagnostics.wait = null;
    if (!reason) return;
    kind = 'continuation';
  } else if (eventType === 'evidence.gate.evaluated') kind = 'evidence-gate';
  else if (
    [
      'work.outcome-rejected',
      'work.outcome-processing-error',
      'work.claim-capability-rejected',
    ].includes(eventType)
  )
    kind = 'work-rejected';
  else if (eventType === 'recovery.reconciled' || eventType === 'run.resumed') kind = 'recovery';
  else if (eventType === 'wait.started') kind = 'wait';
  else {
    if (eventType === 'wait.ended') diagnostics.wait = null;
    return;
  }
  const timestamp = Date.parse(envelope.observedAt);
  const gateReason = allowed(details?.gateReason, GATE_REASONS);
  const fact: DiagnosticFact = {
    kind,
    ...(gateReason ? { gateReason } : {}),
    from,
    phase: phase ?? (kind === 'evidence-gate' ? null : (currentPhase ?? null)),
    reason,
    action,
    sequence: nonnegative(envelope.identity.sequence),
    observedTime: Number.isFinite(timestamp) ? timestamp : null,
    checkEpoch: nonnegative(details?.sourceEpoch ?? attributes.checkEpoch),
    transition: allowed(attributes.transitionId, DIAGNOSTIC_TRANSITIONS),
    workId: reference(details?.sourceWorkId ?? (gate && transition ? null : correlation.workId)),
    attemptId: reference(details?.attemptId ?? correlation.evidenceAttemptId),
    gateId: reference(details?.gateId ?? correlation.gateId),
    gate,
  };
  const evidenceIssue = allowed(reason, VERIFY_REASONS) !== null;
  const unexpectedContinuation = kind === 'continuation' && reason !== 'human-decision';
  const blocked =
    gate === 'blocked' ||
    gate === 'failed' ||
    fallback ||
    kind === 'work-rejected' ||
    reconciliationBlocked ||
    (attributes.toStatus === 'blocked' &&
      attributes.transitionId !== 'build.verification-blocked') ||
    attributes.toStatus === 'failed' ||
    evidenceIssue ||
    unexpectedContinuation;
  if (blocked && earlierRelevant(fact, diagnostics.firstAnomaly)) diagnostics.firstAnomaly = fact;
  if (
    (gate || evidenceIssue) &&
    (!diagnostics.latestVerify || compareObserved(diagnostics.latestVerify, fact) <= 0)
  )
    diagnostics.latestVerify = fact;
  if (reconciliationBlocked || waiting || kind === 'wait' || kind === 'continuation')
    diagnostics.wait = fact;
  if (
    (eventType === 'run.resumed' || eventType === 'recovery.reconciled') &&
    attributes.workspaceReconciliationRequired === false
  )
    diagnostics.wait = null;
  if (diagnostics.recent.length >= DIAGNOSTIC_RECENT_LIMIT) diagnostics.recentTrimmed = true;
  diagnostics.recent = [...diagnostics.recent, fact]
    .sort(compareObserved)
    .slice(-DIAGNOSTIC_RECENT_LIMIT);
}
