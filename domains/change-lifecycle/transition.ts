import type { ArtifactRef } from '../evidence/types.js';
import type { TaskRework } from './task-acceptance.js';
import { evidenceInputDigest } from '../evidence/input-snapshot.js';
import type { SkillUsageSnapshot } from '../skill/types.js';
import type { ArchiveChangeMetrics } from '../telemetry/archive-change-metrics.js';
import type { OpenReviewReference } from './planning-review.js';
import type { LifecycleDecisionProvenance } from './human-decision.js';
import type { EffectiveWorkSkillComposition } from '../skill/composition.js';
import type { SpecificationArtifactKind } from '../specification/types.js';
import type { BuildStrategyProposal, StrategyRevisionRequest } from './strategy-selection.js';
import type { SpecificationTask } from '../specification/types.js';
import { canonicalJson } from '../workflow-contract/canonical.js';
import {
  assertVerificationBinding,
  type VerificationBinding,
  type VerificationInput,
} from './verification-input.js';
import { assertVerifyRepair, type VerifyRepair } from './verify-repair.js';
import type { ObservedVerifyGate } from './verify-gate.js';
import type { ArchiveDeliveryInput } from './archive-input.js';
import type { PublicationReceipt } from '../delivery/publication-receipt.js';
import { assertPublicationReceipt } from '../delivery/publication-receipt.js';
import type { SpecificationClosureResult } from '../specification/types.js';
import type {
  BuildActionKind,
  ExecutionBinding,
  BuildInvalidation,
  BuildCheckEvidence,
  BuildExecutionMode,
  BuildPlan,
  BuildProtocolState,
  BuildWorkspaceCheckpoint,
  BuildReviewMode,
  BuildTddMode,
  ExecutionIsolation,
  ExecutionWorkspaceIntent,
  PlanEvidence,
  PackageCompletionEvidence,
} from './build-protocol.js';
import {
  advanceBuildProtocol,
  invalidPackageScope,
  readyBuildPackage,
  assertBuildCheckEvidenceCurrent,
  compareBuildPlanAuthorizationEnvelope,
  suspendBuildProtocolForDesign,
} from './build-protocol.js';
import { runtimeInvalidationScope } from '../runtime/invalidation.js';
import {
  assertRecoveryDecision,
  type RecoveryAction,
  type RecoveryAuthority,
  type RecoveryDecision,
} from '../runtime/recovery.js';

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

export type ChangeLifecycleTransitionKind = 'advance' | 'self' | 'fallback' | 'halt' | 'complete';

export interface ChangeLifecycleTransitionDefinition {
  id: string;
  kind: ChangeLifecycleTransitionKind;
  from: {
    phase: ChangePhase;
    statuses: readonly RunStatus[];
  };
  to: {
    phase: ChangePhase;
    status: RunStatus;
  };
  trigger: string;
  requiredValidatorProfile?: string;
}

export interface ChangeLifecycleDefinition {
  schemaVersion: 3;
  id: string;
  version: string;
  compatibleDigests?: readonly `sha256:${string}`[];
  phases: readonly ChangeLifecyclePhaseDefinition[];
  works: readonly ChangeLifecycleWorkDefinition[];
  transitions: readonly ChangeLifecycleTransitionDefinition[];
  buildProtocol: BuildProtocolDefinition;
}

export interface BuildProtocolActionDefinition {
  action: BuildActionKind;
  workKind: string | null;
  validatorProfile: string;
  next: BuildActionKind | 'verify';
  autoTransition: boolean;
}

