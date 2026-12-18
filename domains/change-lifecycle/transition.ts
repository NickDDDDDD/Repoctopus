import type { ArtifactRef } from '../evidence/types.js';
import type { TaskRework } from './task-acceptance.js';
import { evidenceInputDigest } from '../evidence/input-snapshot.js';
import type { SkillUsageSnapshot } from '../skill/types.js';
import type { EffectiveWorkSkillComposition } from '../skill/composition.js';
import type { SpecificationArtifactKind } from '../specification/types.js';
import type { BuildStrategyProposal, StrategyRevisionRequest } from './strategy-selection.js';
import type { SpecificationTask } from '../specification/types.js';
import { assertVerificationBinding, type VerificationBinding } from './verification-input.js';
import type { ArchiveDeliveryInput } from './archive-input.js';
import type { PublicationReceipt } from '../delivery/publication-receipt.js';
import type { SpecificationClosureResult } from '../specification/types.js';
import type {
  BuildActionKind,
  BuildExecutionMode,
  BuildProtocolState,
  BuildTddMode,
  ExecutionIsolation,
  ExecutionWorkspaceIntent,
} from './build-protocol.js';
import { type RecoveryAction, type RecoveryAuthority } from '../runtime/recovery.js';

import {
  reduceTasks,
  createShapeScope,
  type ShapeScope,
  type TaskCandidate,
  type TaskObservation,
} from './task-flow.js';
export const LEGACY_PHASES = ['open', 'design', 'build', 'verify', 'archive'] as const;
export const TASK_PHASES = ['shape', 'build', 'verify', 'archive'] as const;
export const CHANGE_PHASES = ['shape', ...LEGACY_PHASES] as const;
export type ChangePhase = (typeof CHANGE_PHASES)[number];

export const CHANGE_RUN_STATUSES = [
  'running',
  'waiting',
  'blocked',
  'completed',
  'failed',
  'migration_required',
  'manually_ended',
] as const;
export type RunStatus = (typeof CHANGE_RUN_STATUSES)[number];

export interface ChangeLifecyclePhaseDefinition {
  phase: ChangePhase;
  workKinds: readonly string[];
  requiredValidatorProfiles: readonly string[];
  extensionCheckpoints: readonly string[];
}
export interface ChangeLifecycleDefinition {
  schemaVersion: 3;
  id: string;
  version: string;
  phases: readonly ChangeLifecyclePhaseDefinition[];
  works: readonly ChangeLifecycleWorkDefinition[];
}

export interface LifecycleSkillReference {
  name: string;
}

export interface LifecycleAugmentationSlotDefinition {
  id: string;
  defaultSkill: LifecycleSkillReference;
  replaceable: boolean;
  contract: {
    modelInvocable: true;
    artifactProtocolOwner: false;
  };
}

export interface LifecycleWriteScopeDefinition {
  repositorySelector: 'workspace' | 'all-repositories';
  paths: readonly string[];
  operations: readonly ('create' | 'update' | 'delete')[];
}

export interface ChangeLifecycleWorkDefinition {
  kind: string;
  buildAction?: BuildActionKind;
  executionMode?: BuildExecutionMode;
  tddMode?: BuildTddMode;
  strategyId?: string;
  bindingId?: string;
  planId?: string;
  planRevision?: number;
  packageId?: string;
  phase: ChangePhase;
  actionSkill?: LifecycleSkillReference;
  augmentationSkills: readonly LifecycleSkillReference[];
  augmentationSlots?: readonly LifecycleAugmentationSlotDefinition[];
  methodProfile: MethodProfileSnapshot;
  capabilities: readonly string[];
  sideEffectClass: WorkSideEffectClass;
  writeScopes: readonly LifecycleWriteScopeDefinition[];
  outputContract: WorkOutputContract;
  validatorProfile: ValidatorProfileSnapshot;
  checkpoint: string;
}

export interface ChangeRunIdentity {
  workspaceId: string;
  changeId: string;
  runId: string;
}

