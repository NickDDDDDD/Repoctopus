import {
  handoffBranches,
  type BranchHandoff,
  projectRunDiagnostics,
  type ProjectedRunDiagnostics,
} from './diagnostic-facts.js';
import {
  changeKey,
  observationReceptionKey,
  WORK_ACTIVITY_FRESHNESS_MS,
} from './projection-view.js';
import {
  CHANGE_PHASES,
  LEGACY_PHASES,
  TASK_PHASES,
  type ChangePhase,
} from '../change-lifecycle/transition.js';
import {
  archiveAgentHost,
  archiveCodeLines,
  nonnegativeCount,
  type ArchiveChangeMetrics,
} from '../telemetry/archive-change-metrics.js';
import {
  isObservedRunStatus,
  isRecoveryHandoff,
  MANUALLY_ENDED,
  type ObservedRunStatus,
} from './recovery-transitions.js';
import type {
  ObservationBuildAction,
  ObservationEnvelope,
  ObservationScalar,
  ObservationSkillRole,
} from './observation.js';
import {
  DELEGATION_ACTIVITY_EVENT,
  DELEGATION_STAGES,
  isDelegationIdentifier,
  isDelegationResult,
  isDelegationRole,
  isDelegationStage,
  type DelegationRole,
  type DelegationResult,
  type DelegationStage,
} from '../work-execution/delegation-activity.js';

export const PROJECTION_BUILD_ACTIONS = [
  'configure',
  'plan',
  'plan-evidence',
  'execute',
  'check',
] as const satisfies readonly ObservationBuildAction[];

export type ProjectedTimelineState =
  | 'not-reported'
  | 'skipped'
  | 'manually_ended'
  | 'pending'
  | 'running'
  | 'waiting'
  | 'blocked'
  | 'rework'
  | 'completed'
  | 'failed';

export type DashboardDisplayState =
  | 'sparse'
  | 'catching-up'
  | 'live'
  | 'stale'
  | 'gap'
  | 'error'
  | 'stalled'
  | 'waiting'
  | 'rework'
  | 'blocked'
  | 'manually_ended'
  | 'complete'
  | 'failed';

export interface ProjectedLifecycle {
  phase: ChangePhase;
  status: ObservedRunStatus;
  decisionId: string | null;
  reason: string | null;
  rework: boolean;
  observedAt: string;
}

export interface ProjectedBuildStrategy {
  executionMode: 'autonomous' | 'subagent-driven-development';
  tddMode: 'tdd' | 'direct';
  isolation: 'current' | 'branch' | 'worktree';
}

export interface ProjectedAttempt {
  attempt: number;
  state: ProjectedTimelineState;
  enteredAt: string;
  lastObservedAt: string;
  exitedAt: string | null;
}

export interface ProjectedPhase {
  phase: ChangePhase;
  state: ProjectedTimelineState;
  attempts: ProjectedAttempt[];
  latestObservedAt: string | null;
}

export interface ProjectedBuildAction {
  action: ObservationBuildAction;
  state: ProjectedTimelineState;
  attempts: ProjectedAttempt[];
  latestObservedAt: string | null;
}

export interface ProjectedWork {
  workId: string;
  phase?: ChangePhase;
  workKind: string | null;
  packageId: string | null;
  taskId: string | null;
  attempt: number | null;
  hostId: string | null;
  activeInvocationId?: string | null;
  validatorId: string | null;
  continuation: string | null;
  state: ProjectedTimelineState;
  startedAt: string;
  latestObservedAt: string;
  completedAt: string | null;
}

export interface ProjectedDelegation {
  workId: string;
  attempt: number;
  invocationId: string;
  executionId: string;
  role: DelegationRole;
  stage: DelegationStage;
  result?: DelegationResult;
  taskId: string | null;
  repositoryId: string | null;
  observedAt: string;
}

export interface ProjectedSkill {
  name: string;
  role: ObservationSkillRole;
  workId: string;
  bindingId: string | null;
  slotId: string | null;
  order: number | null;
  replacedSkillName: string | null;
  compositionDigest: string | null;
  state: 'not-reported' | 'resolved' | 'delivered' | 'consumed' | 'failed';
  resolvedAt: string | null;
  deliveredAt: string | null;
  consumedAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
}

export interface ProjectedDecision {
  decisionId: string;
  kind: string;
  state: 'waiting' | 'resolved' | 'superseded';
  reuseCount: number;
  startedAt: string;
  endedAt: string | null;
}

export interface ProjectedBindingRevalidation {
  eventId: string;
  state: 'validated' | 'drifted' | 'rejected';
  reasonClass: string | null;
  bindingId: string | null;
  bindingRevision: number | null;
  observedAt: string;
}

export interface ProjectedArtifact {
  artifactId: string;
  artifactType: string | null;
  artifactSize: number | null;
  mediaType: string | null;
  redacted: boolean | null;
  observedAt: string;
}

export interface ProjectedEvidence {
  attemptId: string;
  gateId: string | null;
  gateStatus: string | null;
  status: string | null;
  artifacts: ProjectedArtifact[];
  latestObservedAt: string;
}

export interface ProjectedRecovery {
  eventId: string;
  kind: 'fallback' | 'recovery' | 'handoff';
  fromPhase: ChangePhase | null;
  toPhase: ChangePhase | null;
  packageId: string | null;
  findingKind: string | null;
  observedAt: string;
}

export interface ProjectedDestinationHealth {
  destinationId: string;
  mode: string | null;
  backlog: number | null;
  oldestAgeMs: number | null;
  lastResult: string | null;
  warningCode: string | null;
  droppedEnvelopes: number | null;
  observedAt: string;
}

export interface ProjectedSpecification {
  artifacts: {
    proposal: 'ready' | 'skipped' | 'missing' | 'unknown';
    specs: 'ready' | 'skipped' | 'missing' | 'unknown';
    design: 'ready' | 'skipped' | 'missing' | 'unknown';
    tasks: 'ready' | 'skipped' | 'missing' | 'unknown';
  };
  validation: {
    valid: boolean;
    highestSeverity: 'none' | 'info' | 'warning' | 'error' | 'unknown';
    infoCount: number;
    warningCount: number;
    errorCount: number;
    contractConflict: boolean;
    observedAt: string;
  } | null;
}

export interface ProjectedHealthReason {
  code: string;
  phase?: ChangePhase;
  workId?: string;
  evidenceAttemptId?: string;
  destinationId?: string;
  count?: number;
  durationMs?: number;
  category?: string;
}

export interface ProjectedHealthDimension {
  status: 'not-reported' | 'healthy' | 'attention' | 'critical';
  reasons: ProjectedHealthReason[];
}

export interface ProjectedHealth {
  transition: ProjectedHealthDimension;
  execution: ProjectedHealthDimension;
  quality: ProjectedHealthDimension;
  telemetry: ProjectedHealthDimension;
}