export interface BuildProtocolDefinition {
  schemaVersion: 1;
  actions: readonly BuildProtocolActionDefinition[];
  policies: {
    executionModes: readonly BuildExecutionMode[];
    tddModes: readonly BuildTddMode[];
    reviewModes: readonly BuildReviewMode[];
    isolations: readonly ExecutionIsolation[];
    allowRuntimeModeSwitch: false;
  };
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
  hostReview?: { id: string; report: ArtifactRef };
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

export type ChangeLifecycleObservation =
  | TaskObservation
  | {
      kind: 'strategy-revision-requested';
      request: StrategyRevisionRequest;
      work: WorkDescriptor;
      upgradeHotfix?: true;
    }
  | {
      kind: 'open-work-ready';
      work: WorkDescriptor;
    }
  | {
      kind: 'open-repair-required';
      expectedRevision: number;
      source: OpenRepairSource;
      reasonCode: OpenRepairReasonCode;
      evidenceIds: readonly string[];
      inputDigest: `sha256:${string}`;
      work: WorkDescriptor;
    }
  | (OpenReviewReference & {
      kind: 'open-gate';
      presentationHost?: 'codearts';
      result: 'blocked' | 'waiting' | 'approved';
      reason: string;
      evidenceIds: readonly string[];
      inputDigest: `sha256:${string}`;
      requestId?: string;
      proposalDigest?: `sha256:${string}`;
      work?: WorkDescriptor;
      hotfixBuild?: {
        tasks: readonly SpecificationTask[];
        protocol: BuildProtocolState;
      };
    })
  | {
      kind: 'open-workspace-intent-selected';
      humanDecision?: LifecycleDecisionProvenance;
      intent: ExecutionWorkspaceIntent;
      requestId: string;
      proposalDigest: `sha256:${string}`;
      actorId: string;
    }
  | {
      kind: 'design-work-ready';
      work: WorkDescriptor;
      replacesWorkId?: string;
    }
  | {
      kind: 'planning-authority-invalidated';
      expectedRevision: number;
      fromPhase: 'build' | 'verify' | 'archive';
      invalidationKind: 'semantic' | 'approval-authority';
      reason: string;
      evidenceIds: readonly string[];
      inputDigest: `sha256:${string}`;
      work: WorkDescriptor;
    }
  | {
      kind: 'design-gate';
      presentationHost?: 'codearts';
      strategyProposal?: BuildStrategyProposal;
      result: 'blocked' | 'waiting' | 'approved';
      reason: string;
      evidenceIds: readonly string[];
      inputDigest: `sha256:${string}`;
      requestId?: string;
      proposalDigest?: `sha256:${string}`;
      tasks?: readonly SpecificationTask[];
      work?: WorkDescriptor;
      buildProtocol?: BuildProtocolState;
    }
  | { kind: 'build-binding-accepted'; binding: ExecutionBinding; work: WorkDescriptor }
  | {
      kind: 'build-binding-revalidation-required';
      reasonCode:
        | 'host'
        | 'checkout'
        | 'head'
        | 'path'
        | 'checkpoint-migration'
        | 'protected-branch-correction';
      reason: string;
      work: WorkDescriptor;
    }
  | {
      kind: 'workspace-intent-revision-required';
      requestId: string;
      proposalDigest: `sha256:${string}`;
      reason: string;
      evidenceIds: readonly string[];
      errorCode: string;
      previousIsolation: ExecutionIsolation;
    }
  | {
      kind: 'workspace-intent-revised';
      humanDecision?: LifecycleDecisionProvenance;
      requestId: string;
      proposalDigest: `sha256:${string}`;
      actorId: string;
      intent: ExecutionWorkspaceIntent;
      work: WorkDescriptor;
    }
  | {
      kind: 'build-binding-retry-required';
      reason: string;
      work: WorkDescriptor;
    }
  | {
      kind: 'build-plan-accepted';
      plan: BuildPlan;
      workspaceCheckpoint: BuildWorkspaceCheckpoint;
      retentionInvalidation?: BuildInvalidation;
    }
  | {
      kind: 'build-plan-retry-required';
      reason: string;
      work: WorkDescriptor;
    }
  | {
      kind: 'work-execution-migration-required';
      reason: string;
      evidenceIds: readonly string[];
    }
  | {
      kind: 'build-plan-evidence-accepted';
      evidence: PlanEvidence;
      work: WorkDescriptor;
    }
  | {
      kind: 'build-plan-approval-required';
      evidence: PlanEvidence;
      requestId: string;
      reason: string;
    }
  | {
      kind: 'build-plan-decision';
      humanDecision?: LifecycleDecisionProvenance;
      decision: 'approve' | 'reject';
      requestId: string;
      proposalDigest: `sha256:${string}`;
      actorId: string;
      evidence: PlanEvidence;
      work: WorkDescriptor;
    }
  | {
      kind: 'runtime-output-cleanup-observed';
      workspaceCheckpoint: BuildWorkspaceCheckpoint;
      work: WorkDescriptor;
    }
  | {
      kind: 'build-read-inputs-reobserved';
      workspaceCheckpoint: BuildWorkspaceCheckpoint;
      invalidation: BuildInvalidation;
      work: WorkDescriptor;
    }
  | {
      kind: 'build-package-completed';
      completion: PackageCompletionEvidence;
      retentionInvalidation?: BuildInvalidation;
      workspaceCheckpoint: BuildWorkspaceCheckpoint;
      work: WorkDescriptor | null;
      tasks: readonly SpecificationTask[];
    }
  | {
      kind: 'build-check-accepted';
      evidence: BuildCheckEvidence;
    }
  | {
      kind: 'build-verification-ready';
      buildCheckEvidenceId: string;
      verificationInput: VerificationInput;
      work: WorkDescriptor;
    }
  | {
      kind: 'build-check-rejected';
      evidence: BuildCheckEvidence;
      invalidation: BuildInvalidation;
      work: WorkDescriptor;
    }
  | {
      kind: 'build-retry-exhausted';
      workId: string;
      attempt: number;
      reason: string;
    }
  | {
      kind: 'verify-gate-satisfied';
      workId: string;
      inputDigest: `sha256:${string}`;
      attemptId: string;
      bundleId: string;
      evidenceInputFingerprint: string;
      checkEpoch: number;
    }
  | {
      kind: 'verify-repair-decision-required';
      expectedRevision: number;
      checkEpoch: number;
      workId: string;
      wait: HumanDecisionWaitCondition & {
        verifyRepair: NonNullable<HumanDecisionWaitCondition['verifyRepair']>;
      };
    }
  | {
      kind: 'verify-gate-rejected';
      workId: string;
      inputDigest: `sha256:${string}`;
      evidenceInputFingerprint: string;
      attemptId: string;
      bundleId: string | null;
      reason: string;
      result: 'implementation-failure' | 'evidence-unavailable' | 'evidence-drift';
      checkEpoch: number;
      tasks?: readonly SpecificationTask[];
      invalidation?: BuildInvalidation;
      work: WorkDescriptor;
      verificationInput?: VerificationInput;
    }
  | {
      kind: 'archive-reverify-required';
      reason: string;
      verificationInput: VerificationInput;
      work: WorkDescriptor;
    }
  | {
      kind: 'archive-preflight-ready';
      archiveInput: ArchiveDeliveryInput;
      work: WorkDescriptor;
      priorArchiveInputDigest?: `sha256:${string}`;
    }
  | {
      kind: 'archive-specification-closed';
      closure: SpecificationClosureResult;
      work: WorkDescriptor;
    }
  | {
      kind: 'archive-intent-corrected';
      priorArchiveInputDigest: `sha256:${string}`;
      archiveInput: ArchiveDeliveryInput;
      closure: SpecificationClosureResult;
      work: WorkDescriptor;
      reason: string;
    }
  | {
      kind: 'archive-work-restored';
      work: WorkDescriptor;
      reason: string;
    }
  | {
      kind: 'archive-publication-receipt-accepted';
      receipt: PublicationReceipt;
      archiveMetrics?: ArchiveChangeMetrics;
    }
  | {
      kind: 'archive-publication-blocked';
      reason: string;
      evidenceIds: readonly string[];
    };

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
  if (
    snapshot.verificationInput?.schemaVersion === 4 ||
    snapshot.verificationInput?.schemaVersion === 'host-review-v1'
  )
    assertVerificationBinding(snapshot.verificationInput);
  if (
    snapshot.hostReview &&
    (snapshot.protocol !== 'tasks-v1' ||
      snapshot.phase !== 'archive' ||
      snapshot.verificationInput?.schemaVersion !== 'host-review-v1' ||
      snapshot.hostReview.id !== 'review-' + snapshot.hostReview.report.sha256)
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

export function applyChangeLifecycleTransition(options: {
  definition: ChangeLifecycleDefinition;
  current: ChangeLifecycleSnapshot;
  transitionId: string;
  next: {
    strategyProposal?: BuildStrategyProposal | null;
    strategyRevisionRequest?: StrategyRevisionRequest | null;
    currentWork: WorkDescriptor | null;
    waitCondition: WaitCondition | null;
    blocker: ChangeRunBlocker | null;
    tasks?: readonly SpecificationTask[];
    workspaceIntent?: ExecutionWorkspaceIntent | null;
    buildProtocol?: BuildProtocolState | null;
    mode?: null;
    openApprovalDigest?: `sha256:${string}` | null;
    openApprovalInvalidated?: boolean | null;
    planningDigest?: `sha256:${string}` | null;
    adoptedCompletionClaimDigest?: `sha256:${string}` | null;
    verificationInput?: VerificationInput | null;
    verificationInvalidation?: VerificationInvalidation | null;
    archiveDeliveryInput?: ArchiveDeliveryInput | null;
    specificationClosure?: SpecificationClosureResult | null;
    publicationReceipt?: PublicationReceipt | null;
  };
  preserveCheckEpoch?: boolean;
}): { snapshot: ChangeLifecycleSnapshot; fact: ChangeLifecycleTransitionFact } {
  assertChangeLifecycleSnapshot(options.current);
  if (
    options.current.definition.id !== options.definition.id ||
    options.current.definition.version !== options.definition.version
  ) {
    throw new Error('Change lifecycle definition identity does not match the Run snapshot');
  }
  const matches = options.definition.transitions.filter(
    (candidate) => candidate.id === options.transitionId,
  );
  if (matches.length !== 1) {
    throw new Error(`Lifecycle transition must resolve exactly once: ${options.transitionId}`);
  }
  const transition = matches[0]!;
  if (
    transition.from.phase !== options.current.phase ||
    !transition.from.statuses.includes(options.current.status)
  ) {
    throw new Error(
      `Lifecycle transition ${transition.id} is not valid from ${options.current.phase}/${options.current.status}`,
    );
  }
  if (!options.definition.phases.some((entry) => entry.phase === transition.to.phase)) {
    throw new Error(`Lifecycle transition ${transition.id} targets an undeclared phase`);
  }
  if (!options.preserveCheckEpoch && options.current.checkEpoch === Number.MAX_SAFE_INTEGER) {
    throw new Error('Change lifecycle checkEpoch cannot overflow');
  }
  const snapshot: ChangeLifecycleSnapshot = {
    ...structuredClone(options.current),
    revision: options.current.revision + 1,
    checkEpoch: options.preserveCheckEpoch
      ? options.current.checkEpoch
      : options.current.checkEpoch + 1,
    phase: transition.to.phase,
    status: transition.to.status,
    currentWork: structuredClone(options.next.currentWork),
    waitCondition: structuredClone(options.next.waitCondition),
    blocker: structuredClone(options.next.blocker),
    ...(options.next.tasks ? { tasks: structuredClone(options.next.tasks) } : {}),
  };
  if (options.next.workspaceIntent === null) delete snapshot.workspaceIntent;
  if (options.next.strategyProposal === null) delete snapshot.strategyProposal;
  if (options.next.strategyRevisionRequest === null) delete snapshot.strategyRevisionRequest;
  else if (options.next.strategyRevisionRequest)
    snapshot.strategyRevisionRequest = structuredClone(options.next.strategyRevisionRequest);
  else if (options.next.strategyProposal)
    snapshot.strategyProposal = structuredClone(options.next.strategyProposal);
  else if (options.next.workspaceIntent) {
    snapshot.workspaceIntent = structuredClone(options.next.workspaceIntent);
  }
  if (options.next.mode === null) delete snapshot.mode;
  if (options.next.buildProtocol === null) delete snapshot.buildProtocol;
  else if (options.next.buildProtocol) {
    snapshot.buildProtocol = structuredClone(options.next.buildProtocol);
  }
  if (options.next.planningDigest === null) delete snapshot.planningDigest;
  else if (options.next.planningDigest) snapshot.planningDigest = options.next.planningDigest;
  if (options.next.adoptedCompletionClaimDigest === null) {
    delete snapshot.adoptedCompletionClaimDigest;
  } else if (options.next.adoptedCompletionClaimDigest) {
    snapshot.adoptedCompletionClaimDigest = options.next.adoptedCompletionClaimDigest;
  }
  if (options.next.openApprovalDigest === null) delete snapshot.openApprovalDigest;
  else if (options.next.openApprovalDigest) {
    snapshot.openApprovalDigest = options.next.openApprovalDigest;
  }
  if (options.next.openApprovalInvalidated === null) delete snapshot.openApprovalInvalidated;
  else if (options.next.openApprovalInvalidated !== undefined) {
    snapshot.openApprovalInvalidated = options.next.openApprovalInvalidated;
  }
  if (options.next.verificationInput === null) delete snapshot.verificationInput;
  else if (options.next.verificationInput) {
    snapshot.verificationInput = structuredClone(options.next.verificationInput);
  }
  if (options.next.verificationInvalidation === null) delete snapshot.verificationInvalidation;
  else if (options.next.verificationInvalidation) {
    snapshot.verificationInvalidation = structuredClone(options.next.verificationInvalidation);
  }
  if (options.next.archiveDeliveryInput === null) delete snapshot.archiveDeliveryInput;
  else if (options.next.archiveDeliveryInput) {
    snapshot.archiveDeliveryInput = structuredClone(options.next.archiveDeliveryInput);
  }
  if (options.next.specificationClosure === null) delete snapshot.specificationClosure;
  else if (options.next.specificationClosure) {
    snapshot.specificationClosure = structuredClone(options.next.specificationClosure);
  }
  if (options.next.publicationReceipt === null) delete snapshot.publicationReceipt;
  else if (options.next.publicationReceipt) {
    snapshot.publicationReceipt = structuredClone(options.next.publicationReceipt);
  }
  return transitionResult(options.current, snapshot, transition.id);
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
  if (current.protocol === 'tasks-v1' && ['shape', 'build'].includes(current.phase))
    throw new Error('Legacy observations cannot advance Shape or Tasks');
  if (observation.kind === 'open-repair-required') {
    if (
      current.phase === 'open' &&
      current.status === 'running' &&
      current.currentWork?.workId === observation.work.workId &&
      current.currentWork.checkEpoch === observation.work.checkEpoch
    ) {
      return { snapshot: structuredClone(current), fact: null };
    }
    if (observation.expectedRevision !== current.revision) {
      throw new Error('Open repair observation belongs to a stale lifecycle revision');
    }
    if (
      current.phase !== 'open' ||
      !['running', 'waiting', 'blocked'].includes(current.status) ||
      observation.work.phase !== 'open' ||
      observation.work.kind !== 'change.intake' ||
      observation.work.checkEpoch !== current.checkEpoch + 1 ||
      observation.work.inputDigest !== observation.inputDigest ||
      observation.evidenceIds.length === 0
    ) {
      throw new Error(`Open repair is not valid from ${current.phase}/${current.status}`);
    }
    const reduced = applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'open.repair-required',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        openApprovalDigest: null,
        openApprovalInvalidated: true,
      },
    });
    return {
      snapshot: reduced.snapshot,
      fact: {
        ...reduced.fact,
        openRepair: {
          source: observation.source,
          reasonCode: observation.reasonCode,
          previousCheckEpoch: current.checkEpoch,
          nextCheckEpoch: reduced.snapshot.checkEpoch,
          evidenceIds: [...observation.evidenceIds],
        },
      },
    };
  }
  if (observation.kind === 'open-work-ready') {
    if (
      current.phase !== 'open' ||
      !['running', 'waiting', 'blocked'].includes(current.status) ||
      current.currentWork !== null ||
      observation.work.phase !== 'open' ||
      observation.work.kind !== 'change.intake'
    ) {
      throw new Error(`Open Work dispatch is not valid from ${current.phase}/${current.status}`);
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'open.work-ready',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        openApprovalInvalidated: true,
      },
    });
  }
  if (observation.kind === 'open-workspace-intent-selected') {
    const wait = current.waitCondition;
    if (
      current.phase !== 'open' ||
      current.status !== 'waiting' ||
      wait?.kind !== 'human-decision' ||
      wait.requestId !== observation.requestId ||
      wait.proposalDigest !== observation.proposalDigest ||
      observation.intent.workspaceId !== current.identity.workspaceId ||
      observation.intent.changeId !== current.identity.changeId ||
      !observation.actorId.trim()
    ) {
      throw new Error('Workspace intent selection does not match the Open Human Decision');
    }
    if (current.workspaceIntent) {
      if (current.workspaceIntent.semanticDigest !== observation.intent.semanticDigest) {
        throw new Error('Open approval cannot replace the selected Workspace intent');
      }
      return { snapshot: structuredClone(current), fact: null };
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'open.intent-selected',
      next: {
        currentWork: null,
        waitCondition: wait,
        blocker: null,
        workspaceIntent: observation.intent,
      },
    });
  }
  if (observation.kind === 'open-gate') {
    if (current.phase !== 'open' || !['running', 'waiting', 'blocked'].includes(current.status)) {
      throw new Error(`Open gate is not valid from ${current.phase}/${current.status}`);
    }
    if (observation.result === 'approved') {
      if (!current.workspaceIntent) {
        throw new Error('Approved Open gate requires a trusted Execution Workspace intent');
      }
      if (current.mode === 'hotfix') {
        const build = observation.hotfixBuild;
        const work = observation.work;
        if (
          !build ||
          build.protocol.currentAction !== 'configure' ||
          build.protocol.strategy.executionMode !== 'autonomous' ||
          build.protocol.strategy.tddMode !== 'direct' ||
          work?.kind !== 'build.configure' ||
          work.phase !== 'build' ||
          work.strategyId !== build.protocol.strategy.strategyId
        ) {
          throw new Error(
            'Approved Hotfix Open gate requires the Runtime-selected Build Configure Work',
          );
        }
        return applyChangeLifecycleTransition({
          definition: options.definition,
          current,
          transitionId: 'open.hotfix-approved',
          next: {
            currentWork: work,
            waitCondition: null,
            blocker: null,
            openApprovalDigest: observation.inputDigest,
            openApprovalInvalidated: null,
            planningDigest: build.protocol.planningDigest,
            buildProtocol: build.protocol,
            tasks: build.tasks,
          },
        });
      }
      if (
        !observation.work ||
        observation.work.phase !== 'design' ||
        observation.work.kind !== 'specification.plan'
      ) {
        throw new Error('Approved Open gate requires the Runtime-selected Design Work');
      }
      return applyChangeLifecycleTransition({
        definition: options.definition,
        current,
        transitionId: 'open.approved',
        next: {
          currentWork: observation.work,
          waitCondition: null,
          blocker: null,
          openApprovalDigest: observation.inputDigest,
          openApprovalInvalidated: null,
        },
      });
    }
    if (observation.result === 'waiting') {
      if (!observation.requestId?.trim() || !observation.proposalDigest) {
        throw new Error('Waiting Open gate requires a Human Decision request identity');
      }
      const waitCondition: HumanDecisionWaitCondition = {
        schemaVersion: 1,
        waitId: `open-approval:${observation.requestId}`,
        presentationHost: observation.presentationHost ?? 'other',
        kind: 'human-decision',
        reason: observation.reason,
        inputDigest: observation.inputDigest,
        requestId: observation.requestId,
        proposalDigest: observation.proposalDigest,
      };
      if (
        current.status === 'waiting' &&
        current.waitCondition?.kind === 'human-decision' &&
        current.waitCondition.waitId === waitCondition.waitId &&
        current.waitCondition.inputDigest === waitCondition.inputDigest
      ) {
        return { snapshot: structuredClone(current), fact: null };
      }
      return applyChangeLifecycleTransition({
        definition: options.definition,
        current,
        transitionId: 'open.await-approval',
        next: {
          currentWork: null,
          waitCondition,
          blocker: null,
          openApprovalDigest: null,
          openApprovalInvalidated: null,
        },
      });
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'open.invalid',
      next: {
        currentWork: null,
        waitCondition: null,
        blocker: {
          code: 'open.planning-invalid',
          message: observation.reason,
          evidenceIds: [...observation.evidenceIds],
          sinceRevision: current.revision + 1,
        },
        openApprovalDigest: null,
      },
    });
  }
  if (observation.kind === 'planning-authority-invalidated') {
    if (
      observation.expectedRevision !== current.revision ||
      observation.fromPhase !== current.phase
    ) {
      throw new Error('Planning authority observation belongs to a stale lifecycle revision');
    }
    if (!['build', 'verify', 'archive'].includes(current.phase)) {
      throw new Error(
        `Planning authority invalidation is not valid from ${current.phase}/${current.status}`,
      );
    }
    if (
      current.phase === 'verify' &&
      current.status === 'waiting' &&
      (current.waitCondition?.kind !== 'human-decision' || !current.waitCondition.verifyRepair)
    )
      throw new Error('Verify planning drift cannot consume an unrelated wait');
    if (!current.planningDigest) {
      throw new Error('Active later-phase Work has no approved planning digest');
    }
    if (
      observation.work.phase !== 'design' ||
      observation.work.kind !== 'specification.plan' ||
      observation.work.checkEpoch !== current.checkEpoch + 1
    ) {
      throw new Error('Planning authority invalidation requires the next Design Work');
    }
    const supersededPlanningDigest = current.planningDigest;
    const supersededWorkId = current.currentWork?.workId ?? null;
    const supersededTaskRevisions = (current.tasks ?? []).map((task) => task.taskRevision).sort();
    const buildProtocol = current.buildProtocol
      ? suspendBuildProtocolForDesign(current.buildProtocol, {
          observedPlanningDigest: observation.inputDigest,
          reasonCode:
            observation.invalidationKind === 'semantic'
              ? 'semantic-drift'
              : 'approval-authority-drift',
          invalidatedIdentities: [
            observation.invalidationKind === 'semantic'
              ? 'planning-semantic'
              : 'approval-authority',
          ],
        })
      : undefined;
    const reduced = applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId:
        current.phase === 'build'
          ? 'build.semantic-plan-drift'
          : current.phase === 'verify'
            ? 'verify.semantic-plan-drift'
            : 'archive.planning-drift',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        buildProtocol: buildProtocol ?? null,
        planningDigest: null,
        verificationInput: null,
        verificationInvalidation: null,
        archiveDeliveryInput: null,
        specificationClosure: null,
        publicationReceipt: null,
      },
    });
    const invalidationScope = runtimeInvalidationScope([
      observation.invalidationKind === 'semantic' ? 'planning-semantic' : 'approval-authority',
    ]);
    reduced.fact.invalidation = {
      kind: 'planning-authority-invalidated',
      invalidationKind: observation.invalidationKind,
      classification: observation.invalidationKind,
      disposition: 'invalidate',
      scope: 'exact',
      continuation: 'design',
      retainedCount: invalidationScope.retainedIdentities.length,
      invalidatedCount: invalidationScope.invalidatedIdentities.length,
      protocolDisposition: buildProtocol ? 'suspended' : 'none',
      completionBeforeCount: current.buildProtocol?.packageCompletions.length ?? 0,
      supersededPlanningDigest,
      observedPlanningDigest: observation.inputDigest,
      supersededWorkId,
      supersededTaskRevisions,
      evidenceIds: [...observation.evidenceIds],
    };
    return reduced;
  }
  if (observation.kind === 'strategy-revision-requested') {
    if (current.strategyRevisionRequest?.requestId === observation.request.requestId)
      return { snapshot: structuredClone(current), fact: null };
    const prior =
      current.buildProtocol?.strategy ??
      current.strategyProposal?.strategy ??
      current.strategyRevisionRequest?.baselineStrategy;
    if (
      (!['design', 'build', 'verify'].includes(current.phase) &&
        !(
          observation.upgradeHotfix &&
          current.phase === 'archive' &&
          !current.specificationClosure
        )) ||
      Boolean(observation.upgradeHotfix) !== (current.mode === 'hotfix') ||
      ['completed', 'failed', 'migration_required'].includes(current.status) ||
      !prior ||
      prior.semanticDigest !== observation.request.priorStrategyDigest ||
      observation.work.kind !== 'specification.plan' ||
      observation.work.phase !== 'design' ||
      observation.work.checkEpoch !== current.checkEpoch + 1
    )
      throw new Error(
        'Strategy revision requires a current nonterminal strategy and the next Design Work',
      );
    const protocol = current.buildProtocol;
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: `${current.phase}.strategy-revision-requested`,
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        strategyProposal: null,
        strategyRevisionRequest: observation.request,
        ...(observation.upgradeHotfix ? { mode: null } : {}),
        planningDigest: null,
        verificationInput: null,
        verificationInvalidation: null,
        archiveDeliveryInput: null,
        buildProtocol:
          protocol && protocol.status !== 'suspended-for-design'
            ? suspendBuildProtocolForDesign(protocol, {
                observedPlanningDigest: protocol.planningDigest,
                reasonCode: 'strategy-revision-requested',
                invalidatedIdentities: ['build-strategy'],
              })
            : (protocol ?? null),
      },
    });
  }
  if (observation.kind === 'design-work-ready') {
    if (
      current.phase !== 'design' ||
      !['running', 'waiting', 'blocked'].includes(current.status) ||
      (current.currentWork !== null && observation.replacesWorkId !== current.currentWork.workId) ||
      observation.work.phase !== 'design' ||
      observation.work.kind !== 'specification.plan' ||
      observation.work.checkEpoch !== current.checkEpoch + 1
    ) {
      throw new Error(`Design Work dispatch is not valid from ${current.phase}/${current.status}`);
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: observation.replacesWorkId ? 'design.work-repaired' : 'design.work-ready',
      next: {
        strategyProposal: null,
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
      },
    });
  }
  if (observation.kind === 'build-binding-accepted') {
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      current.currentWork?.kind !== 'build.configure' ||
      !current.buildProtocol ||
      current.buildProtocol.currentAction !== 'configure' ||
      observation.work.phase !== 'build' ||
      observation.work.kind !== 'build.plan'
    ) {
      throw new Error('Execution Binding acceptance requires the active Configure Action');
    }
    const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
      kind: 'binding-accepted',
      binding: observation.binding,
    });
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.binding-accepted',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        buildProtocol,
      },
    });
  }
  if (observation.kind === 'workspace-intent-revision-required') {
    const existingWait = current.waitCondition;
    if (
      current.phase === 'open' &&
      current.status === 'waiting' &&
      existingWait?.kind === 'human-decision' &&
      existingWait.waitId === `workspace-intent:${observation.requestId}` &&
      existingWait.requestId === observation.requestId &&
      existingWait.proposalDigest === observation.proposalDigest &&
      existingWait.workspaceIntentRevision?.errorCode === observation.errorCode &&
      existingWait.workspaceIntentRevision.previousIsolation === observation.previousIsolation
    ) {
      return { snapshot: structuredClone(current), fact: null };
    }
    const protocol = current.buildProtocol;
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      current.currentWork?.kind !== 'build.configure' ||
      !current.workspaceIntent ||
      !protocol ||
      protocol.currentAction !== 'configure' ||
      protocol.binding ||
      protocol.plan ||
      protocol.packageCompletions.length > 0 ||
      !observation.requestId.trim() ||
      !observation.reason.trim() ||
      !observation.errorCode.trim() ||
      observation.previousIsolation !== current.workspaceIntent.isolation
    ) {
      throw new Error(
        'Workspace intent revision requires an unapproved active Build Configure Action',
      );
    }
    const reduced = applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.workspace-intent-revision-required',
      next: {
        currentWork: null,
        waitCondition: {
          schemaVersion: 1,
          kind: 'human-decision',
          waitId: `workspace-intent:${observation.requestId}`,
          requestId: observation.requestId,
          proposalDigest: observation.proposalDigest,
          inputDigest: observation.proposalDigest,
          reason: observation.reason,
          workspaceIntentRevision: {
            errorCode: observation.errorCode,
            previousIsolation: observation.previousIsolation,
            evidenceIds: [...observation.evidenceIds],
          },
        },
        blocker: null,
        tasks: [],
        workspaceIntent: null,
        buildProtocol: null,
        planningDigest: null,
        adoptedCompletionClaimDigest: null,
        verificationInput: null,
        verificationInvalidation: null,
        archiveDeliveryInput: null,
        specificationClosure: null,
        publicationReceipt: null,
      },
    });
    reduced.fact.workspaceIntentRevision = {
      errorCode: observation.errorCode,
      previousIsolation: observation.previousIsolation,
    };
    return reduced;
  }
  if (observation.kind === 'workspace-intent-revised') {
    const wait = current.waitCondition;
    const revision = wait?.kind === 'human-decision' ? wait.workspaceIntentRevision : undefined;
    if (
      current.phase !== 'open' ||
      current.status !== 'waiting' ||
      wait?.kind !== 'human-decision' ||
      !wait.waitId.startsWith('workspace-intent:') ||
      wait.requestId !== observation.requestId ||
      wait.proposalDigest !== observation.proposalDigest ||
      !revision ||
      current.workspaceIntent ||
      current.buildProtocol ||
      observation.intent.workspaceId !== current.identity.workspaceId ||
      observation.intent.changeId !== current.identity.changeId ||
      observation.work.phase !== 'design' ||
      observation.work.kind !== 'specification.plan' ||
      !observation.actorId.trim()
    ) {
      throw new Error('Workspace intent revision does not match the current Human Decision');
    }
    const reduced = applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'open.workspace-intent-revised',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        workspaceIntent: observation.intent,
      },
    });
    reduced.fact.workspaceIntentRevision = {
      errorCode: revision.errorCode,
      previousIsolation: revision.previousIsolation,
      nextIsolation: observation.intent.isolation,
    };
    return reduced;
  }
  if (observation.kind === 'build-binding-retry-required') {
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      (current.currentWork !== null && current.currentWork.kind !== 'build.configure') ||
      !current.buildProtocol ||
      current.buildProtocol.currentAction !== 'configure' ||
      observation.work.phase !== 'build' ||
      observation.work.kind !== 'build.configure' ||
      !observation.reason.trim()
    ) {
      throw new Error('Execution Binding retry requires the active Configure Action');
    }
    const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
      kind: 'retry',
      action: 'configure',
    });
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.binding-retry',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        buildProtocol,
      },
    });
  }
  if (observation.kind === 'build-binding-revalidation-required') {
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      !current.buildProtocol?.binding ||
      current.buildProtocol.currentAction === 'configure' ||
      observation.work.phase !== 'build' ||
      observation.work.kind !== 'build.configure' ||
      !observation.reason.trim()
    ) {
      throw new Error('Execution Binding drift requires an accepted non-Configure Build Action');
    }
    const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
      kind: 'binding-revalidation-required',
      reasonCode: observation.reasonCode,
    });
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.binding-revalidation-required',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        buildProtocol,
      },
    });
  }
  if (observation.kind === 'build-plan-retry-required') {
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      (current.currentWork !== null && current.currentWork.kind !== 'build.plan') ||
      !current.buildProtocol ||
      current.buildProtocol.currentAction !== 'plan' ||
      observation.work.phase !== 'build' ||
      observation.work.kind !== 'build.plan' ||
      !observation.reason.trim()
    ) {
      throw new Error('Build Plan retry requires the active Plan Action');
    }
    const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
      kind: 'retry',
      action: 'plan',
    });
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.plan-retry',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        buildProtocol,
      },
    });
  }
  if (observation.kind === 'work-execution-migration-required') {
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      !['build.plan', 'build.check'].includes(current.currentWork?.kind ?? '') ||
      !observation.reason.trim()
    ) {
      throw new Error('Work execution migration is not valid from the current lifecycle state');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId:
        current.currentWork?.kind === 'build.check'
          ? 'build.check-work-execution-migration-required'
          : 'build.work-execution-migration-required',
      next: {
        currentWork: null,
        waitCondition: null,
        blocker: {
          code: 'work-execution.migration-required',
          message: observation.reason,
          evidenceIds: [...observation.evidenceIds],
          sinceRevision: current.revision + 1,
        },
      },
    });
  }
  if (observation.kind === 'build-plan-accepted') {
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      current.currentWork?.kind !== 'build.plan' ||
      !current.buildProtocol ||
      current.buildProtocol.currentAction !== 'plan'
    ) {
      throw new Error('Accepted Build Plan does not match the active Plan Action');
    }
    const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
      kind: 'plan-accepted',
      plan: observation.plan,
      workspaceCheckpoint: observation.workspaceCheckpoint,
      ...(observation.retentionInvalidation
        ? { retentionInvalidation: observation.retentionInvalidation }
        : {}),
    });
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.plan-accepted',
      next: {
        currentWork: null,
        waitCondition: null,
        blocker: null,
        verificationInvalidation: null,
        buildProtocol,
      },
    });
  }
  if (observation.kind === 'build-plan-evidence-accepted') {
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      current.currentWork !== null ||
      !current.buildProtocol ||
      current.buildProtocol.currentAction !== 'plan-evidence'
    ) {
      throw new Error('Plan Evidence does not match the active Runtime validator Action');
    }
    const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
      kind: 'plan-evidence-accepted',
      evidence: observation.evidence,
    });
    const expectedKind = buildProtocol.currentAction === 'check' ? 'build.check' : 'build.execute';
    if (observation.work.kind !== expectedKind) {
      throw new Error('Plan Evidence produced a Work outside the Runtime-selected Action');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.plan-evidence-accepted',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        buildProtocol,
      },
    });
  }
  if (observation.kind === 'build-plan-approval-required') {
    const authorizationExpansion = current.buildProtocol?.authorizationEnvelope
      ? compareBuildPlanAuthorizationEnvelope(
          current.buildProtocol.authorizationEnvelope,
          current.buildProtocol.plan!,
        )
      : null;
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      current.currentWork !== null ||
      !current.buildProtocol ||
      current.buildProtocol.currentAction !== 'plan-evidence' ||
      !(
        observation.evidence.risk.level === 'high' ||
        authorizationExpansion?.requiresDecision === true
      ) ||
      observation.evidence.planDigest !== current.buildProtocol.plan?.digest
    ) {
      throw new Error('Plan approval wait does not match the active Plan Evidence');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.plan-approval-required',
      next: {
        currentWork: null,
        waitCondition: {
          schemaVersion: 1,
          kind: 'human-decision',
          waitId: `build-plan:${observation.requestId}`,
          requestId: observation.requestId,
          proposalDigest: observation.evidence.validationDigest,
          inputDigest: observation.evidence.validationDigest,
          reason: observation.reason,
        },
        blocker: null,
      },
    });
  }
  if (observation.kind === 'build-plan-decision') {
    const wait = current.waitCondition;
    if (
      current.phase !== 'build' ||
      current.status !== 'waiting' ||
      wait?.kind !== 'human-decision' ||
      !wait.waitId.startsWith('build-plan:') ||
      wait.requestId !== observation.requestId ||
      wait.proposalDigest !== observation.proposalDigest ||
      observation.evidence.validationDigest !== observation.proposalDigest ||
      !current.buildProtocol ||
      !observation.actorId.trim()
    ) {
      throw new Error('Plan decision does not match the active Human Decision');
    }
    const buildProtocol = advanceBuildProtocol(
      current.buildProtocol,
      observation.decision === 'approve'
        ? {
            kind: 'plan-evidence-accepted',
            evidence: observation.evidence,
            approvedAuthorizationEnvelopeDigest: observation.evidence.authorizationEnvelope.digest,
          }
        : { kind: 'plan-rejected' },
    );
    const expectedKind =
      observation.decision === 'approve'
        ? buildProtocol.currentAction === 'check'
          ? 'build.check'
          : 'build.execute'
        : 'build.plan';
    if (observation.work.kind !== expectedKind) {
      throw new Error('Plan decision Work does not match the Runtime-selected Action');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId:
        observation.decision === 'approve' ? 'build.plan-approved' : 'build.plan-rejected',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        buildProtocol,
      },
    });
  }
  if (observation.kind === 'runtime-output-cleanup-observed') {
    const protocol = current.buildProtocol;
    const work = current.currentWork;
    if (
      !protocol ||
      work?.kind !== 'build.execute' ||
      observation.work.kind !== work.kind ||
      observation.work.bindingId !== work.bindingId ||
      observation.work.planId !== work.planId ||
      observation.work.planRevision !== work.planRevision ||
      observation.work.packageId !== work.packageId ||
      observation.work.workId === work.workId ||
      observation.work.checkEpoch !== current.checkEpoch + 1
    ) {
      throw new Error('Runtime output cleanup must reissue the same pending Build package');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.runtime-output-cleanup-accepted',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        buildProtocol: advanceBuildProtocol(protocol, observation),
      },
    });
  }
  if (observation.kind === 'build-read-inputs-reobserved') {
    if (
      !current.buildProtocol ||
      current.phase !== 'build' ||
      current.waitCondition ||
      current.blocker
    ) {
      throw new Error('Build input recovery requires a settled active Build');
    }
    const buildProtocol = advanceBuildProtocol(current.buildProtocol, observation);
    const done = new Set(buildProtocol.packageCompletions.map(({ packageId }) => packageId));
    const ready = buildProtocol.plan!.packages.find(
      (entry) =>
        !done.has(entry.packageId) && entry.dependsOn.every((dependency) => done.has(dependency)),
    );
    if (
      !ready ||
      observation.work.kind !== 'build.execute' ||
      observation.work.packageId !== ready.packageId ||
      observation.work.bindingId !== buildProtocol.binding?.bindingId ||
      observation.work.planId !== buildProtocol.plan?.planId ||
      observation.work.checkEpoch !== current.checkEpoch + 1
    ) {
      throw new Error('Build input recovery Work must match the next ready package');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.read-inputs-reobserved',
      next: { currentWork: observation.work, waitCondition: null, blocker: null, buildProtocol },
    });
  }
  if (observation.kind === 'build-package-completed') {
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      current.currentWork?.kind !== 'build.execute' ||
      current.currentWork.packageId !== observation.completion.packageId ||
      !current.buildProtocol ||
      current.buildProtocol.currentAction !== 'execute'
    ) {
      throw new Error('Package completion does not match the active Execute Work');
    }
    const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
      kind: 'package-completed',
      completion: observation.completion,
      ...(observation.retentionInvalidation
        ? { retentionInvalidation: observation.retentionInvalidation }
        : {}),
      workspaceCheckpoint: observation.workspaceCheckpoint,
    });
    const expectedKind = buildProtocol.currentAction === 'check' ? 'build.check' : 'build.execute';
    const completed = new Set(buildProtocol.packageCompletions.map((item) => item.packageId));
    const pending = readyBuildPackage(buildProtocol.plan!, completed);
    const invalid = pending && invalidPackageScope(pending.packageKey, pending.writeScopes);
    if (invalid ? observation.work !== null : observation.work?.kind !== expectedKind) {
      throw new Error('Runtime-selected Work does not match the next Build Action');
    }
    const previousTasks = current.tasks ?? [];
    if (
      observation.tasks.length !== previousTasks.length ||
      observation.tasks.some((task, index) => {
        const previous = previousTasks[index];
        return (
          !previous ||
          task.taskId !== previous.taskId ||
          task.taskRevision !== previous.taskRevision ||
          (previous.status === 'completed' && task.status !== 'completed')
        );
      })
    ) {
      throw new Error('Package completion changed the approved Task authority');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.package-completed',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        tasks: observation.tasks,
        // Preserve the original contracts and envelope. A replacement Plan
        // retains matching completions and still needs approval for expansion.
        buildProtocol: invalid
          ? { ...buildProtocol, currentAction: 'plan', planEvidence: null }
          : buildProtocol,
      },
    });
  }
  if (observation.kind === 'build-check-accepted') {
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      current.currentWork?.kind !== 'build.check' ||
      !current.buildProtocol ||
      current.buildProtocol.currentAction !== 'check'
    ) {
      throw new Error('Build Check acceptance does not match the active Check Action');
    }
    const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
      kind: 'check-accepted',
      evidence: observation.evidence,
    });
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.verification-blocked',
      next: {
        currentWork: null,
        waitCondition: null,
        blocker: {
          code: 'verification-input-pending',
          message: 'Build Check passed. Prepare the current Verify Profile to continue.',
          evidenceIds: [observation.evidence.evidenceId],
          sinceRevision: current.revision + 1,
        },
        buildProtocol,
        verificationInput: null,
        verificationInvalidation: null,
      },
    });
  }
  if (observation.kind === 'build-verification-ready') {
    if (
      current.phase !== 'build' ||
      current.status !== 'blocked' ||
      current.currentWork !== null ||
      current.blocker?.code !== 'verification-input-pending' ||
      current.buildProtocol?.status !== 'ready-for-verify' ||
      current.buildProtocol.checkEvidence?.evidenceId !== observation.buildCheckEvidenceId ||
      observation.work.kind !== 'evidence.verify' ||
      observation.work.inputDigest !== observation.verificationInput.digest
    ) {
      throw new Error('Verification input does not match the accepted Build Check');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.validated',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        verificationInput: observation.verificationInput,
      },
    });
  }
  if (observation.kind === 'build-check-rejected') {
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      current.currentWork?.kind !== 'build.check' ||
      observation.evidence.accepted ||
      observation.work.kind !== 'build.plan' ||
      observation.work.checkEpoch !== current.checkEpoch + 1 ||
      !current.buildProtocol ||
      current.buildProtocol.currentAction !== 'check'
    ) {
      throw new Error('Build Check rejection does not match the active Check Action');
    }
    assertBuildCheckEvidenceCurrent(current.buildProtocol, observation.evidence);
    const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
      kind: 'revision-required',
      invalidation: observation.invalidation,
    });
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.check-rejected',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        buildProtocol,
        verificationInput: null,
        verificationInvalidation: null,
        archiveDeliveryInput: null,
        specificationClosure: null,
        publicationReceipt: null,
      },
    });
  }
  if (observation.kind === 'build-retry-exhausted') {
    if (
      current.phase !== 'build' ||
      current.status !== 'running' ||
      current.currentWork?.workId !== observation.workId ||
      observation.attempt < 1
    ) {
      throw new Error('Build retry exhaustion does not match the active Work');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'build.retry-exhausted',
      next: {
        currentWork: null,
        waitCondition: null,
        blocker: {
          code: 'build.retry-exhausted',
          message: observation.reason,
          evidenceIds: [`attempt:${observation.attempt}`],
          sinceRevision: current.revision + 1,
        },
      },
    });
  }
  if (observation.kind === 'verify-gate-satisfied') {
    if (current.phase !== 'verify' || current.status !== 'running') {
      throw new Error(`Verify Gate is not valid from ${current.phase}/${current.status}`);
    }
    const work = current.currentWork;
    const verification = current.verificationInput;
    if (
      !work ||
      work.kind !== 'evidence.verify' ||
      work.workId !== observation.workId ||
      work.inputDigest !== observation.inputDigest ||
      !verification ||
      verification.digest !== observation.inputDigest ||
      verification.schemaVersion !== 4 ||
      verification.evidenceProfile.fingerprintDigest !== observation.evidenceInputFingerprint
    ) {
      throw new Error('Satisfied Verify Gate does not match the active verification input');
    }
    if (!observation.attemptId.trim() || !observation.bundleId.trim()) {
      throw new Error('Satisfied Verify Gate requires Evidence attempt and Bundle identities');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'verify.satisfied',
      next: {
        currentWork: null,
        waitCondition: null,
        blocker: null,
        ...(current.buildProtocol
          ? { buildProtocol: { ...current.buildProtocol, verifyRepair: null } }
          : {}),
      },
    });
  }
  if (observation.kind === 'verify-repair-decision-required') {
    const { wait } = observation;
    const protocol = current.buildProtocol;
    const broadRepair =
      wait.verifyRepair.reasonCode === 'all-completions-affected' &&
      protocol &&
      protocol.packageCompletions.length > 1 &&
      protocol.packageCompletions.every(({ packageId }) =>
        wait.verifyRepair.affectedPackageIds.includes(packageId),
      );
    if (
      current.phase !== 'verify' ||
      current.currentWork?.kind !== 'evidence.verify' ||
      current.currentWork.workId !== observation.workId ||
      current.currentWork.inputDigest !== wait.inputDigest ||
      current.checkEpoch !== observation.checkEpoch ||
      current.revision !== observation.expectedRevision ||
      (!broadRepair && !protocol?.verifyRepair) ||
      protocol?.verifyRepair?.source.attemptId === wait.verifyRepair.attemptId
    )
      throw new Error('Verify repair wait does not match the failed Verify checkpoint');
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'verify.await-repair-decision',
      preserveCheckEpoch: true,
      next: { currentWork: current.currentWork, waitCondition: wait, blocker: null },
    });
  }
  if (observation.kind === 'verify-gate-rejected') {
    if (current.phase !== 'verify' || !['running', 'blocked'].includes(current.status)) {
      throw new Error(`Verify rejection is not valid from ${current.phase}/${current.status}`);
    }
    const work = current.currentWork;
    const verification = current.verificationInput;
    if (
      !work ||
      work.kind !== 'evidence.verify' ||
      work.workId !== observation.workId ||
      work.inputDigest !== observation.inputDigest ||
      !verification ||
      verification.digest !== observation.inputDigest
    ) {
      throw new Error('Verify rejection does not match the active verification input');
    }
    if (!observation.attemptId.trim() || !observation.reason.trim()) {
      throw new Error('Verify rejection requires Attempt identity and reason');
    }
    if (observation.checkEpoch !== current.checkEpoch) {
      throw new Error('Verify rejection belongs to a stale checkEpoch');
    }
    if (observation.result !== 'implementation-failure') {
      const retryInput = observation.verificationInput;
      if (
        !retryInput ||
        observation.work.phase !== 'verify' ||
        observation.work.kind !== 'evidence.verify' ||
        observation.work.inputDigest !== retryInput.digest ||
        retryInput.runId !== verification.runId
      ) {
        throw new Error('Evidence retry must recreate the active Verify Work');
      }
      return applyChangeLifecycleTransition({
        definition: options.definition,
        current,
        transitionId: 'verify.retry',
        next: {
          currentWork: observation.work,
          waitCondition: null,
          blocker: null,
          verificationInput: retryInput,
        },
      });
    }
    if (
      observation.work.phase !== 'build' ||
      observation.work.kind !== 'build.plan' ||
      !observation.invalidation ||
      !current.buildProtocol ||
      !observation.tasks ||
      canonicalJson(
        observation.tasks.map(({ taskId, taskRevision, status }) => ({
          taskId,
          taskRevision,
          status,
        })),
      ) !==
        canonicalJson(
          (current.tasks ?? []).map(({ taskId, taskRevision, status }) => ({
            taskId,
            taskRevision,
            status,
          })),
        )
    ) {
      throw new Error('Implementation failure requires a Runtime-selected Build Plan revision');
    }
    const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
      kind: 'revision-required',
      invalidation: observation.invalidation,
    });
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'verify.failed',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        tasks: observation.tasks,
        buildProtocol,
        verificationInput: null,
        verificationInvalidation: {
          schemaVersion: 1,
          kind: 'implementation-drift',
          priorInputDigest: observation.inputDigest,
          evidenceInputFingerprint: observation.evidenceInputFingerprint,
          attemptId: observation.attemptId,
          bundleId: observation.bundleId,
          reason: observation.reason,
        },
      },
    });
  }
  if (observation.kind === 'archive-reverify-required') {
    const beforePreflight = current.currentWork === null && !current.archiveDeliveryInput;
    const frozenSpecificationClose =
      current.currentWork?.kind === 'specification.close' &&
      current.archiveDeliveryInput !== undefined &&
      current.currentWork.inputDigest === current.archiveDeliveryInput.digest;
    if (
      current.phase !== 'archive' ||
      current.status !== 'running' ||
      (!beforePreflight && !frozenSpecificationClose) ||
      current.specificationClosure ||
      current.publicationReceipt ||
      observation.work.phase !== 'verify' ||
      observation.work.kind !== 'evidence.verify' ||
      observation.work.inputDigest !== observation.verificationInput.digest
    ) {
      throw new Error('Archive may reverify only before closure or publication side effects');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'archive.reverify',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        verificationInput: observation.verificationInput,
        archiveDeliveryInput: null,
      },
    });
  }
  if (observation.kind === 'archive-preflight-ready') {
    const replacement =
      current.currentWork?.kind === 'specification.close' &&
      current.archiveDeliveryInput &&
      !current.specificationClosure &&
      !current.publicationReceipt &&
      observation.priorArchiveInputDigest === current.archiveDeliveryInput.digest;
    if (replacement) {
      const stable = (archive: ArchiveDeliveryInput) => ({
        runId: archive.runId,
        changeId: archive.changeId,
        verificationInputDigest: archive.verificationInputDigest,
        evidenceBundleId: archive.evidenceBundleId,
        verificationReport: archive.verificationReport,
        changeBranch: { ...archive.changeBranch, remoteOid: 'publication-coordinate' },
        businessDeliveries: archive.businessDeliveries,
        businessSplitReason: archive.businessSplitReason,
        publicationPolicyDigest: archive.publicationPolicyDigest,
        planningCompositionDigest: archive.planningCompositionDigest,
        evidenceCompositionDigest: archive.evidenceCompositionDigest,
      });
      if (
        canonicalJson(stable(current.archiveDeliveryInput!)) !==
        canonicalJson(stable(observation.archiveInput))
      )
        throw new Error('Archive preflight replacement cannot expand publication authority');
    }
    if (
      current.phase !== 'archive' ||
      current.status !== 'running' ||
      (current.currentWork !== null && !replacement)
    ) {
      throw new Error(`Archive preflight is not valid from ${current.phase}/${current.status}`);
    }
    if (
      observation.work.phase !== 'archive' ||
      observation.work.kind !== 'specification.close' ||
      observation.work.inputDigest !== observation.archiveInput.digest ||
      observation.archiveInput.runId !== current.identity.runId ||
      observation.archiveInput.changeId !== current.identity.changeId
    ) {
      throw new Error('Archive preflight Work does not match its immutable input');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'archive.preflight-ready',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        archiveDeliveryInput: observation.archiveInput,
      },
    });
  }
  if (observation.kind === 'archive-specification-closed') {
    if (
      current.phase !== 'archive' ||
      current.status !== 'running' ||
      current.currentWork?.kind !== 'specification.close' ||
      !current.archiveDeliveryInput
    ) {
      throw new Error(`Specification closure is not valid from ${current.phase}/${current.status}`);
    }
    if (
      observation.closure.changeId !== current.identity.changeId ||
      observation.closure.status !== 'closed' ||
      observation.work.phase !== 'archive' ||
      observation.work.kind !== 'delivery.publish'
    ) {
      throw new Error('Specification Closure Receipt does not match the active Archive');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'archive.specification-closed',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        specificationClosure: observation.closure,
      },
    });
  }
  if (observation.kind === 'archive-intent-corrected') {
    const stableArchiveIdentity = (archive: ArchiveDeliveryInput) => ({
      runId: archive.runId,
      changeId: archive.changeId,
      verificationInputDigest: archive.verificationInputDigest,
      evidenceBundleId: archive.evidenceBundleId,
      verificationReport: archive.verificationReport,
      changeBranch: {
        ...archive.changeBranch,
        remoteIdentity: '<corrected>',
        remoteOid: '<corrected>',
      },
      businessDeliveries: archive.businessDeliveries,
      businessSplitReason: archive.businessSplitReason,
      publicationPolicyDigest: archive.publicationPolicyDigest,
      actionAuthorization: archive.actionAuthorization,
      publicationCheckpoint: archive.publicationCheckpoint,
    });
    if (
      current.phase !== 'archive' ||
      current.status !== 'running' ||
      current.currentWork?.kind !== 'delivery.publish' ||
      !current.archiveDeliveryInput ||
      !current.specificationClosure ||
      current.publicationReceipt ||
      observation.priorArchiveInputDigest !== current.archiveDeliveryInput.digest ||
      observation.closure.closureId !== current.specificationClosure.closureId ||
      observation.work.phase !== 'archive' ||
      observation.work.kind !== 'delivery.publish' ||
      observation.work.inputDigest === current.currentWork.inputDigest ||
      observation.archiveInput.runId !== current.identity.runId ||
      observation.archiveInput.changeId !== current.identity.changeId ||
      observation.archiveInput.changeBranch.remoteOid !==
        current.specificationClosure.candidate.baseOid ||
      (observation.archiveInput.changeBranch.remoteOid ===
        current.archiveDeliveryInput.changeBranch.remoteOid &&
        observation.archiveInput.changeBranch.remoteIdentity ===
          current.archiveDeliveryInput.changeBranch.remoteIdentity) ||
      canonicalJson(stableArchiveIdentity(observation.archiveInput)) !==
        canonicalJson(stableArchiveIdentity(current.archiveDeliveryInput)) ||
      !observation.reason.trim()
    ) {
      throw new Error('Archive intent correction is not valid for the active publication Work');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'archive.intent-corrected',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        archiveDeliveryInput: observation.archiveInput,
      },
    });
  }
  if (observation.kind === 'archive-work-restored') {
    if (
      current.phase !== 'archive' ||
      current.status !== 'running' ||
      current.currentWork !== null ||
      !current.archiveDeliveryInput ||
      !current.specificationClosure ||
      current.publicationReceipt ||
      observation.work.phase !== 'archive' ||
      observation.work.kind !== 'delivery.publish' ||
      !observation.reason.trim()
    ) {
      throw new Error('Archive Work restoration is not valid for the recovered lifecycle');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'archive.work-restored',
      next: {
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
      },
    });
  }
  if (observation.kind === 'archive-publication-receipt-accepted') {
    if (
      current.phase === 'archive' &&
      current.status === 'completed' &&
      current.publicationReceipt?.digest === observation.receipt.digest
    ) {
      return { snapshot: structuredClone(current), fact: null };
    }
    if (
      current.phase !== 'archive' ||
      current.status !== 'running' ||
      current.currentWork?.kind !== 'delivery.publish' ||
      !current.verificationInput ||
      !current.specificationClosure
    ) {
      throw new Error(
        `Publication completion is not valid from ${current.phase}/${current.status}`,
      );
    }
    assertPublicationReceipt(observation.receipt);
    if (
      observation.receipt.changeId !== current.identity.changeId ||
      observation.receipt.runId !== current.identity.runId ||
      observation.receipt.verificationInputDigest !== current.verificationInput.digest ||
      observation.receipt.specificationClosure.closureId !==
        current.specificationClosure.closureId ||
      observation.receipt.specificationClosure.planDigest !==
        current.specificationClosure.planDigest
    ) {
      throw new Error('Publication Receipt does not match the active Archive inputs');
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'archive.completed',
      next: {
        currentWork: null,
        waitCondition: null,
        blocker: null,
        publicationReceipt: observation.receipt,
      },
    });
  }
  if (observation.kind === 'archive-publication-blocked') {
    if (
      current.phase !== 'archive' ||
      !['running', 'blocked'].includes(current.status) ||
      current.currentWork?.kind !== 'delivery.publish' ||
      !observation.reason.trim()
    ) {
      throw new Error(`Publication blocking is not valid from ${current.phase}/${current.status}`);
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'archive.publication-blocked',
      next: {
        currentWork: null,
        waitCondition: null,
        blocker: {
          code: 'publication-receipt-incomplete',
          message: observation.reason,
          evidenceIds: [...observation.evidenceIds],
          sinceRevision: current.revision,
        },
      },
    });
  }
  if (current.phase !== 'design') {
    throw new Error(`Design gate is not valid from ${current.phase}/${current.status}`);
  }
  if (observation.result === 'approved') {
    if (!observation.tasks || observation.tasks.length === 0) {
      throw new Error('Approved Design gate requires a fixed Task projection');
    }
    const approvedBuildProtocol = observation.buildProtocol;
    const expectedWorkKind =
      approvedBuildProtocol?.currentAction === 'configure'
        ? 'build.configure'
        : approvedBuildProtocol?.currentAction === 'plan'
          ? 'build.plan'
          : null;
    if (!observation.work || !expectedWorkKind || observation.work.kind !== expectedWorkKind) {
      throw new Error('Approved Design gate requires the Runtime-selected Build Action');
    }
    const reduced = applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'design.approved',
      next: {
        strategyRevisionRequest: null,
        strategyProposal: observation.strategyProposal ?? current.strategyProposal ?? null,
        currentWork: observation.work,
        waitCondition: null,
        blocker: null,
        tasks: observation.tasks,
        buildProtocol: approvedBuildProtocol!,
        planningDigest: observation.inputDigest,
      },
    });
    if (current.buildProtocol?.status === 'suspended-for-design') {
      reduced.fact.buildRevalidation = {
        protocolDisposition:
          current.buildProtocol.binding?.bindingId === approvedBuildProtocol!.binding?.bindingId
            ? 'retained-binding'
            : 'rebuilt-binding',
        completionBeforeCount: current.buildProtocol.packageCompletions.length,
        completionRetainedCount: approvedBuildProtocol!.packageCompletions.length,
      };
    }
    return reduced;
  }
  if (observation.result === 'waiting') {
    if (!observation.requestId?.trim() || !observation.proposalDigest) {
      throw new Error('Waiting Design gate requires a Human Decision request identity');
    }
    const waitCondition: HumanDecisionWaitCondition = {
      schemaVersion: 1,
      waitId: `design-approval:${observation.requestId}`,
      presentationHost: observation.presentationHost ?? 'other',
      kind: 'human-decision',
      reason: observation.reason,
      inputDigest: observation.inputDigest,
      requestId: observation.requestId,
      proposalDigest: observation.proposalDigest,
    };
    if (
      current.status === 'waiting' &&
      current.waitCondition?.kind === 'human-decision' &&
      current.waitCondition.waitId === waitCondition.waitId &&
      current.waitCondition.inputDigest === waitCondition.inputDigest
    ) {
      return { snapshot: structuredClone(current), fact: null };
    }
    return applyChangeLifecycleTransition({
      definition: options.definition,
      current,
      transitionId: 'design.await-approval',
      next: {
        currentWork: null,
        waitCondition,
        blocker: null,
        planningDigest: null,
        strategyProposal: observation.strategyProposal ?? current.strategyProposal ?? null,
      },
    });
  }
  const blocker: ChangeRunBlocker = {
    code: 'design.planning-invalid',
    message: observation.reason,
    evidenceIds: [...observation.evidenceIds],
    sinceRevision: current.revision + 1,
  };
  if (
    current.status === 'blocked' &&
    current.blocker?.code === blocker.code &&
    current.blocker.message === blocker.message &&
    current.blocker.evidenceIds.join('\u0000') === blocker.evidenceIds.join('\u0000')
  ) {
    return { snapshot: structuredClone(current), fact: null };
  }
  return applyChangeLifecycleTransition({
    definition: options.definition,
    current,
    transitionId: 'design.invalid',
    next: {
      // A blocked Design gate has not accepted the Validator boundary. Keep the
      // Runtime-selected Work attached so a later pull retries validation from
      // the persisted Outcome instead of orphaning its authoritative claim.
      currentWork: null,
      waitCondition: null,
      blocker,
      planningDigest: null,
    },
  });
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