export interface ChangeLifecycleDefinitionSnapshot {
  id: string;
  version: string;
  digest: `sha256:${string}`;
}

export interface MethodProfileSnapshot {
  id: string;
  version: string;
  digest: `sha256:${string}`;
  sourceDigests: readonly `sha256:${string}`[];
  ruleIds: readonly string[];
}

export type WorkSideEffectClass =
  | 'none'
  | 'specification-write'
  | 'repository-write'
  | 'process'
  | 'git-publish'
  | 'platform-mutation';

export interface WorkWriteScope {
  repositoryId: string;
  paths: readonly string[];
  operations: readonly ('create' | 'update' | 'delete')[];
}

export interface WorkOutputContract {
  providerId?: string;
  artifactKinds: readonly SpecificationArtifactKind[];
  trackerPublish: boolean;
}

export interface ValidatorProfileSnapshot {
  id: string;
  version: string;
  digest: `sha256:${string}`;
}

export interface WorkDescriptor {
  schemaVersion: 2;
  openRepair?: {
    source: OpenRepairSource;
    reasonCode: OpenRepairReasonCode;
    findings: readonly { code: string; message: string; artifactId?: string }[];
    strictEvidenceIds?: readonly string[];
    validateArgv?: readonly string[];
  };
  workId: string;
  checkEpoch: number;
  phase: ChangePhase;
  kind: string;
  buildAction?: BuildActionKind;
  strategyId?: string;
  bindingId?: string;
  planId?: string;
  planRevision?: number;
  packageId?: string;
  taskId?: string;
  taskRevision?: `sha256:${string}`;
  actionSkill?: SkillUsageSnapshot;
  augmentationSkills: readonly SkillUsageSnapshot[];
  skillComposition?: EffectiveWorkSkillComposition;
  methodProfile: MethodProfileSnapshot;
  capabilities: readonly string[];
  sideEffectClass: WorkSideEffectClass;
  writeScopes: readonly WorkWriteScope[];
  inputDigest: `sha256:${string}`;
  outputContract: WorkOutputContract;
  validatorProfile: ValidatorProfileSnapshot;
  authorizationSource: {
    kind: 'lifecycle-definition';
    definitionId: string;
    definitionVersion: string;
  };
  checkpoint: string;
}

interface WaitConditionBase {
  schemaVersion: 1;
  waitId: string;
  reason: string;
  inputDigest: `sha256:${string}`;
}

export interface HumanDecisionWaitCondition extends WaitConditionBase {
  kind: 'human-decision';
  presentationHost?: 'codearts' | 'other';
  requestId: string;
  proposalDigest: `sha256:${string}`;
  verifyRepair?: {
    attemptId: string;
    bundleId: string;
    failureSignature: `sha256:${string}`;
    failedNodeIds: readonly string[];
    failedAcceptanceIds: readonly string[];
    affectedPackageIds: readonly string[];
    reasonCode?: 'all-completions-affected';
  };
  workspaceIntentRevision?: {
    errorCode: string;
    previousIsolation: ExecutionIsolation;
    evidenceIds: readonly string[];
  };
}

export interface RetryWaitCondition extends WaitConditionBase {
  kind: 'retry';
  notBefore: string;
  attempt: number;
}

export interface ExternalFactWaitCondition extends WaitConditionBase {
  kind: 'external-fact';
  providerId: string;
  factIdentityDigest: `sha256:${string}`;
}

export type WaitCondition =
  | HumanDecisionWaitCondition
  | RetryWaitCondition
  | ExternalFactWaitCondition;

export interface ChangeRunBlocker {
  code: string;
  message: string;
  evidenceIds: readonly string[];
  sinceRevision: number;
}