export interface ProjectedChange {
  gitUserName?: string;
  archiveMetrics?: ArchiveChangeMetrics;
  branchHandoff?: BranchHandoff[];
  diagnostics?: ProjectedRunDiagnostics;
  workspaceId: string;
  changeId: string;
  runId: string;
  phase: ChangePhase | null;
  lifecycle?: ProjectedLifecycle;
  workspaceReconciliationRequired?: boolean;
  buildStrategy?: ProjectedBuildStrategy | null;
  buildProgress?: { total: number; completed: number } | null;
  buildAction: ObservationBuildAction | null;
  status: string | null;
  workId: string | null;
  taskId: string | null;
  attempt: number | null;
  hostId: string | null;
  validatorId: string | null;
  continuation: string | null;
  strategyId: string | null;
  strategyRevision: number | null;
  executionBindingId: string | null;
  executionBindingRevision: number | null;
  phases: ProjectedPhase[];
  buildActions: ProjectedBuildAction[];
  works: ProjectedWork[];
  currentWork: ProjectedWork | null;
  delegations?: ProjectedDelegation[];
  skills: ProjectedSkill[];
  decisions: ProjectedDecision[];
  bindingRevalidations: ProjectedBindingRevalidation[];
  evidence: ProjectedEvidence[];
  recoveries: ProjectedRecovery[];
  destinations: ProjectedDestinationHealth[];
  specification: ProjectedSpecification;
  health: ProjectedHealth;
  observedFreshness?: ChangeProjectionSnapshot['freshness']['status'];
  displayState: DashboardDisplayState;
  latestSequence: number;
  latestObservedAt: string;
}

export interface ChangeProjectionSnapshot {
  schemaVersion: 1;
  version: number;
  changes: ProjectedChange[];
  freshness: {
    status: 'empty' | 'catching-up' | 'live' | 'stale' | 'gap' | 'error';
    missing: number[];
  };
  seenEnvelopeIds: string[];
  receiverFreshness?: ChangeProjectionSnapshot['freshness']['status'];
  receivedSequences: Record<string, number[]>;
  pendingEnvelopes?: Record<string, ObservationEnvelope[]>;
}

/** Bounded transport snapshot; deduplication and gap bookkeeping remain Host-internal. */
export function changeProjectionView(snapshot: ChangeProjectionSnapshot): ChangeProjectionSnapshot {
  return {
    schemaVersion: 1,
    version: snapshot.version,
    changes: structuredClone(snapshot.changes).map((change) => {
      if (
        !change.lifecycle &&
        ['complete', 'failed', MANUALLY_ENDED].includes(change.displayState)
      ) {
        change.displayState = 'sparse';
      }
      return change;
    }),
    freshness: structuredClone(snapshot.freshness),
    seenEnvelopeIds: [],
    receivedSequences: {},
  };
}

export interface ChangeProjectionDelta {
  schemaVersion: 1;
  previousVersion: number;
  version: number;
  eventId: string;
  runId: string;
  changeKey: string | null;
  freshness: ChangeProjectionSnapshot['freshness'];
}

export interface ChangeProjectionReduction {
  snapshot: ChangeProjectionSnapshot;
  delta: ChangeProjectionDelta | null;
}

function emptyHealth(): ProjectedHealth {
  const dimension = (): ProjectedHealthDimension => ({ status: 'not-reported', reasons: [] });
  return {
    transition: dimension(),
    execution: dimension(),
    quality: dimension(),
    telemetry: dimension(),
  };
}

function emptyPhases(phases: readonly ChangePhase[] = TASK_PHASES): ProjectedPhase[] {
  return phases.map((phase) => ({
    phase,
    state: 'not-reported',
    attempts: [],
    latestObservedAt: null,
  }));
}

function emptyBuildActions(): ProjectedBuildAction[] {
  return PROJECTION_BUILD_ACTIONS.map((action) => ({
    action,
    state: 'not-reported',
    attempts: [],
    latestObservedAt: null,
  }));
}

export function createEmptyChangeProjection(): ChangeProjectionSnapshot {
  return {
    schemaVersion: 1,
    version: 0,
    changes: [],
    freshness: { status: 'empty', missing: [] },
    seenEnvelopeIds: [],
    receivedSequences: {},
  };
}

const MAX_REPORTED_GAPS = 1_000;

function gaps(sequences: readonly number[]): number[] {
  const missing: number[] = [];
  let expected = 1;
  for (const sequence of sequences) {
    while (expected < sequence && missing.length < MAX_REPORTED_GAPS) missing.push(expected++);
    if (missing.length === MAX_REPORTED_GAPS) break;
    expected = sequence + 1;
  }
  return missing;
}

function projectionKey(envelope: ObservationEnvelope): string | null {
  const { workspaceId, changeId } = envelope.correlation;
  return workspaceId && changeId
    ? changeKey({ workspaceId, changeId, runId: envelope.identity.runId })
    : null;
}

function stringAttribute(
  attributes: Readonly<Record<string, ObservationScalar>>,
  key: string,
): string | null {
  const value = attributes[key];
  return typeof value === 'string' ? value : null;
}