export interface LifecycleRecoveryMaterialization {
  /** A Gate that Runtime actually evaluated before applying this recovery. */
  observedVerifyGate?: ObservedVerifyGate;
  work: WorkDescriptor;
  inputDigest?: `sha256:${string}`;
  evidenceIds: readonly string[];
  invalidation?: BuildInvalidation;
  verificationInput?: VerificationInput;
  verifyRepair?: VerifyRepair;
  verifyRepairApproval?: {
    requestId: string;
    proposalDigest: `sha256:${string}`;
    humanDecision: LifecycleDecisionProvenance;
  };
}

function assertRecoveryDecisionCheckpoint(
  current: ChangeLifecycleSnapshot,
  decision: RecoveryDecision,
): void {
  assertRecoveryDecision(decision);
  if (
    decision.runId !== current.identity.runId ||
    decision.expectedRevision !== current.revision ||
    decision.checkEpoch !== current.checkEpoch
  ) {
    throw new Error('Recovery decision belongs to a stale lifecycle checkpoint');
  }
}

function attachRecoveryDecision(
  reduction: { snapshot: ChangeLifecycleSnapshot; fact: ChangeLifecycleTransitionFact },
  decision: RecoveryDecision,
): ChangeLifecycleReduction {
  return {
    snapshot: reduction.snapshot,
    fact: {
      ...reduction.fact,
      recovery: {
        decisionId: decision.decisionId,
        observationId: decision.observationId,
        action: decision.action,
        authority: decision.authority,
        reasonCode: decision.reasonCode,
        retainedIdentities: [...decision.retainedIdentities],
        invalidatedIdentities: [...decision.invalidatedIdentities],
      },
    },
  };
}