export interface ChangeLifecycleState {
  /** Missing on persisted 1.2 Runs. Never infer protocol from phase or installed version. */
  protocol?: 'tasks-v1';
  /** Missing on old runs, whose publication protocol must be preserved. */
  localArchive?:
    | { status: 'pending' }
    | { status: 'archived'; archiveId: string; changedFiles: readonly string[] };
  legacyHandoff?: {
    strategyDigest: `sha256:${string}`;
    archiveReview?: { id: string; report: ArtifactRef };
  };
  /** Commits already present at approval, outside the proposal's write scope. */
  implementationBases?: TaskCandidate['commits'];
  scope?: ShapeScope;
  candidate?: TaskCandidate;
  rework?: TaskRework;
  schemaVersion: 2;
  identity: ChangeRunIdentity;
  definition: ChangeLifecycleDefinitionSnapshot;
  skillCompositionDigest?: `sha256:${string}`;
  revision: number;
  checkEpoch: number;
  phase: ChangePhase;
  currentWork: WorkDescriptor | null;
  waitCondition: WaitCondition | null;
  blocker: ChangeRunBlocker | null;
  tasks?: readonly SpecificationTask[];
  workspaceIntent?: ExecutionWorkspaceIntent;
  mode?: 'hotfix';
  buildProtocol?: BuildProtocolState;
  strategyProposal?: BuildStrategyProposal;
  strategyRevisionRequest?: StrategyRevisionRequest;
  openApprovalDigest?: `sha256:${string}`;
  openApprovalInvalidated?: boolean;
  planningDigest?: `sha256:${string}`;
  adoptedCompletionClaimDigest?: `sha256:${string}`;
  verificationInput?: VerificationBinding;
  hostReview?: { id: string; inputDigest: string };
  verificationInvalidation?: VerificationInvalidation;
  archiveDeliveryInput?: ArchiveDeliveryInput;
  specificationClosure?: SpecificationClosureResult;
  publicationReceipt?: PublicationReceipt;
}

export interface VerificationInvalidation {
  schemaVersion: 1;
  kind: 'evidence-gate-blocked' | 'implementation-drift';
  priorInputDigest: `sha256:${string}`;
  evidenceInputFingerprint: string;
  attemptId: string;
  bundleId: string | null;
  reason: string;
}

export interface ChangeLifecycleSnapshot extends ChangeLifecycleState {
  status: RunStatus;
}

export interface ChangeTaskProgress {
  total: number;
  completed: number;
  currentTaskId: string | null;
}

export interface ChangeEvidenceSummary {
  gateStatus: 'not-evaluated' | 'pending' | 'satisfied' | 'failed';
  acceptedBundleIds: readonly string[];
  latestAttemptId: string | null;
}

export interface ChangeNextAction {
  id: string;
  kind: 'work' | 'decision' | 'wait' | 'repair' | 'none';
  label: string;
}

export interface ChangeRunFreshness {
  stateVersion: number;
  trajectoryOffset: number;
  observedAt: string;
}

export interface ChangeRunProjection extends ChangeLifecycleSnapshot {
  taskProgress: ChangeTaskProgress;
  evidence: ChangeEvidenceSummary;
  build: ChangeBuildSummary | null;
  nextActions: readonly ChangeNextAction[];
  freshness: ChangeRunFreshness;
}

export interface ChangeBuildSummary {
  action: BuildActionKind | null;
  actionAttempt: number;
  strategyId: string;
  bindingId: string | null;
  bindingRevision: number | null;
  executionMode: BuildExecutionMode | null;
  tddMode: BuildTddMode | null;
  isolation: ExecutionIsolation;
  planId: string | null;
  planRevision: number | null;
  packageId: string | null;
  completedPackages: number;
  totalPackages: number;
  checkAccepted: boolean;
}