function numberAttribute(
  attributes: Readonly<Record<string, ObservationScalar>>,
  key: string,
): number | null {
  const value = attributes[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function booleanAttribute(
  attributes: Readonly<Record<string, ObservationScalar>>,
  key: string,
): boolean | null {
  const value = attributes[key];
  return typeof value === 'boolean' ? value : null;
}

function changePhase(value: string | null): ChangePhase | null {
  return value !== null && CHANGE_PHASES.includes(value as ChangePhase)
    ? (value as ChangePhase)
    : null;
}

function resultState(value: string | null): ProjectedTimelineState | null {
  if (value === null) return null;
  if (['completed', 'complete', 'succeeded', 'accepted', 'approved', 'satisfied'].includes(value)) {
    return 'completed';
  }
  if (['failed', 'failure', 'rejected', 'error'].includes(value)) return 'failed';
  if (value === MANUALLY_ENDED) return MANUALLY_ENDED;
  if (value === 'blocked') return 'blocked';
  if (value === 'waiting' || value === 'ask' || value === 'wait') return 'waiting';
  if (value === 'pending') return 'pending';
  if (value === 'running' || value === 'active' || value === 'execute') return 'running';
  return null;
}

function updateAttempt(
  attempts: ProjectedAttempt[],
  attempt: number,
  state: ProjectedTimelineState,
  observedAt: string,
): ProjectedAttempt {
  let current = attempts.find((candidate) => candidate.attempt === attempt);
  if (current === undefined) {
    current = {
      attempt,
      state,
      enteredAt: observedAt,
      lastObservedAt: observedAt,
      exitedAt: null,
    };
    attempts.push(current);
    attempts.sort((left, right) => left.attempt - right.attempt);
  } else {
    current.state = state;
    current.lastObservedAt = observedAt;
  }
  if (['completed', 'failed', 'rework', 'skipped', MANUALLY_ENDED].includes(state)) {
    current.exitedAt = observedAt;
  }
  return current;
}

function nextAttempt(attempts: readonly ProjectedAttempt[]): number {
  return (attempts.at(-1)?.attempt ?? 0) + 1;
}

function phaseIndex(phase: ChangePhase): number {
  return CHANGE_PHASES.indexOf(phase);
}

function projectPhases(change: ProjectedChange, envelope: ObservationEnvelope): void {
  const targetPhase = envelope.correlation.phase ?? null;
  if (targetPhase === null) return;
  const target = change.phases.find((candidate) => candidate.phase === targetPhase);
  if (!target) return;
  const fromPhase = changePhase(stringAttribute(envelope.attributes, 'fromPhase'));
  const fallback =
    stringAttribute(envelope.attributes, 'observationKind')?.includes('fallback') === true ||
    (fromPhase !== null && phaseIndex(fromPhase) > phaseIndex(targetPhase));

  if (envelope.eventType === 'change.lifecycle.transitioned' && fromPhase !== null) {
    const from = change.phases.find((candidate) => candidate.phase === fromPhase);
    if (!from) return;
    const handoff = isRecoveryHandoff(envelope.attributes.transitionId, targetPhase);
    if (handoff && fromPhase === 'build' && targetPhase === 'archive') {
      const verify = change.phases.find((item) => item.phase === 'verify');
      if (verify && verify.attempts.length === 0) verify.state = 'skipped';
    }
    const fromAttempt = from.attempts.at(-1)?.attempt ?? 1;
    const leavingState: ProjectedTimelineState =
      fromPhase === targetPhase
        ? (resultState(stringAttribute(envelope.attributes, 'fromStatus')) ?? 'running')
        : handoff
          ? 'skipped'
          : fallback
            ? 'rework'
            : 'completed';
    updateAttempt(from.attempts, fromAttempt, leavingState, envelope.observedAt);
    from.state = leavingState;
    from.latestObservedAt = envelope.observedAt;
  }

  const explicit = resultState(
    stringAttribute(envelope.attributes, 'toStatus') ??
      stringAttribute(envelope.attributes, 'status') ??
      stringAttribute(envelope.attributes, 'result'),
  );
  const state: ProjectedTimelineState = fallback ? 'rework' : (explicit ?? 'running');
  const revisiting =
    fromPhase !== null && fromPhase !== targetPhase && target.attempts.length > 0 && fallback;
  const attempt = revisiting
    ? nextAttempt(target.attempts)
    : (target.attempts.at(-1)?.attempt ?? 1);
  updateAttempt(target.attempts, attempt, state, envelope.observedAt);
  target.state = state;
  target.latestObservedAt = envelope.observedAt;
}

function workState(envelope: ObservationEnvelope): ProjectedTimelineState {
  const explicit = resultState(
    stringAttribute(envelope.attributes, 'result') ??
      stringAttribute(envelope.attributes, 'status') ??
      stringAttribute(envelope.attributes, 'outcome'),
  );
  if (explicit !== null) return explicit;
  if (envelope.eventType === 'work.created') return 'pending';
  if (envelope.eventType === 'wait.started') return 'waiting';
  if (envelope.eventType === 'wait.ended') return 'running';
  if (envelope.eventType === 'work.completed' || envelope.eventType === 'validator.completed') {
    return 'completed';
  }
  return 'running';
}

function projectWork(change: ProjectedChange, envelope: ObservationEnvelope): void {
  if (envelope.eventType.startsWith('skill.')) return;
  const workId = envelope.correlation.workId;
  if (workId === undefined) return;
  const attempt = envelope.correlation.attempt ?? null;
  let work = change.works.find(
    (candidate) =>
      candidate.workId === workId && (attempt === null || candidate.attempt === attempt),
  );
  const state = workState(envelope);
  if (work === undefined) {
    work = {
      workId,
      workKind: envelope.correlation.workKind ?? null,
      packageId: envelope.correlation.packageId ?? null,
      taskId: envelope.correlation.taskId ?? null,
      attempt,
      hostId: envelope.correlation.hostId ?? null,
      validatorId: envelope.correlation.validatorId ?? null,
      continuation: envelope.correlation.continuation ?? null,
      state,
      startedAt: envelope.observedAt,
      latestObservedAt: envelope.observedAt,
      completedAt: state === 'completed' || state === 'failed' ? envelope.observedAt : null,
    };
    change.works.push(work);
  } else {
    work.workKind = envelope.correlation.workKind ?? work.workKind;
    work.packageId = envelope.correlation.packageId ?? work.packageId;
    work.taskId = envelope.correlation.taskId ?? work.taskId;
    work.hostId = envelope.correlation.hostId ?? work.hostId;
    work.validatorId = envelope.correlation.validatorId ?? work.validatorId;
    work.continuation = envelope.correlation.continuation ?? work.continuation;
    work.state = state;
    work.latestObservedAt = envelope.observedAt;
    if (state === 'completed' || state === 'failed') work.completedAt = envelope.observedAt;
  }
  change.works.sort(
    (left, right) =>
      left.startedAt.localeCompare(right.startedAt) || left.workId.localeCompare(right.workId),
  );
  const phase = envelope.correlation.phase;
  if (phase) work.phase = phase;
  if (envelope.eventType === 'work.host-started') {
    work.activeInvocationId = envelope.correlation.invocationId ?? null;
  } else if (
    state === 'completed' ||
    state === 'failed' ||
    [
      'work.host-completed',
      'work.outcome-submitted',
      'work.outcome-rejected',
      'work.outcome-accepted',
      'reconcile.started',
    ].includes(envelope.eventType)
  ) {
    work.activeInvocationId = null;
  }
  if (!change.lifecycle || work.phase === change.lifecycle.phase) change.currentWork = work;
}

function projectDelegation(change: ProjectedChange, envelope: ObservationEnvelope): void {
  const { workId, attempt, invocationId, childExecutionId, taskId, repositoryId } =
    envelope.correlation;
  const { delegationRole: role, delegationStage: stage } = envelope.attributes;
  const status = envelope.attributes.delegationResult;
  const result = stage === 'returned' && isDelegationResult(status) ? status : undefined;
  if (
    !workId ||
    attempt === undefined ||
    !invocationId ||
    !isDelegationIdentifier(childExecutionId) ||
    !isDelegationRole(role) ||
    !isDelegationStage(stage) ||
    (taskId !== undefined && !isDelegationIdentifier(taskId)) ||
    (repositoryId !== undefined && !isDelegationIdentifier(repositoryId))
  ) {
    return;
  }
  const delegations = (change.delegations ??= []);
  const prior = delegations.find(
    (item) => item.invocationId === invocationId && item.executionId === childExecutionId,
  );
  if (prior) {
    if (
      prior.workId === workId &&
      prior.attempt === attempt &&
      prior.role === role &&
      (result ||
        (prior.taskId === (taskId ?? null) && prior.repositoryId === (repositoryId ?? null))) &&
      (result || DELEGATION_STAGES.indexOf(stage) > DELEGATION_STAGES.indexOf(prior.stage))
    ) {
      prior.stage = stage;
      prior.observedAt = envelope.observedAt;
      if (result) prior.result = result;
    } else return;
  } else if (stage === 'started' || result) {
    delegations.push({
      workId,
      attempt,
      invocationId,
      executionId: childExecutionId,
      role,
      stage,
      ...(result ? { result } : {}),
      taskId: taskId ?? null,
      repositoryId: repositoryId ?? null,
      observedAt: envelope.observedAt,
    });
  } else return;
  const work = change.currentWork;
  if (
    work?.workId === workId &&
    work.attempt === attempt &&
    work.activeInvocationId === invocationId
  ) {
    work.latestObservedAt = envelope.observedAt;
    change.latestObservedAt = envelope.observedAt;
  }
}

function projectBuildAction(change: ProjectedChange, envelope: ObservationEnvelope): void {
  if (envelope.eventType.startsWith('skill.')) return;
  const observationKind = stringAttribute(envelope.attributes, 'observationKind');
  const acceptedAction =
    envelope.eventType === 'change.lifecycle.transitioned' &&
    [
      'build-binding-accepted',
      'build-plan-accepted',
      'build-plan-evidence-accepted',
      'build-check-accepted',
    ].includes(observationKind ?? '');
  if (envelope.correlation.phase !== 'build' && !acceptedAction) return;
  const fallback = observationKind?.includes('fallback') === true;
  const actionName =
    envelope.correlation.buildAction ??
    (envelope.correlation.workId !== undefined ? change.buildAction : null);
  if (actionName === null) return;
  const action = change.buildActions.find((candidate) => candidate.action === actionName);
  if (!action) return;
  const attempt = envelope.correlation.attempt ?? action.attempts.at(-1)?.attempt ?? 1;
  const state = fallback
    ? 'rework'
    : acceptedAction
      ? 'completed'
      : envelope.eventType === 'wait.started'
        ? 'waiting'
        : workState(envelope);
  updateAttempt(action.attempts, attempt, state, envelope.observedAt);
  action.state = state;
  action.latestObservedAt = envelope.observedAt;
}

function projectSkill(change: ProjectedChange, envelope: ObservationEnvelope): void {
  const { skillName, skillRole, workId } = envelope.correlation;
  if (skillName === undefined || skillRole === undefined || workId === undefined) return;
  let skill = change.skills.find(
    (candidate) =>
      candidate.name === skillName && candidate.role === skillRole && candidate.workId === workId,
  );
  if (skill === undefined) {
    skill = {
      name: skillName,
      role: skillRole,
      workId,
      bindingId: envelope.correlation.bindingId ?? null,
      slotId: envelope.correlation.slotId ?? null,
      order: envelope.correlation.skillOrder ?? null,
      replacedSkillName: envelope.correlation.replacedSkillName ?? null,
      compositionDigest: envelope.correlation.skillCompositionDigest ?? null,
      state: 'not-reported',
      resolvedAt: null,
      deliveredAt: null,
      consumedAt: null,
      failedAt: null,
      failureReason: null,
    };
    change.skills.push(skill);
  } else {
    skill.bindingId ??= envelope.correlation.bindingId ?? null;
    skill.slotId ??= envelope.correlation.slotId ?? null;
    skill.order ??= envelope.correlation.skillOrder ?? null;
    skill.replacedSkillName ??= envelope.correlation.replacedSkillName ?? null;
    skill.compositionDigest ??= envelope.correlation.skillCompositionDigest ?? null;
  }
  const reported = stringAttribute(envelope.attributes, 'skillState');
  const failed = resultState(stringAttribute(envelope.attributes, 'result')) === 'failed';
  if (failed) {
    skill.state = 'failed';
    skill.failedAt = envelope.observedAt;
    skill.failureReason = stringAttribute(envelope.attributes, 'reasonCode') ?? 'validation-failed';
  } else if (reported === 'resolved') {
    skill.state = reported;
    skill.resolvedAt = envelope.observedAt;
  } else if (reported === 'delivered') {
    skill.state = reported;
    skill.deliveredAt = envelope.observedAt;
  } else if (reported === 'consumed') {
    skill.state = reported;
    skill.consumedAt = envelope.observedAt;
  }
  change.skills.sort(
    (left, right) =>
      left.workId.localeCompare(right.workId) ||
      (left.order ?? Number.MAX_SAFE_INTEGER) - (right.order ?? Number.MAX_SAFE_INTEGER) ||
      left.name.localeCompare(right.name),
  );
}

function projectDecision(change: ProjectedChange, envelope: ObservationEnvelope): void {
  for (const existing of change.decisions) existing.reuseCount ??= 0;
  const decisionId = envelope.correlation.decisionId;
  if (decisionId === undefined) return;
  let decision = change.decisions.find((candidate) => candidate.decisionId === decisionId);
  if (envelope.eventType === 'wait.started') {
    for (const current of change.decisions) {
      if (current.decisionId !== decisionId && current.state === 'waiting') {
        current.state = 'superseded';
        current.endedAt = envelope.observedAt;
      }
    }
  }
  if (decision === undefined) {
    decision = {
      decisionId,
      kind: envelope.correlation.decisionKind ?? 'not-reported',
      state: envelope.eventType === 'wait.ended' ? 'resolved' : 'waiting',
      reuseCount: 0,
      startedAt: envelope.observedAt,
      endedAt: envelope.eventType === 'wait.ended' ? envelope.observedAt : null,
    };
    change.decisions.push(decision);
  } else if (envelope.eventType === 'wait.ended') {
    decision.state = 'resolved';
    decision.endedAt = envelope.observedAt;
  } else if (envelope.eventType === 'wait.started') {
    decision.reuseCount += 1;
    decision.state = 'waiting';
    decision.endedAt = null;
  }
}

function projectBuildIdentity(change: ProjectedChange, envelope: ObservationEnvelope): void {
  const configuration = stringAttribute(envelope.attributes, 'healthConfiguration');
  if (configuration === 'approved') {
    const executionMode = stringAttribute(envelope.attributes, 'executionMode');
    const tddMode = stringAttribute(envelope.attributes, 'tddMode');
    const isolation = stringAttribute(envelope.attributes, 'isolation');
    if (
      (executionMode === 'autonomous' || executionMode === 'subagent-driven-development') &&
      (tddMode === 'tdd' || tddMode === 'direct') &&
      (isolation === 'current' || isolation === 'branch' || isolation === 'worktree')
    ) {
      change.buildStrategy = { executionMode, tddMode, isolation };
    }
  } else if (configuration === 'unapproved' || configuration === 'unknown') {
    change.buildStrategy = null;
  }
  if (envelope.correlation.strategyId !== undefined) {
    change.strategyId = envelope.correlation.strategyId;
    change.strategyRevision = envelope.correlation.strategyRevision ?? change.strategyRevision;
  }
  const buildEvent = stringAttribute(envelope.attributes, 'buildEvent');
  if (
    envelope.correlation.bindingId !== undefined &&
    (buildEvent !== null || envelope.correlation.strategyId !== undefined)
  ) {
    change.executionBindingId = envelope.correlation.bindingId;
    change.executionBindingRevision =
      envelope.correlation.bindingRevision ?? change.executionBindingRevision;
  }
  const state =
    buildEvent === 'build.binding.validated'
      ? 'validated'
      : buildEvent === 'build.binding.drifted'
        ? 'drifted'
        : buildEvent === 'build.binding.rejected'
          ? 'rejected'
          : null;
  if (state === null) return;
  if (
    change.bindingRevalidations.some((candidate) => candidate.eventId === envelope.identity.eventId)
  ) {
    return;
  }
  change.bindingRevalidations.push({
    eventId: envelope.identity.eventId,
    state,
    reasonClass: stringAttribute(envelope.attributes, 'reasonClass'),
    bindingId: envelope.correlation.bindingId ?? change.executionBindingId,
    bindingRevision: envelope.correlation.bindingRevision ?? change.executionBindingRevision,
    observedAt: envelope.observedAt,
  });
}

function projectEvidence(change: ProjectedChange, envelope: ObservationEnvelope): void {
  const attemptId = envelope.correlation.evidenceAttemptId;
  if (attemptId === undefined) return;
  let evidence = change.evidence.find((candidate) => candidate.attemptId === attemptId);
  if (evidence === undefined) {
    evidence = {
      attemptId,
      gateId: envelope.correlation.gateId ?? null,
      gateStatus: stringAttribute(envelope.attributes, 'gateStatus'),
      status:
        stringAttribute(envelope.attributes, 'status') ??
        stringAttribute(envelope.attributes, 'outcome'),
      artifacts: [],
      latestObservedAt: envelope.observedAt,
    };
    change.evidence.push(evidence);
  } else {
    evidence.gateId = envelope.correlation.gateId ?? evidence.gateId;
    evidence.gateStatus = stringAttribute(envelope.attributes, 'gateStatus') ?? evidence.gateStatus;
    evidence.status =
      stringAttribute(envelope.attributes, 'status') ??
      stringAttribute(envelope.attributes, 'outcome') ??
      evidence.status;
    evidence.latestObservedAt = envelope.observedAt;
  }
  const artifactId = envelope.correlation.artifactId;
  if (
    artifactId !== undefined &&
    !evidence.artifacts.some((item) => item.artifactId === artifactId)
  ) {
    evidence.artifacts.push({
      artifactId,
      artifactType: stringAttribute(envelope.attributes, 'artifactType'),
      artifactSize: numberAttribute(envelope.attributes, 'artifactSize'),
      mediaType: stringAttribute(envelope.attributes, 'mediaType'),
      redacted: booleanAttribute(envelope.attributes, 'redacted'),
      observedAt: envelope.observedAt,
    });
  }
}

function projectRecovery(change: ProjectedChange, envelope: ObservationEnvelope): void {
  const observationKind = stringAttribute(envelope.attributes, 'observationKind');
  const fromPhase = changePhase(stringAttribute(envelope.attributes, 'fromPhase'));
  const fallback =
    observationKind?.includes('fallback') === true ||
    (fromPhase !== null &&
      envelope.correlation.phase !== undefined &&
      phaseIndex(fromPhase) > phaseIndex(envelope.correlation.phase));
  const handoff =
    envelope.eventType === 'change.lifecycle.transitioned' &&
    isRecoveryHandoff(envelope.attributes.transitionId, envelope.correlation.phase);
  if (!handoff && !fallback && envelope.correlation.recovery === undefined) return;
  if (change.recoveries.some((candidate) => candidate.eventId === envelope.identity.eventId))
    return;
  change.recoveries.push({
    eventId: envelope.identity.eventId,
    kind: handoff ? 'handoff' : fallback ? 'fallback' : 'recovery',
    fromPhase,
    toPhase: envelope.correlation.phase ?? null,
    packageId: envelope.correlation.packageId ?? null,
    findingKind: stringAttribute(envelope.attributes, 'findingKind'),
    observedAt: envelope.observedAt,
  });
}

function projectDestination(change: ProjectedChange, envelope: ObservationEnvelope): void {
  const destinationId =
    envelope.correlation.destinationId ??
    stringAttribute(envelope.attributes, 'destinationId') ??
    undefined;
  if (destinationId === undefined) return;
  const next: ProjectedDestinationHealth = {
    destinationId,
    mode: stringAttribute(envelope.attributes, 'destinationMode'),
    backlog: numberAttribute(envelope.attributes, 'backlog'),
    oldestAgeMs: numberAttribute(envelope.attributes, 'oldestAgeMs'),
    lastResult: stringAttribute(envelope.attributes, 'destinationResult'),
    warningCode: stringAttribute(envelope.attributes, 'warningCode'),
    droppedEnvelopes: numberAttribute(envelope.attributes, 'droppedEnvelopes'),
    observedAt: envelope.observedAt,
  };
  const index = change.destinations.findIndex(
    (candidate) => candidate.destinationId === destinationId,
  );
  if (index < 0) change.destinations.push(next);
  else change.destinations[index] = next;
  change.destinations.sort((left, right) => left.destinationId.localeCompare(right.destinationId));
}

function projectSpecification(change: ProjectedChange, envelope: ObservationEnvelope): void {
  const artifactStatus = (key: string): ProjectedSpecification['artifacts']['proposal'] => {
    const value = stringAttribute(envelope.attributes, key);
    return value === 'ready' || value === 'skipped' || value === 'missing' ? value : 'unknown';
  };
  if (envelope.eventType === 'specification.artifacts-observed') {
    change.specification.artifacts = {
      proposal: artifactStatus('proposalStatus'),
      specs: artifactStatus('specsStatus'),
      design: artifactStatus('designStatus'),
      tasks: artifactStatus('tasksStatus'),
    };
  }
  if (envelope.eventType === 'specification.validation-observed') {
    const severity = stringAttribute(envelope.attributes, 'highestSeverity');
    change.specification.validation = {
      valid: booleanAttribute(envelope.attributes, 'valid') === true,
      highestSeverity:
        severity === 'none' || severity === 'info' || severity === 'warning' || severity === 'error'
          ? severity
          : 'unknown',
      infoCount: numberAttribute(envelope.attributes, 'infoCount') ?? 0,
      warningCount: numberAttribute(envelope.attributes, 'warningCount') ?? 0,
      errorCount: numberAttribute(envelope.attributes, 'errorCount') ?? 0,
      contractConflict: booleanAttribute(envelope.attributes, 'contractConflict') === true,
      observedAt: envelope.observedAt,
    };
  }
}

function healthStatus(
  reasons: readonly ProjectedHealthReason[],
  criticalCodes: readonly string[],
): ProjectedHealthDimension {
  if (reasons.length === 0) return { status: 'healthy', reasons: [] };
  return {
    status: reasons.some((reason) => criticalCodes.includes(reason.code))
      ? 'critical'
      : 'attention',
    reasons: [...reasons],
  };
}

function elapsed(from: string, to: string): number {
  const duration = Date.parse(to) - Date.parse(from);
  return Number.isFinite(duration) ? Math.max(0, duration) : 0;
}

function projectHealth(
  change: ProjectedChange,
  freshness: ChangeProjectionSnapshot['freshness'],
  observedAt: string,
): void {
  const currentPhase = change.phases.find((phase) => phase.phase === change.phase);
  const transitionReasons: ProjectedHealthReason[] = [];
  if (currentPhase?.state === 'failed') {
    transitionReasons.push({ code: 'phase-failed', phase: currentPhase.phase });
  } else if (currentPhase?.state === 'blocked') {
    transitionReasons.push({ code: 'phase-blocked', phase: currentPhase.phase });
  }
  if (
    change.lifecycle
      ? change.lifecycle.decisionId !== null
      : change.decisions.some((decision) => decision.state === 'waiting')
  ) {
    transitionReasons.push({ code: 'human-decision' });
  }
  const fallbackCount = change.recoveries.filter((recovery) => recovery.kind === 'fallback').length;
  if (fallbackCount > 0) {
    transitionReasons.push({ code: 'fallback', count: fallbackCount });
  }
  change.health.transition =
    change.phase === null
      ? { status: 'not-reported', reasons: [] }
      : healthStatus(transitionReasons, ['phase-failed']);

  const executionReasons: ProjectedHealthReason[] = [];
  const currentWork = change.currentWork;
  if (currentWork?.state === 'failed') {
    executionReasons.push({ code: 'work-failed', workId: currentWork.workId });
  } else if (
    currentWork !== null &&
    ['pending', 'running'].includes(currentWork.state) &&
    elapsed(currentWork.latestObservedAt, observedAt) >= WORK_ACTIVITY_FRESHNESS_MS
  ) {
    executionReasons.push({
      code: 'work-stalled',
      workId: currentWork.workId,
      durationMs: elapsed(currentWork.latestObservedAt, observedAt),
    });
  } else if (currentWork?.state === 'waiting') {
    executionReasons.push({ code: 'work-waiting', workId: currentWork.workId });
  }
  change.health.execution =
    currentWork === null
      ? { status: 'not-reported', reasons: [] }
      : healthStatus(executionReasons, ['work-failed']);

  const qualityReasons: ProjectedHealthReason[] = [];
  for (const evidence of change.evidence) {
    if (evidence.gateStatus === 'failed' || evidence.status === 'failed') {
      qualityReasons.push({ code: 'gate-failed', evidenceAttemptId: evidence.attemptId });
    }
  }
  if (fallbackCount > 0) {
    qualityReasons.push({ code: 'verification-rework', count: fallbackCount });
  }
  const specification = change.specification;
  if (Object.values(specification.artifacts).includes('missing')) {
    qualityReasons.push({ code: 'specification-artifact-missing' });
  }
  if (
    specification.validation?.valid === false ||
    specification.validation?.highestSeverity === 'error'
  ) {
    qualityReasons.push({ code: 'specification-validation-failed' });
  }
  if (specification.validation?.contractConflict === true) {
    qualityReasons.push({ code: 'specification-contract-conflict' });
  }
  change.health.quality =
    change.evidence.length === 0 && change.recoveries.length === 0
      ? { status: 'not-reported', reasons: [] }
      : healthStatus(qualityReasons, ['gate-failed']);

  const telemetryReasons: ProjectedHealthReason[] = [];
  if (freshness.status === 'gap') {
    telemetryReasons.push({ code: 'sequence-gap', count: freshness.missing.length });
  } else if (freshness.status === 'error') {
    telemetryReasons.push({ code: 'receiver-error' });
  } else if (freshness.status === 'stale') {
    telemetryReasons.push({ code: 'telemetry-stale' });
  } else if (freshness.status === 'catching-up') {
    telemetryReasons.push({ code: 'telemetry-catching-up' });
  }
  for (const destination of change.destinations) {
    if ((destination.backlog ?? 0) > 0) {
      telemetryReasons.push({
        code: 'destination-backlog',
        destinationId: destination.destinationId,
        count: destination.backlog ?? 0,
        ...(destination.oldestAgeMs === null ? {} : { durationMs: destination.oldestAgeMs }),
      });
    }
    if (destination.lastResult === 'failed') {
      telemetryReasons.push({
        code: 'destination-failed',
        destinationId: destination.destinationId,
        ...(destination.warningCode === null ? {} : { category: destination.warningCode }),
      });
    }
  }
  change.health.telemetry = healthStatus(telemetryReasons, ['sequence-gap', 'receiver-error']);
}

function displayState(
  change: ProjectedChange,
  freshness: ChangeProjectionSnapshot['freshness'],
): DashboardDisplayState {
  const lifecycle = change.lifecycle;
  if (lifecycle?.status === MANUALLY_ENDED) return MANUALLY_ENDED;
  if (lifecycle?.status === 'failed') return 'failed';
  if (lifecycle?.status === 'completed') return 'complete';
  if (freshness.status === 'error') return 'error';
  if (freshness.status === 'gap') return 'gap';
  if (freshness.status === 'stale') return 'stale';
  if (freshness.status === 'catching-up') return 'catching-up';
  if (change.workspaceReconciliationRequired) return 'blocked';
  if (lifecycle?.status === 'waiting') return 'waiting';
  if (lifecycle?.status === 'blocked' || lifecycle?.status === 'migration_required')
    return 'blocked';
  if (lifecycle?.rework) return 'rework';
  if (change.health.execution.reasons.some((reason) => reason.code === 'work-stalled')) {
    return 'stalled';
  }
  if (lifecycle) return 'live';
  if (change.decisions.some((decision) => decision.state === 'waiting')) return 'waiting';
  if (
    change.workId === null &&
    change.decisions.length === 0 &&
    change.evidence.length === 0 &&
    change.recoveries.length === 0
  ) {
    return 'sparse';
  }
  return 'live';
}

/** Run state changes only with an accepted lifecycle fact. Work results belong to Work. */
function projectLifecycle(change: ProjectedChange, envelope: ObservationEnvelope): void {
  const phase = envelope.correlation.phase;
  if (
    ['change.lifecycle.transitioned', 'recovery.reconciled', 'run.resumed'].includes(
      envelope.eventType,
    )
  ) {
    const required = booleanAttribute(envelope.attributes, 'workspaceReconciliationRequired');
    if (required !== null) change.workspaceReconciliationRequired = required;
  }
  if (!phase || !['change.lifecycle.transitioned', 'run.started'].includes(envelope.eventType))
    return;
  const isTransition = envelope.eventType === 'change.lifecycle.transitioned';
  const status =
    (isTransition ? stringAttribute(envelope.attributes, 'toStatus') : null) ??
    stringAttribute(envelope.attributes, 'healthStatus') ??
    (envelope.eventType === 'run.started' ? 'running' : null);
  if (!isObservedRunStatus(status)) return;
  const from = changePhase(stringAttribute(envelope.attributes, 'fromPhase'));
  const previousPhase = change.lifecycle?.phase ?? change.phase;
  if (phase === 'archive' && status === 'completed') {
    const { attributes } = envelope;
    if (isTransition && attributes.transitionId === 'archive.completed') {
      change.archiveMetrics = {
        agentHost: archiveAgentHost(attributes.archiveAgentHost) ?? 'unknown',
        codeLines:
          attributes.archiveCodeLinesStatus === 'reported'
            ? archiveCodeLines(
                attributes.archiveCodeLinesAdded,
                attributes.archiveCodeLinesDeleted,
                attributes.archiveCodeLinesChanged,
              )
            : null,
        totalTokens:
          attributes.archiveTokenUsageStatus === 'reported' &&
          nonnegativeCount(attributes.archiveTokensTotal)
            ? attributes.archiveTokensTotal
            : null,
      };
    }
    const branches = handoffBranches(envelope.desktopDiagnostics?.branchHandoff);
    if (branches.length) change.branchHandoff = branches;
  }
  const waiting = status === 'waiting';
  change.lifecycle = {
    phase,
    status,
    decisionId: waiting ? (envelope.correlation.decisionId ?? null) : null,
    reason:
      stringAttribute(envelope.attributes, 'healthReason') ??
      (waiting ? (envelope.correlation.decisionKind ?? null) : null),
    rework:
      status === 'running' && isTransition && from !== null && phaseIndex(from) > phaseIndex(phase),
    observedAt: envelope.observedAt,
  };
  if (status === MANUALLY_ENDED) change.workspaceReconciliationRequired = false;
  if (previousPhase !== phase || status === MANUALLY_ENDED) {
    change.currentWork = null;
    change.buildAction = null;
  }
  if (isTransition) {
    const total = numberAttribute(envelope.attributes, 'buildPackageTotal');
    const completed = numberAttribute(envelope.attributes, 'buildPackageCompleted');
    change.buildProgress =
      phase === 'build' &&
      total !== null &&
      Number.isSafeInteger(total) &&
      total > 0 &&
      completed !== null &&
      Number.isSafeInteger(completed) &&
      completed >= 0 &&
      completed <= total
        ? { total, completed }
        : null;
  }
}

function createProjectedChange(envelope: ObservationEnvelope): ProjectedChange | undefined {
  const { workspaceId, changeId } = envelope.correlation;
  if (!workspaceId || !changeId) return undefined;
  return {
    workspaceId,
    changeId,
    runId: envelope.identity.runId,
    phase: null,
    buildAction: null,
    status: null,
    workId: null,
    taskId: null,
    attempt: null,
    hostId: null,
    validatorId: null,
    continuation: null,
    strategyId: null,
    strategyRevision: null,
    executionBindingId: null,
    executionBindingRevision: null,
    phases: emptyPhases(),
    buildActions: [],
    works: [],
    currentWork: null,
    skills: [],
    decisions: [],
    bindingRevalidations: [],
    evidence: [],
    recoveries: [],
    destinations: [],
    specification: {
      artifacts: {
        proposal: 'unknown',
        specs: 'unknown',
        design: 'unknown',
        tasks: 'unknown',
      },
      validation: null,
    },
    health: emptyHealth(),
    displayState: 'sparse',
    latestSequence: 0,
    latestObservedAt: envelope.observedAt,
  };
}

function projectChange(
  current: ProjectedChange | undefined,
  envelope: ObservationEnvelope,
): ProjectedChange | undefined {
  const change = current ?? createProjectedChange(envelope);
  if (change === undefined || envelope.identity.sequence < change.latestSequence) return change;
  if (change.lifecycle?.status === MANUALLY_ENDED) return change;
  change.observedFreshness = explicitFreshness(envelope) ?? 'live';
  if (
    envelope.eventType === DELEGATION_ACTIVITY_EVENT ||
    envelope.eventType === 'delegation.completed'
  ) {
    change.latestSequence = envelope.identity.sequence;
    if (envelope.eventType === DELEGATION_ACTIVITY_EVENT) projectDelegation(change, envelope);
    return change;
  }
  change.strategyId ??= null;
  change.strategyRevision ??= null;
  change.executionBindingId ??= null;
  change.executionBindingRevision ??= null;
  change.bindingRevalidations ??= [];
  const value = <T>(next: T | undefined, previous: T | null): T | null =>
    next === undefined ? previous : next;
  // A partial stream may begin at Build or later. Only explicit phase facts identify legacy Runs.
  const phases = [envelope.correlation.phase, envelope.attributes.fromPhase];
  const legacy = phases.some((phase) => phase === 'open' || phase === 'design');
  if (legacy || phases.includes('shape')) {
    const layout = legacy ? LEGACY_PHASES : TASK_PHASES;
    if (change.phases[0]?.phase !== layout[0]) {
      const reported = change.phases;
      change.phases = emptyPhases(layout).map(
        (item) => reported.find((previous) => previous.phase === item.phase) ?? item,
      );
      change.buildActions = legacy ? emptyBuildActions() : [];
      change.buildAction = null;
    }
  }
  projectRunDiagnostics(change, envelope);
  projectLifecycle(change, envelope);
  change.phase = change.lifecycle?.phase ?? value(envelope.correlation.phase, change.phase);
  if (
    change.buildActions.length &&
    envelope.correlation.phase === 'build' &&
    change.phase === 'build'
  ) {
    change.buildAction = value(envelope.correlation.buildAction, change.buildAction);
  }
  change.status =
    change.lifecycle?.status ??
    stringAttribute(envelope.attributes, 'toStatus') ??
    stringAttribute(envelope.attributes, 'result') ??
    stringAttribute(envelope.attributes, 'status') ??
    stringAttribute(envelope.attributes, 'outcome') ??
    change.status;
  change.workId = value(envelope.correlation.workId, change.workId);
  change.taskId = value(envelope.correlation.taskId, change.taskId);
  change.attempt = value(envelope.correlation.attempt, change.attempt);
  change.hostId = value(envelope.correlation.hostId, change.hostId);
  const gitUserName = stringAttribute(envelope.attributes, 'gitUserName');
  if (gitUserName) change.gitUserName = gitUserName;
  change.validatorId = value(envelope.correlation.validatorId, change.validatorId);
  change.continuation = value(envelope.correlation.continuation, change.continuation);
  change.latestSequence = envelope.identity.sequence;
  change.latestObservedAt = envelope.observedAt;
  if (
    ['run.started', 'change.lifecycle.transitioned'].includes(envelope.eventType) ||
    !change.lifecycle
  ) {
    projectPhases(change, envelope);
  }
  projectWork(change, envelope);
  projectBuildAction(change, envelope);
  projectSkill(change, envelope);
  projectDecision(change, envelope);
  projectBuildIdentity(change, envelope);
  projectEvidence(change, envelope);
  projectRecovery(change, envelope);
  projectDestination(change, envelope);
  projectSpecification(change, envelope);
  return change;
}

function explicitFreshness(
  envelope: ObservationEnvelope,
): ChangeProjectionSnapshot['freshness']['status'] | null {
  const reported = stringAttribute(envelope.attributes, 'freshness');
  if (
    reported === 'catching-up' ||
    reported === 'live' ||
    reported === 'stale' ||
    reported === 'gap'
  ) {
    return reported;
  }
  const status = stringAttribute(envelope.attributes, 'status');
  if (status === 'error' && /telemetry|receiver/iu.test(envelope.eventType)) return 'error';
  return null;
}

function applyEnvelope(snapshot: ChangeProjectionSnapshot, envelope: ObservationEnvelope) {
  const key = projectionKey(envelope);
  if (key === null) return;
  const index = snapshot.changes.findIndex((change) => changeKey(change) === key);
  if (isEvidenceStream(envelope)) {
    const change = index < 0 ? createProjectedChange(envelope) : snapshot.changes[index];
    if (!change) return;
    projectEvidence(change, envelope);
    projectRunDiagnostics(change, envelope);
    if (index < 0) snapshot.changes.push(change);
    return;
  }
  const projected = projectChange(index < 0 ? undefined : snapshot.changes[index], envelope);
  if (!projected) return;
  if (index < 0) snapshot.changes.push(projected);
  else snapshot.changes[index] = projected;
}

function isEvidenceStream(envelope: ObservationEnvelope): boolean {
  return (
    envelope.eventType.startsWith('evidence.') && envelope.eventType !== 'evidence.invalidated'
  );
}

/** Apply the contiguous prefix of each Run's trajectory before changing its current state. */
export function reduceChangeProjection(
  current: ChangeProjectionSnapshot,
  envelope: ObservationEnvelope,
): ChangeProjectionReduction {
  return reduceEnvelope(current, envelope, false);
}

/** Batch replay owns its snapshot. Do not repeatedly deep-copy private history. */
export function replayChangeProjection(envelopes: readonly ObservationEnvelope[]) {
  const snapshot = createEmptyChangeProjection();
  for (const envelope of envelopes) reduceEnvelope(snapshot, envelope, true);
  snapshot.seenEnvelopeIds.sort();
  return snapshot;
}

function reduceEnvelope(
  current: ChangeProjectionSnapshot,
  envelope: ObservationEnvelope,
  owned: boolean,
): ChangeProjectionReduction {
  const runKey = projectionKey(envelope);
  const receptionKey = observationReceptionKey(envelope);
  const { runId, sequence } = envelope.identity;
  if (current.seenEnvelopeIds.includes(receptionKey)) {
    return { snapshot: current, delta: null };
  }
  if (runKey && current.seenEnvelopeIds.includes(envelope.envelopeId)) {
    const owners = current.changes.filter((change) => change.runId === runId);
    const legacy =
      owners.length === 1 && changeKey(owners[0]!) === runKey
        ? current.receivedSequences[runId]
        : undefined;
    const received = current.receivedSequences[runKey] ?? legacy;
    if (received?.includes(sequence)) return { snapshot: current, delta: null };
  }
  const next = owned ? current : structuredClone(current);
  next.version += 1;
  next.seenEnvelopeIds.push(receptionKey);
  if (!owned) next.seenEnvelopeIds.sort();
  for (const change of next.changes) {
    const legacy = next.receivedSequences[change.runId];
    if (Array.isArray(legacy)) {
      next.receivedSequences[changeKey(change)] ??= legacy;
      delete next.receivedSequences[change.runId];
    }
  }
  if (sequence > 0 && !isEvidenceStream(envelope) && runKey !== null) {
    const known = next.receivedSequences[runKey] ?? [];
    const sequences = [...new Set([...known, sequence])].sort((left, right) => left - right);
    Object.defineProperty(next.receivedSequences, runKey, {
      value: sequences,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    const firstMissing = gaps(sequences)[0] ?? Infinity;
    const pending = [...(next.pendingEnvelopes?.[runKey] ?? []), envelope].sort(
      (left, right) => left.identity.sequence - right.identity.sequence,
    );
    const remaining = pending.filter((item) => item.identity.sequence >= firstMissing);
    for (const item of pending.slice(0, pending.length - remaining.length))
      applyEnvelope(next, item);
    if (!next.changes.some((change) => changeKey(change) === runKey)) {
      const unconfirmed = createProjectedChange(envelope);
      if (unconfirmed) next.changes.push(unconfirmed);
    }
    if (remaining.length) (next.pendingEnvelopes ??= {})[runKey] = remaining;
    else if (next.pendingEnvelopes) delete next.pendingEnvelopes[runKey];
  } else {
    applyEnvelope(next, envelope);
  }
  next.changes.sort(
    (left, right) =>
      left.workspaceId.localeCompare(right.workspaceId) ||
      left.changeId.localeCompare(right.changeId) ||
      left.runId.localeCompare(right.runId),
  );
  const missingByRun = new Map(
    Object.entries(next.receivedSequences).map(([key, sequences]) => [key, gaps(sequences)]),
  );
  const missing = [...new Set([...missingByRun.values()].flat())]
    .sort((left, right) => left - right)
    .slice(0, MAX_REPORTED_GAPS);
  const reportedFreshness = explicitFreshness(envelope);
  if (reportedFreshness && runKey === null) next.receiverFreshness = reportedFreshness;
  const latestObservedAt = next.changes.reduce(
    (latest, change) =>
      change.latestObservedAt.localeCompare(latest) > 0 ? change.latestObservedAt : latest,
    envelope.observedAt,
  );
  const receiverStatus = next.receiverFreshness === 'live' ? undefined : next.receiverFreshness;
  const observedStatuses = new Set<ChangeProjectionSnapshot['freshness']['status'] | undefined>([
    receiverStatus,
  ]);
  for (const change of next.changes) {
    const missing = missingByRun.get(changeKey(change)) ?? [];
    const freshness: ChangeProjectionSnapshot['freshness'] = {
      status: missing.length > 0 ? 'gap' : (receiverStatus ?? change.observedFreshness ?? 'live'),
      missing,
    };
    observedStatuses.add(freshness.status);
    projectHealth(change, freshness, latestObservedAt);
    change.displayState = displayState(change, freshness);
  }
  const order = ['error', 'gap', 'stale', 'catching-up'] as const;
  next.freshness = {
    status: order.find((status) => observedStatuses.has(status)) ?? 'live',
    missing,
  };
  return {
    snapshot: next,
    delta: {
      schemaVersion: 1,
      previousVersion: current.version,
      version: next.version,
      eventId: envelope.identity.eventId,
      runId: envelope.identity.runId,
      changeKey: runKey,
      freshness: structuredClone(next.freshness),
    },
  };
}

export function isChangeProjectionSnapshot(value: unknown): value is ChangeProjectionSnapshot {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.schemaVersion === 1 &&
    Number.isSafeInteger(candidate.version) &&
    Array.isArray(candidate.changes) &&
    candidate.changes.every(
      (change) =>
        typeof change === 'object' &&
        change !== null &&
        Array.isArray((change as Record<string, unknown>).phases) &&
        Array.isArray((change as Record<string, unknown>).buildActions),
    ) &&
    Array.isArray(candidate.seenEnvelopeIds) &&
    typeof candidate.freshness === 'object' &&
    candidate.freshness !== null
  );
}

export function isChangeProjectionDelta(value: unknown): value is ChangeProjectionDelta {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.schemaVersion === 1 &&
    Number.isSafeInteger(candidate.previousVersion) &&
    Number.isSafeInteger(candidate.version) &&
    typeof candidate.eventId === 'string' &&
    typeof candidate.runId === 'string'
  );
}