function applyReviseDesignRecovery(input: {
  definition: ChangeLifecycleDefinition;
  current: ChangeLifecycleSnapshot;
  decision: RecoveryDecision;
  materialization: LifecycleRecoveryMaterialization;
}): ChangeLifecycleReduction {
  const { current, decision, materialization } = input;
  if (decision.authority !== 'planning') {
    throw new Error('revise-design requires a planning recovery decision');
  }
  if (!materialization.inputDigest || !/^sha256:[a-f0-9]{64}$/u.test(materialization.inputDigest)) {
    throw new Error('revise-design requires the observed planning input digest');
  }
  const invalidationKind = decision.changedIdentities.includes('approval-authority')
    ? 'approval-authority'
    : 'semantic';
  const reduction = evolveChangeLifecycle({
    definition: input.definition,
    current,
    observation: {
      kind: 'planning-authority-invalidated',
      expectedRevision: decision.expectedRevision,
      fromPhase: current.phase as 'build' | 'verify' | 'archive',
      invalidationKind,
      reason: decision.reasonCode,
      evidenceIds: [...materialization.evidenceIds],
      inputDigest: materialization.inputDigest,
      work: materialization.work,
    },
  });
  if (!reduction.fact) throw new Error('revise-design did not materialize a lifecycle transition');
  return attachRecoveryDecision({ snapshot: reduction.snapshot, fact: reduction.fact }, decision);
}