export interface ChangeLifecycleTransitionFact {
  schemaVersion: 2;
  transitionId: string;
  definition: ChangeLifecycleDefinitionSnapshot;
  revision: number;
  from: { phase: ChangePhase; status: RunStatus; checkEpoch: number };
  to: { phase: ChangePhase; status: RunStatus; checkEpoch: number };
  workId: string | null;
  waitId: string | null;
  work?: Pick<WorkDescriptor, 'workId' | 'kind' | 'taskId' | 'validatorProfile'> | null;
  wait?: Pick<WaitCondition, 'waitId' | 'kind'> | null;
  invalidation?: {
    kind: 'planning-authority-invalidated';
    invalidationKind: 'semantic' | 'approval-authority';
    classification: 'semantic' | 'approval-authority';
    disposition: 'invalidate';
    scope: 'exact';
    continuation: 'design';
    retainedCount: number;
    invalidatedCount: number;
    protocolDisposition: 'suspended' | 'none';
    completionBeforeCount: number;
    supersededPlanningDigest: `sha256:${string}`;
    observedPlanningDigest: `sha256:${string}`;
    supersededWorkId: string | null;
    supersededTaskRevisions: readonly `sha256:${string}`[];
    evidenceIds: readonly string[];
  };
  buildRevalidation?: {
    protocolDisposition: 'retained-binding' | 'rebuilt-binding';
    completionBeforeCount: number;
    completionRetainedCount: number;
  };
  workspaceIntentRevision?: {
    errorCode: string;
    previousIsolation: ExecutionIsolation;
    nextIsolation?: ExecutionIsolation;
  };
  openRepair?: {
    source: OpenRepairSource;
    reasonCode: OpenRepairReasonCode;
    previousCheckEpoch: number;
    nextCheckEpoch: number;
    evidenceIds: readonly string[];
  };
  recovery?: {
    decisionId: `recovery:sha256:${string}`;
    observationId: string;
    action: RecoveryAction;
    authority: RecoveryAuthority;
    reasonCode: string;
    retainedIdentities: readonly string[];
    invalidatedIdentities: readonly string[];
  };
}

export type OpenRepairSource =
  | 'workspace-publication'
  | 'provider-artifacts'
  | 'strict-validation'
  | 'lifecycle-validator'
  | 'approval-drift';

export type OpenRepairReasonCode =
  | 'workspace-dirty'
  | 'workspace-unpublished'
  | 'workspace-branch-mismatch'
  | 'provider-artifacts-invalid'
  | 'strict-validation-invalid'
  | 'lifecycle-validator-rejected'
  | 'approval-drift';

export type ChangeLifecycleObservation = TaskObservation;
export interface ChangeLifecycleReduction {
  snapshot: ChangeLifecycleSnapshot;
  fact: ChangeLifecycleTransitionFact | null;
}

const phaseSet = new Set<string>(CHANGE_PHASES);
const statusSet = new Set<string>(CHANGE_RUN_STATUSES);
const blockerStatuses = new Set<RunStatus>(['blocked', 'failed', 'migration_required']);