function applyRevisePlanRecovery(input: {
  definition: ChangeLifecycleDefinition;
  current: ChangeLifecycleSnapshot;
  decision: RecoveryDecision;
  materialization: LifecycleRecoveryMaterialization;
}): ChangeLifecycleReduction {
  const { current, decision, materialization } = input;
  if (decision.authority !== 'plan') {
    throw new Error('revise-plan requires a Plan recovery decision');
  }
  if (
    !['build', 'verify'].includes(current.phase) ||
    !['running', 'blocked'].includes(current.status) ||
    !current.buildProtocol ||
    !materialization.invalidation ||
    materialization.work.phase !== 'build' ||
    materialization.work.kind !== 'build.plan' ||
    materialization.work.checkEpoch !== current.checkEpoch + 1
  ) {
    throw new Error('revise-plan does not match the active Build checkpoint');
  }
  const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
    kind: 'revision-required',
    invalidation: materialization.invalidation,
  });
  return attachRecoveryDecision(
    applyChangeLifecycleTransition({
      definition: input.definition,
      current,
      transitionId: current.phase === 'verify' ? 'verify.failed' : 'build.check-rejected',
      next: {
        currentWork: materialization.work,
        waitCondition: null,
        blocker: null,
        buildProtocol,
        verificationInput: null,
        verificationInvalidation: null,
        archiveDeliveryInput: null,
        specificationClosure: null,
        publicationReceipt: null,
      },
    }),
    decision,
  );
}

function applyReviseImplementationRecovery(input: {
  definition: ChangeLifecycleDefinition;
  current: ChangeLifecycleSnapshot;
  decision: RecoveryDecision;
  materialization: LifecycleRecoveryMaterialization;
}): ChangeLifecycleReduction {
  const { current, decision, materialization } = input;
  const repair = materialization.verifyRepair;
  assertVerifyRepair(repair);
  const approval = materialization.verifyRepairApproval;
  const wait = current.waitCondition;
  const completions = current.buildProtocol?.packageCompletions ?? [];
  const resetsAll =
    completions.length > 1 &&
    completions.every(({ packageId }) => repair.scope.affectedPackageIds.includes(packageId));
  if (current.status === 'waiting' || approval || resetsAll) {
    if (
      wait?.kind !== 'human-decision' ||
      !wait.verifyRepair ||
      !approval ||
      approval.humanDecision.decision !== 'approve' ||
      approval.requestId !== wait.requestId ||
      approval.proposalDigest !== wait.proposalDigest ||
      wait.verifyRepair.attemptId !== repair.source.attemptId ||
      wait.verifyRepair.bundleId !== repair.source.bundleId ||
      canonicalJson(wait.verifyRepair.failedNodeIds) !==
        canonicalJson(repair.scope.failedNodeIds) ||
      canonicalJson(wait.verifyRepair.failedAcceptanceIds) !==
        canonicalJson(repair.scope.failedAcceptanceIds) ||
      canonicalJson(wait.verifyRepair.affectedPackageIds) !==
        canonicalJson(repair.scope.affectedPackageIds)
    )
      throw new Error('Verify repair requires the current explicit decision');
  }
  if (
    decision.authority !== 'work' ||
    current.phase !== 'verify' ||
    !current.verificationInput ||
    !current.buildProtocol?.plan ||
    !materialization.invalidation ||
    repair.source.verificationInputDigest !== current.verificationInput.digest ||
    repair.source.checkEpoch !== current.checkEpoch ||
    repair.source.planDigest !== current.buildProtocol.plan.digest ||
    repair.scope.invalidationDigest !== materialization.invalidation.digest ||
    canonicalJson(repair.scope.affectedPackageIds) !==
      canonicalJson(materialization.invalidation.affectedPackageIds) ||
    !materialization.evidenceIds.includes(repair.source.attemptId) ||
    !materialization.evidenceIds.includes(repair.source.bundleId) ||
    materialization.work.kind !== 'build.plan' ||
    materialization.work.checkEpoch !== current.checkEpoch + 1
  )
    throw new Error('revise-implementation does not match the failed Verify checkpoint');
  const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
    kind: 'revision-required',
    invalidation: materialization.invalidation,
    verifyRepair: repair,
  });
  return attachRecoveryDecision(
    applyChangeLifecycleTransition({
      definition: input.definition,
      current,
      transitionId: 'verify.failed',
      next: {
        currentWork: materialization.work,
        waitCondition: null,
        blocker: null,
        buildProtocol,
        verificationInput: null,
        verificationInvalidation: null,
        archiveDeliveryInput: null,
        specificationClosure: null,
        publicationReceipt: null,
      },
    }),
    decision,
  );
}