export function assertChangeLifecycleSnapshot(
  snapshot: ChangeLifecycleSnapshot,
): asserts snapshot is ChangeLifecycleSnapshot {
  if (snapshot.status === 'manually_ended') {
    if (
      snapshot.currentWork ||
      snapshot.waitCondition ||
      snapshot.blocker ||
      !(snapshot.protocol === 'tasks-v1'
        ? TASK_PHASES.some((p) => p === snapshot.phase)
        : ['build', 'verify', 'archive'].includes(snapshot.phase))
    )
      throw new Error('Invalid manually ended Run');
    return;
  }
  if (!phaseSet.has(snapshot.phase)) throw new Error(`Unknown Change phase: ${snapshot.phase}`);
  if (snapshot.protocol !== undefined && snapshot.protocol !== 'tasks-v1')
    throw new Error('Unknown lifecycle protocol');
  if (
    snapshot.localArchive &&
    (snapshot.protocol !== 'tasks-v1' ||
      snapshot.publicationReceipt ||
      snapshot.archiveDeliveryInput ||
      (snapshot.localArchive.status === 'archived') !== (snapshot.status === 'completed'))
  )
    throw new Error('Invalid local Archive checkpoint');
  if (snapshot.protocol === 'tasks-v1') {
    if (
      !TASK_PHASES.some((phase) => phase === snapshot.phase) ||
      snapshot.buildProtocol ||
      (['shape', 'build'].includes(snapshot.phase) && snapshot.currentWork)
    )
      throw new Error('Tasks lifecycle cannot carry legacy phase work');
    if (snapshot.scope && createShapeScope(snapshot.scope, []).digest !== snapshot.scope.digest)
      throw new Error('Persisted Shape authorization changed');
    if (['verify', 'archive'].includes(snapshot.phase) && !snapshot.candidate)
      throw new Error('Missing Tasks candidate');
    if (
      snapshot.candidate &&
      snapshot.verificationInput?.candidateDigest !== evidenceInputDigest(snapshot.candidate)
    )
      throw new Error('Verify input no longer matches the Tasks candidate');
    if (snapshot.rework && snapshot.phase !== 'build') throw new Error('Rework requires Build');
    if (
      snapshot.phase !== 'shape' &&
      (!snapshot.scope ||
        !snapshot.planningDigest ||
        snapshot.workspaceIntent?.semanticDigest !== snapshot.scope.intent.semanticDigest)
    )
      throw new Error('Tasks lifecycle requires approved Shape authority');
  } else if (snapshot.phase === 'shape' || snapshot.scope || snapshot.candidate || snapshot.rework)
    throw new Error('Legacy lifecycle cannot carry Shape authority');
  if (snapshot.mode !== undefined && (snapshot.mode !== 'hotfix' || snapshot.phase === 'design'))
    throw new Error('Hotfix must be explicitly upgraded before entering Design');
  if (!statusSet.has(snapshot.status))
    throw new Error(`Unknown Change Run status: ${snapshot.status}`);
  if (!Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0) {
    throw new Error('Change lifecycle revision must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(snapshot.checkEpoch) || snapshot.checkEpoch < 0) {
    throw new Error('Change lifecycle checkEpoch must be a non-negative safe integer');
  }
  if (
    snapshot.skillCompositionDigest !== undefined &&
    !/^sha256:[a-f0-9]{64}$/u.test(snapshot.skillCompositionDigest)
  ) {
    throw new Error('Change lifecycle Skill composition digest is invalid');
  }
  if (snapshot.currentWork && snapshot.currentWork.phase !== snapshot.phase) {
    throw new Error('Current Work phase does not match the Change phase');
  }
  if (snapshot.currentWork && snapshot.currentWork.checkEpoch !== snapshot.checkEpoch) {
    throw new Error('Current Work checkEpoch does not match the Change lifecycle');
  }
  if (snapshot.currentWork?.taskId) {
    const task = snapshot.tasks?.find(
      (candidate) => candidate.taskId === snapshot.currentWork?.taskId,
    );
    if (!task || task.taskRevision !== snapshot.currentWork.taskRevision) {
      throw new Error('Current Work does not match the persisted Task revision');
    }
  }
  if (
    snapshot.workspaceIntent &&
    (snapshot.workspaceIntent.workspaceId !== snapshot.identity.workspaceId ||
      snapshot.workspaceIntent.changeId !== snapshot.identity.changeId ||
      !/^sha256:[a-f0-9]{64}$/u.test(snapshot.workspaceIntent.semanticDigest))
  ) {
    throw new Error('Execution Workspace intent does not match the Change Run identity');
  }
  if (
    snapshot.buildProtocol &&
    (!(
      ['build', 'verify', 'archive'].includes(snapshot.phase) ||
      (snapshot.phase === 'design' && snapshot.buildProtocol.status === 'suspended-for-design')
    ) ||
      snapshot.buildProtocol.runId !== snapshot.identity.runId ||
      snapshot.buildProtocol.strategy.isolationIntent !== snapshot.workspaceIntent?.isolation)
  ) {
    throw new Error('Build protocol state does not match the Change Run');
  }
  if (
    snapshot.phase === 'verify' &&
    ((snapshot.verificationInput && !snapshot.currentWork) ||
      (!snapshot.verificationInput && snapshot.currentWork) ||
      (snapshot.verificationInput &&
        snapshot.currentWork &&
        (snapshot.currentWork.inputDigest !== snapshot.verificationInput.digest ||
          snapshot.currentWork.checkEpoch !== snapshot.verificationInput.checkEpoch)))
  ) {
    throw new Error('Verify phase requires a Work bound to the immutable verification input');
  }
  // Validate the full payload on acceptance and at a transition, never on
  // every read-only projection of an already accepted review.
  if (snapshot.verificationInput?.schemaVersion === 4)
    assertVerificationBinding(snapshot.verificationInput);
  if (
    snapshot.verificationInput?.schemaVersion === 'host-review-v1' &&
    snapshot.currentWork?.kind === 'evidence.verify' &&
    snapshot.currentWork.inputDigest !== snapshot.verificationInput.digest
  )
    throw new Error('Stale Verify input');
  if (
    snapshot.hostReview &&
    (snapshot.protocol !== 'tasks-v1' ||
      snapshot.phase !== 'archive' ||
      snapshot.verificationInput?.schemaVersion !== 'host-review-v1' ||
      !snapshot.hostReview.id.startsWith('review-') ||
      snapshot.hostReview.id.length <= 7 ||
      snapshot.hostReview.inputDigest !== snapshot.verificationInput.digest)
  )
    throw new Error('Invalid accepted host review');
  if (
    snapshot.verificationInvalidation &&
    (snapshot.phase !== 'build' ||
      snapshot.currentWork?.kind !== 'build.plan' ||
      snapshot.verificationInput)
  ) {
    throw new Error(
      'Verification invalidation requires an active Build Plan revision without input',
    );
  }
  if (snapshot.status === 'waiting' && snapshot.waitCondition === null) {
    throw new Error('Waiting Change Run requires a durable WaitCondition');
  }
  if (snapshot.status !== 'waiting' && snapshot.waitCondition !== null) {
    throw new Error('Only a waiting Change Run may carry a WaitCondition');
  }
  if (
    snapshot.waitCondition?.kind === 'human-decision' &&
    snapshot.waitCondition.verifyRepair &&
    (snapshot.phase !== 'verify' ||
      snapshot.currentWork?.kind !== 'evidence.verify' ||
      snapshot.currentWork.inputDigest !== snapshot.waitCondition.inputDigest ||
      !snapshot.waitCondition.waitId.startsWith('verify-repair:'))
  )
    throw new Error('Verify repair wait must retain its original Verify Work');
  if (
    snapshot.waitCondition?.kind === 'human-decision' &&
    snapshot.waitCondition.workspaceIntentRevision &&
    (!snapshot.waitCondition.waitId.startsWith('workspace-intent:') ||
      !snapshot.waitCondition.workspaceIntentRevision.errorCode.trim() ||
      !['current', 'branch', 'worktree'].includes(
        snapshot.waitCondition.workspaceIntentRevision.previousIsolation,
      ) ||
      snapshot.waitCondition.workspaceIntentRevision.evidenceIds.length === 0)
  ) {
    throw new Error('Workspace intent revision WaitCondition is malformed');
  }
  if (blockerStatuses.has(snapshot.status) && snapshot.blocker === null) {
    throw new Error(`${snapshot.status} Change Run requires a blocker`);
  }
  if (!blockerStatuses.has(snapshot.status) && snapshot.blocker !== null) {
    throw new Error(`${snapshot.status} Change Run may not carry a blocker`);
  }
  if (snapshot.openApprovalInvalidated && snapshot.phase !== 'open') {
    throw new Error('Only an Open Change Run may require a fresh Open approval');
  }
  if (
    snapshot.status === 'completed' &&
    (snapshot.phase !== 'archive' || snapshot.currentWork !== null)
  ) {
    throw new Error('A completed Change Run must finish in Archive with no current Work');
  }
}

export function transitionResult(
  current: ChangeLifecycleSnapshot,
  snapshot: ChangeLifecycleSnapshot,
  transitionId: string,
) {
  assertChangeLifecycleSnapshot(snapshot);
  return {
    snapshot,
    fact: {
      schemaVersion: 2 as const,
      transitionId,
      definition: structuredClone(snapshot.definition),
      revision: snapshot.revision,
      from: {
        phase: current.phase,
        status: current.status,
        checkEpoch: current.checkEpoch,
      },
      to: { phase: snapshot.phase, status: snapshot.status, checkEpoch: snapshot.checkEpoch },
      workId: snapshot.currentWork?.workId ?? null,
      waitId: snapshot.waitCondition?.waitId ?? null,
      work: snapshot.currentWork
        ? {
            workId: snapshot.currentWork.workId,
            kind: snapshot.currentWork.kind,
            ...(snapshot.currentWork.taskId ? { taskId: snapshot.currentWork.taskId } : {}),
            validatorProfile: structuredClone(snapshot.currentWork.validatorProfile),
          }
        : null,
      wait: snapshot.waitCondition
        ? { waitId: snapshot.waitCondition.waitId, kind: snapshot.waitCondition.kind }
        : null,
    },
  };
}

export function evolveChangeLifecycle(options: {
  definition: ChangeLifecycleDefinition;
  current: ChangeLifecycleSnapshot;
  observation: ChangeLifecycleObservation;
}): ChangeLifecycleReduction {
  const { current, observation } = options;
  if (current.protocol !== 'tasks-v1' || current.legacyHandoff)
    throw new Error('Historical Run is read-only. Use Repoctopus 1.3.0.');
  if (
    current.verificationInput &&
    current.status !== 'completed' &&
    current.status !== 'migration_required'
  )
    assertVerificationBinding(current.verificationInput);
  switch (observation.kind) {
    case 'shape-proposed':
    case 'shape-approved':
    case 'shape-revision':
    case 'tasks-submitted':
    case 'tasks-reviewed':
    case 'tasks-rework':
      assertChangeLifecycleSnapshot(current);
      return transitionResult(current, reduceTasks(current, observation), observation.kind);
    case 'tasks-archived':
      assertChangeLifecycleSnapshot(current);
      return transitionResult(current, reduceTasks(current, observation), 'archive.completed');
  }
  throw new Error('Unsupported Tasks transition');
}
export function projectChangeRun(
  snapshot: ChangeLifecycleSnapshot,
  details: {
    taskProgress: ChangeTaskProgress;
    evidence: ChangeEvidenceSummary;
    nextActions: readonly ChangeNextAction[];
    freshness: ChangeRunFreshness;
  },
): ChangeRunProjection {
  assertChangeLifecycleSnapshot(snapshot);
  if (
    details.taskProgress.total < 0 ||
    details.taskProgress.completed < 0 ||
    details.taskProgress.completed > details.taskProgress.total
  ) {
    throw new Error('Change task progress is outside its valid range');
  }
  const protocol = snapshot.status === 'manually_ended' ? undefined : snapshot.buildProtocol;
  const build: ChangeBuildSummary | null = protocol
    ? {
        action: protocol.currentAction,
        actionAttempt: protocol.actionAttempt,
        strategyId: protocol.strategy.strategyId,
        bindingId: protocol.binding?.bindingId ?? null,
        bindingRevision: protocol.binding?.revision ?? null,
        executionMode: protocol.strategy.executionMode,
        tddMode: protocol.strategy.tddMode,
        isolation: protocol.strategy.isolationIntent,
        planId: protocol.plan?.planId ?? null,
        planRevision: protocol.plan?.revision ?? null,
        packageId: snapshot.currentWork?.packageId ?? null,
        completedPackages: protocol.packageCompletions.length,
        totalPackages: protocol.plan?.packages.length ?? 0,
        checkAccepted: protocol.checkEvidence?.accepted ?? false,
      }
    : null;
  return structuredClone({ ...snapshot, ...details, build });
}