function applyContinueBuildRecovery(input: {
  definition: ChangeLifecycleDefinition;
  current: ChangeLifecycleSnapshot;
  decision: RecoveryDecision;
  materialization: LifecycleRecoveryMaterialization;
}): ChangeLifecycleReduction {
  const { current, decision, materialization } = input;
  if (decision.authority !== 'work') {
    throw new Error('continue-build requires a Work recovery decision');
  }
  if (
    current.phase !== 'build' ||
    current.status !== 'running' ||
    !current.currentWork ||
    !current.buildProtocol?.currentAction ||
    materialization.work.workId !== current.currentWork.workId ||
    materialization.work.checkEpoch !== current.checkEpoch
  ) {
    throw new Error('continue-build does not match the active Work checkpoint');
  }
  const buildProtocol = advanceBuildProtocol(current.buildProtocol, {
    kind: 'retry',
    action: current.buildProtocol.currentAction,
  });
  return attachRecoveryDecision(
    applyChangeLifecycleTransition({
      definition: input.definition,
      current,
      transitionId: 'build.work-continued',
      preserveCheckEpoch: true,
      next: {
        currentWork: current.currentWork,
        waitCondition: null,
        blocker: null,
        buildProtocol,
      },
    }),
    decision,
  );
}

function applyInvalidateEvidenceRecovery(input: {
  definition: ChangeLifecycleDefinition;
  current: ChangeLifecycleSnapshot;
  decision: RecoveryDecision;
  materialization: LifecycleRecoveryMaterialization;
}): ChangeLifecycleReduction {
  const { current, decision, materialization } = input;
  const verificationInput = materialization.verificationInput;
  if (decision.authority !== 'evidence') {
    throw new Error('invalidate-evidence requires an Evidence recovery decision');
  }
  if (
    current.phase !== 'verify' ||
    (!['running', 'blocked'].includes(current.status) &&
      !(
        current.status === 'waiting' &&
        current.waitCondition?.kind === 'human-decision' &&
        current.waitCondition.verifyRepair &&
        decision.action === 'invalidate-evidence' &&
        materialization.evidenceIds.includes(current.waitCondition.verifyRepair.attemptId)
      )) ||
    !current.buildProtocol ||
    current.buildProtocol.status !== 'ready-for-verify' ||
    materialization.work.phase !== 'verify' ||
    materialization.work.kind !== 'evidence.verify' ||
    materialization.work.checkEpoch !== current.checkEpoch + 1 ||
    !verificationInput ||
    verificationInput.checkEpoch !== materialization.work.checkEpoch ||
    verificationInput.digest !== materialization.work.inputDigest
  ) {
    throw new Error('invalidate-evidence does not match the nearest Verify producer');
  }
  return attachRecoveryDecision(
    applyChangeLifecycleTransition({
      definition: input.definition,
      current,
      transitionId: 'verify.retry',
      next: {
        currentWork: materialization.work,
        waitCondition: null,
        blocker: null,
        buildProtocol: current.buildProtocol,
        verificationInput,
        verificationInvalidation: null,
        archiveDeliveryInput: null,
        specificationClosure: null,
        publicationReceipt: null,
      },
    }),
    decision,
  );
}

export function applyLifecycleRecoveryDecision(input: {
  definition: ChangeLifecycleDefinition;
  current: ChangeLifecycleSnapshot;
  decision: RecoveryDecision;
  materialization: LifecycleRecoveryMaterialization;
}): ChangeLifecycleReduction {
  assertRecoveryDecisionCheckpoint(input.current, input.decision);
  if (input.decision.action === 'revise-design') return applyReviseDesignRecovery(input);
  if (input.decision.action === 'revise-plan') return applyRevisePlanRecovery(input);
  if (input.decision.action === 'revise-implementation')
    return applyReviseImplementationRecovery(input);
  if (input.decision.action === 'continue-build') return applyContinueBuildRecovery(input);
  if (input.decision.action === 'invalidate-evidence')
    return applyInvalidateEvidenceRecovery(input);
  if (input.decision.action === 'retry-infrastructure')
    return applyInvalidateEvidenceRecovery(input);
  throw new Error(`Lifecycle recovery action is not materialized: ${input.decision.action}`);
}
