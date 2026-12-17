import { recoveryPreview, type RecoveryRequest } from '../domains/runtime/legacy-recovery.js';
import { recoverLegacy } from './legacy-handoff.js';
import { FileArtifactStore } from '../platform/evidence/file-artifact-store.js';
import { reviewedHandoffSkills } from '../domains/runtime/design-upgrade.js';
import { retainsTaskComposition } from '../domains/runtime/run-upgrade.js';
import { prepareRunUpgrade } from './run-upgrade.js';
import { VerifyEvidenceCheckpointError, type EvidenceCoordinator } from './evidence-coordinator.js';
import {
  parseBuildStrategyCandidate,
  assertStrategyModes,
  type BuildStrategyProposal,
  type StrategyRevisionRequest,
} from '../domains/change-lifecycle/strategy-selection.js';
import { createHash, randomUUID } from 'node:crypto';
import { PRODUCT_VERSION } from '../platform/product/version.js';
import { measureArchiveCodeLines } from '../platform/git/archive-code-lines.js';
import { archiveAgentHost, nonnegativeCount } from '../domains/telemetry/archive-change-metrics.js';
import {
  createVerifyRepair,
  VerifyRepairUnavailableError,
  type VerifyRepair,
} from '../domains/change-lifecycle/verify-repair.js';
import {
  reuseEquivalentBuildPlan,
  invalidPackageScope,
  readyBuildPackage,
  assertBuildProtocolState,
} from '../domains/change-lifecycle/build-protocol.js';

import { Service, type Context } from '@deepseek-ai/cordis';
import {
  LifecycleHumanDecisions,
  type ReadLifecycleDecisionInput,
  type LifecycleHumanDecisionView,
} from './lifecycle-human-decisions.js';
import { codeArtsPlanningHost } from './codearts-planning-presentation.js';
import { openCodeArtsReview, showTerminalReview } from '../platform/process/codearts-review.js';
import { parseOpenClarification } from '../domains/change-lifecycle/open-clarification.js';
import type { HumanDecisionInteraction } from '../domains/change-lifecycle/human-decision.js';
import type { SkillDefinition } from '@deepseek-ai/dsh-skill';

import type { ActionOutcome, RunState, RunTriggerSnapshot } from '../domains/engine/types.js';
import type { ProjectReconciliation, ProjectSnapshot } from '../domains/project/types.js';
import { reconcileProjectSnapshots } from '../domains/project/snapshot.js';
import {
  advanceRuntimeOutputCleanupCheckpoint,
  canAcceptBuildRuntimeCleanup,
  canReobserveBuildInputs,
  classifyBuildWorkspaceRecovery,
  hasSettledBuildReadInputOutcome,
  isRuntimeOutputCleanupConflict,
  isIndependentBuildRepository,
  isReadOnlyBuildInput,
  isTrackedRuntimeOutput,
  type BuildWorkspaceRecovery,
  type IndependentBuildHead,
  type RuntimeOutputCleanupProof,
} from '../domains/runtime/build-workspace-recovery.js';
import { classifyEvidenceWorkspaceRecovery } from '../domains/runtime/evidence-workspace-recovery.js';
import type { WorkspaceSnapshotInput } from './project.js';
import type { ArchiveExecutionContext } from './delivery.js';
import { classifyWorkContinuation } from '../domains/change-lifecycle/continuation.js';
import { runtimeWritePathMatches } from '../domains/change-lifecycle/work-guard.js';
import {
  WorkflowRunCoordinator,
  WorkspaceBindingConflictError,
} from '../domains/runtime/workflow-runs.js';
import {
  classifyRecoveryObservation,
  type RecoveryObservation,
  type RecoveryDecision,
} from '../domains/runtime/recovery.js';
import type { LifecycleRecoveryMaterialization } from '../domains/change-lifecycle/transition.js';
import type {
  ResumeView,
  RunStatusView,
  RuntimeDiagnostic,
  RuntimeResult,
} from '../domains/runtime/types.js';
import {
  classifyProtectedBranchRebind,
  projectReconciliationDigest,
  type AuthorizedProtectedBranchRebind,
} from '../domains/runtime/authorized-rebind.js';
import type { WorkflowPackage } from '../domains/workflow-contract/types.js';
import {
  sameSkillUsageSnapshot,
  type SkillCompatibility,
  type SkillUsageSnapshot,
} from '../domains/skill/types.js';
import { snapshotSkillDefinition } from '../platform/skill/snapshot.js';
import type {
  EffectiveSkillComposition,
  EffectiveWorkSkillComposition,
} from '../domains/skill/composition.js';
import type {
  SpecificationCompatibility,
  SpecificationApprovalActor,
  SpecificationApprovalDecisionResponse,
  SpecificationApprovalState,
  ChangeBranchReference,
  SpecificationChange,
  SpecificationValidation,
} from '../domains/specification/types.js';
import { assertSpecificationApprovalState } from '../domains/specification/planning-approval.js';
import {
  authorizedArchiveWork,
  builtinArchiveAction,
  unresolvedArchivePublication,
} from './authorized-archive.js';
import { PlanningWorkspaceError } from '../domains/project/types.js';
import { bindOperationOwnership, type OperationOwnership } from './operation-ownership.js';
import { canonicalJson } from '../domains/workflow-contract/canonical.js';
import { createApplicationObservationEnvelope } from '../domains/trajectory/observation.js';
import {
  BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
  createChangeLifecycleSnapshot,
} from '../domains/change-lifecycle/definition.js';
import {
  changeRunId,
  createChangeRunHostWorkflow,
} from '../domains/change-lifecycle/host-workflow.js';
import type { DesignGateAssessment } from './specification-planning.js';
import type { PlanningAuthorityObservation } from './specification-planning.js';
import {
  buildActionSkillComposition,
  createBuildActionWork,
  createInitialBuildWork,
} from '../domains/change-lifecycle/build-work.js';
import {
  createBuildStrategy,
  createExecutionBinding,
  executionBindingRequiresMigration,
  createBuildCheckEvidence,
  createBuildInvalidation,
  createBuildPlan,
  createBuildProtocolState,
  createExecutionWorkspaceIntent,
  createPlanEvidence,
  createPackageCompletionEvidence,
  advanceBuildWorkspaceCheckpoint,
  BuildWorkspaceProgressError,
  canRetainSuspendedExecutionBinding,
  compareBuildPlanAuthorizationEnvelope,
  revalidateSuspendedBuildProtocol,
  validateBuildPlan,
  type BuildStrategy,
  type BuildProtocolState,
  type ExecutionBinding,
  type BuildExecutionMode,
  type BuildTddMode,
  type ExecutionWorkspaceBinding,
  type ExecutionWorkspaceIntent,
  type ExecutionIsolation,
  type BuildWorkspaceCheckpoint,
} from '../domains/change-lifecycle/build-protocol.js';
import {
  ExecutionWorkspaceBindingError,
  type ExecutionCheckoutRequest,
} from './execution-workspace.js';
import {
  createVerificationInput,
  createHostReviewInput,
  type HostReviewInput,
  rebaseVerificationInput,
} from '../domains/change-lifecycle/verification-input.js';
import {
  approvedAcceptanceSet,
  resolveAcceptanceCoverage,
} from '../domains/change-lifecycle/acceptance-coverage.js';
import { assertVerifierConfig } from '../domains/project-configuration/config.js';
import { loadProjectConfig } from '../platform/project-configuration/file-config.js';
import { observeVerifyProfilePublication } from '../platform/project-configuration/onboarding.js';
import {
  assertCandidateChecks,
  candidateFromReport,
  type CandidateReport,
  assertTaskReviewer,
} from '../domains/change-lifecycle/task-acceptance.js';
import { evidenceInputDigest } from '../domains/evidence/input-snapshot.js';
import { assertVerificationReview } from '../domains/change-lifecycle/verification-review.js';
import { createVerifyWork } from '../domains/change-lifecycle/verify-work.js';
import {
  acceptVerifyGate,
  rejectVerifyGate,
  observeBoundVerifyGate,
  type ObservedVerifyGate,
} from '../domains/change-lifecycle/verify-gate.js';
import type { SpecificationTask } from '../domains/specification/types.js';
import {
  createShapeScope,
  assertTaskChanges,
  assertCandidateHeads,
  completedTasks,
  type TaskScope,
  type TaskCandidate,
} from '../domains/change-lifecycle/task-flow.js';
import { assertSpecificationTaskAcceptance } from '../domains/specification/tasks.js';
import { normalizePlanningArtifacts } from '../domains/specification/artifacts.js';
import { completeSpecificationTaskDocument } from '../domains/specification/tasks.js';
import type {
  ChangeLifecycleState,
  ChangeRunProjection,
  HumanDecisionWaitCondition,
  OpenRepairReasonCode,
  OpenRepairSource,
  WorkDescriptor,
} from '../domains/change-lifecycle/transition.js';
import {
  ChangeStartBindingError,
  createChangeStartBinding,
} from '../domains/change-lifecycle/start-binding.js';
import {
  createArchiveDeliveryInput,
  createArchivePublicationCheckpoint,
  createDeliveryPublishWork,
  createSpecificationCloseWork,
} from '../domains/change-lifecycle/archive-input.js';
import { branchPolicy, validateDeliveryPolicy } from '../domains/delivery/validation.js';
import { assertDeliveryIntentV3 } from '../domains/delivery/v3.js';
import { remainingArchiveIntent, verifyIntegratedTargets } from './integrated-delivery.js';
import type { DeliveryIntentV3, DeliveryPolicy } from '../domains/delivery/types.js';
import {
  FileResourceLeaseManager,
  ResourceLeaseConflictError,
} from '../platform/runtime/resource-lease.js';
import { deliveryPolicyDigest } from '../domains/delivery/snapshot.js';
import {
  isProtectedBranch,
  normalizeProtectedBranchPatterns,
} from '../domains/delivery/branch-policy.js';
import type { ActionIntent, ActionReceipt, WorkExecutorIdentity } from '../domains/action/types.js';
import type {
  WorkExecutionCheckpoint,
  WorkExecutionHostIdentity,
  WorkExecutionRecovery,
} from '../domains/work-execution/types.js';
import {
  assertWorkExecutionFindingReferences,
  normalizeWorkExecutionFindings,
} from '../domains/work-execution/findings.js';
import type { ArchivePublicationResult } from '../domains/delivery/service-v3.js';
import { PublicationResultUnknownError } from '../domains/delivery/publication-result-unknown.js';
import { PublicationNotAppliedError } from '../domains/delivery/publication-not-applied.js';
import {
  createPublicationReceipt,
  PUBLICATION_RECEIPT_API_VERSION,
  type PublicationReceipt,
  type PublicationReceiptItem,
} from '../domains/delivery/publication-receipt.js';
import { lifecycleContributorSnapshot } from '../domains/change-lifecycle/contributors.js';
import { createLifecyclePhaseWork } from '../domains/change-lifecycle/phase-work.js';
import {
  desktopActivationDiagnostic,
  parseDesktopActivationResult,
  type DesktopActivationResult,
} from './desktop-launcher.js';
import { BuildWorkOutcomeAcceptanceCoordinator } from './build-work-outcome-acceptance.js';
import { parseExecutionIsolation } from '../domains/change-lifecycle/isolation-selection.js';
import type { WorkClaimRequest } from '../domains/action/types.js';

export interface PrepareShapeInput extends TaskScope {
  runId: string;
  isolation?: ExecutionIsolation;
}
export type SubmitCandidateInput = { runId: string; expectedRevision: number } & (
  | { candidate: TaskCandidate }
  | CandidateReport
);
export interface StartChangeRunInput {
  protocol?: 'legacy' | 'tasks-v1';
  workspaceId: string;
  workspaceRepositoryId: string;
  repositoryIds: readonly string[];
  changeId: string;
  targetBranch: string;
  remote: string;
  projectSnapshot: ProjectSnapshot;
  projectConfigDigest: `sha256:${string}`;
  verificationProfileId?: string;
  verificationProfileExplicit?: boolean;
  executionCheckouts: readonly ExecutionCheckoutRequest[];
  executionMode?: BuildExecutionMode;
  tddMode?: BuildTddMode;
  isolation?: ExecutionIsolation;
  mode?: 'full' | 'hotfix';
  protectedBranches?: readonly string[];
}

function frozenProtectedBranches(state: RunState): readonly string[] {
  const configured = state.trigger?.facts.protectedBranches;
  if (
    configured !== undefined &&
    (!Array.isArray(configured) || configured.some((pattern) => typeof pattern !== 'string'))
  ) {
    throw new Error('Change Run protected branch policy is malformed');
  }
  const target = state.trigger?.facts.targetBranch as { targetBranch?: unknown } | undefined;
  if (typeof target?.targetBranch !== 'string') {
    throw new Error('Change Run target branch identity is missing');
  }
  return normalizeProtectedBranchPatterns(
    (configured as string[] | undefined) ?? [],
    target.targetBranch,
  );
}

export interface DecideChangeRunInput {
  runId: string;
  response: SpecificationApprovalDecisionResponse;
  actor: SpecificationApprovalActor;
  isolation?: ExecutionIsolation;
  interaction?: HumanDecisionInteraction;
}

export interface VerifyChangeRunInput {
  runId: string;
  attemptId?: string;
}

export interface VerifyChangeRunResult {
  attemptId: string;
  bundleId: string | null;
  gate: 'satisfied' | 'blocked';
  run: RunStatusView;
}

interface ReviewedWorkspace {
  project: ProjectSnapshot;
  binding: ExecutionWorkspaceBinding;
}

interface DirectArchive {
  digest: string;
  kind: 'specification.close' | 'delivery.publish';
  work: WorkDescriptor;
}

export interface PrepareArchiveDeliveryInput {
  runId: string;
  attemptId: string;
  intent: DeliveryIntentV3;
  policy: DeliveryPolicy;
}

export interface ExecuteArchiveDeliveryInput {
  confirmGitHandoff?: boolean;
  runId: string;
  project: ProjectSnapshot;
  policy: DeliveryPolicy;
  executor: WorkExecutorIdentity;
  attempt?: number;
  agentHost?: string;
  totalTokens?: number | null;
}

export interface ExecuteArchiveDeliveryResult {
  /** The host checks creation proof after the Runtime closes and releases its leases. */
  worktreeCleanupRunId?: string;
  branchHandoff?: PublicationReceiptItem[];
  stage:
    | 'specification-closed'
    | 'reverify-required'
    | 'intent-corrected'
    | 'definition-recovered'
    | 'planning-revision-required'
    | 'planning-observation-unavailable'
    | 'published';
  publication: ArchivePublicationResult | null;
  receipt: PublicationReceipt | null;
  run: RunStatusView;
}

function planningObservationUnavailableError(error: unknown): boolean {
  return Boolean(
    error &&
    typeof error === 'object' &&
    'code' in error &&
    error.code === 'runtime.planning-observation-unavailable',
  );
}

function deliveryBranchRoute(branch: DeliveryIntentV3['changeBranch']) {
  return {
    repositoryId: branch.repositoryId,
    sourceBranch: branch.sourceBranch,
    targetBranch: branch.targetBranch,
  };
}

export function claimAttemptForContinuation(
  reason: WorkExecutionRecovery['reason'],
  execution: Pick<WorkExecutionCheckpoint, 'workId' | 'attempt'> | undefined,
  work: Pick<WorkDescriptor, 'workId'>,
): number | undefined {
  if (!execution || execution.workId !== work.workId) return undefined;
  if (reason === 'claim-redelivery') return execution.attempt;
  if (reason === 'host-not-executed' || reason === 'work-failed') {
    return execution.attempt + 1;
  }
  return undefined;
}

class BuildConfigureObservationError extends Error {
  constructor(
    readonly diagnosticCode:
      | 'change.build-tracked-runtime-output'
      | 'change.build-binding-observation-changed',
    message: string,
  ) {
    super(message);
  }
}

class RuntimeOutputCleanupPlanningUnavailable extends Error {}

export class WorkflowRuns extends Service {
  static inject = [
    'actionDispatcher',
    'actionStore',
    'compositionIdentity',
    'delivery',
    'desktopLauncher',
    'evidenceCoordinator',
    'executionWorkspace',
    'lifecycleDefinitions',
    'lifecycleExtensions',
    'lifecycleValidators',
    'managedWorkExecutor',
    'project',
    'repositoryInputPolicies',
    'runStore',
    'skills',
    'teamSkillComposition',
    'specification',
    'specificationPlanning',
    'workflowTelemetry',
    'workflowSource',
    'workDispatcher',
    'workExecutionAuthority',
    'workExecutionHosts',
  ];

  private readonly coordinator: WorkflowRunCoordinator;
  private readonly buildOutcomeAcceptance: BuildWorkOutcomeAcceptanceCoordinator;
  private readonly operations: OperationOwnership;
  private readonly workspaceRoot: string;
  private readonly projectInput: WorkspaceSnapshotInput | undefined;
  private readonly archiveLeases: FileResourceLeaseManager;
  private readonly humanDecisions: LifecycleHumanDecisions;

  constructor(
    context: Context,
    config: { workspaceRoot?: string; projectInput?: WorkspaceSnapshotInput } = {},
  ) {
    super(context, 'workflowRuns');
    this.workspaceRoot = config.workspaceRoot ?? process.cwd();
    this.projectInput = config.projectInput;
    this.archiveLeases = new FileResourceLeaseManager(this.workspaceRoot);
    this.operations = bindOperationOwnership(context, 'workflowRuns');
    this.buildOutcomeAcceptance = new BuildWorkOutcomeAcceptanceCoordinator({
      workDispatcher: context.workDispatcher,
      workExecutionAuthority: context.workExecutionAuthority,
      loadRun: (runId) => context.runStore.loadRun(runId),
    });
    const contributorSnapshot = lifecycleContributorSnapshot([
      ...context.lifecycleDefinitions.snapshot().contributors,
      ...context.workDispatcher.snapshot().contributors,
      ...context.lifecycleValidators.snapshot().contributors,
      ...context.lifecycleExtensions.snapshot().contributors,
    ]);
    this.coordinator = new WorkflowRunCoordinator(
      context.runStore,
      context.workflowTelemetry,
      context.compositionIdentity.current(),
      undefined,
      undefined,
      context.workflowSource,
      context.get('evidenceCoordinator'),
      contributorSnapshot,
      PRODUCT_VERSION,
      () => context.teamSkillComposition.resolveComposition(BUILTIN_CHANGE_LIFECYCLE_DEFINITION),
    );
    this.humanDecisions = new LifecycleHumanDecisions({
      workspaceRoot: this.workspaceRoot,
      openCodeArtsReview,
      showTerminalReview,
      store: context.runStore,
      planning: context.specificationPlanning,
      apply: (input) => this.applyChangeDecision(input),
    });
  }

  start(
    options: {
      workflow: WorkflowPackage;
      projectSnapshot: ProjectSnapshot;
      runId?: string;
      workflowSource?: string;
      trigger?: RunTriggerSnapshot;
    },
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    return this.operations.run({ cancellable: false, signal }, () =>
      this.coordinator.start(options),
    );
  }

  startOrResume(
    options: {
      workflow: WorkflowPackage;
      projectSnapshot: ProjectSnapshot;
      runId: string;
      workflowSource?: string;
      trigger?: RunTriggerSnapshot;
    },
    signal?: AbortSignal,
  ): ReturnType<WorkflowRunCoordinator['startOrResume']> {
    return this.operations.run({ cancellable: false, signal }, () =>
      this.coordinator.startOrResume(options),
    );
  }

  startChange(
    input: StartChangeRunInput,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    return this.operations.run({ cancellable: false, signal }, async () => {
      const legacy = input.protocol === 'legacy';
      if (input.protocol !== undefined && !legacy && input.protocol !== 'tasks-v1')
        throw new Error('Unsupported Change lifecycle protocol');
      const workspaceId = input.workspaceId.trim();
      const changeId = input.changeId.trim();
      if (!workspaceId) throw new Error('Change Run Workspace id is required');
      if (!changeId) throw new Error('Change Run change id is required');
      if (!/^sha256:[a-f0-9]{64}$/u.test(input.projectConfigDigest)) {
        throw new Error('Change Run project configuration digest is invalid');
      }
      if (!legacy)
        assertVerifierConfig(
          (await loadProjectConfig(this.workspaceRoot)).shared,
          input.verificationProfileId !== undefined || input.verificationProfileExplicit,
        );
      if (legacy && !input.verificationProfileId?.trim()) {
        throw new Error('Change Run verification Evidence Profile is required');
      }
      const executionMode = input.executionMode;
      const tddMode = input.tddMode;
      if (
        executionMode !== undefined &&
        !['autonomous', 'subagent-driven-development'].includes(executionMode)
      ) {
        throw new Error('Change Run Build execution mode is invalid');
      }
      if (tddMode !== undefined && !['tdd', 'direct'].includes(tddMode)) {
        throw new Error('Change Run Build TDD mode is invalid');
      }
      if (input.projectSnapshot.projectId !== workspaceId) {
        throw new Error('Change Run project snapshot belongs to another Workspace');
      }
      if (input.projectSnapshot.diagnostics.length > 0) {
        throw new Error('Change Run cannot open with unresolved repository diagnostics');
      }

      const repositoryIds = [...new Set(input.repositoryIds)].sort();
      if (repositoryIds.length !== input.repositoryIds.length) {
        throw new Error('Change Run repository ids must be unique');
      }
      const observedRepositoryIds = input.projectSnapshot.repositories
        .map((repository) => repository.id)
        .sort();
      if (canonicalJson(repositoryIds) !== canonicalJson(observedRepositoryIds)) {
        throw new Error('Change Run repository snapshot does not match registered repositories');
      }

      const specificationRoot = await this.ctx.specification.verifyRoot(signal);
      if (specificationRoot.repositoryId !== input.workspaceRepositoryId) {
        throw new Error('Specification Root does not use the configured Workspace Repository');
      }
      const workspaceRepository = input.projectSnapshot.repositories.find(
        (repository) => repository.id === input.workspaceRepositoryId,
      );
      if (!workspaceRepository) {
        throw new Error('Workspace Repository is missing from the Change Run snapshot');
      }
      const targetBranch = await this.ctx.project.targetBranch({
        repositoryId: input.workspaceRepositoryId,
        repositoryPath: workspaceRepository.path,
        remote: input.remote,
        targetBranch: input.targetBranch,
      });
      const protectedBranches = normalizeProtectedBranchPatterns(
        input.protectedBranches ?? [],
        targetBranch.targetBranch,
      );
      const runId = changeRunId({ workspaceId, changeId });
      const plannedIsolation =
        input.isolation === undefined ? undefined : parseExecutionIsolation(input.isolation);
      if (input.mode !== undefined && input.mode !== 'full' && input.mode !== 'hotfix')
        throw new Error('Change Run mode must be full or hotfix');
      if (!legacy && input.mode === 'hotfix')
        throw new Error('New repairs use spec-driven Shape. Omit mode.');
      if (legacy && input.mode === 'hotfix' && (!plannedIsolation || executionMode || tddMode))
        throw new Error('Hotfix needs a prepared isolation and uses autonomous + direct');
      if (plannedIsolation) {
        await this.ctx.executionWorkspace.bind({
          intent: createExecutionWorkspaceIntent({
            workspaceId,
            changeId,
            isolation: plannedIsolation,
          }),
          project: input.projectSnapshot,
          checkouts: input.executionCheckouts,
        });
      }
      let changeStartBinding: ReturnType<typeof createChangeStartBinding>;
      try {
        changeStartBinding = createChangeStartBinding({
          projectSnapshot: input.projectSnapshot,
          workspaceRepositoryId: input.workspaceRepositoryId,
          targetBranch,
        });
      } catch (error) {
        if (error instanceof ChangeStartBindingError) {
          await this.recordChangeStartObservation({
            runId,
            workspaceId,
            changeId,
            result: 'rejected',
            bindingError: error.code.slice('runtime.workspace-binding.'.length),
            runCreated: false,
            workCreated: false,
            checkpointChanged: false,
            recovery: 'none',
          });
        }
        throw error;
      }
      const lifecycle = createChangeLifecycleSnapshot({
        ...(!legacy ? { protocol: 'tasks-v1' as const } : {}),
        identity: {
          workspaceId,
          changeId,
          runId,
        },
      });
      if (!legacy) lifecycle.localArchive = { status: 'pending' };
      const openSkills = await this.resolveLifecycleWorkSkills('change.intake', signal);
      if (input.mode === 'hotfix') lifecycle.mode = 'hotfix';
      lifecycle.skillCompositionDigest = openSkills.effectiveComposition.digest;
      if (legacy)
        lifecycle.currentWork = createLifecyclePhaseWork({
          runId,
          checkEpoch: lifecycle.checkEpoch,
          changeId,
          definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
          kind: 'change.intake',
          actionSkill: openSkills.actionSkill,
          augmentationSkills: openSkills.augmentationSkills,
          skillComposition: openSkills.skillComposition,
          compositionDigest: this.ctx.compositionIdentity.current().compositionDigest,
          projectSnapshotDigest: input.projectSnapshot.digest,
          projectConfigDigest: input.projectConfigDigest,
          workspaceRepositoryId: input.workspaceRepositoryId,
          repositoryIds,
        });
      const triggerFacts = {
        workspaceId,
        changeId,
        specificationRoot,
        targetBranch,
        protectedBranches,
        changeStartBinding,
        repositoryIds,
        projectConfigDigest: input.projectConfigDigest,
        ...(legacy
          ? {
              verificationProfileId: input.verificationProfileId,
              ...(input.verificationProfileExplicit ? { verificationProfileExplicit: true } : {}),
            }
          : {}),
        buildStrategyPreference: {
          schemaVersion: 2,
          ...(executionMode ? { executionMode } : {}),
          ...(tddMode ? { tddMode } : {}),
        },
        specificationProvider: this.ctx.specification.identity(),
        ...(plannedIsolation ? { plannedIsolation } : {}),
        ...(input.mode === 'hotfix' ? { workflowMode: 'hotfix' } : {}),
        executionCheckouts: input.executionCheckouts.map((checkout) => ({
          repositoryId: checkout.repositoryId,
          checkoutPath: checkout.checkoutPath,
        })),
      };
      let started: Awaited<ReturnType<WorkflowRunCoordinator['startOrResume']>>;
      try {
        started = await this.coordinator.startOrResume({
          workflow: createChangeRunHostWorkflow(),
          projectSnapshot: input.projectSnapshot,
          runId,
          trigger: {
            schemaVersion: 1,
            kind: 'change.open',
            identityDigest: `sha256:${createHash('sha256')
              .update(canonicalJson(triggerFacts))
              .digest('hex')}`,
            facts: triggerFacts,
          },
          changeLifecycle: lifecycle,
        });
      } catch (error) {
        if (error instanceof WorkspaceBindingConflictError) {
          await this.recordChangeStartObservation({
            runId,
            workspaceId,
            changeId,
            result: 'conflict',
            bindingError: 'binding-drift',
            runCreated: false,
            workCreated: false,
            checkpointChanged: false,
            recovery: 'rejected',
          });
        }
        throw error;
      }
      if (started.value.disposition === 'resumed') {
        await this.recordChangeStartObservation({
          runId,
          workspaceId,
          changeId,
          result: 'reused',
          bindingError: 'none',
          runCreated: false,
          workCreated: false,
          checkpointChanged: false,
          recovery: 'resumed',
        });
        return { value: started.value.status, diagnostics: started.diagnostics };
      }
      const frozenSkills = new Map(
        openSkills.effectiveComposition.works.flatMap((work) =>
          work.layers.map((layer) => [layer.skill.name, layer.skill] as const),
        ),
      );
      for (const skill of frozenSkills.values()) {
        await this.coordinator.bindSkill(runId, skill);
      }
      await this.ctx.workExecutionAuthority.recordSkillComposition(
        runId,
        openSkills.effectiveComposition,
      );
      if (lifecycle.currentWork)
        await this.ctx.workExecutionAuthority.recordWorkCreated(runId, lifecycle.currentWork);
      await this.recordChangeStartObservation({
        runId,
        workspaceId,
        changeId,
        result: 'created',
        bindingError: 'none',
        runCreated: true,
        workCreated: !!lifecycle.currentWork,
        checkpointChanged: true,
        recovery: 'none',
      });
      const activationState = await this.ctx.runStore.loadRun(runId);
      const activationIntentId = `sha256:${createHash('sha256')
        .update(`${runId}\0${activationState.stateVersion}\0desktop.activation`)
        .digest('hex')}` as const;
      let activation: DesktopActivationResult;
      try {
        activation = parseDesktopActivationResult(
          await this.ctx.desktopLauncher.activate({
            schemaVersion: 1,
            workspaceId,
            changeId,
            runId,
          }),
        );
      } catch {
        activation = {
          status: 'unavailable',
          targetKind: 'none',
          reason: 'target-unavailable',
        };
      }
      const diagnostics: RuntimeDiagnostic[] = [
        ...started.diagnostics,
        desktopActivationDiagnostic(activation),
      ];
      try {
        diagnostics.push(
          ...(await this.coordinator.recordDesktopActivation(runId, activationIntentId, {
            result: activation.status,
            targetKind: activation.targetKind,
            reason: activation.reason,
          })),
        );
      } catch {
        diagnostics.push({
          level: 'warning',
          code: 'desktop.activation.observation-unavailable',
          message: 'Repoctopus Desktop activation observation could not be persisted',
        });
      }
      return { value: await this.coordinator.status(runId), diagnostics };
    });
  }

  private async recordChangeStartObservation(input: {
    runId: string;
    workspaceId: string;
    changeId: string;
    result: 'rejected' | 'created' | 'reused' | 'conflict';
    bindingError: string;
    runCreated: boolean;
    workCreated: boolean;
    checkpointChanged: boolean;
    recovery: 'none' | 'resumed' | 'rejected';
  }): Promise<void> {
    try {
      const delivery = this.ctx.get('observationDelivery');
      if (!delivery) return;
      const observedAt = new Date().toISOString();
      await delivery.append([
        createApplicationObservationEnvelope({
          eventId: createHash('sha256')
            .update(
              canonicalJson({
                runId: input.runId,
                result: input.result,
                bindingError: input.bindingError,
                runCreated: input.runCreated,
                workCreated: input.workCreated,
                checkpointChanged: input.checkpointChanged,
                recovery: input.recovery,
              }),
            )
            .digest('hex'),
          runId: input.runId,
          observedAt,
          eventType: 'platform.change-start',
          context: { workspaceId: input.workspaceId, changeId: input.changeId },
          attributes: {
            result: input.result,
            bindingError: input.bindingError,
            runCreated: input.runCreated,
            workCreated: input.workCreated,
            checkpointChanged: input.checkpointChanged,
            recovery: input.recovery,
          },
        }),
      ]);
    } catch {
      // Canonical observation delivery is best-effort and never changes Runtime authority.
    }
  }

  status(runId: string, signal?: AbortSignal): Promise<RunStatusView> {
    return this.operations.run({ cancellable: true, signal }, async () => {
      const status = await this.coordinator.status(runId);
      if (status.state.status === 'manually_ended') return status;
      const continuation = await this.observedDesignWorkspace(status);
      return {
        ...status,
        ...(continuation ? { continuation } : {}),
        skillCompatibility: await this.skillCompatibility(runId, signal),
        specificationCompatibility: await this.specificationCompatibility(runId),
      };
    });
  }

  async changeStatus(runId: string, signal?: AbortSignal): Promise<ChangeRunProjection> {
    const status = await this.status(runId, signal);
    if (!status.changeLifecycle) throw new Error(`Run is not a Change lifecycle Run: ${runId}`);
    return status.changeLifecycle;
  }

  readHumanDecision(
    input: ReadLifecycleDecisionInput,
    signal?: AbortSignal,
  ): Promise<LifecycleHumanDecisionView> {
    return this.operations.run({ cancellable: false, signal }, () =>
      this.humanDecisions.read(input),
    );
  }

  presentHumanDecision(input: ReadLifecycleDecisionInput, terminal = false) {
    return this.operations.run({ cancellable: false }, () =>
      this.humanDecisions.present(input, terminal ? 'terminal' : 'editor'),
    );
  }

  prepareDesignApproval(input: {
    runId: string;
    changeId?: string;
    sourceBranch?: string;
    targetBranch?: string;
  }) {
    return this.operations.run({ cancellable: false }, async () => {
      const state = await this.ctx.runStore.loadRun(input.runId);
      const lifecycle = state.changeLifecycle;
      const target = state.trigger?.facts.targetBranch as { targetBranch?: string } | undefined;
      const binding = state.trigger?.facts.changeStartBinding as
        | { sourceBranch?: string }
        | undefined;
      if (
        lifecycle?.phase !== 'design' ||
        !lifecycle.strategyProposal ||
        (input.changeId !== undefined && input.changeId !== lifecycle.identity.changeId) ||
        (input.sourceBranch !== undefined && input.sourceBranch !== binding?.sourceBranch) ||
        (input.targetBranch !== undefined && input.targetBranch !== target?.targetBranch)
      )
        throw new Error(
          'Prepare approval requires the same Run and its current complete Design proposal; use run next or run decision',
        );
      const view = await this.humanDecisions.read({ runId: input.runId });
      if (view.decisionKind !== 'specification-design' || !view.currentRequest)
        throw new Error('Run has no current Design decision; follow its continuation');
      return view;
    });
  }

  reviseStrategy(input: {
    runId: string;
    executionMode?: BuildStrategy['executionMode'];
    tddMode?: BuildStrategy['tddMode'];
    upgradeHotfix?: boolean;
    actor: SpecificationApprovalActor;
  }) {
    return this.operations.run({ cancellable: false }, async () => {
      if (!input.actor.authenticated || !input.actor.actorId.trim())
        throw new Error('Strategy revision requires a trusted actor');
      assertStrategyModes(input);
      if (!input.upgradeHotfix && input.executionMode === undefined && input.tddMode === undefined)
        throw new Error('Strategy revision requires at least one explicit axis');
      const state = await this.ctx.runStore.loadRun(input.runId);
      const lifecycle = state.changeLifecycle;
      if (input.upgradeHotfix && lifecycle?.mode !== 'hotfix')
        throw new Error('Switching to full requires an active Hotfix Run');
      if (!input.upgradeHotfix && lifecycle?.mode === 'hotfix')
        throw new Error('Use run revise-strategy --mode full to change a Hotfix strategy');
      const prior =
        lifecycle?.buildProtocol?.strategy ??
        lifecycle?.strategyProposal?.strategy ??
        lifecycle?.strategyRevisionRequest?.baselineStrategy;
      if (
        !lifecycle ||
        (!['design', 'build', 'verify'].includes(lifecycle.phase) &&
          !(input.upgradeHotfix && lifecycle.phase === 'archive')) ||
        ['completed', 'failed', 'manually_ended', 'migration_required'].includes(state.status) ||
        !prior
      )
        throw new Error(
          'Strategy revision requires a nonterminal Design, Build or Verify strategy',
        );
      if (
        lifecycle.phase === 'archive' &&
        (lifecycle.specificationClosure ||
          (await this.ctx.specification.closureExecutionStarted(lifecycle.identity.changeId)))
      ) {
        throw new Error('Settle the existing Archive closure before changing the workflow mode');
      }
      const preference = {
        schemaVersion: 2 as const,
        executionMode: input.executionMode ?? prior.executionMode,
        tddMode: input.tddMode ?? prior.tddMode,
      };
      if (
        !input.upgradeHotfix &&
        preference.executionMode === prior.executionMode &&
        preference.tddMode === prior.tddMode
      )
        return { value: await this.coordinator.status(input.runId), diagnostics: [] };
      const request: StrategyRevisionRequest = {
        schemaVersion: 1,
        actorId: input.actor.actorId,
        priorStrategyDigest: prior.semanticDigest,
        baselineStrategy: structuredClone(prior),
        preference,
        explicitAxes: [
          ...(input.executionMode === undefined ? [] : ['executionMode' as const]),
          ...(input.tddMode === undefined ? [] : ['tddMode' as const]),
        ],
        requestId: `strategy-revision:${createHash('sha256')
          .update(
            canonicalJson({
              runId: input.runId,
              prior: prior.semanticDigest,
              preference,
              revision: lifecycle.revision,
            }),
          )
          .digest('hex')}`,
      };
      if (
        lifecycle.phase === 'design' &&
        lifecycle.strategyRevisionRequest?.priorStrategyDigest === prior.semanticDigest &&
        canonicalJson(lifecycle.strategyRevisionRequest.preference) === canonicalJson(preference)
      )
        return { value: await this.coordinator.status(input.runId), diagnostics: [] };
      await this.assertStrategyRevisionSafe(state);
      return this.createDesignWork(state, undefined, {
        revision: request,
        ...(input.upgradeHotfix ? { upgradeHotfix: true } : {}),
      });
    });
  }

  private async assertStrategyRevisionSafe(state: RunState): Promise<void> {
    if (
      state.reconciliationRequired ||
      state.pendingActionId ||
      (state.workExecution &&
        ['claimed', 'context-delivered', 'invoking', 'submitted', 'unknown'].includes(
          state.workExecution.status,
        )) ||
      (state.changeLifecycle?.currentWork &&
        (await this.ctx.evidenceCoordinator.hasUnsettledWorkAttempt(
          state.runId,
          state.changeLifecycle.currentWork.workId,
        )))
    )
      throw new Error(
        'Strategy revision requires settling the current invocation, command or unknown result first',
      );
  }

  async claimWork(input: WorkClaimRequest) {
    const state = await this.ctx.runStore.loadRun(input.runId);
    if (state.status === 'manually_ended')
      throw new Error('Manually ended Run cannot dispatch Work');
    const lifecycle = state.changeLifecycle;
    if (lifecycle?.phase === 'verify' && lifecycle.candidate)
      assertTaskReviewer(
        !!lifecycle.scope?.requireIndependentReview,
        lifecycle.candidate,
        input.executor.runnerId,
      );
    if (
      (lifecycle?.mode === 'hotfix' || lifecycle?.protocol === 'tasks-v1') &&
      ['build', 'verify'].includes(lifecycle.phase)
    ) {
      if (lifecycle.scope && lifecycle.candidate)
        assertCandidateHeads(
          lifecycle.scope,
          lifecycle.candidate,
          await this.taskBinding(state, lifecycle.scope.intent),
        );
      const planning = await this.observeChangePlanning(state, lifecycle);
      if (planning.status !== 'authorized') {
        throw new Error(
          planning.status === 'invalid' && !lifecycle.scope
            ? 'Hotfix planning changed. Restore the approved scope or ask the user to switch this Run to full.'
            : planning.reason,
        );
      }
    }
    return this.ctx.managedWorkExecutor.claimExternal(input);
  }

  submitHumanDecision(
    input: { runId: string; response: unknown; actor: SpecificationApprovalActor },
    signal?: AbortSignal,
  ): Promise<LifecycleHumanDecisionView> {
    return this.operations.run({ cancellable: false, signal }, () =>
      this.humanDecisions.submit(input),
    );
  }

  decideChange(
    input: DecideChangeRunInput,
    signal?: AbortSignal,
  ): Promise<LifecycleHumanDecisionView> {
    return this.operations.run({ cancellable: false, signal }, () =>
      this.humanDecisions.submitExisting(input),
    );
  }

  private applyChangeDecision(
    input: DecideChangeRunInput,
    signal?: AbortSignal,
  ): Promise<SpecificationApprovalState | RunStatusView> {
    return this.operations.run({ cancellable: false, signal }, async () => {
      const state = await this.ctx.runStore.loadRun(input.runId);
      const lifecycle = state.changeLifecycle;
      if (lifecycle?.phase === 'shape')
        return (await this.advanceShapeDecision(state, signal, input)).value;
      const verifyWait = lifecycle?.waitCondition;
      if (
        lifecycle?.phase === 'verify' &&
        verifyWait?.kind === 'human-decision' &&
        verifyWait.verifyRepair
      ) {
        if (
          state.status !== 'waiting' ||
          !input.actor.authenticated ||
          input.response.decision !== 'approve' ||
          input.response.requestId !== verifyWait.requestId ||
          input.response.proposalHash !== verifyWait.proposalDigest
        )
          throw new Error('Verify repair approval does not match the current proposal');
        const { attemptId, bundleId } = verifyWait.verifyRepair;
        const continuation = await this.createVerifyFailureContinuation(
          state,
          'implementation-failure',
          signal,
          attemptId,
        );
        const repaired = await this.applyVerifyRecovery(
          state,
          lifecycle,
          'implementation-failure',
          attemptId,
          bundleId,
          verifyWait.reason,
          continuation,
          signal,
          {
            requestId: verifyWait.requestId,
            proposalDigest: verifyWait.proposalDigest,
            humanDecision: {
              decision: 'approve',
              actorId: input.actor.actorId,
              source: input.actor.source,
              ...(input.interaction ? { interaction: input.interaction } : {}),
            },
          },
        );
        await this.ctx.workExecutionAuthority.recordWorkCreated(input.runId, continuation.work);
        return repaired.value;
      }
      if (
        lifecycle?.phase === 'open' &&
        state.status === 'waiting' &&
        lifecycle.waitCondition?.kind === 'human-decision' &&
        lifecycle.waitCondition.waitId.startsWith('workspace-intent:')
      ) {
        const wait = lifecycle.waitCondition;
        if (!input.actor.authenticated) {
          throw new Error('Workspace intent revision requires a trusted actor');
        }
        if (
          input.response.requestId !== wait.requestId ||
          input.response.proposalHash !== wait.proposalDigest
        ) {
          throw new Error('Workspace intent revision does not match the current proposal');
        }
        if (input.response.decision !== 'approve') {
          return this.coordinator.status(input.runId);
        }
        if (!input.isolation) {
          throw new Error(
            'Workspace intent revision requires current, branch, or worktree isolation',
          );
        }
        const projectSnapshot = await this.ctx.runStore.loadProjectSnapshot(input.runId);
        const intent = createExecutionWorkspaceIntent({
          workspaceId: lifecycle.identity.workspaceId,
          changeId: lifecycle.identity.changeId,
          isolation: input.isolation,
        });

        // Binding is a read-only precondition. No lifecycle, approval, Skill, or Work state is
        // written until the replacement intent is proven against the frozen checkout snapshot.
        await this.bindExecutionWorkspaceIntent(state, intent, projectSnapshot);

        const projectConfigDigest = state.trigger?.facts.projectConfigDigest;
        const specificationRoot = state.trigger?.facts.specificationRoot as
          | { repositoryId?: unknown }
          | undefined;
        if (
          typeof projectConfigDigest !== 'string' ||
          !/^sha256:[a-f0-9]{64}$/u.test(projectConfigDigest) ||
          typeof specificationRoot?.repositoryId !== 'string'
        ) {
          throw new Error('Workspace intent revision trigger identities are missing');
        }
        const skills = await this.resolveLifecycleWorkSkills(
          'specification.plan',
          signal,
          [],
          input.runId,
        );
        const work = createLifecyclePhaseWork({
          runId: input.runId,
          checkEpoch: lifecycle.checkEpoch + 1,
          changeId: lifecycle.identity.changeId,
          definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
          kind: 'specification.plan',
          actionSkill: skills.actionSkill,
          augmentationSkills: skills.augmentationSkills,
          skillComposition: skills.skillComposition,
          compositionDigest: state.composition.compositionDigest,
          projectSnapshotDigest: state.projectSnapshotDigest,
          projectConfigDigest: projectConfigDigest as `sha256:${string}`,
          workspaceRepositoryId: specificationRoot.repositoryId,
          repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
        });
        for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
          await this.coordinator.bindSkill(input.runId, skill);
        }
        const decided = await this.coordinator.acceptChangeObservation(input.runId, {
          kind: 'workspace-intent-revised',
          humanDecision: {
            decision: input.response.decision,
            actorId: input.actor.actorId,
            source: input.actor.source,
            isolation: input.isolation,
            ...(input.interaction ? { interaction: input.interaction } : {}),
          },
          requestId: input.response.requestId,
          proposalDigest: input.response.proposalHash,
          actorId: input.actor.actorId,
          intent,
          work,
        });
        await this.ctx.workExecutionAuthority.recordWorkCreated(input.runId, work);
        await this.ctx.workExecutionAuthority.recordWaitBoundary({
          runId: input.runId,
          waitId: wait.waitId,
          stage: 'ended',
          kind: 'human-decision',
          reason: wait.reason,
        });
        return this.coordinator.status(decided.value.state.runId);
      }
      if (
        lifecycle?.phase === 'build' &&
        state.status === 'waiting' &&
        lifecycle.waitCondition?.kind === 'human-decision' &&
        lifecycle.waitCondition.waitId.startsWith('build-plan:')
      ) {
        if (!input.actor.authenticated) {
          throw new Error('Build Plan approval requires a trusted actor');
        }
        if (
          input.response.requestId !== lifecycle.waitCondition.requestId ||
          input.response.proposalHash !== lifecycle.waitCondition.proposalDigest
        ) {
          throw new Error('Build Plan response does not match the current proposal');
        }
        const protocol = lifecycle.buildProtocol;
        const strategy = protocol?.strategy;
        const binding = protocol?.binding;
        const plan = protocol?.plan;
        if (
          !protocol ||
          !strategy ||
          !binding ||
          !plan ||
          protocol.currentAction !== 'plan-evidence'
        ) {
          throw new Error('Build Plan approval has no active Plan Evidence');
        }
        const taskSet = await this.ctx.specification.tasks(lifecycle.identity.changeId, signal);
        const protectedBranches = frozenProtectedBranches(state);
        const evidence = createPlanEvidence({
          plan,
          strategy,
          binding,
          validation: validateBuildPlan({
            plan,
            strategy,
            binding,
            tasks: taskSet,
            protectedBranches,
          }),
          protectedBranches,
          compositionCheckpointDigest: state.composition.compositionDigest,
          reportOwnerId: lifecycle.identity.workspaceId,
        });
        if (evidence.validationDigest !== input.response.proposalHash) {
          throw new Error('Build Plan Evidence drifted before the Human Decision');
        }
        const projectSnapshot = await this.ctx.runStore.loadProjectSnapshot(input.runId);
        const projectConfigDigest = state.trigger?.facts.projectConfigDigest;
        const specificationRoot = state.trigger?.facts.specificationRoot as
          | { repositoryId?: unknown }
          | undefined;
        if (
          typeof projectConfigDigest !== 'string' ||
          !/^sha256:[a-f0-9]{64}$/u.test(projectConfigDigest) ||
          typeof specificationRoot?.repositoryId !== 'string'
        ) {
          throw new Error('Build Plan decision trigger identities are missing');
        }
        const approved = input.response.decision === 'approve';
        if (approved && !protocol.workspaceCheckpoint) {
          throw new Error('Build Plan approval requires a Runtime-owned workspace checkpoint');
        }
        const completedPackageIds = new Set(
          protocol.packageCompletions.map((completion) => completion.packageId),
        );
        const nextPackage = approved
          ? plan.packages.find(
              (workPackage) =>
                !completedPackageIds.has(workPackage.packageId) &&
                workPackage.dependsOn.every((dependency) => completedPackageIds.has(dependency)),
            )
          : undefined;
        const kind = approved ? (nextPackage ? 'build.execute' : 'build.check') : 'build.plan';
        const composition = buildActionSkillComposition({
          action: kind.slice('build.'.length) as 'plan' | 'execute' | 'check',
          tddMode: strategy.tddMode,
        });
        const skills = await this.resolveLifecycleWorkSkills(
          kind,
          signal,
          composition.augmentationSkills,
          input.runId,
        );
        const work = createBuildActionWork({
          runId: input.runId,
          checkEpoch: lifecycle.checkEpoch + 1,
          definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
          kind,
          actionSkill: skills.actionSkill,
          augmentationSkills: skills.augmentationSkills,
          skillComposition: skills.skillComposition,
          compositionDigest: state.composition.compositionDigest,
          projectConfigDigest: projectConfigDigest as `sha256:${string}`,
          projectSnapshotDigest: state.projectSnapshotDigest,
          workspaceRepositoryId: specificationRoot.repositoryId,
          repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
          strategyId: strategy.strategyId,
          bindingId: binding.bindingId,
          executionMode: strategy.executionMode,
          tddMode: strategy.tddMode,
          planId: plan.planId,
          planRevision: plan.revision,
          ...(nextPackage
            ? { packageId: nextPackage.packageId, writeScopes: nextPackage.writeScopes }
            : {}),
          stableInput: approved
            ? {
                planEvidenceId: evidence.evidenceId,
                planDigest: plan.digest,
                workspaceCheckpointDigest: protocol.workspaceCheckpoint!.digest,
                ...(nextPackage ? { packageDigest: nextPackage.digest } : {}),
              }
            : { rejectedPlanDigest: plan.digest, reason: 'human-plan-revision' },
        });
        for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
          await this.coordinator.bindSkill(input.runId, skill);
        }
        const waitId = lifecycle.waitCondition.waitId;
        const decided = await this.coordinator.acceptChangeObservation(input.runId, {
          kind: 'build-plan-decision',
          humanDecision: {
            decision: input.response.decision,
            actorId: input.actor.actorId,
            source: input.actor.source,
            ...(input.interaction ? { interaction: input.interaction } : {}),
          },
          decision: approved ? 'approve' : 'reject',
          requestId: input.response.requestId,
          proposalDigest: input.response.proposalHash,
          actorId: input.actor.actorId,
          evidence,
          work,
        });
        await this.ctx.workExecutionAuthority.recordWorkCreated(input.runId, work);
        await this.ctx.workExecutionAuthority.recordWaitBoundary({
          runId: input.runId,
          waitId,
          stage: 'ended',
          kind: 'human-decision',
          reason: lifecycle.waitCondition.reason,
        });
        return this.coordinator.status(decided.value.state.runId);
      }
      if (
        !lifecycle ||
        (lifecycle.phase !== 'open' && lifecycle.phase !== 'design') ||
        state.status !== 'waiting' ||
        lifecycle.waitCondition?.kind !== 'human-decision'
      ) {
        throw new Error('Change Run is not waiting for an Open or Design Human Decision');
      }
      if (
        input.response.requestId !== lifecycle.waitCondition.requestId ||
        input.response.proposalHash !== lifecycle.waitCondition.proposalDigest
      ) {
        throw new Error('Human Decision does not match the current Change Run proposal');
      }
      const planningBase = await this.loadChangePlanningBase(state, lifecycle, lifecycle.phase);
      const decisionBranch = await this.ctx.project.changeBranch({
        repositoryId: planningBase.workspaceRepositoryId,
        repositoryPath: planningBase.workspaceRepositoryPath,
        remote: planningBase.remote,
        targetBranch: planningBase.targetBranch,
      });
      await this.ctx.specificationPlanning.assertCurrentProposal(
        lifecycle.identity.changeId,
        lifecycle.phase,
        input.response.requestId,
        input.response.proposalHash,
        decisionBranch,
      );
      if (lifecycle.phase === 'open' && input.response.decision === 'approve') {
        const plannedIsolation = state.trigger?.facts.plannedIsolation;
        if (plannedIsolation !== undefined && input.isolation !== plannedIsolation)
          throw new Error('Open approval must use the isolation fixed at Change start');
        if (!input.isolation) {
          throw new Error('Open approval requires current, branch, or worktree isolation');
        }
        const intent = createExecutionWorkspaceIntent({
          workspaceId: lifecycle.identity.workspaceId,
          changeId: lifecycle.identity.changeId,
          isolation: input.isolation,
        });
        const projectSnapshot = await this.ctx.runStore.loadProjectSnapshot(input.runId);
        await this.bindExecutionWorkspaceIntent(state, intent, projectSnapshot);
        await this.coordinator.acceptChangeObservation(input.runId, {
          kind: 'open-workspace-intent-selected',
          humanDecision: {
            decision: input.response.decision,
            actorId: input.actor.actorId,
            source: input.actor.source,
            isolation: input.isolation,
            ...(input.interaction ? { interaction: input.interaction } : {}),
          },
          intent,
          requestId: input.response.requestId,
          proposalDigest: input.response.proposalHash,
          actorId: input.actor.actorId,
        });
      }
      const existing = await this.ctx.specificationPlanning.status(
        lifecycle.identity.changeId,
        lifecycle.phase,
      );
      const decided =
        existing?.decision?.requestId === input.response.requestId &&
        existing.decision.proposalHash === input.response.proposalHash &&
        existing.decision.decision === input.response.decision
          ? existing
          : await this.ctx.specificationPlanning.decide({
              changeId: lifecycle.identity.changeId,
              approvalPhase: lifecycle.phase,
              response: input.response,
              actor: input.actor,
              recordedViaRunId: input.runId,
              ...(input.isolation ? { isolation: input.isolation } : {}),
              ...(input.interaction ? { interaction: input.interaction } : {}),
            });
      if (decided.decision?.proposalHash !== lifecycle.waitCondition.proposalDigest) {
        throw new Error('Recorded Human Decision does not match the current Change Run proposal');
      }
      return decided;
    });
  }

  bindSkill(
    runId: string,
    definition: SkillDefinition,
    signal?: AbortSignal,
  ): Promise<SkillUsageSnapshot> {
    return this.operations.run({ cancellable: false, signal }, async () => {
      const snapshot = await snapshotSkillDefinition(definition);
      return this.coordinator.bindSkill(runId, snapshot);
    });
  }

  async assertSpecificationChange(runId: string, changeId: string): Promise<void> {
    const { state } = await this.ctx.runStore.inspect(runId);
    const identity = state?.changeLifecycle?.identity;
    if (
      identity?.runId !== runId ||
      identity.changeId !== changeId ||
      identity.workspaceId !== this.projectInput?.workspaceId
    ) {
      throw Object.assign(
        new Error(
          'Specification validation requires the Change owned by the selected Workspace Run',
        ),
        {
          code: 'specification.run-change-mismatch',
        },
      );
    }
  }

  private specificationGateAcceptance(
    lifecycle: ChangeLifecycleState,
    phase: 'open' | 'design',
    assessment: DesignGateAssessment,
    signal?: AbortSignal,
    expectedTasks?: readonly SpecificationTask[],
  ) {
    const { validation, approval } = assessment;
    if (!validation?.strict || !validation.valid || !approval?.decision?.approvalHash) {
      throw new Error('Approved planning requires strictly valid Provider evidence');
    }
    const { requestId, proposalHash } = approval.decisionRequest;
    const approvalHash = approval.decision.approvalHash;
    return {
      specificationAcceptance: {
        expectedRevision: lifecycle.revision,
        expectedCheckEpoch: lifecycle.checkEpoch,
        expectedWorkId: lifecycle.currentWork?.workId ?? null,
        expectedWaitId: lifecycle.waitCondition?.waitId ?? null,
        snapshot: {
          schemaVersion: 1 as const,
          changeId: validation.changeId,
          provider: validation.provider,
          validationDigest: validation.validationDigest,
        },
      },
      reobserve: async () => {
        signal?.throwIfAborted();
        const current = await this.ctx.specificationPlanning.assertCurrentProposal(
          lifecycle.identity.changeId,
          phase,
          requestId,
          proposalHash,
          approval.snapshot.changeBranch,
        );
        if (
          current.approval.status !== 'approved' ||
          current.approval.decision?.approvalHash !== approvalHash ||
          current.validation.validationDigest !== validation.validationDigest
        ) {
          throw new Error('Approved Specification evidence changed before phase acceptance');
        }
        if (expectedTasks) {
          const currentTasks = await this.ctx.specification.tasks(
            lifecycle.identity.changeId,
            signal,
          );
          if (canonicalJson(currentTasks.tasks) !== canonicalJson(expectedTasks)) {
            throw new Error('Design task projection changed before phase acceptance');
          }
        }
        signal?.throwIfAborted();
      },
    };
  }

  private async assessChangePlanning(
    state: RunState,
    lifecycle: ChangeLifecycleState,
    approvalPhase: 'open' | 'design',
    signal?: AbortSignal,
  ): Promise<{
    assessment: DesignGateAssessment;
    observationUnavailable?: Error;
    projectSnapshot: ProjectSnapshot;
    projectConfigDigest: `sha256:${string}`;
    workspaceRepositoryId: string;
  }> {
    const base = await this.loadChangePlanningBase(state, lifecycle, approvalPhase);
    let assessment: DesignGateAssessment;
    let observationUnavailable: Error | undefined;
    try {
      const changeBranch = await this.ctx.project.changeBranch({
        repositoryId: base.workspaceRepositoryId,
        repositoryPath: base.workspaceRepositoryPath,
        remote: base.remote,
        targetBranch: base.targetBranch,
      });
      const revisionProposal =
        approvalPhase === 'design' && lifecycle.strategyRevisionRequest
          ? this.strategyProposal(state, lifecycle)
          : null;
      const approvalScope = revisionProposal
        ? `design-strategy:${lifecycle.strategyRevisionRequest!.requestId}:${revisionProposal.source.submissionDigest}`
        : null;
      assessment = await this.ctx.specificationPlanning.assess({
        changeId: lifecycle.identity.changeId,
        decisionRunId: state.runId,
        approvalPhase,
        changeBranch,
        ...(approvalPhase === 'design' || lifecycle.mode === 'hotfix'
          ? {
              buildStrategyDigest: this.buildStrategy(state, lifecycle).semanticDigest,
              preflight: async () => {
                const profileId = state.trigger?.facts.verificationProfileId;
                if (typeof profileId !== 'string' || !profileId.trim()) {
                  throw new Error('Planning preflight requires a verification profile');
                }
                const [taskSet, config] = await Promise.all([
                  this.ctx.specification.tasks(lifecycle.identity.changeId, signal),
                  loadProjectConfig(this.workspaceRoot),
                ]);
                const canDefer =
                  profileId === 'verify' &&
                  !state.trigger?.facts.verificationProfileExplicit &&
                  !config.shared.profiles.some(({ id }) => id === profileId);
                const coverage = canDefer
                  ? approvedAcceptanceSet(taskSet.tasks)
                  : resolveAcceptanceCoverage(
                      taskSet.tasks,
                      await this.ctx.evidenceCoordinator.compile(profileId),
                    );
                return { evidenceDigests: [coverage.acceptanceSetHash] };
              },
            }
          : {}),
        ...(approvalPhase === 'open' && lifecycle.openApprovalInvalidated
          ? {
              forceNewApproval: true,
              requestId: `open-repair:${state.runId}:${lifecycle.revision}`,
            }
          : {}),
        ...(approvalScope ? { approvalScope } : {}),
        ...(signal ? { signal } : {}),
      });
      if (assessment.observation) {
        try {
          await this.ctx.workExecutionAuthority.recordSpecificationObservations({
            runId: state.runId,
            ...assessment.observation,
          });
        } catch {
          // Provider facts still decide the Gate when the observation sink is unavailable.
        }
      }
    } catch (error) {
      observationUnavailable =
        error instanceof Error ? error : new Error(`${approvalPhase} gate assessment failed`);
      assessment = {
        status: 'blocked',
        reason: observationUnavailable.message,
        evidenceDigests: [],
      };
    }
    return {
      assessment,
      ...(observationUnavailable ? { observationUnavailable } : {}),
      projectSnapshot: base.projectSnapshot,
      projectConfigDigest: base.projectConfigDigest,
      workspaceRepositoryId: base.workspaceRepositoryId,
    };
  }

  private strategyProposal(
    state: RunState,
    lifecycle: ChangeLifecycleState,
  ): BuildStrategyProposal {
    const execution = state.workExecution;
    const submission = execution?.acceptedSubmission;
    if (
      lifecycle.currentWork?.kind === 'specification.plan' &&
      execution?.workId === lifecycle.currentWork.workId &&
      execution.checkEpoch === lifecycle.checkEpoch &&
      ['outcome', 'validated'].includes(execution.status) &&
      execution.actionOutcome?.status === 'succeeded' &&
      submission
    ) {
      if (!lifecycle.workspaceIntent)
        throw new Error('Strategy requires approved isolation intent');
      const candidate = parseBuildStrategyCandidate(submission.outcome.result);
      const previous = lifecycle.buildProtocol?.strategy;
      let strategy = createBuildStrategy({
        runId: state.runId,
        revision: previous?.revision ?? 1,
        executionMode: candidate.executionMode,
        tddMode: candidate.tddMode,
        reviewMode: 'standard',
        isolationIntent: lifecycle.workspaceIntent.isolation,
      });
      if (previous && previous.semanticDigest !== strategy.semanticDigest)
        strategy = createBuildStrategy({
          ...strategy,
          runId: state.runId,
          revision: previous.revision + 1,
        });
      return {
        schemaVersion: 1,
        candidate,
        strategy,
        ...(lifecycle.strategyRevisionRequest
          ? { revisionRequest: structuredClone(lifecycle.strategyRevisionRequest) }
          : {}),
        source: {
          workId: execution.workId,
          inputDigest: execution.inputDigest,
          submissionId: submission.submissionId,
          submissionDigest: submission.payloadDigest,
        },
      };
    }
    if (lifecycle.strategyProposal) return lifecycle.strategyProposal;
    throw new Error('Design requires a current accepted Build strategy candidate');
  }

  private buildStrategy(state: RunState, lifecycle: ChangeLifecycleState): BuildStrategy {
    if (lifecycle.phase === 'design') return this.strategyProposal(state, lifecycle).strategy;
    if (lifecycle.buildProtocol?.strategy) return lifecycle.buildProtocol.strategy;
    if (lifecycle.phase === 'open' && lifecycle.mode === 'hotfix') {
      return createBuildStrategy({
        runId: state.runId,
        revision: 1,
        executionMode: 'autonomous',
        tddMode: 'direct',
        reviewMode: 'standard',
        isolationIntent:
          lifecycle.workspaceIntent?.isolation ??
          parseExecutionIsolation(state.trigger?.facts.plannedIsolation),
      });
    }
    throw new Error('Build requires its approved Strategy');
  }
  private async loadChangePlanningBase(
    state: RunState,
    lifecycle: ChangeLifecycleState,
    approvalPhase: 'open' | 'design',
  ) {
    const triggerFacts = state.trigger?.facts;
    const target = triggerFacts?.targetBranch;
    const projectConfigDigest = triggerFacts?.projectConfigDigest;
    if (
      !target ||
      typeof target !== 'object' ||
      typeof (target as { repositoryId?: unknown }).repositoryId !== 'string' ||
      typeof (target as { remote?: unknown }).remote !== 'string' ||
      typeof (target as { targetBranch?: unknown }).targetBranch !== 'string' ||
      typeof projectConfigDigest !== 'string' ||
      !/^sha256:[a-f0-9]{64}$/u.test(projectConfigDigest)
    ) {
      throw new Error(`Change Run is missing its stable ${approvalPhase} input facts`);
    }
    const targetBranch = target as {
      repositoryId: string;
      remote: string;
      targetBranch: string;
    };
    const projectSnapshot = await this.ctx.runStore.loadProjectSnapshot(lifecycle.identity.runId);
    const workspaceRepository = projectSnapshot.repositories.find(
      (repository) => repository.id === targetBranch.repositoryId,
    );
    if (!workspaceRepository) {
      throw new Error('Change Run Workspace Repository is no longer available');
    }
    return {
      projectSnapshot,
      projectConfigDigest: projectConfigDigest as `sha256:${string}`,
      workspaceRepositoryId: targetBranch.repositoryId,
      workspaceRepositoryPath: workspaceRepository.path,
      remote: targetBranch.remote,
      targetBranch: targetBranch.targetBranch,
    };
  }

  private async loadChangePlanningContext(
    state: RunState,
    lifecycle: ChangeLifecycleState,
    approvalPhase: 'open' | 'design',
  ): Promise<{
    projectSnapshot: ProjectSnapshot;
    projectConfigDigest: `sha256:${string}`;
    workspaceRepositoryId: string;
    changeBranch: ChangeBranchReference;
  }> {
    const base = await this.loadChangePlanningBase(state, lifecycle, approvalPhase);
    const changeBranch = await this.ctx.project.changeBranch({
      ...(lifecycle.localArchive ? { planningChangeId: lifecycle.identity.changeId } : {}),
      repositoryId: base.workspaceRepositoryId,
      repositoryPath: base.workspaceRepositoryPath,
      remote: base.remote,
      targetBranch: base.targetBranch,
    });
    return {
      projectSnapshot: base.projectSnapshot,
      projectConfigDigest: base.projectConfigDigest,
      workspaceRepositoryId: base.workspaceRepositoryId,
      changeBranch,
    };
  }

  // Recovery narrows the write scope, but the original approval still binds the old strategy.
  private approvedStrategyDigest(state: RunState, lifecycle: ChangeLifecycleState) {
    return (
      lifecycle.legacyHandoff?.strategyDigest ??
      lifecycle.scope?.digest ??
      this.buildStrategy(state, lifecycle).semanticDigest
    );
  }

  private async observeChangePlanning(
    state: RunState,
    lifecycle: ChangeLifecycleState,
    signal?: AbortSignal,
  ): Promise<
    PlanningAuthorityObservation & {
      projectSnapshot: ProjectSnapshot;
      projectConfigDigest: `sha256:${string}`;
      workspaceRepositoryId: string;
    }
  > {
    if (!lifecycle.planningDigest) {
      throw new Error('Later-phase Change Run has no approved planning digest');
    }
    const approvalPhase = lifecycle.mode === 'hotfix' ? 'open' : 'design';
    const base = await this.loadChangePlanningBase(state, lifecycle, approvalPhase);
    const context = {
      projectSnapshot: base.projectSnapshot,
      projectConfigDigest: base.projectConfigDigest,
      workspaceRepositoryId: base.workspaceRepositoryId,
    };
    const buildStrategyDigest = this.approvedStrategyDigest(state, lifecycle);
    try {
      const observation = await this.ctx.specificationPlanning.observeAuthority({
        changeId: lifecycle.identity.changeId,
        approvalPhase,
        expectedPlanningDigest: lifecycle.planningDigest,
        buildStrategyDigest,
        ...(signal ? { signal } : {}),
      });
      return { ...observation, ...context };
    } catch (error) {
      signal?.throwIfAborted();
      const reason = error instanceof Error ? error.message : 'Planning semantic inspection failed';
      return {
        status: 'unavailable',
        observationKind: 'unknown',
        invalidationKind: null,
        planningDigest: lifecycle.planningDigest,
        reasonCode: 'observation-unavailable',
        reason,
        evidenceDigests: [],
        snapshot: null,
        ...context,
      };
    }
  }

  private designWorkspaceContinuation(state: RunState, error: unknown): WorkExecutionRecovery {
    const correction = error instanceof PlanningWorkspaceError ? error : null;
    return {
      schemaVersion: 2,
      continuation: correction ? 'awaiting-correction' : 'reobserve',
      reason: correction?.reasonCode ?? 'evidence-observation-unavailable',
      workId: state.changeLifecycle?.currentWork?.workId ?? null,
      checkEpoch: state.changeLifecycle?.checkEpoch ?? null,
      attempt: state.workExecution?.attempt ?? null,
      ...(correction ? { workspaceCorrection: correction.message } : {}),
    };
  }

  private async observedDesignWorkspace(
    view: RunStatusView,
  ): Promise<WorkExecutionRecovery | undefined> {
    const { state } = view;
    const lifecycle = state.changeLifecycle;
    const execution = state.workExecution;
    if (
      state.reconciliationRequired ||
      lifecycle?.phase !== 'design' ||
      state.status !== 'running' ||
      lifecycle.currentWork?.kind !== 'specification.plan' ||
      execution?.workId !== lifecycle.currentWork.workId ||
      execution.checkEpoch !== lifecycle.checkEpoch ||
      !execution.acceptedSubmission ||
      execution.actionOutcome?.status !== 'succeeded'
    )
      return;
    try {
      await this.loadChangePlanningContext(state, lifecycle, 'design');
      return;
    } catch (error) {
      return this.designWorkspaceContinuation(state, error);
    }
  }

  private async planningObservationUnavailable(
    runId: string,
  ): Promise<RuntimeResult<RunStatusView>> {
    const view = await this.coordinator.status(runId);
    return {
      value: {
        ...view,
        continuation: {
          schemaVersion: 2,
          continuation: 'reobserve',
          reason: 'evidence-observation-unavailable',
          workId: view.changeLifecycle?.currentWork?.workId ?? null,
          checkEpoch: view.changeLifecycle?.checkEpoch ?? null,
          attempt: view.state.workExecution?.attempt ?? null,
        },
      },
      diagnostics: [
        {
          level: 'warning',
          code: 'runtime.planning-observation-unavailable',
          message: 'Planning authority is unavailable; retry observation on the same Run',
        },
      ],
    };
  }

  private async returnToDesignForPlanningRevision(
    state: RunState,
    lifecycle: ChangeLifecycleState,
    observation: PlanningAuthorityObservation,
    projectSnapshot: ProjectSnapshot,
    projectConfigDigest: `sha256:${string}`,
    workspaceRepositoryId: string,
    signal?: AbortSignal,
    observedVerifyGate?: ObservedVerifyGate,
  ): Promise<RuntimeResult<RunStatusView>> {
    if (!['build', 'verify', 'archive'].includes(lifecycle.phase)) {
      throw new Error(`Planning revision is not valid from ${lifecycle.phase}`);
    }
    if (observation.status !== 'invalid') {
      throw new Error('Design revision requires confirmed planning invalidation');
    }
    if (lifecycle.protocol === 'tasks-v1') {
      if (lifecycle.phase === 'archive')
        throw new Error('Restore approved Shape before Archive. ' + observation.reason);
      return this.coordinator.acceptChangeObservation(state.runId, {
        kind: 'shape-revision',
        expectedRevision: lifecycle.revision,
        reason: observation.reason,
      });
    }
    if (lifecycle.mode === 'hotfix') {
      const execution = state.workExecution;
      if (execution?.pendingSubmission && execution.workId === lifecycle.currentWork?.workId) {
        const intent = await this.ctx.workExecutionAuthority.loadIntent(state.runId);
        await this.ctx.workExecutionAuthority.rejectHostSubmission({
          intent,
          expectedPending: execution.pendingSubmission,
          reasonCode: 'outcome-rejected',
          diagnostic: 'The submission used a Hotfix scope that is no longer approved.',
        });
      }
      const value = await this.coordinator.status(state.runId);
      const reason =
        'Hotfix planning or approval changed. Restore the approved scope, or get user approval to switch this Run to full with run revise-strategy --mode full.';
      return {
        value: {
          ...value,
          continuation: {
            schemaVersion: 2,
            continuation: 'reobserve',
            reason: 'project-drift',
            workId: lifecycle.currentWork?.workId ?? null,
            checkEpoch: lifecycle.checkEpoch,
            attempt: execution?.attempt ?? null,
            workspaceCorrection: reason,
          },
        },
        diagnostics: [
          {
            level: 'warning',
            code: 'change.hotfix-scope-changed',
            message: reason,
          },
        ],
      };
    }
    const skills = await this.resolveLifecycleWorkSkills(
      'specification.plan',
      signal,
      [],
      state.runId,
    );
    const work = createLifecyclePhaseWork({
      runId: state.runId,
      checkEpoch: lifecycle.checkEpoch + 1,
      changeId: lifecycle.identity.changeId,
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      kind: 'specification.plan',
      actionSkill: skills.actionSkill,
      augmentationSkills: skills.augmentationSkills,
      skillComposition: skills.skillComposition,
      compositionDigest: state.composition.compositionDigest,
      projectSnapshotDigest: state.projectSnapshotDigest,
      projectConfigDigest,
      workspaceRepositoryId,
      repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
    });
    for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
      await this.coordinator.bindSkill(state.runId, skill);
    }
    const reasonCode =
      observation.invalidationKind === 'approval-authority'
        ? 'approval-authority-changed'
        : 'design-changed';
    const revised = await this.classifyAndApplyRecovery({
      state,
      lifecycle,
      observationId: this.recoveryObservationId('planning', {
        planningDigest: observation.planningDigest,
        reasonCode: observation.reasonCode,
        evidenceDigests: observation.evidenceDigests,
      }),
      layers: {
        planning: {
          status: 'drift',
          reasonCode,
          changedIdentities: [
            observation.invalidationKind === 'approval-authority'
              ? 'approval-authority'
              : 'planning-semantic',
          ],
        },
      },
      materialization: {
        work,
        inputDigest: observation.planningDigest,
        evidenceIds: observation.evidenceDigests,
        ...(observedVerifyGate ? { observedVerifyGate } : {}),
      },
      ...(lifecycle.phase === 'verify'
        ? {
            reobserve: async (latest: RunState) => {
              await this.assertEvidenceWorkspaceAuthorityCurrent(latest, signal, false);
              const confirmed = await this.observeChangePlanning(
                latest,
                latest.changeLifecycle!,
                signal,
              );
              if (
                confirmed.status !== 'invalid' ||
                confirmed.invalidationKind !== observation.invalidationKind ||
                confirmed.planningDigest !== observation.planningDigest
              )
                throw new Error('Verify planning observation changed before replacement');
            },
          }
        : {}),
    });
    await this.ctx.workExecutionAuthority.recordWorkCreated(state.runId, work);
    return {
      ...revised,
      value: await this.coordinator.status(state.runId),
      diagnostics: [
        ...revised.diagnostics,
        {
          level: 'warning',
          code: 'change.planning-revision-required',
          message: `Planning authority requires Design revision (${observation.reasonCode})`,
        },
      ],
    };
  }

  private recoveryObservationId(kind: string, facts: unknown): string {
    return `recovery-observation:${kind}:${createHash('sha256')
      .update(canonicalJson(facts))
      .digest('hex')}`;
  }

  private async classifyAndApplyRecovery(input: {
    state: RunState;
    lifecycle: ChangeLifecycleState;
    observationId: string;
    layers: Partial<Pick<RecoveryObservation, 'planning' | 'plan' | 'work' | 'evidence'>>;
    materialization: LifecycleRecoveryMaterialization;
    reobserve?: (state: RunState) => Promise<void>;
    beforeApply?: (
      decision: RecoveryDecision,
      materialization: LifecycleRecoveryMaterialization,
    ) =>
      | Promise<{ proceed: boolean; diagnostic?: string } | void>
      | { proceed: boolean; diagnostic?: string }
      | void;
  }): Promise<RuntimeResult<RunStatusView>> {
    const observation: RecoveryObservation = {
      schemaVersion: 1,
      runId: input.state.runId,
      expectedRevision: input.lifecycle.revision,
      checkEpoch: input.lifecycle.checkEpoch,
      observationId: input.observationId,
      planning: input.layers.planning ?? { status: 'current', changedIdentities: [] },
      plan: input.layers.plan ?? { status: 'current', changedIdentities: [] },
      work: input.layers.work ?? { status: 'current', changedIdentities: [] },
      evidence: input.layers.evidence ?? { status: 'current', changedIdentities: [] },
    };
    const decision = classifyRecoveryObservation(observation);
    if (!decision) throw new Error('Recovery observation did not select an invalid authority');
    const prepared = await input.beforeApply?.(decision, input.materialization);
    if (prepared && !prepared.proceed) {
      return {
        value: await this.coordinator.status(input.state.runId),
        diagnostics: [
          {
            level: 'warning',
            code: 'change.recovery-outcome-processing-error',
            message: prepared.diagnostic ?? 'Recovery Outcome acceptance requires re-observation',
          },
        ],
      };
    }
    return this.coordinator.acceptRecoveryDecision(
      input.state.runId,
      decision,
      input.materialization,
      input.reobserve ? { reobserve: input.reobserve } : undefined,
    );
  }

  private async resolveLifecycleWorkSkills(
    kind: string,
    signal?: AbortSignal,
    configuredAugmentationNames: readonly string[] = [],
    _runId?: string,
  ): Promise<{
    actionSkill: SkillUsageSnapshot;
    augmentationSkills: SkillUsageSnapshot[];
    skillComposition: EffectiveWorkSkillComposition;
    effectiveComposition: EffectiveSkillComposition;
  }> {
    void _runId;
    let resolved;
    try {
      resolved = await this.ctx.teamSkillComposition.resolveWork(
        BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
        kind,
        signal,
        configuredAugmentationNames,
      );
    } catch (error) {
      signal?.throwIfAborted();
      throw error;
    }
    return {
      actionSkill: resolved.actionSkill,
      augmentationSkills: resolved.augmentationSkills,
      skillComposition: resolved.skillComposition,
      effectiveComposition: resolved.effectiveComposition,
    };
  }

  private executionCheckouts(state: RunState) {
    const checkoutInput = state.trigger?.facts.executionCheckouts;
    if (!Array.isArray(checkoutInput)) {
      throw new Error('Runner did not provide execution checkout bindings');
    }
    const checkouts = checkoutInput.map((entry) => {
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof (entry as { repositoryId?: unknown }).repositoryId !== 'string' ||
        typeof (entry as { checkoutPath?: unknown }).checkoutPath !== 'string'
      ) {
        throw new Error('Runner execution checkout binding is malformed');
      }
      return entry as { repositoryId: string; checkoutPath: string };
    });
    return checkouts;
  }

  private async bindExecutionWorkspaceIntent(
    state: RunState,
    intent: ExecutionWorkspaceIntent,
    projectSnapshot: ProjectSnapshot,
  ): Promise<ExecutionWorkspaceBinding> {
    return this.ctx.executionWorkspace.bind({
      intent,
      project: projectSnapshot,
      checkouts: this.executionCheckouts(state),
    });
  }

  private async bindExecutionWorkspace(
    state: RunState,
    lifecycle: NonNullable<RunState['changeLifecycle']>,
    projectSnapshot: ProjectSnapshot,
  ): Promise<ExecutionWorkspaceBinding> {
    if (!lifecycle.workspaceIntent) {
      throw new Error('Build requires the approved Workspace intent');
    }
    return this.bindExecutionWorkspaceIntent(state, lifecycle.workspaceIntent, projectSnapshot);
  }

  private async assertRuntimeOutputUntracked(binding: ExecutionWorkspaceBinding): Promise<void> {
    const policy = this.ctx.repositoryInputPolicies.current();
    const tracked = await Promise.all(
      binding.repositories.map(async (repository) =>
        (
          await this.ctx.executionWorkspace.readTrackedInputs(
            repository.checkoutPath,
            repository.head,
          )
        )
          .filter((file) => isTrackedRuntimeOutput(policy, file))
          .map((file) => `${JSON.stringify(repository.repositoryId)}:${JSON.stringify(file)}`),
      ),
    );
    const violations = tracked.flat().sort();
    if (violations.length > 0) {
      throw new BuildConfigureObservationError(
        'change.build-tracked-runtime-output',
        `Build Configure found ${violations.length} tracked Runtime output path(s): ${violations.slice(0, 20).join(', ')}. ` +
          'Remove these paths from Git tracking, keep them ignored locally, and retry this Run.',
      );
    }
  }

  private async observeRuntimeOutputCleanup(
    state: RunState,
    observation: BuildWorkspaceRecovery,
    observed: ExecutionWorkspaceBinding | null,
    repositoryId: string,
  ): Promise<RuntimeOutputCleanupProof | null> {
    if (
      !observed ||
      !canAcceptBuildRuntimeCleanup(state) ||
      !isRuntimeOutputCleanupConflict(observation, repositoryId)
    )
      return null;
    const protocol = state.changeLifecycle!.buildProtocol!;
    const workspace = observed.repositories.find(
      (repository) => repository.repositoryId === repositoryId,
    );
    const prior = protocol.workspaceCheckpoint?.repositories.find(
      (repository) => repository.repositoryId === repositoryId,
    );
    if (
      !workspace ||
      !prior ||
      observed.repositories.some(
        (repository) =>
          repository.repositoryId !== repositoryId &&
          !protocol.workspaceCheckpoint!.repositories.some(
            (accepted) =>
              accepted.repositoryId === repository.repositoryId &&
              accepted.headRevision === repository.head,
          ),
      )
    )
      return null;
    const policy = this.ctx.repositoryInputPolicies.current();
    try {
      const lifecycle = state.changeLifecycle!;
      const completedTasks = lifecycle.tasks?.filter(
        (task) =>
          task.status === 'completed' &&
          task.completion?.source === 'runtime-work' &&
          protocol.plan?.packages.some(
            (workPackage) =>
              workPackage.taskIds.includes(task.taskId) &&
              protocol.packageCompletions.some(
                (completion) =>
                  completion.packageId === workPackage.packageId &&
                  completion.packageDigest === workPackage.digest,
              ),
          ),
      );
      let taskProjectionDigest: `sha256:${string}` | null = null;
      const deleted = await this.ctx.executionWorkspace.observeCleanupCommit(
        workspace.checkoutPath,
        prior.headRevision,
        workspace.head,
        completedTasks?.length
          ? async () => {
              const projection = await this.ctx.specification
                .evidenceProjection(lifecycle.identity.changeId)
                .catch((cause: unknown) => {
                  throw new RuntimeOutputCleanupPlanningUnavailable(
                    'Could not observe the current Tasks projection',
                    { cause },
                  );
                });
              const taskFile =
                projection.root.repositoryId === repositoryId
                  ? projection.files.find((file) => file.artifactId === 'tasks')
                  : undefined;
              if (!taskFile) return undefined;
              taskProjectionDigest = taskFile.rawDigest;
              return {
                path: taskFile.path,
                rawDigest: taskFile.rawDigest,
                matchesCommittedDocument: (document) => {
                  let projected = document;
                  for (const task of completedTasks) {
                    projected = completeSpecificationTaskDocument({
                      changeId: lifecycle.identity.changeId,
                      taskId: task.taskId,
                      taskRevision: task.taskRevision,
                      document: projected,
                    }).document;
                  }
                  const projections = [projected, projected.replace(/(?<!\r)\n/gu, '\r\n')];
                  return projections.some(
                    (text) =>
                      `sha256:${createHash('sha256').update(text).digest('hex')}` ===
                      taskFile.rawDigest,
                  );
                },
              };
            }
          : undefined,
      );
      if (!deleted?.length || deleted.some((file) => !isTrackedRuntimeOutput(policy, file)))
        return null;
      const othersClean = await Promise.all(
        observed.repositories
          .filter((repository) => repository.repositoryId !== repositoryId)
          .map((repository) =>
            this.ctx.executionWorkspace.isCheckoutClean(repository.checkoutPath),
          ),
      );
      if (!othersClean.every(Boolean)) return null;
      const stable = {
        repositoryId,
        priorHead: prior.headRevision,
        head: workspace.head,
        policyDigest: policy.digest,
        deletedCount: deleted.length,
      };
      return {
        ...stable,
        digest: `sha256:${createHash('sha256')
          .update(
            canonicalJson({
              ...stable,
              deleted,
              taskProjectionDigest,
            }),
          )
          .digest('hex')}`,
      };
    } catch (error) {
      if (error instanceof RuntimeOutputCleanupPlanningUnavailable) throw error;
      // Missing Git facts leave the normal unaccepted HEAD blocker in place.
      return null;
    }
  }

  private async executionBindingDrift(
    state: RunState,
    lifecycle: NonNullable<RunState['changeLifecycle']>,
    projectSnapshot: ProjectSnapshot,
    executionBinding: ExecutionBinding,
    invocationHost: WorkExecutionHostIdentity,
  ): Promise<'host' | 'checkout' | 'path' | null> {
    const observed = await this.bindExecutionWorkspace(state, lifecycle, projectSnapshot);
    const candidate = createExecutionBinding({
      strategy: lifecycle.buildProtocol!.strategy,
      revision: executionBinding.revision + 1,
      coordinatorHostId: invocationHost.id,
      workspaceBinding: observed,
      workspaceOwnerId: lifecycle.workspaceIntent!.workspaceId,
      localOverlayRef: `execution-workspace:${observed.localDigest.slice(-24)}`,
    });
    const withoutHead = (binding: ExecutionBinding) =>
      binding.repositories.map((repository) => ({
        repositoryId: repository.repositoryId,
        branchRef: repository.branchRef,
        isolation: repository.isolation,
        workspaceOwnerId: repository.workspaceOwnerId,
        worktreeId: repository.worktreeId,
      }));
    if (canonicalJson(withoutHead(candidate)) !== canonicalJson(withoutHead(executionBinding))) {
      return 'checkout';
    }
    if (candidate.localOverlayRef !== executionBinding.localOverlayRef) return 'path';
    if (candidate.coordinatorHostId !== executionBinding.coordinatorHostId) return 'host';
    return null;
  }

  private async authorizedProtectedBranchRebind(
    state: RunState,
    lifecycle: NonNullable<RunState['changeLifecycle']>,
    currentProjectSnapshot: ProjectSnapshot,
  ): Promise<AuthorizedProtectedBranchRebind | null> {
    const execution = state.workExecution;
    const rejectedPlan = [...(execution?.rejectedSubmissions ?? [])]
      .reverse()
      .find(
        (submission) =>
          submission.rejection.reasonCode === 'outcome-rejected' &&
          submission.outcome.result?.kind === 'build-plan-candidate',
      );
    const result = rejectedPlan?.outcome.result;
    const previousProjectSnapshot = await this.ctx.runStore.loadProjectSnapshot(state.runId);
    let poisonReconciliation: ProjectReconciliation | null = null;
    if (state.reconciliationRequired) {
      const trajectory = await this.ctx.runStore.loadTrajectory(state.runId);
      const value = trajectory.findLast((entry) => entry.type === 'recovery.reconciled')?.data
        .reconciliation;
      if (value && typeof value === 'object') {
        poisonReconciliation = value as ProjectReconciliation;
      }
    }
    const classified = classifyProtectedBranchRebind({
      phase: lifecycle.phase,
      workKind: lifecycle.currentWork?.kind ?? null,
      executionStatus: execution?.status ?? null,
      continuation: execution?.continuation ?? null,
      candidate: result?.kind === 'build-plan-candidate' ? result : null,
      binding: lifecycle.buildProtocol?.binding ?? null,
      protectedBranches: frozenProtectedBranches(state),
      previousProjectSnapshot,
      currentProjectSnapshot,
      reconciliationRequired: state.reconciliationRequired,
      poisonReconciliation,
    });
    if (!classified.authorized) return null;
    const invocationHost = execution?.hostInvocation?.host;
    const binding = lifecycle.buildProtocol?.binding;
    if (!invocationHost || !binding) return null;
    const drift = await this.executionBindingDrift(
      state,
      lifecycle,
      currentProjectSnapshot,
      binding,
      invocationHost,
    );
    return drift === 'checkout' ? classified.value : null;
  }

  private async priorAuthorizedBranchRebind(
    state: RunState,
    currentProjectSnapshot: ProjectSnapshot,
  ): Promise<
    | {
        kind: 'authorized-protected-branch-rebind';
        authorizationDigest: `sha256:${string}`;
        projectReconciliationDigest: `sha256:${string}`;
      }
    | undefined
  > {
    const previousProjectSnapshot = await this.ctx.runStore.loadProjectSnapshot(state.runId);
    const reconciliationDigest = projectReconciliationDigest(
      reconcileProjectSnapshots(previousProjectSnapshot, currentProjectSnapshot),
    );
    const trajectory = await this.ctx.runStore.loadTrajectory(state.runId);
    const fact = [...trajectory]
      .reverse()
      .map((entry) => entry.data.authorizedBranchRebind)
      .find(
        (value) =>
          value &&
          typeof value === 'object' &&
          (value as Record<string, unknown>).classification ===
            'authorized-protected-branch-rebind' &&
          (value as Record<string, unknown>).projectReconciliationDigest === reconciliationDigest,
      ) as Record<string, unknown> | undefined;
    if (
      !fact ||
      typeof fact.authorizationDigest !== 'string' ||
      !/^sha256:[a-f0-9]{64}$/u.test(fact.authorizationDigest)
    ) {
      return undefined;
    }
    return {
      kind: 'authorized-protected-branch-rebind',
      authorizationDigest: fact.authorizationDigest as `sha256:${string}`,
      projectReconciliationDigest: reconciliationDigest,
    };
  }

  private async observeExternalBuildHeads(
    state: RunState,
    observed: ExecutionWorkspaceBinding | null,
  ): Promise<IndependentBuildHead[]> {
    const protocol = state.changeLifecycle?.buildProtocol;
    if (!observed || !protocol?.binding || !protocol.workspaceCheckpoint) return [];
    if (
      `execution-workspace:${observed.localDigest.slice(-24)}` !== protocol.binding.localOverlayRef
    )
      return [];
    const { binding, workspaceCheckpoint } = protocol;
    const policy = this.ctx.repositoryInputPolicies.current();
    const proofs = await Promise.all(
      observed.repositories.map(async (repository) => {
        const { repositoryId, checkoutPath, head, branch, worktreeId } = repository;
        if (
          !isIndependentBuildRepository(state, repositoryId) &&
          !isReadOnlyBuildInput(state, repositoryId)
        ) {
          return null;
        }
        const bound = binding.repositories.find(
          (candidate) => candidate.repositoryId === repositoryId,
        );
        const previous = workspaceCheckpoint.repositories.find(
          (candidate) => candidate.repositoryId === repositoryId,
        );
        if (
          !bound ||
          !previous ||
          bound.branchRef !== branch ||
          previous.branchRef !== branch ||
          bound.worktreeId !== worktreeId ||
          previous.headRevision === head
        )
          return null;
        try {
          if (
            !(await this.ctx.executionWorkspace.isAncestor(
              checkoutPath,
              previous.headRevision,
              head,
            ))
          )
            return null;
          const tracked = await this.ctx.executionWorkspace.readTrackedInputs(checkoutPath, head);
          if (tracked.some((file) => isTrackedRuntimeOutput(policy, file))) return null;
          if (!(await this.ctx.executionWorkspace.isCheckoutClean(checkoutPath))) return null;
          return { repositoryId, previousHead: previous.headRevision, head };
        } catch {
          return null;
        }
      }),
    );
    return proofs.filter((proof): proof is IndependentBuildHead => proof !== null);
  }

  private async advanceBuildWorkspaceProgress(
    state: RunState,
    lifecycle: NonNullable<RunState['changeLifecycle']>,
    projectSnapshot: ProjectSnapshot,
    checkpoint: BuildWorkspaceCheckpoint,
    writableRepositoryIds: readonly string[],
  ): Promise<BuildWorkspaceCheckpoint> {
    const observed = await this.bindExecutionWorkspace(state, lifecycle, projectSnapshot);
    const independent = (await this.observeExternalBuildHeads(state, observed)).filter((proof) =>
      isIndependentBuildRepository(state, proof.repositoryId),
    );
    const externalInputHeads = new Map<string, string>();
    const ignored = new Set<string>();
    const plan = lifecycle.buildProtocol?.plan;
    for (const proof of independent) {
      if (plan?.packages.some((entry) => entry.repositoryIds.includes(proof.repositoryId))) {
        externalInputHeads.set(proof.repositoryId, proof.head);
      } else {
        ignored.add(proof.repositoryId);
      }
    }
    const currentWork = lifecycle.currentWork;
    const activePackage =
      currentWork?.kind === 'build.execute'
        ? plan?.packages.find((entry) => entry.packageId === currentWork.packageId)
        : undefined;
    const currentById = new Map(
      checkpoint.repositories.map((repository) => [repository.repositoryId, repository] as const),
    );
    const relations = Object.fromEntries(
      await Promise.all(
        observed.repositories.map(async (repository) => {
          const current = currentById.get(repository.repositoryId);
          if (!current) return [repository.repositoryId, 'non-fast-forward'] as const;
          const rechecking = lifecycle.buildProtocol?.readInputRevalidations?.some(
            ({ packageId }) => packageId === activePackage?.packageId,
          );
          if (
            rechecking &&
            writableRepositoryIds.includes(repository.repositoryId) &&
            !(await this.ctx.executionWorkspace.isCheckoutClean(repository.checkoutPath))
          ) {
            throw new BuildWorkspaceProgressError(
              `Cannot revalidate an uncommitted implementation in ${repository.repositoryId}.`,
              'unauthorized-head-change',
            );
          }
          if (current.headRevision === repository.head || ignored.has(repository.repositoryId)) {
            return [repository.repositoryId, 'unchanged'] as const;
          }
          let fastForward: boolean;
          try {
            fastForward = await this.ctx.executionWorkspace.isAncestor(
              repository.checkoutPath,
              current.headRevision,
              repository.head,
            );
          } catch (error) {
            throw new BuildWorkspaceProgressError(
              'Runtime could not establish repository ancestry',
              'observation-failed',
              { cause: error },
            );
          }
          const scope = activePackage?.writeScopes.find(
            (candidate) => candidate.repositoryId === repository.repositoryId,
          );
          if (fastForward && scope) {
            const committed = await this.ctx.executionWorkspace.commitPaths(
              repository.checkoutPath,
              current.headRevision,
              repository.head,
            );
            if (
              committed.some(
                (file) => !scope.paths.some((pattern) => runtimeWritePathMatches(pattern, file)),
              )
            ) {
              throw new BuildWorkspaceProgressError(
                `Committed files exceed the Package write scope in ${repository.repositoryId}. Isolate external commits before resubmitting this Work.`,
                'unauthorized-head-change',
              );
            }
          }
          return [
            repository.repositoryId,
            fastForward ? 'fast-forward' : 'non-fast-forward',
          ] as const;
        }),
      ),
    );
    return advanceBuildWorkspaceCheckpoint({
      current: checkpoint,
      observed: observed.repositories.map((repository) => ({
        repositoryId: repository.repositoryId,
        branchRef: repository.branch,
        headRevision: ignored.has(repository.repositoryId)
          ? currentById.get(repository.repositoryId)!.headRevision
          : repository.head,
      })),
      writableRepositoryIds,
      externalInputHeads,
      relations,
    });
  }

  private async assertBuildWorkspaceCheckpointCurrent(
    state: RunState,
    lifecycle: NonNullable<RunState['changeLifecycle']>,
    projectSnapshot: ProjectSnapshot,
    checkpoint: BuildWorkspaceCheckpoint,
  ): Promise<void> {
    const observed = await this.bindExecutionWorkspace(state, lifecycle, projectSnapshot);
    const independent = new Map(
      (await this.observeExternalBuildHeads(state, observed))
        .filter((proof) => isIndependentBuildRepository(state, proof.repositoryId))
        .map((proof) => [proof.repositoryId, proof]),
    );
    const actual = observed.repositories.map((repository) => ({
      repositoryId: repository.repositoryId,
      branchRef: repository.branch,
      headRevision: independent.get(repository.repositoryId)?.previousHead ?? repository.head,
    }));
    const accepted = checkpoint.repositories.map(({ repositoryId, branchRef, headRevision }) => ({
      repositoryId,
      branchRef,
      headRevision,
    }));
    if (canonicalJson(actual) !== canonicalJson(accepted)) {
      throw new Error('Build workspace changed after the last accepted Package checkpoint');
    }
  }

  private async approvedVerificationConfigPublication(
    state: RunState,
    observed: ExecutionWorkspaceBinding | null,
    runBaseline: ProjectSnapshot,
  ) {
    const repositoryId = this.projectInput?.workspaceRepositoryId;
    const protocol = state.changeLifecycle?.buildProtocol;
    const profileId = state.trigger?.facts.verificationProfileId;
    const baselineExecutionDigest = state.trigger?.facts.projectConfigDigest;
    if (
      typeof baselineExecutionDigest !== 'string' ||
      !repositoryId ||
      protocol?.status !== 'ready-for-verify' ||
      typeof profileId !== 'string'
    )
      return null;
    const previous = protocol.workspaceCheckpoint?.repositories.find(
      (repo) => repo.repositoryId === repositoryId,
    );
    const current = observed?.repositories.find((repo) => repo.repositoryId === repositoryId);
    if (!previous || !current || current.branch !== previous.branchRef) return null;
    const matchesBuildCheck = previous.headRevision === current.head;
    const baselineHead = runBaseline.repositories.find((repo) => repo.id === repositoryId)?.head;
    if (!baselineHead || baselineHead === current.head) return null;
    const publication = await observeVerifyProfilePublication({
      workspace: current.checkoutPath,
      profileId,
      checkpointHead: previous.headRevision,
      baselineHead,
      requireConfigOnlyHistory: !matchesBuildCheck,
      head: current.head,
      baselineExecutionDigest,
    });
    return publication ? { ...publication, repositoryId } : null;
  }

  prepareShape(
    input: PrepareShapeInput,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    return this.operations.run({ cancellable: false, signal }, async () => {
      const { runId } = input;
      const state = await this.ctx.runStore.loadRun(runId);
      const lifecycle = state.changeLifecycle;
      if (
        lifecycle?.protocol !== 'tasks-v1' ||
        !['shape', 'build'].includes(lifecycle.phase) ||
        !['running', 'waiting'].includes(state.status) ||
        state.reconciliationRequired
      )
        throw new Error('Expected a current Shape Run');
      const { changeId, workspaceId } = lifecycle.identity;
      const planned = state.trigger?.facts.plannedIsolation;
      const isolation = parseExecutionIsolation(input.isolation ?? planned);
      if (planned && planned !== isolation)
        throw new Error('Shape isolation must match the prepared checkout');
      const intent = createExecutionWorkspaceIntent({ workspaceId, changeId, isolation });
      const binding = await this.taskBinding(state, intent);
      const scope = createShapeScope(
        {
          intent,
          binding,
          writeScopes: input.writeScopes,
          constraints: input.constraints,
          ...(input.requireIndependentReview !== undefined
            ? { requireIndependentReview: input.requireIndependentReview }
            : {}),
        },
        frozenProtectedBranches(state),
      );
      if (lifecycle.phase === 'build' && lifecycle.scope) {
        const approved = lifecycle.scope;
        const unchanged = createShapeScope(
          { ...scope, binding: approved.binding },
          frozenProtectedBranches(state),
        );
        if (
          unchanged.digest === approved.digest &&
          binding.localDigest === approved.binding.localDigest
        ) {
          const planning = await this.observeChangePlanning(state, lifecycle, signal);
          if (planning.status === 'unavailable') throw new Error(planning.reason);
          if (planning.status === 'authorized')
            return { value: await this.coordinator.status(runId), diagnostics: [] };
        }
      }
      const approvalPhase = 'design';
      const { changeBranch } = await this.loadChangePlanningContext(
        state,
        lifecycle,
        approvalPhase,
      );
      let tasks: readonly SpecificationTask[] = [];
      const assessment = await this.ctx.specificationPlanning.assess({
        changeId,
        decisionRunId: runId,
        approvalPhase,
        changeBranch,
        buildStrategyDigest: scope.digest,
        approvalScope: 'shape:' + scope.digest,
        ...(signal ? { signal } : {}),
        preflight: async ({ manifest }) => {
          if (manifest.schema.schemaName !== 'spec-driven')
            throw new Error('Shape requires the spec-driven OpenSpec schema');
          tasks = (await this.ctx.specification.tasks(changeId, signal)).tasks;
          assertSpecificationTaskAcceptance(tasks);
          return { evidenceDigests: [approvedAcceptanceSet(tasks).acceptanceSetHash] };
        },
      });
      const approval = assessment.approval;
      if (!approval || assessment.status === 'blocked') throw new Error(assessment.reason);
      const { requestId, proposalHash } = approval.decisionRequest;
      if (
        lifecycle.waitCondition?.kind === 'human-decision' &&
        lifecycle.waitCondition.requestId === requestId &&
        lifecycle.waitCondition.proposalDigest === proposalHash
      )
        return this.advanceShapeDecision(state, signal);
      return this.coordinator.acceptChangeObservation(runId, {
        kind: 'shape-proposed',
        expectedRevision: lifecycle.revision,
        scope,
        tasks,
        requestId,
        proposalDigest: proposalHash,
        inputDigest: approval.snapshot.planningManifestDigest,
      });
    });
  }

  private async taskBinding(state: RunState, intent: ExecutionWorkspaceIntent) {
    if (!this.projectInput || state.reconciliationRequired)
      throw new Error('Restore the registered workspace before continuing Tasks');
    const [previous, project, config] = await Promise.all([
      this.ctx.runStore.loadProjectSnapshot(state.runId),
      this.ctx.project.snapshot(this.projectInput),
      loadProjectConfig(this.workspaceRoot),
    ]);
    if (
      reconcileProjectSnapshots(previous, project).requiresReconciliation ||
      project.diagnostics.length
    )
      throw new Error(
        'Shape workspace identity changed. Restore the registered repositories, branches and remotes.',
      );
    if ('sha256:' + config.effectiveDigest !== state.trigger?.facts.projectConfigDigest)
      throw new Error(
        'Project policies changed. Restore the approved constraints before continuing.',
      );
    const binding = await this.bindExecutionWorkspaceIntent(state, intent, project);
    if (
      binding.repositories.some(
        (repo) =>
          !project.repositories.some(
            (snapshot) =>
              snapshot.id === repo.repositoryId &&
              snapshot.branch === repo.branch &&
              snapshot.head === repo.head,
          ),
      )
    )
      throw new Error('Shape checkout differs from the registered repository');
    return binding;
  }

  private async advanceShapeDecision(
    state: RunState,
    signal?: AbortSignal,
    input?: DecideChangeRunInput,
  ): Promise<RuntimeResult<RunStatusView>> {
    const { runId } = state;
    const lifecycle = state.changeLifecycle!;
    const scope = lifecycle.scope;
    const wait = lifecycle.waitCondition;
    if (!scope || wait?.kind !== 'human-decision' || state.status !== 'waiting')
      throw new Error('Prepare Shape before deciding');
    const { changeId } = lifecycle.identity;
    const approvalPhase = 'design';
    const { requestId, proposalDigest, inputDigest } = wait;
    if (
      input &&
      (input.response.requestId !== requestId ||
        input.response.proposalHash !== proposalDigest ||
        (input.isolation && input.isolation !== scope.intent.isolation))
    )
      throw new Error('Shape proposal changed');
    const saved = await this.ctx.specificationPlanning.status(changeId, approvalPhase);
    if (!input && !saved?.decision)
      return { value: await this.coordinator.status(runId), diagnostics: [] };
    const assertScope = async () => {
      const binding = await this.taskBinding(state, scope.intent);
      const current = createShapeScope({ ...scope, binding }, frozenProtectedBranches(state));
      if (current.digest !== scope.digest)
        throw new Error('Reconfirm Shape for changed repository or branch');
    };
    await assertScope();
    const { approval, validation } = await this.ctx.specificationPlanning.assertCurrentProposal(
      changeId,
      approvalPhase,
      requestId,
      proposalDigest,
    );
    if (
      approval.snapshot.buildStrategyDigest !== scope.digest ||
      approval.snapshot.planningManifestDigest !== inputDigest
    )
      throw new Error('Shape scope or approval changed');
    const decided = input
      ? await this.ctx.specificationPlanning.decide({
          changeId,
          approvalPhase,
          response: input.response,
          actor: input.actor,
          recordedViaRunId: runId,
          isolation: scope.intent.isolation,
          ...(input.interaction ? { interaction: input.interaction } : {}),
        })
      : approval;
    if (decided.status !== 'approved')
      return this.coordinator.acceptChangeObservation(runId, {
        kind: 'shape-revision',
        expectedRevision: lifecycle.revision,
        reason: decided.status,
      });
    const evidenceIds = [validation.validationDigest, decided.decision!.approvalHash!];
    const acceptance = this.specificationGateAcceptance(
      lifecycle,
      approvalPhase,
      {
        approval: decided,
        validation,
        status: 'approved',
        reason: 'Shape approved',
        evidenceDigests: evidenceIds,
      },
      signal,
      lifecycle.tasks,
    );
    return this.coordinator.acceptChangeObservation(
      runId,
      { kind: 'shape-approved', requestId, proposalDigest, inputDigest, evidenceIds },
      {
        ...acceptance,
        reobserve: async () => {
          await assertScope();
          await acceptance.reobserve();
        },
      },
    );
  }

  private async assertTaskFiles(
    state: RunState,
    binding: ExecutionWorkspaceBinding,
    project?: ProjectSnapshot,
    pending: readonly string[] = [],
  ) {
    const lifecycle = state.changeLifecycle!;
    const git = this.ctx.executionWorkspace;
    const root = state.trigger?.facts.specificationRoot as { repositoryId?: string } | undefined;
    await Promise.all(
      binding.repositories.map(async (repo) => {
        if (await git.isCheckoutClean(repo.checkoutPath, project)) return;
        if (!lifecycle.localArchive || !git.pendingTaskPaths)
          throw new Error('Restore the clean candidate checkout in ' + repo.repositoryId);
        const base = lifecycle.scope!.binding.repositories.find(
          (r) => r.repositoryId === repo.repositoryId,
        )!;
        const dirty = await git.pendingTaskPaths(repo.checkoutPath);
        const candidate =
          base.head === repo.head
            ? []
            : await git.commitPaths(repo.checkoutPath, base.head, repo.head);
        const workspace = root?.repositoryId === repo.repositoryId;
        const declared = lifecycle
          .scope!.writeScopes.filter((s) => s.repositoryId === repo.repositoryId)
          .flatMap((s) => s.paths)
          .filter((pattern) => pattern !== '**');
        const affected = dirty.filter((file) => {
          if (workspace && pending.includes(file)) return false;
          return (
            candidate.includes(file) ||
            declared.some((pattern) => runtimeWritePathMatches(pattern, file)) ||
            (workspace &&
              (file === 'repoctopus.yaml' ||
                file === 'openspec/config.yaml' ||
                file.startsWith('openspec/changes/' + lifecycle.identity.changeId + '/') ||
                file.startsWith('openspec/specs/')))
          );
        });
        if (affected.length)
          throw new Error(
            'Commit or isolate pending candidate changes in ' +
              repo.repositoryId +
              ': ' +
              affected.join(', '),
          );
      }),
    );
  }

  private async assertTaskCandidate(
    state: RunState,
    candidate: TaskCandidate,
    observed?: Awaited<ReturnType<WorkflowRuns['taskBinding']>>,
  ) {
    const scope = state.changeLifecycle?.scope;
    if (!scope) throw new Error('No approved Shape');
    const binding = observed ?? (await this.taskBinding(state, scope.intent));
    assertCandidateHeads(scope, candidate, binding);
    await this.assertTaskFiles(state, binding);
    const git = this.ctx.executionWorkspace;
    for (const repo of binding.repositories) {
      const base = scope.binding.repositories.find(
        (item) => item.repositoryId === repo.repositoryId,
      )!;
      if (base.head === repo.head) continue;
      if (
        !scope.writeScopes.some((item) => item.repositoryId === repo.repositoryId) ||
        !(await git.isAncestor(repo.checkoutPath, base.head, repo.head))
      )
        throw new Error('Unauthorized candidate HEAD in ' + repo.repositoryId);
      assertTaskChanges(
        scope,
        repo.repositoryId,
        await git.commitPaths(repo.checkoutPath, base.head, repo.head),
      );
    }
    await this.assertRuntimeOutputUntracked(binding);
  }

  flushRecoveryTelemetry(runId: string) {
    return this.coordinator.flushTelemetry(runId);
  }

  async recoverRun(input: RecoveryRequest) {
    const { runId, to, confirm, reason, actor, implementationRunnerId } = input;
    const { state, pendingTransition } = await this.ctx.runStore.inspect(runId);
    if (!state || pendingTransition)
      throw new Error('Inspect the incomplete local Run journal before recovery');
    const lifecycle = state.changeLifecycle;
    if (lifecycle?.protocol !== 'tasks-v1' || lifecycle.legacyHandoff)
      return this.recoverLegacy(input);
    if (input.evidence || to === 'end')
      throw new Error('Use current Tasks and approved checkouts for this handoff');
    if (
      state.reconciliationRequired ||
      state.status !== 'running' ||
      !lifecycle.scope ||
      !lifecycle.tasks ||
      lifecycle.waitCondition ||
      lifecycle.blocker
    )
      throw new Error('Resolve the current blocker or approval before continuing');
    const execution = state.workExecution;
    if (to === 'verify' && lifecycle.phase !== 'build')
      throw new Error('Resume Verify from an approved Build');
    if (
      to === 'archive' &&
      (lifecycle.phase !== 'verify' ||
        !lifecycle.candidate ||
        !execution?.receiptId ||
        !['outcome', 'validated'].includes(execution.status) ||
        execution.workId !== lifecycle.currentWork?.workId ||
        execution.inputDigest !== lifecycle.verificationInput?.digest ||
        execution.hostOutcome?.status !== 'succeeded')
    )
      throw new Error(
        'Archive requires a current successful Verify review. Settle the active task first.',
      );
    const commits =
      to === 'verify'
        ? (await this.taskBinding(state, lifecycle.scope.intent)).repositories.map(
            ({ repositoryId, head }) => ({ repositoryId, head }),
          )
        : lifecycle.candidate!.commits;
    const preview = recoveryPreview(state, input, { commits });
    if (preview.pending.length)
      throw new Error('Reconcile the active invocation before continuing');
    if (!confirm) return { ...preview, commits, status: 'preview' as const };
    if (!actor.trim() || !reason?.trim() || confirm !== preview.confirmation)
      throw new Error('Stale recovery confirmation or missing --reason');
    // Re-enter the ordinary transition with exactly the previewed commits or receipt.
    const view =
      to === 'verify'
        ? (
            await this.submitCandidate({
              runId,
              expectedRevision: lifecycle.revision,
              candidate: candidateFromReport(
                lifecycle.tasks,
                {
                  summary: actor + ' — ' + reason,
                  ...(implementationRunnerId ? { implementationRunnerId } : {}),
                },
                commits,
              ),
            })
          ).value
        : (
            await this.settleVerify({ runId }, undefined, undefined, {
              receiptId: execution!.receiptId!,
              revision: lifecycle.revision,
            })
          ).value.run;
    return {
      status: view.changeLifecycle?.phase === to ? ('applied' as const) : ('paused' as const),
      runId,
      to,
      phase: view.changeLifecycle?.phase,
    };
  }

  recoverLegacy(input: RecoveryRequest) {
    return this.operations.run({ cancellable: false }, () =>
      recoverLegacy(
        this.ctx,
        {
          workspaceRoot: this.workspaceRoot,
          coordinator: this.coordinator,
          protectedBranches: frozenProtectedBranches,
          bind: (state, intent) => this.taskBinding(state, intent),
          checkCandidate: (state, candidate) => this.assertTaskCandidate(state, candidate),
          planning: (state, lifecycle) => this.observeChangePlanning(state, lifecycle),
        },
        input,
      ),
    );
  }

  submitCandidate(
    input: SubmitCandidateInput,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    return this.operations.run({ cancellable: false, signal }, async () => {
      const { runId } = input;
      const state = await this.ctx.runStore.loadRun(runId);
      const lifecycle = state.changeLifecycle;
      if (lifecycle?.protocol !== 'tasks-v1' || state.status !== 'running')
        throw new Error('Expected an active Tasks Run');
      if (!lifecycle.tasks || !lifecycle.scope) throw new Error('Expected an approved Shape');
      const reported = !('candidate' in input);
      if (reported && input.expectedRevision !== lifecycle.revision)
        throw new Error('Stale Build candidate');
      const observed = reported ? await this.taskBinding(state, lifecycle.scope.intent) : undefined;
      const candidate = reported
        ? candidateFromReport(
            lifecycle.tasks,
            input,
            observed!.repositories.map(({ repositoryId, head }) => ({ repositoryId, head })),
          )
        : input.candidate;
      if (!candidate || !Array.isArray(candidate.taskIds) || !Array.isArray(candidate.commits))
        throw new Error('Provide candidate.taskIds and candidate.commits for this Build revision');
      if (lifecycle.candidate && canonicalJson(lifecycle.candidate) === canonicalJson(candidate))
        return { value: await this.coordinator.status(runId), diagnostics: [] };
      if (
        lifecycle.phase !== 'build' ||
        input.expectedRevision !== lifecycle.revision ||
        !lifecycle.tasks
      )
        throw new Error('Stale Build candidate');
      const planning = await this.observeChangePlanning(state, lifecycle, signal);
      if (planning.status === 'unavailable') throw new Error(planning.reason);
      if (planning.status === 'invalid')
        return this.coordinator.acceptChangeObservation(runId, {
          kind: 'shape-revision',
          expectedRevision: lifecycle.revision,
          reason: planning.reason,
        });
      const tasks = completedTasks(lifecycle.tasks, candidate);
      assertCandidateChecks(
        tasks,
        candidate,
        lifecycle.rework?.reusableChecks,
        lifecycle.scope?.requireIndependentReview,
      );
      await this.assertTaskCandidate(state, candidate, observed);
      return this.prepareTaskReview(
        { ...state, changeLifecycle: { ...lifecycle, tasks } },
        planning.workspaceRepositoryId,
        candidate,
        signal,
      );
    });
  }

  private async prepareTaskReview(
    state: RunState,
    workspaceRepositoryId: string,
    candidate: TaskCandidate,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    const { runId } = state;
    const lifecycle = state.changeLifecycle!;
    const config = await loadProjectConfig(this.workspaceRoot);
    assertVerifierConfig(config.shared);
    const verificationInput = createHostReviewInput({
      runId,
      checkEpoch: lifecycle.checkEpoch + 1,
      tasks: lifecycle.tasks ?? [],
      candidateDigest: evidenceInputDigest(candidate),
      projectConfigDigest: `sha256:${config.effectiveDigest}`,
      compositionDigest: state.composition.compositionDigest,
    });
    const skills = await this.resolveLifecycleWorkSkills('evidence.verify', signal, [], runId);
    const work = createVerifyWork({
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      checkEpoch: verificationInput.checkEpoch,
      verification: verificationInput,
      actionSkill: skills.actionSkill,
      augmentationSkills: skills.augmentationSkills,
      skillComposition: skills.skillComposition,
      workspaceRepositoryId,
      repositoryIds: candidate.commits.map(({ repositoryId }) => repositoryId),
    });
    for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
      await this.coordinator.bindSkill(runId, skill);
    }
    const advanced = await this.coordinator.acceptChangeObservation(
      runId,
      {
        kind: 'tasks-submitted',
        expectedRevision: lifecycle.revision,
        candidate,
        verificationInput,
        work,
      },
      {
        reobserve: async (latest) => {
          if (
            latest.changeLifecycle?.phase !== 'build' ||
            latest.changeLifecycle.revision !== lifecycle.revision
          )
            throw new Error('Build candidate changed before Verify');
          await this.assertTaskCandidate(latest, candidate);
          const authority = await this.observeChangePlanning(
            latest,
            latest.changeLifecycle,
            signal,
          );
          if (authority.status !== 'authorized') throw new Error(authority.reason);
          await this.assertReviewPolicy(latest, verificationInput);
        },
      },
    );
    await this.ctx.workExecutionAuthority.recordWorkCreated(runId, work);
    return { ...advanced, value: await this.coordinator.status(runId) };
  }

  private async prepareChangeVerification(
    state: RunState,
    workspaceRepositoryId: string,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    const { runId } = state;
    const lifecycle = state.changeLifecycle!;
    const check = lifecycle.buildProtocol?.checkEvidence;
    const profileId = state.trigger?.facts.verificationProfileId;
    if (!check?.accepted || typeof profileId !== 'string' || !profileId) {
      throw new Error('Preparing Verify requires an accepted Build Check and a Profile identity');
    }
    const pending = async (message: string): Promise<RuntimeResult<RunStatusView>> => ({
      value: await this.coordinator.status(runId),
      diagnostics: [{ level: 'info', code: 'change.verify-configuration-required', message }],
    });
    const assertBuild = async (latest: RunState) => {
      if (
        !this.projectInput ||
        !check ||
        latest.changeLifecycle?.buildProtocol?.checkEvidence?.evidenceId !== check.evidenceId
      ) {
        throw new Error('Preparing Verify requires the current accepted Build Check');
      }
      const [previous, current] = await Promise.all([
        this.ctx.runStore.loadProjectSnapshot(runId),
        this.ctx.project.snapshot(this.projectInput),
      ]);
      const observed = await this.bindExecutionWorkspace(latest, latest.changeLifecycle, current);
      const publication = await this.approvedVerificationConfigPublication(
        latest,
        observed,
        previous,
      );
      const recovery = classifyBuildWorkspaceRecovery({
        state: latest,
        previous,
        current,
        observed,
        verifiedHeads: await this.observeExternalBuildHeads(latest, observed),
        ...(publication ? { verificationConfigPublication: publication } : {}),
      });
      if (recovery.conflicts.length) {
        throw new Error(`Workspace changed after Build Check: ${recovery.conflicts.join(', ')}`);
      }
      return publication;
    };
    const config = await loadProjectConfig(this.workspaceRoot);
    const profile = config.shared.profiles.find(({ id }) => id === profileId);
    if (!profile) {
      return pending(`Configure the Verify Profile '${profileId}' and resume this Run.`);
    }
    const publication = await assertBuild(state);
    const currentConfigDigest = `sha256:${config.effectiveDigest}` as const;
    if (currentConfigDigest !== state.trigger?.facts.projectConfigDigest && !publication) {
      return pending('Commit the approved Verify Profile update before resuming this Run.');
    }

    let evidencePlan: Awaited<ReturnType<EvidenceCoordinator['plan']>>;
    try {
      evidencePlan = await this.ctx.evidenceCoordinator.plan(profileId, runId);
      resolveAcceptanceCoverage(lifecycle.tasks ?? [], evidencePlan.plan);
    } catch (error) {
      return pending(
        `Verify inputs are not ready: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const skills = await this.resolveLifecycleWorkSkills('evidence.verify', signal, [], runId);
    const boundSkills = [
      ...(state.skillUsageSnapshots ?? []),
      skills.actionSkill,
      ...skills.augmentationSkills,
    ].filter(
      (skill, index, all) =>
        all.findIndex(
          (candidate) => candidate.name === skill.name && candidate.provider === skill.provider,
        ) === index,
    );
    const freeze = (plan: typeof evidencePlan) =>
      createVerificationInput({
        runId,
        checkEpoch: lifecycle.checkEpoch + 1,
        tasks: lifecycle.tasks ?? [],
        fingerprint: plan.fingerprint,
        plan: plan.plan,
        projectConfigDigest: `sha256:${plan.plan.configDigest}`,
        compositionDigest: state.composition.compositionDigest,
        skills: boundSkills,
      });
    const verificationInput = freeze(evidencePlan);
    if (verificationInput.projectConfigDigest !== currentConfigDigest) {
      return pending('Verify configuration changed during preparation. Retry the same Run.');
    }
    const work = createVerifyWork({
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      checkEpoch: lifecycle.checkEpoch + 1,
      verification: verificationInput,
      actionSkill: skills.actionSkill,
      augmentationSkills: skills.augmentationSkills,
      skillComposition: skills.skillComposition,
      workspaceRepositoryId,
      repositoryIds: evidencePlan.fingerprint.manifest.repositories.map(
        (repository) => repository.repositoryId,
      ),
    });
    for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
      await this.coordinator.bindSkill(runId, skill);
    }
    const advanced = await this.coordinator.acceptChangeObservation(
      runId,
      {
        kind: 'build-verification-ready',
        buildCheckEvidenceId: check.evidenceId,
        verificationInput,
        work,
      },
      {
        reobserve: async (latest) => {
          const refreshedPublication = await assertBuild(latest);
          const refreshed = freeze(await this.ctx.evidenceCoordinator.plan(profileId, runId));
          if (
            canonicalJson(publication) !== canonicalJson(refreshedPublication) ||
            refreshed.digest !== verificationInput.digest
          ) {
            throw new Error('Verify inputs changed during preparation. Retry the same Run.');
          }
        },
      },
    );
    await this.ctx.workExecutionAuthority.recordWorkCreated(runId, work);
    return { ...advanced, value: await this.coordinator.status(runId) };
  }

  private async recoverBoundBuildWorkspace(
    runId: string,
    entrypoint: 'next' | 'resume',
  ): Promise<RuntimeResult<ResumeView> | null> {
    const state = await this.ctx.runStore.loadRun(runId);
    const lifecycle = state.changeLifecycle;
    if (
      lifecycle?.phase !== 'build' ||
      !lifecycle.buildProtocol?.binding ||
      !lifecycle.buildProtocol.workspaceCheckpoint ||
      lifecycle.currentWork?.kind === 'build.configure'
    )
      return null;
    const previous = await this.ctx.runStore.loadProjectSnapshot(runId);
    if (!this.projectInput)
      throw new Error('Build recovery requires current project observation configuration');
    const current = await this.ctx.project.snapshot(this.projectInput);
    const planning =
      lifecycle.currentWork?.kind === 'build.plan'
        ? await this.observeChangePlanning(state, lifecycle)
        : null;
    if (planning?.status === 'unavailable') return this.planningObservationUnavailable(runId);
    const authorization = await this.authorizedProtectedBranchRebind(state, lifecycle, current);
    if (authorization) {
      const base = await this.loadChangePlanningBase(state, lifecycle, 'design');
      const dispatched = await this.dispatchExecutionBindingRevalidation({
        state,
        lifecycle,
        projectSnapshot: current,
        projectConfigDigest: base.projectConfigDigest,
        workspaceRepositoryId: base.workspaceRepositoryId,
        reasonCode: 'protected-branch-correction',
        authorizedRebind: { entrypoint, evidence: authorization },
      });
      return {
        ...dispatched,
        value: {
          ...dispatched.value,
          reconciliation: { ...authorization.reconciliation, requiresReconciliation: false },
          execution: await this.ctx.workExecutionAuthority.recovery(runId),
        },
      };
    }
    let observed: ExecutionWorkspaceBinding | null = null;
    let observationError: string | undefined;
    try {
      observed = await this.bindExecutionWorkspace(state, lifecycle, current);
    } catch (error) {
      observationError =
        error instanceof ExecutionWorkspaceBindingError
          ? error.code
          : 'checkout-observation-failed';
    }
    const publication = await this.approvedVerificationConfigPublication(state, observed, previous);
    const verifiedHeads = await this.observeExternalBuildHeads(state, observed);
    const classified = classifyBuildWorkspaceRecovery({
      ...(publication ? { verificationConfigPublication: publication } : {}),
      state,
      previous,
      current,
      observed,
      verifiedHeads,
      ...(observationError ? { observationError } : {}),
      ...(planning?.snapshot
        ? {
            planningPublication: {
              repositoryId: planning.workspaceRepositoryId,
              snapshotDigest: planning.snapshot.digest,
            },
          }
        : {}),
    });
    const reobserveGit = async (latest: RunState) => {
      const live = await this.ctx.project.snapshot(this.projectInput!);
      const binding = await this.bindExecutionWorkspace(latest, latest.changeLifecycle!, live);
      const observedHeads = await this.observeExternalBuildHeads(latest, binding);
      if (
        live.digest !== current.digest ||
        binding.stateDigest !== observed?.stateDigest ||
        canonicalJson(observedHeads) !== canonicalJson(verifiedHeads)
      ) {
        throw new Error('Build workspace changed during recovery; retry the same Run');
      }
    };
    if (
      classified.readInputHeads?.length === classified.conflicts.length &&
      classified.conflicts.length
    ) {
      if (state.reconciliationRequired) {
        const reconciled = await this.coordinator.reconcileBuildWorkspace(
          runId,
          classified,
          undefined,
          reobserveGit,
        );
        if (reconciled.value.state.reconciliationRequired) return reconciled;
        return this.recoverBoundBuildWorkspace(runId, entrypoint);
      }
      const active = state.workExecution;
      if (
        entrypoint === 'next' &&
        active?.status === 'submitted' &&
        active.workId === lifecycle.currentWork?.workId &&
        active.checkEpoch === lifecycle.checkEpoch &&
        active.pendingSubmission &&
        active.pendingSubmission.outcome.status !== 'unknown'
      ) {
        const intent = await this.ctx.workExecutionAuthority.loadIntent(runId);
        if (intent.intentId !== active.intentId) {
          throw new Error('Build input observation belongs to a superseded Work claim');
        }
        await reobserveGit(state);
        await this.ctx.workExecutionAuthority.rejectHostSubmission({
          intent,
          expectedPending: active.pendingSubmission,
          reasonCode: 'workspace-read-input-stale',
          diagnostic: 'This Outcome used a stale Build read input and cannot advance the Run.',
        });
        return this.recoverBoundBuildWorkspace(runId, entrypoint);
      }
      const refreshed = await this.reobserveBuildReadInputs(state, previous, classified);
      if (refreshed) return refreshed;
      const status = await this.coordinator.status(runId);
      const execution = await this.ctx.workExecutionAuthority.recovery(runId);
      return {
        value: {
          ...status,
          continuation: { ...execution, continuation: 'reobserve', reason: 'project-drift' },
          reconciliation: { ...classified.reconciliation, requiresReconciliation: false },
          execution,
        },
        diagnostics: [
          {
            level: 'warning',
            code: 'change.build-read-input-recovery-pending',
            message:
              'Build read inputs changed while a Work is unresolved. Settle the original invocation first; inspect any existing writes before retrying.',
          },
        ],
      };
    }
    const target = state.trigger?.facts.targetBranch as { repositoryId?: string } | undefined;
    let result;
    try {
      const proof = target?.repositoryId
        ? await this.observeRuntimeOutputCleanup(state, classified, observed, target.repositoryId)
        : null;
      const cleanupPlanning = proof ? await this.observeChangePlanning(state, lifecycle) : null;
      if (cleanupPlanning?.status === 'unavailable')
        return this.planningObservationUnavailable(runId);
      const cleanup =
        proof && cleanupPlanning?.status === 'authorized'
          ? this.prepareRuntimeOutputCleanup(
              state,
              classified,
              previous,
              proof,
              cleanupPlanning.projectConfigDigest,
            )
          : undefined;
      result = await this.coordinator.reconcileBuildWorkspace(
        runId,
        classified,
        cleanup,
        classified.independentHeads?.length ? reobserveGit : undefined,
      );
    } catch (error) {
      if (error instanceof RuntimeOutputCleanupPlanningUnavailable)
        return this.planningObservationUnavailable(runId);
      throw error;
    }
    if (result.value.reissuedWork) {
      await this.ctx.workExecutionAuthority.recordWorkCreated(runId, result.value.reissuedWork);
    }
    if (!result.value.state.reconciliationRequired && planning?.status === 'invalid') {
      const latest = result.value.state;
      const revised = await this.returnToDesignForPlanningRevision(
        latest,
        latest.changeLifecycle!,
        planning,
        current,
        planning.projectConfigDigest,
        planning.workspaceRepositoryId,
      );
      result = {
        ...revised,
        value: { ...revised.value, reconciliation: result.value.reconciliation },
      };
      if (revised.value.continuation?.workspaceCorrection) {
        return {
          ...result,
          value: { ...result.value, execution: revised.value.continuation },
        };
      }
    }
    const recovery = await this.ctx.workExecutionAuthority.recovery(runId);
    const finalStatus = await this.coordinator.status(runId);
    const execution = finalStatus.state.reconciliationRequired
      ? { ...recovery, continuation: 'reconcile' as const, reason: 'project-drift' as const }
      : recovery;
    return {
      ...result,
      value: {
        ...finalStatus,
        reconciliation: {
          ...result.value.reconciliation,
          requiresReconciliation: finalStatus.state.reconciliationRequired,
        },
        execution,
      },
    };
  }

  private async reobserveBuildReadInputs(
    state: RunState,
    previous: ProjectSnapshot,
    observation: BuildWorkspaceRecovery,
  ): Promise<RuntimeResult<ResumeView> | null> {
    const proofs = observation.readInputHeads;
    if (
      !proofs?.length ||
      observation.conflicts.length !== proofs.length ||
      !canReobserveBuildInputs(state)
    )
      return null;
    const lifecycle = state.changeLifecycle!;
    const protocol = lifecycle.buildProtocol!;
    const { plan, workspaceCheckpoint, strategy, binding } = protocol;
    const isSettled = async (run: RunState, observed: ExecutionWorkspaceBinding) => {
      if (!hasSettledBuildReadInputOutcome(run)) return true;
      const work = run.changeLifecycle!.currentWork!;
      if (work.kind === 'build.check') return true;
      const active = plan!.packages.find((entry) => entry.packageId === work.packageId);
      if (!active || active.sideEffectClass !== 'repository-write') return false;
      for (const { repositoryId } of active.writeScopes) {
        const live = observed.repositories.find((entry) => entry.repositoryId === repositoryId);
        const accepted = workspaceCheckpoint!.repositories.find(
          (entry) => entry.repositoryId === repositoryId,
        );
        if (
          !live ||
          live.head !== accepted?.headRevision ||
          !(await this.ctx.executionWorkspace.isCheckoutClean(live.checkoutPath))
        )
          return false;
      }
      return true;
    };
    const currentProject = await this.ctx.project.snapshot(this.projectInput!);
    if (
      !(await isSettled(state, await this.bindExecutionWorkspace(state, lifecycle, currentProject)))
    ) {
      return null;
    }
    const planning = await this.observeChangePlanning(state, lifecycle);
    if (planning.status === 'unavailable') return this.planningObservationUnavailable(state.runId);
    if (planning.status !== 'authorized') return null;
    const externalInputHeads = new Map(
      proofs.map(({ repositoryId, head }) => [repositoryId, head]),
    );
    const invalidation = createBuildInvalidation({
      source: 'workspace-input',
      plan: plan!,
      classification: 'implementation',
      affectedPackageIds: plan!.packages
        .filter((entry) => entry.repositoryIds.some((id) => externalInputHeads.has(id)))
        .map((entry) => entry.packageId),
      packageCompletions: protocol.packageCompletions,
      reason: 'A previously bound Build read input changed',
    });
    const retained = new Set(
      protocol.packageCompletions
        .filter((entry) => invalidation.retainedCompletionIds.includes(entry.completionId))
        .map(({ packageId }) => packageId),
    );
    const ready = plan!.packages.find(
      (entry) =>
        !retained.has(entry.packageId) &&
        entry.dependsOn.every((dependency) => retained.has(dependency)),
    );
    if (!ready) throw new Error('Changed Build inputs have no ready dependent package');
    const checkpoint = advanceBuildWorkspaceCheckpoint({
      current: workspaceCheckpoint!,
      observed: workspaceCheckpoint!.repositories.map((entry) => ({
        ...entry,
        headRevision: externalInputHeads.get(entry.repositoryId) ?? entry.headRevision,
      })),
      writableRepositoryIds: [],
      externalInputHeads,
      relations: Object.fromEntries(
        workspaceCheckpoint!.repositories.map(({ repositoryId }) => [
          repositoryId,
          externalInputHeads.has(repositoryId) ? 'fast-forward' : 'unchanged',
        ]),
      ),
    });
    const composition = buildActionSkillComposition({
      action: 'execute',
      tddMode: strategy.tddMode,
    });
    const skills = await this.resolveLifecycleWorkSkills(
      'build.execute',
      undefined,
      composition.augmentationSkills,
      state.runId,
    );
    const work = createBuildActionWork({
      runId: state.runId,
      checkEpoch: lifecycle.checkEpoch + 1,
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      kind: 'build.execute',
      ...skills,
      compositionDigest: state.composition.compositionDigest,
      projectConfigDigest: planning.projectConfigDigest,
      projectSnapshotDigest: state.projectSnapshotDigest,
      workspaceRepositoryId: planning.workspaceRepositoryId,
      repositoryIds: previous.repositories.map(({ id }) => id),
      strategyId: strategy.strategyId,
      bindingId: binding!.bindingId,
      executionMode: strategy.executionMode,
      tddMode: strategy.tddMode,
      planId: plan!.planId,
      planRevision: plan!.revision,
      packageId: ready.packageId,
      writeScopes: ready.writeScopes,
      stableInput: {
        strategyDigest: strategy.semanticDigest,
        bindingStateDigest: binding!.stateDigest,
        workspaceCheckpointDigest: checkpoint.digest,
        planDigest: plan!.digest,
        packageDigest: ready.digest,
        planEvidenceId: protocol.planEvidence!.evidenceId,
        completedPackageIds: [...retained].sort(),
      },
    });
    const advanced = await this.coordinator.acceptChangeObservation(
      state.runId,
      { kind: 'build-read-inputs-reobserved', workspaceCheckpoint: checkpoint, invalidation, work },
      {
        reobserve: async (latest) => {
          if (latest.stateVersion !== state.stateVersion || !canReobserveBuildInputs(latest)) {
            throw new Error('Build input recovery belongs to an older Run state');
          }
          const fresh = await this.observeChangePlanning(latest, latest.changeLifecycle!);
          if (
            fresh.status !== 'authorized' ||
            fresh.snapshot?.digest !== planning.snapshot?.digest
          ) {
            throw new Error('Planning changed during Build input recovery');
          }
          const current = await this.ctx.project.snapshot(this.projectInput!);
          const observed = await this.bindExecutionWorkspace(
            latest,
            latest.changeLifecycle!,
            current,
          );
          if (!(await isSettled(latest, observed))) {
            throw new Error('Build writes appeared before the stale input recovery commit');
          }
          const publication = await this.approvedVerificationConfigPublication(
            latest,
            observed,
            previous,
          );
          const repeated = classifyBuildWorkspaceRecovery({
            state: latest,
            previous,
            current,
            observed,
            verifiedHeads: await this.observeExternalBuildHeads(latest, observed),
            ...(publication ? { verificationConfigPublication: publication } : {}),
          });
          if (repeated.observationDigest !== observation.observationDigest) {
            throw new Error('Build read inputs changed during recovery; retry the same Run');
          }
        },
      },
    );
    await this.ctx.workExecutionAuthority.recordWorkCreated(state.runId, work);
    return {
      ...advanced,
      value: {
        ...(await this.coordinator.status(state.runId)),
        reconciliation: { ...observation.reconciliation, requiresReconciliation: false },
        execution: await this.ctx.workExecutionAuthority.recovery(state.runId),
      },
    };
  }

  private prepareRuntimeOutputCleanup(
    state: RunState,
    classified: BuildWorkspaceRecovery,
    previous: ProjectSnapshot,
    proof: RuntimeOutputCleanupProof,
    projectConfigDigest: `sha256:${string}`,
  ) {
    const lifecycle = state.changeLifecycle!;
    const protocol = lifecycle.buildProtocol!;
    const oldWork = lifecycle.currentWork!;
    const { binding, plan, planEvidence, strategy, workspaceCheckpoint } = protocol;
    const workPackage = plan?.packages.find((entry) => entry.packageId === oldWork.packageId);
    if (
      !oldWork.actionSkill ||
      !binding ||
      !plan ||
      !planEvidence ||
      !workPackage ||
      !workspaceCheckpoint ||
      protocol.packageCompletions.some((entry) => entry.packageId === workPackage.packageId)
    )
      throw new Error('Runtime output cleanup requires a current uncompleted Execute package');
    const checkpoint = advanceRuntimeOutputCleanupCheckpoint(workspaceCheckpoint, proof);
    const work = createBuildActionWork({
      runId: state.runId,
      checkEpoch: lifecycle.checkEpoch + 1,
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      kind: 'build.execute',
      actionSkill: oldWork.actionSkill,
      augmentationSkills: oldWork.augmentationSkills,
      ...(oldWork.skillComposition ? { skillComposition: oldWork.skillComposition } : {}),
      compositionDigest: state.composition.compositionDigest,
      projectConfigDigest,
      projectSnapshotDigest: state.projectSnapshotDigest,
      workspaceRepositoryId: proof.repositoryId,
      repositoryIds: previous.repositories.map(({ id }) => id),
      strategyId: strategy.strategyId,
      bindingId: binding.bindingId,
      executionMode: strategy.executionMode,
      tddMode: strategy.tddMode,
      planId: plan.planId,
      planRevision: plan.revision,
      packageId: workPackage.packageId,
      writeScopes: workPackage.writeScopes,
      stableInput: {
        strategyDigest: strategy.semanticDigest,
        bindingStateDigest: binding.stateDigest,
        workspaceCheckpointDigest: checkpoint.digest,
        planDigest: plan.digest,
        packageDigest: workPackage.digest,
        planEvidenceId: planEvidence.evidenceId,
        verifyRepairDigest: protocol.verifyRepair?.digest ?? null,
        completedPackageIds: protocol.packageCompletions.map(({ packageId }) => packageId).sort(),
      },
    });
    return {
      proof,
      work,
      reobserve: async (latest: RunState) => {
        const planning = await this.observeChangePlanning(latest, latest.changeLifecycle!);
        if (planning.status === 'unavailable')
          throw new RuntimeOutputCleanupPlanningUnavailable(planning.reason);
        if (planning.status !== 'authorized')
          throw new Error(
            'Runtime output cleanup requires current planning approval; retry this Run',
          );
        const current = await this.ctx.project.snapshot(this.projectInput!);
        const observed = await this.bindExecutionWorkspace(
          latest,
          latest.changeLifecycle!,
          current,
        );
        const observation = classifyBuildWorkspaceRecovery({
          state: latest,
          previous,
          current,
          observed,
        });
        const refreshed = await this.observeRuntimeOutputCleanup(
          latest,
          observation,
          observed,
          proof.repositoryId,
        );
        if (
          observation.observationDigest !== classified.observationDigest ||
          refreshed?.digest !== proof.digest
        )
          throw new Error('Runtime output cleanup observation changed; retry from the current Run');
      },
    };
  }

  private async assertEvidenceWorkspaceAuthorityCurrent(
    state: RunState,
    signal?: AbortSignal,
    checkPlanning = true,
    project?: ProjectSnapshot,
    binding?: ExecutionWorkspaceBinding,
  ): Promise<void> {
    const lifecycle = state.changeLifecycle;
    if (!lifecycle || !this.projectInput || state.reconciliationRequired)
      throw new Error('Evidence workspace authority is unavailable');
    if (
      lifecycle.phase === 'verify' &&
      lifecycle.verificationInput?.schemaVersion !== 'host-review-v1' &&
      lifecycle.currentWork &&
      (await this.ctx.evidenceCoordinator.hasUnsettledWorkAttempt(
        state.runId,
        lifecycle.currentWork.workId,
      ))
    )
      throw new Error('Settle the current Verify Evidence Attempt before replacing its Work');
    const [previous, current] = await Promise.all([
      this.ctx.runStore.loadProjectSnapshot(state.runId),
      project ?? this.ctx.project.snapshot(this.projectInput),
    ]);
    const observed = binding ?? (await this.bindExecutionWorkspace(state, lifecycle, current));
    if (lifecycle.protocol === 'tasks-v1') {
      if (
        !lifecycle.scope ||
        !lifecycle.candidate ||
        reconcileProjectSnapshots(previous, current).requiresReconciliation
      )
        throw new Error('Missing or changed Shape workspace');
      assertCandidateHeads(lifecycle.scope, lifecycle.candidate, observed);
      if (checkPlanning && !lifecycle.specificationClosure)
        await this.assertTaskFiles(state, observed, current);
    } else {
      const authority = classifyEvidenceWorkspaceRecovery({ state, previous, current, observed });
      if (authority.conflicts.length)
        throw new Error(`Evidence workspace authority changed: ${authority.conflicts.join(', ')}`);
    }
    if (checkPlanning) {
      const planning = await this.observeChangePlanning(state, lifecycle, signal);
      if (planning.status === 'unavailable') {
        throw Object.assign(
          new Error('Planning authority is unavailable during protected acceptance'),
          {
            code: 'runtime.planning-observation-unavailable',
          },
        );
      }
      if (planning.status !== 'authorized')
        throw new Error('Evidence planning authority changed during protected acceptance');
    }
  }

  private async preserveUnsettledVerify(
    state: RunState,
    attemptId: string,
    bundleId: string | null,
    reason: string,
    continuation: 'reconcile' | 'reobserve' = 'reconcile',
    observedVerifyGate?: ObservedVerifyGate,
  ): Promise<RuntimeResult<VerifyChangeRunResult>> {
    const { runId } = state;
    const recovery = {
      schemaVersion: 2 as const,
      continuation,
      workId: state.changeLifecycle?.currentWork?.workId ?? null,
      attempt: state.workExecution?.attempt ?? null,
      checkEpoch: state.changeLifecycle?.checkEpoch ?? null,
      ...(continuation === 'reobserve' ? { observationStage: 'evidence-inputs' as const } : {}),
      reason:
        continuation === 'reconcile'
          ? ('external-result-unknown' as const)
          : ('evidence-observation-unavailable' as const),
    };
    await this.ctx.workExecutionAuthority.recordContinuation(
      runId,
      recovery,
      true,
      observedVerifyGate,
    );
    const run = await this.coordinator.status(runId);
    const matches =
      run.state.status === 'running' &&
      run.state.changeLifecycle?.currentWork?.workId === recovery.workId &&
      run.state.changeLifecycle?.checkEpoch === recovery.checkEpoch;
    const wait = run.state.changeLifecycle?.waitCondition;
    const paused = wait?.kind === 'human-decision' ? wait.verifyRepair : null;
    return {
      value: {
        attemptId: paused?.attemptId ?? attemptId,
        bundleId: paused?.bundleId ?? bundleId,
        gate: 'blocked',
        run:
          run.state.reconciliationRequired || !matches ? run : { ...run, continuation: recovery },
      },
      diagnostics: [
        {
          level: 'warning',
          code:
            continuation === 'reconcile'
              ? 'evidence.result-unknown'
              : 'evidence.inputs-unavailable',
          message: reason,
        },
      ],
    };
  }

  private async recoverEvidenceWorkspace(
    runId: string,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<ResumeView> | null> {
    const state = await this.ctx.runStore.loadRun(runId);
    const lifecycle = state.changeLifecycle;
    const wait = lifecycle?.waitCondition;
    const pausedVerify = wait?.kind === 'human-decision' ? wait.verifyRepair : null;
    if (
      !lifecycle ||
      (state.status !== 'running' && !(state.status === 'waiting' && pausedVerify)) ||
      !['verify', 'archive'].includes(lifecycle.phase) ||
      !lifecycle.verificationInput ||
      !lifecycle.buildProtocol?.binding ||
      !lifecycle.buildProtocol.workspaceCheckpoint
    )
      return null;
    if (!this.projectInput)
      throw new Error('Evidence recovery requires current project observation configuration');
    const previous = await this.ctx.runStore.loadProjectSnapshot(runId);
    const current = await this.ctx.project.snapshot(this.projectInput);
    let observed: ExecutionWorkspaceBinding | null = null;
    let observationError: string | undefined;
    try {
      observed = await this.bindExecutionWorkspace(state, lifecycle, current);
    } catch (error) {
      observationError =
        error instanceof ExecutionWorkspaceBindingError
          ? error.code
          : 'checkout-observation-failed';
    }
    const classified = classifyEvidenceWorkspaceRecovery({
      state,
      previous,
      current,
      observed,
      ...(observationError ? { observationError } : {}),
    });
    const result = await this.coordinator.reconcileEvidenceWorkspace(runId, classified);
    const complete = async (
      diagnostics: RuntimeDiagnostic[] = result.diagnostics,
      freshEvidenceObservation = false,
    ): Promise<RuntimeResult<ResumeView>> => {
      const recovery = await this.ctx.workExecutionAuthority.recovery(runId);
      const value = await this.coordinator.status(runId);
      const execution = value.state.reconciliationRequired
        ? { ...recovery, continuation: 'reconcile' as const, reason: 'project-drift' as const }
        : recovery;
      return {
        value: {
          ...value,
          ...(freshEvidenceObservation &&
          value.continuation?.continuation === 'reobserve' &&
          value.continuation.reason === 'evidence-observation-unavailable' &&
          (!value.continuation.observationStage ||
            value.continuation.observationStage === 'evidence-inputs')
            ? { continuation: execution }
            : {}),
          reconciliation: {
            ...result.value.reconciliation,
            requiresReconciliation: value.state.reconciliationRequired,
          },
          execution,
        },
        diagnostics,
      };
    };
    if (result.value.state.reconciliationRequired) return complete();
    const latest = await this.ctx.runStore.loadRun(runId);
    const active = latest.changeLifecycle!;
    const activeWait = active.waitCondition;
    const paused = activeWait?.kind === 'human-decision' ? activeWait.verifyRepair : null;
    const latestAttemptId = result.value.changeLifecycle?.evidence.latestAttemptId ?? null;
    // An unknown or started external Action must reconcile its original invocation;
    // input observation never creates another closure/publication effect.
    if (
      active.specificationClosure ||
      active.publicationReceipt ||
      (latest.workExecution && ['invoking', 'unknown'].includes(latest.workExecution.status))
    )
      return complete();
    if (
      active.phase === 'archive' &&
      (await this.ctx.specification.closureExecutionStarted(active.identity.changeId))
    )
      return complete();
    try {
      if (
        active.currentWork &&
        (await this.ctx.evidenceCoordinator.hasUnsettledWorkAttempt(
          runId,
          active.currentWork.workId,
        ))
      ) {
        return complete();
      }
      const planning = await this.observeChangePlanning(latest, active, signal);
      // A submitted close can already have moved the active spec. Do not destroy
      // its preflight before the committed archive is proven or reconciled.
      if (
        active.phase === 'archive' &&
        active.currentWork?.kind === 'specification.close' &&
        latest.workExecution?.workId === active.currentWork.workId &&
        latest.workExecution.hostOutcome?.status === 'succeeded' &&
        planning.status === 'invalid' &&
        planning.reasonCode === 'planning-incomplete' &&
        !planning.snapshot
      ) {
        const reason =
          'The active Change disappeared after a successful close Outcome. Check the published archive and use run recover-archive --run ' +
          runId +
          ' --archive-commit <full-oid> only for the exact pushed closure.';
        const result = await this.planningObservationUnavailable(runId);
        return {
          ...result,
          value: {
            ...result.value,
            continuation: { ...result.value.continuation!, workspaceCorrection: reason },
          },
          diagnostics: [
            { level: 'warning', code: 'change.archive-reconciliation-required', message: reason },
          ],
        };
      }
      if (planning.status === 'unavailable') {
        if (!paused) return this.planningObservationUnavailable(runId);
        throw new Error('Planning authority is unavailable for paused Verify');
      }
      if (planning.status === 'invalid') {
        const revised = await this.returnToDesignForPlanningRevision(
          latest,
          active,
          planning,
          current,
          planning.projectConfigDigest,
          planning.workspaceRepositoryId,
          signal,
        );
        const restored = await complete(revised.diagnostics);
        const continuation = revised.value.continuation;
        return continuation?.workspaceCorrection
          ? {
              ...restored,
              value: { ...restored.value, continuation, execution: continuation },
            }
          : restored;
      }
      if (active.verificationInput?.schemaVersion === 'host-review-v1')
        throw new Error('Unexpected legacy Build for host review');
      const refreshed = await this.ctx.evidenceCoordinator.plan(
        active.verificationInput!.evidenceProfile.id,
        runId,
      );
      let drift =
        refreshed.fingerprint.digest !==
        active.verificationInput!.evidenceProfile.fingerprintDigest;
      const boundAttempt =
        paused?.attemptId ?? (active.phase === 'archive' ? latestAttemptId : null);
      if (!drift && boundAttempt) {
        drift = paused
          ? await this.pausedVerifyInputsChanged(latest, paused)
          : (await this.ctx.evidenceCoordinator.assessInputs(boundAttempt, runId)) === 'drift';
      }
      if (!drift) {
        const archive = active.archiveDeliveryInput;
        if (archive && active.currentWork?.kind === 'specification.close') {
          const intent: DeliveryIntentV3 = {
            schemaVersion: 3,
            changeId: archive.changeId,
            changeBranch: archive.changeBranch,
            businessDeliveries: archive.businessDeliveries,
            ...(archive.businessSplitReason
              ? { businessSplitReason: archive.businessSplitReason }
              : {}),
          };
          const checkpoint = createArchivePublicationCheckpoint(current, intent);
          if (checkpoint.digest !== archive.publicationCheckpoint.digest) {
            const view = await complete();
            return {
              ...view,
              value: {
                ...view.value,
                continuation: {
                  schemaVersion: 2,
                  continuation: 'reobserve',
                  workId: active.currentWork.workId,
                  attempt: latest.workExecution?.attempt ?? null,
                  checkEpoch: active.checkEpoch,
                  reason: 'publication-checkpoint-stale',
                },
              },
              diagnostics: [
                ...view.diagnostics,
                {
                  level: 'info',
                  code: 'change.archive-preflight-stale',
                  message:
                    'Verified contents remain valid; refresh only the authorized publication checkpoint before effects',
                },
              ],
            };
          }
        }
        return complete(undefined, true);
      }
      if (active.phase === 'archive') {
        const revised = await this.reverifyArchiveIfFingerprintChanged(
          runId,
          latest,
          active,
          signal,
          true,
        );
        if (revised) return complete(revised.diagnostics);
      } else {
        const continuation = await this.createVerifyFailureContinuation(
          latest,
          'evidence-drift',
          signal,
        );
        const revised = await this.applyVerifyRecovery(
          latest,
          active,
          'evidence-drift',
          paused?.attemptId ?? latestAttemptId ?? 'uncollected',
          paused?.bundleId ?? null,
          'Declared Evidence inputs changed before Verify acceptance',
          continuation,
        );
        await this.ctx.workExecutionAuthority.recordWorkCreated(runId, continuation.work);
        return complete([
          ...revised.diagnostics,
          {
            level: 'info',
            code: 'change.evidence-inputs-refreshed',
            message: 'Verify Work now binds the observed declared inputs',
          },
        ]);
      }
      return complete();
    } catch (error) {
      signal?.throwIfAborted();
      const value = await this.coordinator.status(runId);
      const execution = value.state.workExecution;
      return {
        value: {
          ...value,
          reconciliation: result.value.reconciliation,
          ...(paused && value.state.changeLifecycle?.waitCondition?.waitId === activeWait?.waitId
            ? {}
            : {
                continuation: {
                  schemaVersion: 2,
                  continuation: 'reobserve',
                  workId: execution?.workId ?? value.changeLifecycle?.currentWork?.workId ?? null,
                  attempt: execution?.attempt ?? null,
                  checkEpoch: value.state.changeLifecycle?.checkEpoch ?? null,
                  reason: 'evidence-observation-unavailable',
                  observationStage: 'evidence-inputs',
                },
              }),
        },
        diagnostics: [
          ...result.diagnostics,
          {
            level: 'warning',
            code: 'evidence.inputs-unavailable',
            message:
              error instanceof Error ? error.message : 'Evidence input observation is unavailable',
          },
        ],
      };
    }
  }

  private async executionWorkspaceDrift(
    state: RunState,
    lifecycle: NonNullable<RunState['changeLifecycle']>,
    projectSnapshot: ProjectSnapshot,
    executionBinding: ExecutionBinding,
  ): Promise<'checkout' | 'path' | null> {
    const observed = await this.bindExecutionWorkspace(state, lifecycle, projectSnapshot);
    const repositories = observed.repositories.map((repository) => ({
      repositoryId: repository.repositoryId,
      branchRef: repository.branch,
      headRevision: repository.head,
      isolation: observed.isolation,
      workspaceOwnerId: lifecycle.workspaceIntent!.workspaceId,
      worktreeId: repository.worktreeId,
    }));
    const withoutHead = (entries: readonly ExecutionBinding['repositories'][number][]) =>
      entries.map((repository) => ({
        repositoryId: repository.repositoryId,
        branchRef: repository.branchRef,
        isolation: repository.isolation,
        workspaceOwnerId: repository.workspaceOwnerId,
        worktreeId: repository.worktreeId,
      }));
    if (
      canonicalJson(withoutHead(repositories)) !==
      canonicalJson(withoutHead(executionBinding.repositories))
    ) {
      return 'checkout';
    }
    const overlayRef = `execution-workspace:${observed.localDigest.slice(-24)}`;
    return overlayRef === executionBinding.localOverlayRef ? null : 'path';
  }

  private async dispatchExecutionBindingRevalidation(input: {
    state: RunState;
    lifecycle: NonNullable<RunState['changeLifecycle']>;
    projectSnapshot: ProjectSnapshot;
    projectConfigDigest: `sha256:${string}`;
    workspaceRepositoryId: string;
    reasonCode:
      | 'host'
      | 'checkout'
      | 'head'
      | 'path'
      | 'checkpoint-migration'
      | 'protected-branch-correction';
    authorizedRebind?: {
      entrypoint: 'next' | 'resume';
      evidence: AuthorizedProtectedBranchRebind;
    };
    signal?: AbortSignal;
  }): Promise<RuntimeResult<RunStatusView>> {
    if (['checkout', 'path', 'head'].includes(input.reasonCode) && !input.authorizedRebind) {
      const recovery = await this.recoverBoundBuildWorkspace(input.state.runId, 'next');
      if (recovery) return recovery;
      throw new Error('Checkout revalidation requires a current authorized recovery decision');
    }
    const protocol = input.lifecycle.buildProtocol!;
    const strategy = protocol.strategy;
    const skills = await this.resolveLifecycleWorkSkills(
      'build.configure',
      input.signal,
      [],
      input.state.runId,
    );
    const work = createBuildActionWork({
      runId: input.state.runId,
      checkEpoch: input.lifecycle.checkEpoch + 1,
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      kind: 'build.configure',
      actionSkill: skills.actionSkill,
      augmentationSkills: skills.augmentationSkills,
      skillComposition: skills.skillComposition,
      compositionDigest: input.state.composition.compositionDigest,
      projectConfigDigest: input.projectConfigDigest,
      projectSnapshotDigest: input.state.projectSnapshotDigest,
      workspaceRepositoryId: input.workspaceRepositoryId,
      repositoryIds: input.projectSnapshot.repositories.map((repository) => repository.id),
      strategyId: strategy.strategyId,
      executionMode: strategy.executionMode,
      tddMode: strategy.tddMode,
      stableInput: {
        reason: 'execution-binding-drift',
        reasonCode: input.reasonCode,
        previousBindingId: protocol.binding!.bindingId,
        ...(input.authorizedRebind
          ? {
              authorizationDigest: input.authorizedRebind.evidence.authorizationDigest,
              correctedRepositoryCount: input.authorizedRebind.evidence.repositoryCount,
              unresolvedRepositoryCount:
                input.authorizedRebind.evidence.unresolvedRepositoryIds.length,
            }
          : {}),
      },
    });
    for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
      await this.coordinator.bindSkill(input.state.runId, skill);
    }
    const reason = `Execution Binding ${input.reasonCode} drift requires automatic revalidation`;
    const transitioned = await this.coordinator.acceptChangeObservation(
      input.state.runId,
      {
        kind: 'build-binding-revalidation-required',
        reasonCode: input.reasonCode,
        reason,
        work,
      },
      input.authorizedRebind ? { authorizedRebind: input.authorizedRebind } : undefined,
    );
    await this.ctx.workExecutionAuthority.recordWorkCreated(input.state.runId, work);
    return {
      ...transitioned,
      value: await this.coordinator.status(input.state.runId),
      diagnostics: [
        ...transitioned.diagnostics,
        {
          level: 'warning' as const,
          code: 'change.build-binding-revalidation-required',
          message: reason,
        },
      ],
    };
  }

  private async createDesignWork(
    state: RunState,
    signal?: AbortSignal,
    correction?: {
      repairOf?: { workId: string; submissionDigest: string };
      revision?: StrategyRevisionRequest;
      upgradeHotfix?: true;
    },
  ): Promise<RuntimeResult<RunStatusView>> {
    const lifecycle = state.changeLifecycle;
    const repairOf = correction?.repairOf;
    const revision = correction?.revision;
    if (
      !lifecycle ||
      (!revision && lifecycle.phase !== 'design') ||
      (!revision && lifecycle.currentWork && lifecycle.currentWork.workId !== repairOf?.workId)
    ) {
      throw new Error('Design Work can only be created at an empty Design continuation');
    }
    const projectSnapshot = await this.ctx.runStore.loadProjectSnapshot(state.runId);
    const projectConfigDigest = state.trigger?.facts.projectConfigDigest;
    const specificationRoot = state.trigger?.facts.specificationRoot as
      | { repositoryId?: unknown }
      | undefined;
    if (
      typeof projectConfigDigest !== 'string' ||
      !/^sha256:[a-f0-9]{64}$/u.test(projectConfigDigest) ||
      typeof specificationRoot?.repositoryId !== 'string'
    ) {
      throw new Error('Design Work trigger identities are missing');
    }
    const skills = await this.resolveLifecycleWorkSkills(
      'specification.plan',
      signal,
      [],
      state.runId,
    );
    const work = createLifecyclePhaseWork({
      runId: state.runId,
      checkEpoch: lifecycle.checkEpoch + 1,
      changeId: lifecycle.identity.changeId,
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      kind: 'specification.plan',
      actionSkill: skills.actionSkill,
      augmentationSkills: skills.augmentationSkills,
      skillComposition: skills.skillComposition,
      compositionDigest: state.composition.compositionDigest,
      projectSnapshotDigest: state.projectSnapshotDigest,
      projectConfigDigest: projectConfigDigest as `sha256:${string}`,
      workspaceRepositoryId: specificationRoot.repositoryId,
      repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
    });
    for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
      await this.coordinator.bindSkill(state.runId, skill);
    }
    const created = await this.coordinator.acceptChangeObservation(
      state.runId,
      revision
        ? {
            kind: 'strategy-revision-requested',
            request: revision,
            work,
            ...(correction?.upgradeHotfix ? { upgradeHotfix: true } : {}),
          }
        : {
            kind: 'design-work-ready',
            work,
            ...(repairOf ? { replacesWorkId: repairOf.workId } : {}),
          },
      revision
        ? {
            reobserve: async (latest) => {
              if (latest.changeLifecycle?.revision !== lifecycle.revision)
                throw new Error('Strategy revision belongs to a stale Run revision');
              await this.assertStrategyRevisionSafe(latest);
            },
          }
        : repairOf
          ? {
              reobserve: (latest) => {
                if (
                  latest.changeLifecycle?.revision !== lifecycle.revision ||
                  latest.changeLifecycle.currentWork?.workId !== repairOf.workId ||
                  latest.workExecution?.acceptedSubmission?.payloadDigest !==
                    repairOf.submissionDigest ||
                  latest.workExecution.actionOutcome?.status !== 'succeeded'
                )
                  throw new Error('Design repair source changed before acceptance');
                return Promise.resolve();
              },
            }
          : undefined,
    );
    await this.ctx.workExecutionAuthority.recordWorkCreated(state.runId, work);
    return { ...created, value: await this.coordinator.status(state.runId) };
  }

  private async validateOpenWork(
    state: RunState,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    const lifecycle = state.changeLifecycle;
    const execution = state.workExecution;
    const work = lifecycle?.currentWork;
    if (
      !lifecycle ||
      lifecycle.phase !== 'open' ||
      !work ||
      work.kind !== 'change.intake' ||
      execution?.status !== 'outcome' ||
      execution.actionOutcome?.status !== 'succeeded' ||
      !execution.receiptId
    ) {
      throw new Error('Open Work is not ready for Provider validation');
    }
    let receipt: ActionReceipt;
    let change: SpecificationChange;
    let intent: ActionIntent;
    let providerValidation: SpecificationValidation;
    try {
      [receipt, change, intent, providerValidation] = await Promise.all([
        this.ctx.actionStore.loadReceipt(state.runId, execution.receiptId),
        this.ctx.specification.inspect(lifecycle.identity.changeId, signal),
        this.ctx.workExecutionAuthority.loadIntent(state.runId),
        this.ctx.specification.validate(lifecycle.identity.changeId, {
          strict: true,
          ...(signal ? { signal } : {}),
        }),
      ]);
    } catch (error) {
      if (error instanceof ChangeStartBindingError) throw error;
      return this.openObservationUnavailable(state.runId, error, 'provider-validation');
    }
    try {
      await this.ctx.workExecutionAuthority.recordSpecificationObservations({
        runId: state.runId,
        artifacts: change.artifacts,
        validation: providerValidation,
      });
    } catch {
      // Provider facts still decide the Gate when the observation sink is unavailable.
    }
    if (
      receipt.intentId !== execution.intentId ||
      receipt.outcome !== 'succeeded' ||
      change.changeId !== lifecycle.identity.changeId
    ) {
      throw new Error('Open Provider validation is not bound to the authoritative Work Outcome');
    }
    if (!providerValidation.strict || !providerValidation.valid) {
      return this.dispatchOpenRepair({
        state,
        lifecycle,
        source: 'strict-validation',
        reasonCode: 'strict-validation-invalid',
        findings: providerValidation.diagnostics.filter((finding) => finding.severity !== 'info'),
        evidenceIds: [change.changeDigest, providerValidation.validationDigest],
        ...(signal ? { signal } : {}),
      });
    }
    try {
      normalizePlanningArtifacts(change);
    } catch (error) {
      return this.dispatchOpenRepair({
        state,
        lifecycle,
        source: 'provider-artifacts',
        reasonCode: 'provider-artifacts-invalid',
        findings: [
          {
            code: 'provider-artifacts-invalid',
            message:
              error instanceof Error ? error.message : 'Complete the missing planning artifacts.',
          },
        ],
        evidenceIds: [
          change.changeDigest,
          ...change.artifacts.flatMap((artifact) => (artifact.digest ? [artifact.digest] : [])),
        ],
        ...(signal ? { signal } : {}),
      });
    }
    const validator = this.ctx.lifecycleValidators.resolve(work.validatorProfile.id);
    const validation = await validator.validate({
      profileId: work.validatorProfile.id,
      work,
      fact: { receiptId: receipt.receiptId, changeDigest: change.changeDigest },
    });
    if (!validation.accepted) {
      return this.dispatchOpenRepair({
        state,
        lifecycle,
        source: 'lifecycle-validator',
        reasonCode: 'lifecycle-validator-rejected',
        findings: [{ code: 'lifecycle-validator-rejected', message: validation.diagnostic }],
        evidenceIds: [receipt.receiptId, change.changeDigest],
        ...(signal ? { signal } : {}),
      });
    }
    await this.ctx.workExecutionAuthority.markValidated({
      intent,
      validatorId: work.validatorProfile.id,
      continuation: 'execute',
    });
    return this.advanceOpenGate(state, signal);
  }

  private async openObservationUnavailable(
    runId: string,
    error: unknown,
    observationStage: 'provider-validation' | 'planning-gate',
  ): Promise<RuntimeResult<RunStatusView>> {
    const value = await this.coordinator.status(runId);
    const execution = value.state.workExecution;
    const lifecycle = value.state.changeLifecycle;
    return {
      value: {
        ...value,
        continuation: {
          schemaVersion: 2,
          continuation: 'reobserve',
          workId: execution?.workId ?? lifecycle?.currentWork?.workId ?? null,
          attempt: execution?.attempt ?? null,
          checkEpoch: execution?.checkEpoch ?? lifecycle?.checkEpoch ?? null,
          reason: 'open-observation-unavailable',
          observationStage,
        },
      },
      diagnostics: [
        {
          level: 'warning',
          code: 'runtime.open-observation-unavailable',
          message:
            error instanceof Error
              ? `Open Provider observation is unavailable: ${error.message}`
              : 'Open Provider observation is unavailable',
        },
      ],
    };
  }

  private async dispatchOpenRepair(input: {
    state: RunState;
    lifecycle: ChangeLifecycleState;
    source: OpenRepairSource;
    reasonCode: OpenRepairReasonCode;
    findings: NonNullable<WorkDescriptor['openRepair']>['findings'];
    evidenceIds: readonly string[];
    signal?: AbortSignal;
  }): Promise<RuntimeResult<RunStatusView>> {
    let base: Awaited<ReturnType<WorkflowRuns['loadChangePlanningBase']>>;
    let skills: Awaited<ReturnType<WorkflowRuns['resolveLifecycleWorkSkills']>>;
    try {
      [base, skills] = await Promise.all([
        this.loadChangePlanningBase(input.state, input.lifecycle, 'open'),
        this.resolveLifecycleWorkSkills('change.intake', input.signal, [], input.state.runId),
      ]);
    } catch (error) {
      return this.openObservationUnavailable(input.state.runId, error, 'provider-validation');
    }
    const work = createLifecyclePhaseWork({
      runId: input.state.runId,
      checkEpoch: input.lifecycle.checkEpoch + 1,
      changeId: input.lifecycle.identity.changeId,
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      kind: 'change.intake',
      openRepair: {
        source: input.source,
        reasonCode: input.reasonCode,
        findings: input.findings,
        ...(input.source === 'strict-validation' ? { strictEvidenceIds: input.evidenceIds } : {}),
        validateArgv: [
          'repoctopus',
          'spec',
          'validate',
          '--workspace',
          '.',
          '--change',
          input.lifecycle.identity.changeId,
          '--run',
          input.state.runId,
          '--json',
        ],
      },
      actionSkill: skills.actionSkill,
      augmentationSkills: skills.augmentationSkills,
      skillComposition: skills.skillComposition,
      compositionDigest: input.state.composition.compositionDigest,
      projectSnapshotDigest: input.state.projectSnapshotDigest,
      projectConfigDigest: base.projectConfigDigest,
      workspaceRepositoryId: base.workspaceRepositoryId,
      repositoryIds: base.projectSnapshot.repositories.map((repository) => repository.id),
    });
    for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
      await this.coordinator.bindSkill(input.state.runId, skill);
    }
    await this.ctx.workExecutionAuthority.recordCurrentSkillCorrection(
      input.state.runId,
      'repair-work',
      `open-repair:${input.lifecycle.revision}:${input.source}:${input.reasonCode}`,
    );
    const repaired = await this.coordinator.acceptChangeObservation(input.state.runId, {
      kind: 'open-repair-required',
      expectedRevision: input.lifecycle.revision,
      source: input.source,
      reasonCode: input.reasonCode,
      evidenceIds: [...new Set(input.evidenceIds)],
      inputDigest: work.inputDigest,
      work,
    });
    await this.ctx.workExecutionAuthority.recordWorkCreated(input.state.runId, work);
    return { ...repaired, value: await this.coordinator.status(input.state.runId) };
  }

  private async advanceOpenGate(
    state: RunState,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    const lifecycle = state.changeLifecycle;
    if (!lifecycle || lifecycle.phase !== 'open') {
      throw new Error('Open gate requires an Open Change Run');
    }
    const approvalWait =
      state.status === 'waiting' && lifecycle.waitCondition?.kind === 'human-decision'
        ? lifecycle.waitCondition
        : null;
    if (approvalWait) {
      let approval: SpecificationApprovalState | null;
      try {
        approval = await this.ctx.specificationPlanning.status(lifecycle.identity.changeId, 'open');
      } catch (error) {
        return this.openObservationUnavailable(state.runId, error, 'planning-gate');
      }
      if (approval?.status === 'approved') {
        const revalidation = await this.ctx.specificationPlanning.revalidateOpenApproval({
          changeId: lifecycle.identity.changeId,
          approvalPhase: 'open',
          changeBranch: approval.snapshot.changeBranch,
          expectedSnapshotDigest: approvalWait.inputDigest,
          ...(lifecycle.mode === 'hotfix'
            ? { buildStrategyDigest: this.buildStrategy(state, lifecycle).semanticDigest }
            : {}),
          ...(signal ? { signal } : {}),
        });
        if (revalidation.observation) {
          try {
            await this.ctx.workExecutionAuthority.recordSpecificationObservations({
              runId: state.runId,
              ...revalidation.observation,
            });
          } catch {
            // Provider facts remain authoritative when the observation sink is unavailable.
          }
        }
        if (revalidation.status === 'unavailable') {
          return this.openObservationUnavailable(
            state.runId,
            new Error(revalidation.reason),
            'planning-gate',
          );
        }
        if (revalidation.status === 'invalid') {
          return this.dispatchOpenRepair({
            state,
            lifecycle,
            source: revalidation.source ?? 'approval-drift',
            reasonCode: revalidation.reasonCode ?? 'approval-drift',
            findings:
              revalidation.validation?.valid === false
                ? revalidation.validation.diagnostics
                : [
                    {
                      code: revalidation.reasonCode ?? 'approval-drift',
                      message: revalidation.reason,
                    },
                  ],
            evidenceIds: revalidation.evidenceDigests,
            ...(signal ? { signal } : {}),
          });
        }
      }
    }
    const evaluated = await this.assessChangePlanning(state, lifecycle, 'open', signal);
    if (evaluated.observationUnavailable instanceof PlanningWorkspaceError) {
      const { reasonCode, message } = evaluated.observationUnavailable;
      return this.dispatchOpenRepair({
        state,
        lifecycle,
        source: 'workspace-publication',
        reasonCode,
        findings: [{ code: reasonCode, message }],
        evidenceIds: [
          `sha256:${createHash('sha256').update(canonicalJson({ reasonCode, message })).digest('hex')}`,
        ],
        ...(signal ? { signal } : {}),
      });
    }
    if (evaluated.observationUnavailable) {
      return this.openObservationUnavailable(
        state.runId,
        evaluated.observationUnavailable,
        'planning-gate',
      );
    }
    const assessment = evaluated.assessment;
    if (assessment.approval?.status === 'changes_requested') {
      const skills = await this.resolveLifecycleWorkSkills(
        'change.intake',
        signal,
        [],
        state.runId,
      );
      const revisionWork = createLifecyclePhaseWork({
        runId: state.runId,
        checkEpoch: lifecycle.checkEpoch + 1,
        changeId: lifecycle.identity.changeId,
        definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
        kind: 'change.intake',
        actionSkill: skills.actionSkill,
        augmentationSkills: skills.augmentationSkills,
        skillComposition: skills.skillComposition,
        compositionDigest: state.composition.compositionDigest,
        projectSnapshotDigest: state.projectSnapshotDigest,
        projectConfigDigest: evaluated.projectConfigDigest,
        workspaceRepositoryId: evaluated.workspaceRepositoryId,
        repositoryIds: evaluated.projectSnapshot.repositories.map((repository) => repository.id),
      });
      for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
        await this.coordinator.bindSkill(state.runId, skill);
      }
      await this.ctx.workExecutionAuthority.recordCurrentSkillCorrection(
        state.runId,
        'changes-requested',
        `open-approval:${assessment.approval.snapshot.digest}`,
      );
      const revised = await this.coordinator.acceptChangeObservation(state.runId, {
        kind: 'open-work-ready',
        work: revisionWork,
      });
      await this.ctx.workExecutionAuthority.recordWorkCreated(state.runId, revisionWork);
      return { ...revised, value: await this.coordinator.status(state.runId) };
    }
    if (assessment.status === 'blocked' && !assessment.observation) {
      return this.openObservationUnavailable(
        state.runId,
        new Error(assessment.reason),
        'planning-gate',
      );
    }
    if (
      approvalWait &&
      assessment.status !== 'approved' &&
      (assessment.status !== 'waiting' ||
        assessment.snapshot?.digest !== approvalWait.inputDigest ||
        assessment.approval?.decisionRequest.requestId !== approvalWait.requestId ||
        assessment.approval?.decisionRequest.proposalHash !== approvalWait.proposalDigest)
    ) {
      return this.dispatchOpenRepair({
        state,
        lifecycle,
        source: 'approval-drift',
        reasonCode: 'approval-drift',
        findings: [
          {
            code: 'approval-drift',
            message: `Review the changed planning baseline and request fresh approval. ${assessment.reason}`,
          },
        ],
        evidenceIds: assessment.evidenceDigests,
        ...(signal ? { signal } : {}),
      });
    }
    if (assessment.status === 'blocked') {
      const strictInvalid =
        assessment.validation && (!assessment.validation.strict || !assessment.validation.valid);
      return this.dispatchOpenRepair({
        state,
        lifecycle,
        source: strictInvalid ? 'strict-validation' : 'provider-artifacts',
        reasonCode: strictInvalid ? 'strict-validation-invalid' : 'provider-artifacts-invalid',
        findings: strictInvalid
          ? assessment.validation!.diagnostics
          : [{ code: 'provider-artifacts-invalid', message: assessment.reason }],
        evidenceIds: assessment.evidenceDigests,
        ...(signal ? { signal } : {}),
      });
    }
    const inputDigest =
      assessment.snapshot?.digest ??
      assessment.validation?.validationDigest ??
      (`sha256:${createHash('sha256')
        .update(canonicalJson({ phase: 'open', reason: assessment.reason }))
        .digest('hex')}` as const);
    let nextWork: WorkDescriptor | undefined;
    let hotfixBuild:
      | { tasks: readonly SpecificationTask[]; protocol: BuildProtocolState }
      | undefined;
    if (assessment.status === 'approved' && lifecycle.mode === 'hotfix') {
      const approvalHash = assessment.approval?.decision?.approvalHash;
      const planningDigest = assessment.snapshot?.planningManifestDigest;
      if (!approvalHash || !planningDigest)
        throw new Error('Hotfix Build requires its accepted Open planning authority');
      const [skills, taskSet] = await Promise.all([
        this.resolveLifecycleWorkSkills('build.configure', signal, [], state.runId),
        this.ctx.specification.tasks(lifecycle.identity.changeId, signal),
      ]);
      const strategy = this.buildStrategy(state, lifecycle);
      const build = createInitialBuildWork({
        runId: state.runId,
        checkEpoch: lifecycle.checkEpoch + 1,
        definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
        actionSkill: skills.actionSkill,
        augmentationSkills: skills.augmentationSkills,
        skillComposition: skills.skillComposition,
        taskSet,
        approvalHash,
        compositionDigest: state.composition.compositionDigest,
        projectConfigDigest: evaluated.projectConfigDigest,
        projectSnapshotDigest: state.projectSnapshotDigest,
        workspaceRepositoryId: evaluated.workspaceRepositoryId,
        repositoryIds: evaluated.projectSnapshot.repositories.map((repository) => repository.id),
        strategyId: strategy.strategyId,
        executionMode: strategy.executionMode,
        tddMode: strategy.tddMode,
      });
      nextWork = build.work;
      hotfixBuild = {
        tasks: build.tasks,
        protocol: createBuildProtocolState({ runId: state.runId, planningDigest, strategy }),
      };
      for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
        await this.coordinator.bindSkill(state.runId, skill);
      }
    } else if (assessment.status === 'approved') {
      const skills = await this.resolveLifecycleWorkSkills(
        'specification.plan',
        signal,
        [],
        state.runId,
      );
      nextWork = createLifecyclePhaseWork({
        runId: state.runId,
        checkEpoch: lifecycle.checkEpoch + 1,
        changeId: lifecycle.identity.changeId,
        definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
        kind: 'specification.plan',
        actionSkill: skills.actionSkill,
        augmentationSkills: skills.augmentationSkills,
        skillComposition: skills.skillComposition,
        compositionDigest: state.composition.compositionDigest,
        projectSnapshotDigest: state.projectSnapshotDigest,
        projectConfigDigest: evaluated.projectConfigDigest,
        workspaceRepositoryId: evaluated.workspaceRepositoryId,
        repositoryIds: evaluated.projectSnapshot.repositories.map((repository) => repository.id),
      });
      for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
        await this.coordinator.bindSkill(state.runId, skill);
      }
    }
    const result = state.workExecution?.acceptedSubmission?.outcome.result;
    // Design follows the Open decision this Run adopted, even after a later shared request.
    const documentBaseline = assessment.approval?.decision?.documentBaseline;
    const advanced = await this.coordinator.acceptChangeObservation(
      state.runId,
      {
        kind: 'open-gate',
        ...(codeArtsPlanningHost(state.workExecution)
          ? { presentationHost: 'codearts' as const }
          : {}),
        ...(!approvalWait && result?.kind === 'open-clarification'
          ? { clarification: parseOpenClarification(result) }
          : {}),
        ...(assessment.status === 'approved' && documentBaseline ? { documentBaseline } : {}),
        result: assessment.status,
        reason: assessment.reason,
        evidenceIds: assessment.evidenceDigests,
        inputDigest,
        ...((assessment.status === 'waiting' || assessment.status === 'approved') &&
        assessment.approval
          ? {
              requestId: assessment.approval.decisionRequest.requestId,
              proposalDigest: assessment.approval.decisionRequest.proposalHash,
            }
          : {}),
        ...(nextWork ? { work: nextWork } : {}),
        ...(hotfixBuild ? { hotfixBuild } : {}),
      },
      assessment.status === 'approved'
        ? this.specificationGateAcceptance(
            lifecycle,
            'open',
            assessment,
            signal,
            hotfixBuild?.tasks,
          )
        : undefined,
    );
    if (nextWork) await this.ctx.workExecutionAuthority.recordWorkCreated(state.runId, nextWork);
    return { ...advanced, value: await this.coordinator.status(state.runId) };
  }

  async next(
    runId: string,
    confirmations: ReadonlySet<string> = new Set(),
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    if (await this.coordinator.completedChangeStatus(runId)) {
      return this.coordinator.next(runId, confirmations);
    }
    await prepareRunUpgrade(this.ctx, this.workspaceRoot, runId);
    await this.coordinator.recoverChangeLifecycleDefinition(runId);
    await this.ctx.workExecutionAuthority.reconcileCurrentCheckpoint(runId);
    const workspaceRecovery = await this.recoverBoundBuildWorkspace(runId, 'next');
    if (
      workspaceRecovery &&
      (workspaceRecovery.value.state.reconciliationRequired ||
        workspaceRecovery.value.continuation?.continuation === 'reobserve' ||
        workspaceRecovery.value.changeLifecycle?.phase !== 'build' ||
        workspaceRecovery.value.changeLifecycle?.currentWork?.kind === 'build.configure')
    )
      return workspaceRecovery;
    const evidenceRecovery = await this.recoverEvidenceWorkspace(runId, signal);
    if (
      evidenceRecovery &&
      (evidenceRecovery.value.state.reconciliationRequired ||
        evidenceRecovery.value.continuation?.continuation === 'reobserve' ||
        !['verify', 'archive'].includes(evidenceRecovery.value.changeLifecycle?.phase ?? '') ||
        evidenceRecovery.diagnostics.some((entry) =>
          ['change.evidence-inputs-refreshed', 'change.archive-reverify'].includes(entry.code),
        ))
    )
      return evidenceRecovery;
    const preflight = await this.ctx.runStore.loadRun(runId);
    if (preflight.reconciliationRequired) {
      return {
        value: await this.coordinator.status(runId),
        diagnostics: [
          {
            level: 'warning',
            code: 'runtime.project-changed',
            message: 'Restore the bound workspace before continuing this Run',
          },
        ],
      };
    }
    const preflightLifecycle = preflight.changeLifecycle;
    if (
      preflightLifecycle?.protocol === 'tasks-v1' &&
      ['shape', 'build'].includes(preflightLifecycle.phase)
    ) {
      if (preflightLifecycle.phase === 'shape' && preflight.status === 'waiting')
        return this.advanceShapeDecision(preflight, signal);
      return { value: await this.coordinator.status(runId), diagnostics: [] };
    }
    if (
      preflightLifecycle?.waitCondition?.kind === 'human-decision' &&
      preflightLifecycle.waitCondition.verifyRepair
    )
      return evidenceRecovery ?? { value: await this.coordinator.status(runId), diagnostics: [] };
    if (
      preflightLifecycle?.phase === 'verify' &&
      preflightLifecycle.currentWork &&
      preflight.workExecution?.workId === preflightLifecycle.currentWork.workId &&
      preflight.workExecution.checkEpoch === preflightLifecycle.checkEpoch &&
      (preflight.workExecution?.status === 'outcome' ||
        preflight.workExecution?.status === 'validated') &&
      (preflight.workExecution.actionOutcome?.status === 'succeeded' ||
        (preflightLifecycle.protocol === 'tasks-v1' &&
          preflight.workExecution.hostOutcome?.status === 'failed' &&
          preflight.workExecution.actionOutcome?.status === 'failed'))
    ) {
      const verified = await this.settleVerify({ runId }, signal, {
        stateVersion: preflight.stateVersion,
        observed: evidenceRecovery,
      });
      const continuation =
        verified.value.run.continuation ?? (await this.ctx.workExecutionAuthority.recovery(runId));
      if (!verified.value.run.continuation)
        await this.ctx.workExecutionAuthority.recordContinuation(runId, continuation);
      return {
        diagnostics: verified.diagnostics,
        value:
          verified.value.run.continuation?.continuation === 'reobserve'
            ? verified.value.run
            : await this.coordinator.status(runId),
      };
    }
    const beforeNext = await this.ctx.runStore.loadRun(runId);
    const operation = this.operations.run<RuntimeResult<RunStatusView>>(
      { cancellable: false, signal },
      async () => {
        let state = await this.ctx.runStore.loadRun(runId);
        const active = state.changeLifecycle?.currentWork;
        const pending = state.workExecution;
        const taskOutcome =
          state.changeLifecycle?.protocol === 'tasks-v1' &&
          active &&
          ['evidence.verify', 'specification.close', 'delivery.publish'].includes(active.kind);
        if (
          state.status === 'running' &&
          active &&
          (active.kind === 'specification.plan' || taskOutcome) &&
          pending?.status === 'submitted' &&
          pending.workId === active.workId &&
          pending.checkEpoch === active.checkEpoch &&
          pending.pendingSubmission?.outcome.status === 'succeeded' &&
          pending.pendingSubmission.rawPayload === undefined
        ) {
          await this.ctx.managedWorkExecutor.resumePendingOutcome(runId, pending);
          if (taskOutcome) return { value: await this.coordinator.status(runId), diagnostics: [] };
          state = await this.ctx.runStore.loadRun(runId);
        }
        if (state.changeLifecycle) {
          const work = state.changeLifecycle.currentWork;
          const execution = state.workExecution;
          const submission =
            work && execution?.workId === work.workId && execution.status === 'submitted'
              ? execution.pendingSubmission
              : null;
          if (submission?.rawPayload !== undefined) {
            await this.ctx.workExecutionAuthority.rejectHostSubmission({
              intent: await this.ctx.workExecutionAuthority.loadIntent(runId),
              expectedPending: submission,
              reasonCode: 'output-invalid',
              diagnostic: 'Persisted Host submission contains an invalid outcome envelope',
            });
            return {
              value: await this.coordinator.status(runId),
              diagnostics: [
                {
                  level: 'warning',
                  code: 'change.invalid-host-submission-rejected',
                  message: 'Rejected the persisted invalid Host envelope; correction is required',
                },
              ],
            };
          }
          if (work?.openRepair?.strictEvidenceIds && submission?.outcome.status === 'succeeded') {
            const intent = await this.ctx.workExecutionAuthority.loadIntent(runId);
            const changeId = state.changeLifecycle.identity.changeId;
            let change: SpecificationChange;
            let validation: SpecificationValidation;
            try {
              [change, validation] = await Promise.all([
                this.ctx.specification.inspect(changeId, signal),
                this.ctx.specification.validate(changeId, {
                  strict: true,
                  ...(signal ? { signal } : {}),
                }),
              ]);
            } catch (error) {
              if (error instanceof ChangeStartBindingError) throw error;
              return this.openObservationUnavailable(runId, error, 'provider-validation');
            }
            const evidence = work.openRepair.strictEvidenceIds;
            if (
              (!validation.strict || !validation.valid) &&
              evidence.includes(change.changeDigest) &&
              evidence.includes(validation.validationDigest)
            ) {
              const diagnostic =
                'The same strict Open validation findings remain. Correct the planning files in this Work and re-run the supplied validateArgv before resubmitting on this invocation.';
              await this.ctx.workExecutionAuthority.rejectHostSubmission({
                intent,
                expectedPending: submission,
                reasonCode: 'output-invalid',
                diagnostic,
              });
              return {
                value: await this.coordinator.status(runId),
                diagnostics: [
                  { level: 'warning', code: 'change.open-repair-unchanged', message: diagnostic },
                ],
              };
            }
            await this.ctx.workDispatcher.acceptOutcome(
              this.ctx.workDispatcher.outcome(intent, 'succeeded', submission.outcome.summary),
              submission,
            );
            return this.validateOpenWork(await this.ctx.runStore.loadRun(runId), signal);
          }
          if (work && submission?.outcome.status === 'failed') {
            const intent = await this.ctx.workExecutionAuthority.loadIntent(runId);
            // Bind failure to the original submission even when the previous process
            // stopped between recording the Host result and accepting the Action.
            await this.ctx.workDispatcher.acceptOutcome(
              this.ctx.workDispatcher.outcome(
                intent,
                'failed',
                submission.outcome.summary,
                submission.payloadDigest,
              ),
              submission,
            );
            return {
              value: await this.coordinator.status(runId),
              diagnostics: [
                {
                  level: 'warning',
                  code: 'change.work-failure-accepted',
                  message: `Accepted the failed ${work.kind} submission for Runtime recovery`,
                },
              ],
            };
          }
          if (
            state.changeLifecycle.phase === 'build' &&
            work &&
            execution?.workId === work.workId &&
            execution.status === 'outcome' &&
            execution.actionOutcome?.status === 'failed' &&
            execution.attempt >= 3
          ) {
            const exhausted = await this.coordinator.acceptChangeObservation(runId, {
              kind: 'build-retry-exhausted',
              workId: work.workId,
              attempt: execution.attempt,
              reason: `Build Work failed ${execution.attempt} bounded attempts`,
            });
            return { ...exhausted, value: await this.coordinator.status(runId) };
          }
          const classifiedContinuation = work
            ? classifyWorkContinuation({
                runStatus: state.status,
                lifecycle: state.changeLifecycle,
                ...(execution ? { execution } : {}),
              })
            : undefined;
          const dispatchable =
            work &&
            this.ctx.workExecutionHosts.snapshot().hosts.length > 0 &&
            classifiedContinuation?.continuation === 'execute' &&
            [
              'work-unclaimed',
              'checkpoint-superseded',
              'claim-redelivery',
              'host-not-executed',
              'work-failed',
            ].includes(classifiedContinuation.reason);
          let completedBuildDispatch = false;
          if (dispatchable) {
            const lifecycle = state.changeLifecycle;
            if (
              (lifecycle.phase === 'build' && work.kind !== 'build.plan') ||
              ((lifecycle.mode === 'hotfix' || lifecycle.protocol === 'tasks-v1') &&
                ['build', 'verify'].includes(lifecycle.phase))
            ) {
              if (lifecycle.scope && lifecycle.candidate)
                assertCandidateHeads(
                  lifecycle.scope,
                  lifecycle.candidate,
                  await this.taskBinding(state, lifecycle.scope.intent),
                );
              const planning = await this.observeChangePlanning(state, lifecycle, signal);
              if (planning.status === 'unavailable')
                return this.planningObservationUnavailable(runId);
              if (planning.status === 'invalid') {
                return this.returnToDesignForPlanningRevision(
                  state,
                  lifecycle,
                  planning,
                  planning.projectSnapshot,
                  planning.projectConfigDigest,
                  planning.workspaceRepositoryId,
                  signal,
                );
              }
            }
            if (
              lifecycle.phase === 'build' &&
              (classifiedContinuation.reason === 'host-not-executed' ||
                classifiedContinuation.reason === 'work-failed') &&
              (lifecycle.buildProtocol?.actionAttempt ?? 1) <= (execution?.attempt ?? 0)
            ) {
              const recovered = await this.classifyAndApplyRecovery({
                state,
                lifecycle,
                observationId: this.recoveryObservationId('build-work', {
                  workId: work.workId,
                  checkEpoch: work.checkEpoch,
                  attempt: execution?.attempt ?? 0,
                  reason: classifiedContinuation.reason,
                }),
                layers: {
                  work: {
                    status: 'retryable',
                    reasonCode:
                      classifiedContinuation.reason === 'work-failed'
                        ? 'implementation-failed'
                        : 'execution-interrupted',
                    changedIdentities: ['execution-checkpoint'],
                  },
                },
                materialization: {
                  work,
                  evidenceIds: [`work-attempt:${execution?.attempt ?? 0}`],
                },
              });
              return { ...recovered, value: await this.coordinator.status(runId) };
            }
            const protocol = lifecycle.buildProtocol;
            if (
              lifecycle.phase === 'build' &&
              work.kind !== 'build.configure' &&
              protocol?.binding
            ) {
              const base = await this.loadChangePlanningBase(state, lifecycle, 'design');
              const workspaceDrift = await this.executionWorkspaceDrift(
                state,
                lifecycle,
                base.projectSnapshot,
                protocol.binding,
              );
              if (workspaceDrift) {
                return this.dispatchExecutionBindingRevalidation({
                  state,
                  lifecycle,
                  projectSnapshot: base.projectSnapshot,
                  projectConfigDigest: base.projectConfigDigest,
                  workspaceRepositoryId: base.workspaceRepositoryId,
                  reasonCode: workspaceDrift,
                  ...(signal ? { signal } : {}),
                });
              }
            }
            const adapter =
              work.kind === 'delivery.publish'
                ? 'git'
                : work.capabilities.includes('process.execute')
                  ? 'process'
                  : work.capabilities.includes('specification.write')
                    ? 'specification'
                    : 'manual';
            const claimAttempt = claimAttemptForContinuation(
              classifiedContinuation.reason,
              execution,
              work,
            );
            const dispatched = await this.ctx.managedWorkExecutor.execute({
              runId,
              adapter,
              ...(claimAttempt === undefined ? {} : { attempt: claimAttempt }),
              executor: {
                actorId: 'repoctopus-runtime',
                runnerId: `runtime:${runId}`,
                source: 'runner',
                authenticated: true,
              },
            });
            if (!dispatched.executionAcquired) {
              return {
                value: await this.coordinator.status(runId),
                diagnostics: [
                  {
                    level: 'info',
                    code: 'change.work-host-already-invoking',
                    message:
                      'Another Runner owns the persisted Host invocation; this pull did not execute the Host',
                  },
                ],
              };
            }
            if (state.changeLifecycle.phase !== 'build') {
              return {
                value: await this.coordinator.status(runId),
                diagnostics: [
                  {
                    level: 'info',
                    code: 'change.work-host-completed',
                    message: `Managed Host completed ${work.kind}; Runtime validation is next`,
                  },
                ],
              };
            }
            completedBuildDispatch = true;
          }
          const diagnostics: RuntimeDiagnostic[] = completedBuildDispatch
            ? [
                {
                  level: 'info',
                  code: 'change.work-host-completed',
                  message: `Managed Host completed ${work!.kind}; Runtime validation followed in the same pull`,
                },
              ]
            : [];
          const current = completedBuildDispatch ? await this.ctx.runStore.loadRun(runId) : state;
          if (state.changeLifecycle.phase === 'open') {
            if (!state.changeLifecycle.currentWork) {
              const wait = state.changeLifecycle.waitCondition;
              if (
                state.status === 'waiting' &&
                wait?.kind === 'human-decision' &&
                wait.waitId.startsWith('workspace-intent:')
              ) {
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    {
                      level: 'info',
                      code: 'change.workspace-intent-decision-pending',
                      message:
                        'Workspace intent revision is waiting for its trusted Human Decision',
                    },
                  ],
                };
              }
              return this.advanceOpenGate(state, signal);
            }
            if (
              state.workExecution?.status === 'outcome' &&
              state.workExecution.actionOutcome?.status === 'succeeded'
            ) {
              return this.validateOpenWork(state, signal);
            }
            const continuation = classifyWorkContinuation({
              runStatus: state.status,
              lifecycle: state.changeLifecycle,
              ...(state.workExecution ? { execution: state.workExecution } : {}),
            });
            if (
              continuation.continuation === 'reobserve' &&
              continuation.reason === 'open-gate-pending'
            ) {
              return this.advanceOpenGate(state, signal);
            }
            return {
              value: await this.coordinator.status(runId),
              diagnostics: [
                {
                  level: 'info',
                  code: 'change.work-execute',
                  message: 'Execute the Runtime-selected Open intake Work',
                },
              ],
            };
          }
          const lifecycle = current.changeLifecycle;
          if (!lifecycle) throw new Error(`Run is not a Change Run: ${runId}`);
          if (lifecycle.phase === 'archive') {
            return {
              value: await this.coordinator.status(runId),
              diagnostics: [
                {
                  level: 'info',
                  code: 'change.archive-input-required',
                  message: 'Archive requires the frozen Delivery intent and publication policy',
                },
              ],
            };
          }
          if (!['design', 'build', 'verify'].includes(lifecycle.phase)) {
            throw new Error('Change Run next Work is unavailable for the current lifecycle phase');
          }
          let build:
            | {
                tasks: SpecificationTask[];
                work: WorkDescriptor;
                protocol: ReturnType<typeof createBuildProtocolState>;
              }
            | undefined;
          if (
            lifecycle.phase === 'design' &&
            lifecycle.currentWork &&
            (!['outcome', 'validated'].includes(current.workExecution?.status ?? '') ||
              current.workExecution?.actionOutcome?.status !== 'succeeded')
          ) {
            return { value: await this.coordinator.status(runId), diagnostics: [] };
          }
          const evaluated =
            lifecycle.phase === 'design'
              ? await this.assessChangePlanning(current, lifecycle, 'design', signal)
              : await (async () => {
                  const observed = await this.observeChangePlanning(current, lifecycle, signal);
                  if (observed.status === 'unavailable')
                    return this.planningObservationUnavailable(runId);
                  if (observed.status === 'invalid') {
                    return this.returnToDesignForPlanningRevision(
                      current,
                      lifecycle,
                      observed,
                      observed.projectSnapshot,
                      observed.projectConfigDigest,
                      observed.workspaceRepositoryId,
                      signal,
                    );
                  }
                  return {
                    assessment: {
                      status: 'approved' as const,
                      reason: observed.reason,
                      evidenceDigests: observed.evidenceDigests,
                    } as DesignGateAssessment,
                    projectSnapshot: observed.projectSnapshot,
                    projectConfigDigest: observed.projectConfigDigest,
                    workspaceRepositoryId: observed.workspaceRepositoryId,
                  };
                })();
          if ('value' in evaluated) return evaluated;
          let assessment = evaluated.assessment;
          if (
            lifecycle.phase === 'design' &&
            assessment.status === 'blocked' &&
            !assessment.observation
          ) {
            const error =
              'observationUnavailable' in evaluated ? evaluated.observationUnavailable : undefined;
            if (error instanceof PlanningWorkspaceError) {
              const view = await this.coordinator.status(runId);
              return {
                value: {
                  ...view,
                  continuation: this.designWorkspaceContinuation(view.state, error),
                },
                diagnostics: [],
              };
            }
            return this.planningObservationUnavailable(runId);
          }
          const { projectSnapshot, projectConfigDigest, workspaceRepositoryId } = evaluated;
          if (
            lifecycle.phase === 'design' &&
            assessment.status === 'blocked' &&
            assessment.observation &&
            lifecycle.currentWork?.kind === 'specification.plan' &&
            current.workExecution?.acceptedSubmission &&
            current.workExecution.actionOutcome?.status === 'succeeded'
          ) {
            if (assessment.snapshot && assessment.validation?.valid && !assessment.approval) {
              return {
                value: await this.coordinator.status(runId),
                diagnostics: [
                  {
                    level: 'warning',
                    code: 'change.design-preflight-blocked',
                    message: `Design preflight blocked: ${assessment.reason}. Correct the prerequisite and run next to reassess this Design outcome.`,
                  },
                ],
              };
            }
            return this.createDesignWork(current, signal, {
              repairOf: {
                workId: lifecycle.currentWork.workId,
                submissionDigest: current.workExecution.acceptedSubmission.payloadDigest,
              },
            });
          }
          if (
            lifecycle.phase === 'build' &&
            lifecycle.currentWork === null &&
            lifecycle.blocker?.code === 'verification-input-pending'
          ) {
            return this.prepareChangeVerification(current, workspaceRepositoryId, signal);
          }
          const legacyBuildProtocol = lifecycle.buildProtocol;
          if (
            lifecycle.phase === 'build' &&
            legacyBuildProtocol?.binding &&
            executionBindingRequiresMigration(legacyBuildProtocol.binding)
          ) {
            const reason =
              'Pre-release Execution Binding schema is not compatible with Work-scoped Host capabilities';
            const migrated = await this.coordinator.acceptChangeObservation(runId, {
              kind: 'work-execution-migration-required',
              reason,
              evidenceIds: [legacyBuildProtocol.binding.bindingId],
            });
            return {
              ...migrated,
              value: await this.coordinator.status(runId),
              diagnostics: [
                ...migrated.diagnostics,
                {
                  level: 'error' as const,
                  code: 'change.execution-binding-migration-required',
                  message: reason,
                },
              ],
            };
          }
          if (
            lifecycle.phase === 'build' &&
            legacyBuildProtocol?.workspaceCheckpoint === undefined &&
            legacyBuildProtocol?.binding
          ) {
            return this.dispatchExecutionBindingRevalidation({
              state: current,
              lifecycle,
              projectSnapshot,
              projectConfigDigest,
              workspaceRepositoryId,
              reasonCode: 'checkpoint-migration',
              ...(signal ? { signal } : {}),
            });
          }
          if (
            lifecycle.phase === 'design' &&
            lifecycle.currentWork === null &&
            assessment.approval?.status === 'changes_requested'
          ) {
            await this.ctx.workExecutionAuthority.recordCurrentSkillCorrection(
              runId,
              'changes-requested',
              `design-approval:${assessment.approval.snapshot.digest}`,
            );
            return this.createDesignWork(current, signal);
          }
          if (lifecycle.phase === 'build' || lifecycle.phase === 'verify') {
            if (
              lifecycle.phase === 'build' &&
              lifecycle.currentWork?.kind === 'build.plan' &&
              lifecycle.buildProtocol?.binding &&
              current.workExecution?.status === 'invoking' &&
              current.workExecution.continuation === 'awaiting-correction'
            ) {
              const authorization = await this.authorizedProtectedBranchRebind(
                current,
                lifecycle,
                projectSnapshot,
              );
              if (authorization) {
                return this.dispatchExecutionBindingRevalidation({
                  state: current,
                  lifecycle,
                  projectSnapshot,
                  projectConfigDigest,
                  workspaceRepositoryId,
                  reasonCode: 'protected-branch-correction',
                  authorizedRebind: { entrypoint: 'next', evidence: authorization },
                  ...(signal ? { signal } : {}),
                });
              }
            }
            if (
              lifecycle.phase === 'build' &&
              lifecycle.currentWork?.kind === 'build.plan' &&
              current.workExecution?.status === 'outcome' &&
              !current.workExecution.acceptedSubmission
            ) {
              const reason =
                'Pre-release Build Plan checkpoint has no accepted submission and requires migration';
              const migrated = await this.coordinator.acceptChangeObservation(runId, {
                kind: 'work-execution-migration-required',
                reason,
                evidenceIds: current.workExecution.actionOutcome?.outcomeId
                  ? [current.workExecution.actionOutcome.outcomeId]
                  : [],
              });
              return {
                ...migrated,
                value: await this.coordinator.status(runId),
                diagnostics: [
                  ...migrated.diagnostics,
                  {
                    level: 'error' as const,
                    code: 'change.build-plan-migration-required',
                    message: reason,
                  },
                ],
              };
            }
            if (
              lifecycle.phase === 'build' &&
              lifecycle.currentWork === null &&
              lifecycle.buildProtocol?.currentAction === 'configure'
            ) {
              const skills = await this.resolveLifecycleWorkSkills(
                'build.configure',
                signal,
                [],
                runId,
              );
              const work = createBuildActionWork({
                runId,
                checkEpoch: lifecycle.checkEpoch + 1,
                definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
                kind: 'build.configure',
                actionSkill: skills.actionSkill,
                augmentationSkills: skills.augmentationSkills,
                skillComposition: skills.skillComposition,
                compositionDigest: current.composition.compositionDigest,
                projectConfigDigest,
                projectSnapshotDigest: current.projectSnapshotDigest,
                workspaceRepositoryId,
                repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
                strategyId: lifecycle.buildProtocol.strategy.strategyId,
                executionMode: lifecycle.buildProtocol.strategy.executionMode,
                tddMode: lifecycle.buildProtocol.strategy.tddMode,
                stableInput: {
                  reason: 'compatible-definition-recovery',
                  actionAttempt: lifecycle.buildProtocol.actionAttempt + 1,
                },
              });
              for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
                await this.coordinator.bindSkill(runId, skill);
              }
              const restored = await this.coordinator.acceptChangeObservation(runId, {
                kind: 'build-binding-retry-required',
                reason: 'Compatible lifecycle recovery restored interrupted Configure Work',
                work,
              });
              await this.ctx.workExecutionAuthority.recordWorkCreated(runId, work);
              return {
                ...restored,
                value: await this.coordinator.status(runId),
                diagnostics: [
                  ...restored.diagnostics,
                  {
                    level: 'warning',
                    code: 'change.build-binding-work-restored',
                    message: 'Compatible lifecycle recovery restored interrupted Configure Work',
                  },
                ],
              };
            }
            if (
              lifecycle.phase === 'build' &&
              lifecycle.currentWork === null &&
              lifecycle.buildProtocol?.currentAction === 'plan' &&
              lifecycle.buildProtocol.binding
            ) {
              const strategy = lifecycle.buildProtocol.strategy;
              const binding = lifecycle.buildProtocol.binding;
              const skills = await this.resolveLifecycleWorkSkills('build.plan', signal, [], runId);
              const work = createBuildActionWork({
                runId,
                checkEpoch: lifecycle.checkEpoch + 1,
                definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
                kind: 'build.plan',
                actionSkill: skills.actionSkill,
                augmentationSkills: skills.augmentationSkills,
                skillComposition: skills.skillComposition,
                compositionDigest: current.composition.compositionDigest,
                projectConfigDigest,
                projectSnapshotDigest: current.projectSnapshotDigest,
                workspaceRepositoryId,
                repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
                strategyId: strategy.strategyId,
                bindingId: binding.bindingId,
                executionMode: strategy.executionMode,
                tddMode: strategy.tddMode,
                stableInput: {
                  reason: 'compatible-definition-recovery',
                  actionAttempt: lifecycle.buildProtocol.actionAttempt + 1,
                },
              });
              for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
                await this.coordinator.bindSkill(runId, skill);
              }
              const restored = await this.coordinator.acceptChangeObservation(runId, {
                kind: 'build-plan-retry-required',
                reason: 'Compatible lifecycle recovery restored interrupted Plan Work',
                work,
              });
              await this.ctx.workExecutionAuthority.recordWorkCreated(runId, work);
              return {
                ...restored,
                value: await this.coordinator.status(runId),
                diagnostics: [
                  ...restored.diagnostics,
                  {
                    level: 'warning',
                    code: 'change.build-plan-work-restored',
                    message: 'Compatible lifecycle recovery restored interrupted Plan Work',
                  },
                ],
              };
            }
            if (
              lifecycle.phase === 'build' &&
              lifecycle.currentWork === null &&
              lifecycle.verificationInvalidation &&
              (lifecycle.tasks ?? []).every((task) => task.status === 'completed')
            ) {
              const profileId = current.trigger?.facts.verificationProfileId;
              if (typeof profileId !== 'string' || !profileId.trim()) {
                throw new Error('Verification Evidence Profile identity is missing');
              }
              const refreshed = await this.ctx.evidenceCoordinator.plan(profileId, runId);
              if (
                refreshed.fingerprint.digest ===
                lifecycle.verificationInvalidation.evidenceInputFingerprint
              ) {
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    ...diagnostics,
                    {
                      level: 'warning',
                      code: 'change.verify-repair-required',
                      message: lifecycle.verificationInvalidation.reason,
                    },
                  ],
                };
              }
            }
            const configureCandidate =
              lifecycle.phase === 'build' && lifecycle.currentWork?.kind === 'build.configure'
                ? this.buildOutcomeAcceptance.inspect({
                    work: lifecycle.currentWork,
                    execution: current.workExecution,
                  })
                : null;
            if (
              configureCandidate &&
              configureCandidate.kind !== 'candidate' &&
              configureCandidate.kind !== 'accepted'
            ) {
              await this.buildOutcomeAcceptance.reject(runId, configureCandidate);
              return {
                value: await this.coordinator.status(runId),
                diagnostics: [
                  ...diagnostics,
                  {
                    level: 'warning',
                    code: 'change.build-binding-outcome-rejected',
                    message: configureCandidate.diagnostic,
                  },
                ],
              };
            }
            if (configureCandidate?.kind === 'candidate') {
              const hostOutcome = configureCandidate.outcome;
              const bindingCandidate = hostOutcome.result;
              if (bindingCandidate?.kind !== 'execution-binding-candidate') {
                throw new Error('Build Configure processor accepted an incompatible candidate');
              }
              const invocationHost = current.workExecution?.hostInvocation?.host;
              if (!invocationHost || invocationHost.id !== hostOutcome.hostId) {
                throw new Error('Build Configure Host does not match the persisted invocation');
              }
              if (!lifecycle.workspaceIntent || !lifecycle.buildProtocol) {
                throw new Error('Build Configure requires the approved Workspace intent');
              }
              const strategy = lifecycle.buildProtocol.strategy;
              if (bindingCandidate.strategyDigest !== strategy.semanticDigest) {
                const diagnostic = 'Build Configure candidate does not bind the approved Strategy';
                await this.buildOutcomeAcceptance.reject(runId, {
                  kind: 'correctable-rejection',
                  reasonCode: 'outcome-rejected',
                  diagnostic,
                });
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    ...diagnostics,
                    {
                      level: 'warning',
                      code: 'change.build-binding-outcome-rejected',
                      message: diagnostic,
                    },
                  ],
                };
              }
              let binding: ExecutionWorkspaceBinding;
              try {
                binding = await this.bindExecutionWorkspace(current, lifecycle, projectSnapshot);
                await this.assertRuntimeOutputUntracked(binding);
              } catch (error) {
                if (error instanceof BuildConfigureObservationError) {
                  return {
                    value: await this.coordinator.status(runId),
                    diagnostics: [
                      ...diagnostics,
                      { level: 'warning', code: error.diagnosticCode, message: error.message },
                    ],
                  };
                }
                if (
                  !(error instanceof ExecutionWorkspaceBindingError) ||
                  error.recovery !== 'intent-revision'
                ) {
                  throw error;
                }
                const proposalDigest = `sha256:${createHash('sha256')
                  .update(
                    canonicalJson({
                      schemaVersion: 1,
                      runId,
                      lifecycleRevision: lifecycle.revision,
                      checkEpoch: lifecycle.checkEpoch,
                      workId: configureCandidate.work.workId,
                      workspaceIntentDigest: lifecycle.workspaceIntent.semanticDigest,
                      errorCode: error.code,
                    }),
                  )
                  .digest('hex')}` as const;
                const requestId = `workspace-intent-revision:${proposalDigest.slice(-24)}`;
                const reason = `Execution Workspace binding requires isolation revision (${error.code})`;
                if (!configureCandidate.terminalized) {
                  await this.buildOutcomeAcceptance.reject(runId, {
                    kind: 'correctable-rejection',
                    reasonCode: 'outcome-rejected',
                    diagnostic: reason,
                  });
                }
                const revised = await this.coordinator.acceptChangeObservation(runId, {
                  kind: 'workspace-intent-revision-required',
                  requestId,
                  proposalDigest,
                  reason,
                  evidenceIds: [`execution-workspace-binding:${error.code}`],
                  errorCode: error.code,
                  previousIsolation: lifecycle.workspaceIntent.isolation,
                });
                await this.ctx.workExecutionAuthority.recordWaitBoundary({
                  runId,
                  waitId: `workspace-intent:${requestId}`,
                  stage: 'started',
                  kind: 'human-decision',
                  reason,
                });
                return {
                  ...revised,
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    ...revised.diagnostics,
                    {
                      level: 'warning',
                      code: 'change.workspace-intent-revision-required',
                      message: reason,
                    },
                  ],
                };
              }
              const executionBinding = createExecutionBinding({
                strategy,
                revision: lifecycle.buildProtocol.bindingHistory.length + 1,
                coordinatorHostId: invocationHost.id,
                workspaceBinding: binding,
                workspaceOwnerId: lifecycle.workspaceIntent.workspaceId,
                localOverlayRef: `execution-workspace:${binding.localDigest.slice(-24)}`,
              });
              const validator = this.ctx.lifecycleValidators.resolve(
                configureCandidate.work.validatorProfile.id,
              );
              let validation;
              try {
                validation = await validator.validate({
                  profileId: configureCandidate.work.validatorProfile.id,
                  work: configureCandidate.work,
                  fact: executionBinding,
                });
              } catch (error) {
                const diagnostic = `Build Configure Validator failed: ${error instanceof Error ? error.message : String(error)}`;
                await this.buildOutcomeAcceptance.reject(runId, {
                  kind: 'processing-error',
                  reasonCode: 'outcome-processing-error',
                  diagnostic,
                });
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    ...diagnostics,
                    {
                      level: 'warning',
                      code: 'change.build-binding-outcome-processing-error',
                      message: diagnostic,
                    },
                  ],
                };
              }
              if (!validation.accepted) {
                const diagnostic = `Build Configure Validator rejected: ${validation.diagnostic}`;
                await this.buildOutcomeAcceptance.reject(runId, {
                  kind: 'correctable-rejection',
                  reasonCode: 'outcome-rejected',
                  diagnostic,
                });
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    ...diagnostics,
                    {
                      level: 'warning',
                      code: 'change.build-binding-outcome-rejected',
                      message: diagnostic,
                    },
                  ],
                };
              }
              const planSkills = await this.resolveLifecycleWorkSkills(
                'build.plan',
                signal,
                [],
                runId,
              );
              const planWork = createBuildActionWork({
                runId,
                checkEpoch: lifecycle.checkEpoch + 1,
                definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
                kind: 'build.plan',
                actionSkill: planSkills.actionSkill,
                augmentationSkills: planSkills.augmentationSkills,
                skillComposition: planSkills.skillComposition,
                compositionDigest: current.composition.compositionDigest,
                projectConfigDigest,
                projectSnapshotDigest: current.projectSnapshotDigest,
                workspaceRepositoryId,
                repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
                strategyId: strategy.strategyId,
                bindingId: executionBinding.bindingId,
                executionMode: strategy.executionMode,
                tddMode: strategy.tddMode,
                stableInput: {
                  strategyDigest: strategy.semanticDigest,
                  bindingStateDigest: executionBinding.stateDigest,
                  planningDigest: lifecycle.planningDigest,
                },
              });
              const bindingObservation = {
                kind: 'build-binding-accepted' as const,
                binding: executionBinding,
                work: planWork,
              };
              const reobserveConfigureCheckout = async (state: RunState) => {
                const snapshot = await this.ctx.runStore.loadProjectSnapshot(runId);
                const workspace = await this.bindExecutionWorkspace(
                  state,
                  state.changeLifecycle!,
                  snapshot,
                );
                await this.assertRuntimeOutputUntracked(workspace);
                return { snapshot, workspace };
              };
              if (!configureCandidate.terminalized) {
                const acceptance = await this.buildOutcomeAcceptance.accept({
                  runId,
                  candidate: configureCandidate,
                  validatorId: configureCandidate.work.validatorProfile.id,
                  validationBase: current,
                  validationInput: {
                    strategyDigest: strategy.semanticDigest,
                    bindingStateDigest: executionBinding.stateDigest,
                    projectConfigDigest,
                    projectSnapshotDigest: current.projectSnapshotDigest,
                  },
                  reobserveValidationInput: async () => {
                    const {
                      snapshot: refreshedProjectSnapshot,
                      workspace: refreshedWorkspaceBinding,
                    } = await reobserveConfigureCheckout(current);
                    const refreshedBinding = createExecutionBinding({
                      strategy,
                      revision: lifecycle.buildProtocol!.bindingHistory.length + 1,
                      coordinatorHostId: invocationHost.id,
                      workspaceBinding: refreshedWorkspaceBinding,
                      workspaceOwnerId: lifecycle.workspaceIntent!.workspaceId,
                      localOverlayRef: `execution-workspace:${refreshedWorkspaceBinding.localDigest.slice(-24)}`,
                    });
                    return {
                      strategyDigest: strategy.semanticDigest,
                      bindingStateDigest: refreshedBinding.stateDigest,
                      projectConfigDigest,
                      projectSnapshotDigest: refreshedProjectSnapshot.digest,
                    };
                  },
                  transition: bindingObservation,
                  assertTransitionFeasible: (state) =>
                    this.coordinator.assertChangeObservationFeasible(state, bindingObservation),
                });
                if (acceptance.kind === 'processing-error') {
                  return {
                    value: await this.coordinator.status(runId),
                    diagnostics: [
                      ...diagnostics,
                      {
                        level: 'warning',
                        code: 'change.build-binding-outcome-processing-error',
                        message: acceptance.diagnostic,
                      },
                    ],
                  };
                }
              } else {
                this.coordinator.assertChangeObservationFeasible(current, bindingObservation);
              }
              for (const skill of [planSkills.actionSkill, ...planSkills.augmentationSkills]) {
                await this.coordinator.bindSkill(runId, skill);
              }
              let accepted;
              try {
                accepted = await this.coordinator.acceptChangeObservation(
                  runId,
                  bindingObservation,
                  {
                    reobserve: async (state) => {
                      const fresh = await reobserveConfigureCheckout(state);
                      if (fresh.workspace.stateDigest !== binding.stateDigest) {
                        throw new BuildConfigureObservationError(
                          'change.build-binding-observation-changed',
                          'Build Configure checkout changed before Binding acceptance. Retry this Run.',
                        );
                      }
                    },
                  },
                );
              } catch (error) {
                if (!(error instanceof BuildConfigureObservationError)) throw error;
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    ...diagnostics,
                    { level: 'warning', code: error.diagnosticCode, message: error.message },
                  ],
                };
              }
              await this.ctx.workExecutionAuthority.recordWorkCreated(runId, planWork);
              return { ...accepted, value: await this.coordinator.status(runId) };
            }
            const planExecution = current.workExecution;
            const planCandidate =
              lifecycle.phase === 'build' && lifecycle.currentWork?.kind === 'build.plan'
                ? this.buildOutcomeAcceptance.inspect({
                    work: lifecycle.currentWork,
                    execution: planExecution,
                  })
                : null;
            if (
              planCandidate &&
              planCandidate.kind !== 'candidate' &&
              planCandidate.kind !== 'accepted'
            ) {
              await this.buildOutcomeAcceptance.reject(runId, planCandidate);
              return {
                value: await this.coordinator.status(runId),
                diagnostics: [
                  {
                    level: 'warning',
                    code: 'change.build-plan-outcome-rejected',
                    message: planCandidate.diagnostic,
                  },
                ],
              };
            }
            const planHostOutcome =
              planCandidate?.kind === 'candidate' ? planCandidate.outcome : undefined;
            if (
              lifecycle.phase === 'build' &&
              lifecycle.currentWork?.kind === 'build.plan' &&
              planHostOutcome?.status === 'succeeded'
            ) {
              const protocol = lifecycle.buildProtocol;
              const strategy = protocol?.strategy;
              const binding = protocol?.binding;
              const hostOutcome = planHostOutcome;
              const result = hostOutcome?.result;
              if (!protocol || !strategy || !binding || protocol.currentAction !== 'plan') {
                throw new Error('Build Plan Outcome has no current Strategy and Binding');
              }
              const invocationHost = planExecution?.hostInvocation?.host;
              if (!invocationHost || invocationHost.id !== hostOutcome.hostId) {
                throw new Error('Build Plan Host does not match the persisted invocation');
              }
              const bindingDrift = await this.executionBindingDrift(
                current,
                lifecycle,
                projectSnapshot,
                binding,
                invocationHost,
              );
              if (bindingDrift) {
                return this.dispatchExecutionBindingRevalidation({
                  state: current,
                  lifecycle,
                  projectSnapshot,
                  projectConfigDigest,
                  workspaceRepositoryId,
                  reasonCode: bindingDrift,
                  ...(signal ? { signal } : {}),
                });
              }
              const rejectSubmission = async (
                reasonCode: 'output-invalid' | 'outcome-rejected' | 'outcome-processing-error',
                diagnostic: string,
                diagnosticCode?: string,
              ) => {
                await this.buildOutcomeAcceptance.reject(
                  runId,
                  reasonCode === 'outcome-processing-error'
                    ? { kind: 'processing-error', reasonCode, diagnostic }
                    : { kind: 'correctable-rejection', reasonCode, diagnostic },
                );
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    {
                      level: 'warning' as const,
                      code:
                        reasonCode === 'outcome-processing-error'
                          ? 'change.build-plan-outcome-processing-error'
                          : (diagnosticCode ?? 'change.build-plan-outcome-rejected'),
                      message: diagnostic,
                    },
                  ],
                };
              };
              if (result?.kind !== 'build-plan-candidate') {
                return rejectSubmission(
                  'output-invalid',
                  'Build Plan Host must return a structured build-plan-candidate',
                );
              }
              let taskSet;
              try {
                taskSet = await this.ctx.specification.tasks(lifecycle.identity.changeId, signal);
              } catch (error) {
                return rejectSubmission(
                  'outcome-processing-error',
                  `Build Plan Task authority failed: ${error instanceof Error ? error.message : String(error)}`,
                );
              }
              let plan;
              try {
                plan = createBuildPlan({
                  runId,
                  revision: (protocol.plans.at(-1)?.revision ?? 0) + 1,
                  strategy,
                  binding,
                  planningDigest: lifecycle.planningDigest!,
                  tasks: taskSet,
                  candidate: { packages: result.packages },
                });
                plan = reuseEquivalentBuildPlan(protocol.plan, plan);
              } catch (error) {
                return rejectSubmission(
                  'outcome-rejected',
                  `Build Plan candidate rejected: ${error instanceof Error ? error.message : String(error)}`,
                );
              }
              const protectedBranches = frozenProtectedBranches(current);
              const planValidation = validateBuildPlan({
                plan,
                strategy,
                binding,
                tasks: taskSet,
                protectedBranches,
              });
              if (!planValidation.accepted) {
                return rejectSubmission(
                  'outcome-rejected',
                  `Build Plan rejected: ${[
                    ...planValidation.diagnostics,
                    ...planValidation.findings.map(
                      (finding) =>
                        `${finding.message} (packages: ${finding.packageIds
                          .map(
                            (id) =>
                              plan.packages.find((pkg) => pkg.packageId === id)?.packageKey ?? id,
                          )
                          .join(', ')})`,
                    ),
                  ].join('; ')}`,
                  planValidation.protectedBranchFindings.length > 0
                    ? 'change.build-plan-protected-branch'
                    : undefined,
                );
              }
              const validator = this.ctx.lifecycleValidators.resolve(
                lifecycle.currentWork.validatorProfile.id,
              );
              let validation;
              try {
                validation = await validator.validate({
                  profileId: lifecycle.currentWork.validatorProfile.id,
                  work: lifecycle.currentWork,
                  fact: planValidation,
                });
              } catch (error) {
                return rejectSubmission(
                  'outcome-processing-error',
                  `Build Plan Validator failed: ${error instanceof Error ? error.message : String(error)}`,
                );
              }
              if (!validation.accepted) {
                return rejectSubmission(
                  'outcome-rejected',
                  `Build Plan Validator rejected: ${validation.diagnostic}`,
                );
              }
              if (!protocol.workspaceCheckpoint) {
                throw new Error('Build Plan requires a Runtime-owned workspace checkpoint');
              }
              const planWorkspaceCheckpoint = await this.advanceBuildWorkspaceProgress(
                current,
                lifecycle,
                projectSnapshot,
                protocol.workspaceCheckpoint,
                [workspaceRepositoryId],
              );
              const repairRetention = await this.observeVerifyRepairRetention(current);
              const planObservation = {
                kind: 'build-plan-accepted',
                plan,
                workspaceCheckpoint: planWorkspaceCheckpoint,
                ...(repairRetention?.invalidation
                  ? { retentionInvalidation: repairRetention.invalidation }
                  : {}),
              } as const;
              if (planExecution?.status === 'submitted') {
                if (planCandidate?.kind !== 'candidate') {
                  throw new Error('Build Plan submission has no acceptance candidate');
                }
                const acceptance = await this.buildOutcomeAcceptance.accept({
                  runId,
                  candidate: planCandidate,
                  validatorId: lifecycle.currentWork.validatorProfile.id,
                  validationBase: current,
                  validationInput: {
                    taskSetDigest: taskSet.digest,
                    planDigest: plan.digest,
                    repairRetention,
                    workspaceCheckpointDigest: planWorkspaceCheckpoint.digest,
                    bindingStateDigest: binding.stateDigest,
                    projectSnapshotDigest: current.projectSnapshotDigest,
                  },
                  reobserveValidationInput: async () => {
                    const [refreshedTaskSet, refreshedProjectSnapshot] = await Promise.all([
                      this.ctx.specification.tasks(lifecycle.identity.changeId, signal),
                      this.ctx.runStore.loadProjectSnapshot(runId),
                    ]);
                    const refreshedWorkspaceCheckpoint = await this.advanceBuildWorkspaceProgress(
                      current,
                      lifecycle,
                      refreshedProjectSnapshot,
                      protocol.workspaceCheckpoint!,
                      [workspaceRepositoryId],
                    );
                    return {
                      taskSetDigest: refreshedTaskSet.digest,
                      planDigest: plan.digest,
                      repairRetention: await this.observeVerifyRepairRetention(current),
                      workspaceCheckpointDigest: refreshedWorkspaceCheckpoint.digest,
                      bindingStateDigest: binding.stateDigest,
                      projectSnapshotDigest: refreshedProjectSnapshot.digest,
                    };
                  },
                  transition: planObservation,
                  assertTransitionFeasible: (state) =>
                    this.coordinator.assertChangeObservationFeasible(state, planObservation),
                });
                if (acceptance.kind === 'processing-error') {
                  return {
                    value: await this.coordinator.status(runId),
                    diagnostics: [
                      {
                        level: 'warning',
                        code: 'change.build-plan-outcome-processing-error',
                        message: acceptance.diagnostic,
                      },
                    ],
                  };
                }
              } else {
                this.coordinator.assertChangeObservationFeasible(current, planObservation);
              }
              const planned = await this.coordinator.acceptChangeObservation(
                runId,
                planObservation,
                {
                  reobserve: async (latest) =>
                    this.assertVerifyRepairRetentionCurrent(latest, repairRetention),
                },
              );
              const evidence = createPlanEvidence({
                plan,
                strategy,
                binding,
                validation: planValidation,
                protectedBranches,
                compositionCheckpointDigest: current.composition.compositionDigest,
                reportOwnerId: lifecycle.identity.workspaceId,
              });
              const authorizationExpansion = protocol.authorizationEnvelope
                ? compareBuildPlanAuthorizationEnvelope(protocol.authorizationEnvelope, plan)
                : { requiresDecision: evidence.risk.level === 'high', expansions: [] as string[] };
              if (authorizationExpansion.requiresDecision) {
                const requestId = `plan:${evidence.authorizationEnvelope.digest.slice(-24)}`;
                const reason = protocol.authorizationEnvelope
                  ? `Approve expanded Build Plan authorization: ${authorizationExpansion.expansions.join(', ')}`
                  : `Approve high-risk Build Plan: ${evidence.risk.reasons.join(', ')}`;
                const awaiting = await this.coordinator.acceptChangeObservation(runId, {
                  kind: 'build-plan-approval-required',
                  evidence,
                  requestId,
                  reason,
                });
                return { ...awaiting, value: await this.coordinator.status(runId) };
              }
              const retainedCompletions =
                planned.value.state.changeLifecycle?.buildProtocol?.packageCompletions ?? [];
              const workspaceCheckpoint =
                planned.value.state.changeLifecycle?.buildProtocol?.workspaceCheckpoint;
              if (!workspaceCheckpoint) {
                throw new Error('Build Plan requires a Runtime-owned workspace checkpoint');
              }
              const completedPackageIds = new Set(
                retainedCompletions.map((completion) => completion.packageId),
              );
              const nextPackage = plan.packages.find(
                (candidate) =>
                  !completedPackageIds.has(candidate.packageId) &&
                  candidate.dependsOn.every((dependency) => completedPackageIds.has(dependency)),
              );
              const nextKind = nextPackage ? 'build.execute' : 'build.check';
              if (!nextPackage && completedPackageIds.size !== plan.packages.length) {
                throw new Error('Build Plan revision has no executable Work Package');
              }
              const composition = buildActionSkillComposition({
                action: nextPackage ? 'execute' : 'check',
                tddMode: strategy.tddMode,
              });
              const skills = await this.resolveLifecycleWorkSkills(
                nextKind,
                signal,
                composition.augmentationSkills,
                runId,
              );
              const nextWork = createBuildActionWork({
                runId,
                checkEpoch: planned.value.state.changeLifecycle!.checkEpoch + 1,
                definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
                kind: nextKind,
                actionSkill: skills.actionSkill,
                augmentationSkills: skills.augmentationSkills,
                skillComposition: skills.skillComposition,
                compositionDigest: current.composition.compositionDigest,
                projectConfigDigest,
                projectSnapshotDigest: current.projectSnapshotDigest,
                workspaceRepositoryId,
                repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
                strategyId: strategy.strategyId,
                bindingId: binding.bindingId,
                executionMode: strategy.executionMode,
                tddMode: strategy.tddMode,
                planId: plan.planId,
                planRevision: plan.revision,
                ...(nextPackage
                  ? {
                      packageId: nextPackage.packageId,
                      writeScopes: nextPackage.writeScopes,
                    }
                  : {}),
                stableInput: {
                  strategyDigest: strategy.semanticDigest,
                  bindingStateDigest: binding.stateDigest,
                  workspaceCheckpointDigest: workspaceCheckpoint.digest,
                  planDigest: plan.digest,
                  ...(nextPackage ? { packageDigest: nextPackage.digest } : {}),
                  planEvidenceId: evidence.evidenceId,
                  verifyRepairDigest: protocol.verifyRepair?.digest ?? null,
                  completedPackageIds: [...completedPackageIds].sort(),
                },
              });
              for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
                await this.coordinator.bindSkill(runId, skill);
              }
              const evidenced = await this.coordinator.acceptChangeObservation(runId, {
                kind: 'build-plan-evidence-accepted',
                evidence,
                work: nextWork,
              });
              await this.ctx.workExecutionAuthority.recordWorkCreated(runId, nextWork);
              return { ...evidenced, value: await this.coordinator.status(runId) };
            }
            const executeExecution = current.workExecution;
            const executeExecutionIsCurrent =
              executeExecution !== undefined &&
              executeExecution.workId === lifecycle.currentWork?.workId &&
              executeExecution.checkEpoch === lifecycle.currentWork?.checkEpoch;
            const executeCandidate =
              lifecycle.phase === 'build' && lifecycle.currentWork?.kind === 'build.execute'
                ? this.buildOutcomeAcceptance.inspect({
                    work: lifecycle.currentWork,
                    execution: executeExecution,
                  })
                : null;
            if (
              executeCandidate &&
              executeCandidate.kind !== 'candidate' &&
              executeCandidate.kind !== 'accepted'
            ) {
              await this.buildOutcomeAcceptance.reject(runId, executeCandidate);
              return {
                value: await this.coordinator.status(runId),
                diagnostics: [
                  {
                    level: 'warning',
                    code: 'change.build-package-outcome-rejected',
                    message: executeCandidate.diagnostic,
                  },
                ],
              };
            }
            const executeHostOutcome =
              !executeExecution || !executeExecutionIsCurrent
                ? undefined
                : executeCandidate?.kind === 'candidate'
                  ? executeCandidate.outcome
                  : executeExecution.status === 'outcome' &&
                      executeExecution.actionOutcome?.status === 'succeeded'
                    ? executeExecution.hostOutcome
                    : undefined;
            if (
              lifecycle.phase === 'build' &&
              lifecycle.currentWork?.kind === 'build.execute' &&
              executeHostOutcome?.status === 'succeeded'
            ) {
              const protocol = lifecycle.buildProtocol;
              const strategy = protocol?.strategy;
              const binding = protocol?.binding;
              const plan = protocol?.plan;
              const result = executeHostOutcome.result;
              const invocationId = executeHostOutcome.invocationId;
              if (!protocol || !strategy || !binding || !plan || !invocationId) {
                throw new Error('Build Execute Outcome has no current Plan');
              }
              const invocationHost = executeExecution?.hostInvocation?.host;
              if (!invocationHost || invocationHost.id !== executeHostOutcome.hostId) {
                throw new Error('Build Execute Host does not match the persisted invocation');
              }
              if (
                result?.kind !== 'build-package-completion' ||
                result.packageId !== lifecycle.currentWork.packageId
              ) {
                const diagnostic = 'Build Execute Host must return the current package completion';
                if (executeExecution?.status === 'submitted') {
                  await this.buildOutcomeAcceptance.reject(runId, {
                    kind: 'correctable-rejection',
                    reasonCode: 'outcome-rejected',
                    diagnostic,
                  });
                  return {
                    value: await this.coordinator.status(runId),
                    diagnostics: [
                      {
                        level: 'warning',
                        code: 'change.build-package-outcome-rejected',
                        message: diagnostic,
                      },
                    ],
                  };
                }
                throw new Error(diagnostic);
              }
              const workPackage = plan.packages.find(
                (candidate) => candidate.packageId === result.packageId,
              );
              if (!workPackage) throw new Error('Build Execute package is absent from the Plan');
              if (!protocol.workspaceCheckpoint) {
                throw new Error('Build Execute requires a Runtime-owned workspace checkpoint');
              }
              const bindingDrift = await this.executionBindingDrift(
                current,
                lifecycle,
                projectSnapshot,
                binding,
                invocationHost,
              );
              if (bindingDrift) {
                return this.dispatchExecutionBindingRevalidation({
                  state: current,
                  lifecycle,
                  projectSnapshot,
                  projectConfigDigest,
                  workspaceRepositoryId,
                  reasonCode: bindingDrift,
                  ...(signal ? { signal } : {}),
                });
              }
              let workspaceCheckpoint: BuildWorkspaceCheckpoint;
              try {
                workspaceCheckpoint = await this.advanceBuildWorkspaceProgress(
                  current,
                  lifecycle,
                  projectSnapshot,
                  protocol.workspaceCheckpoint,
                  workPackage.writeScopes.map((scope) => scope.repositoryId),
                );
              } catch (error) {
                const progressError =
                  error instanceof BuildWorkspaceProgressError
                    ? error
                    : new BuildWorkspaceProgressError(
                        'Runtime could not observe Build workspace progress',
                        'observation-failed',
                        { cause: error },
                      );
                const reasonCode =
                  progressError.classification === 'unauthorized-head-change'
                    ? ('workspace-unauthorized-change' as const)
                    : progressError.classification === 'non-fast-forward'
                      ? ('workspace-non-fast-forward' as const)
                      : progressError.classification === 'identity-drift'
                        ? ('workspace-identity-drift' as const)
                        : ('workspace-observation-failed' as const);
                if (executeExecution?.status === 'submitted') {
                  await this.buildOutcomeAcceptance.reject(runId, {
                    kind: 'correctable-rejection',
                    reasonCode,
                    diagnostic: progressError.message,
                  });
                }
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    {
                      level: 'warning' as const,
                      code: 'change.build-workspace-progress-rejected',
                      message: progressError.message,
                    },
                  ],
                };
              }
              const revalidation = protocol.readInputRevalidations?.find(
                (entry) => entry.packageId === workPackage.packageId,
              );
              if (
                revalidation?.tddEvidence &&
                result.tddEvidence?.redEvidenceId === revalidation.tddEvidence.redEvidenceId
              ) {
                const unchanged = workPackage.writeScopes.every(
                  ({ repositoryId }) =>
                    workspaceCheckpoint.repositories.find(
                      (entry) => entry.repositoryId === repositoryId,
                    )?.headRevision ===
                    protocol.workspaceCheckpoint!.repositories.find(
                      (entry) => entry.repositoryId === repositoryId,
                    )?.headRevision,
                );
                const prior = revalidation.tddEvidence;
                if (
                  !unchanged ||
                  revalidation.implementationDigest !== result.implementationDigest ||
                  result.tddEvidence.greenEvidenceId === prior.greenEvidenceId ||
                  result.tddEvidence.regressionEvidenceId === prior.regressionEvidenceId
                ) {
                  const diagnostic =
                    'Reusing historical RED requires identical implementation and fresh GREEN and regression evidence.';
                  await this.buildOutcomeAcceptance.reject(runId, {
                    kind: 'correctable-rejection',
                    reasonCode: 'outcome-rejected',
                    diagnostic,
                  });
                  return {
                    value: await this.coordinator.status(runId),
                    diagnostics: [
                      {
                        level: 'warning',
                        code: 'change.build-package-outcome-rejected',
                        message: diagnostic,
                      },
                    ],
                  };
                }
              }
              const implementerExecutionIds = (executeHostOutcome.delegationReceipts ?? [])
                .filter(
                  (receipt) => receipt.role === 'implementer' && receipt.status === 'succeeded',
                )
                .map((receipt) => receipt.executionId)
                .sort();
              const implementationExecutionId =
                implementerExecutionIds.length === 0
                  ? invocationId
                  : implementerExecutionIds.length === 1
                    ? implementerExecutionIds[0]!
                    : `subagents:${createHash('sha256')
                        .update(canonicalJson(implementerExecutionIds))
                        .digest('hex')}`;
              let completion;
              try {
                completion = createPackageCompletionEvidence({
                  workPackage,
                  executionId: implementationExecutionId,
                  acceptanceEvidenceIds: result.acceptanceEvidenceIds,
                  testEvidenceIds: result.testEvidenceIds,
                  tddMode: strategy.tddMode,
                  ...(result.tddEvidence ? { tddEvidence: result.tddEvidence } : {}),
                  workspaceCheckpointDigest: workspaceCheckpoint.digest,
                  implementationDigest: result.implementationDigest,
                });
              } catch (error) {
                if (executeCandidate?.kind !== 'candidate' || executeCandidate.terminalized)
                  throw error;
                const diagnostic = error instanceof Error ? error.message : String(error);
                await this.buildOutcomeAcceptance.reject(
                  runId,
                  { kind: 'correctable-rejection', reasonCode: 'output-invalid', diagnostic },
                  executeCandidate.submission,
                );
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    {
                      level: 'warning',
                      code: 'change.build-package-outcome-rejected',
                      message: diagnostic,
                    },
                  ],
                };
              }
              const validator = this.ctx.lifecycleValidators.resolve(
                lifecycle.currentWork.validatorProfile.id,
              );
              let validation;
              try {
                validation = await validator.validate({
                  profileId: lifecycle.currentWork.validatorProfile.id,
                  work: lifecycle.currentWork,
                  fact: completion,
                });
              } catch (error) {
                const diagnostic = `Build Package Validator failed: ${error instanceof Error ? error.message : String(error)}`;
                await this.buildOutcomeAcceptance.reject(runId, {
                  kind: 'processing-error',
                  reasonCode: 'outcome-processing-error',
                  diagnostic,
                });
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    {
                      level: 'warning',
                      code: 'change.build-package-outcome-processing-error',
                      message: diagnostic,
                    },
                  ],
                };
              }
              if (!validation.accepted) {
                const diagnostic = `Build Package Validator rejected: ${validation.diagnostic}`;
                await this.buildOutcomeAcceptance.reject(runId, {
                  kind: 'correctable-rejection',
                  reasonCode: 'outcome-rejected',
                  diagnostic,
                });
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    {
                      level: 'warning',
                      code: 'change.build-package-outcome-rejected',
                      message: diagnostic,
                    },
                  ],
                };
              }
              const repairRetention = await this.observeVerifyRepairRetention(current);
              const completedIds = new Set([
                ...protocol.packageCompletions
                  .filter(
                    (entry) =>
                      !repairRetention?.invalidation?.affectedPackageIds.includes(entry.packageId),
                  )
                  .map((entry) => entry.packageId),
                ...(!repairRetention?.invalidation?.affectedPackageIds.includes(
                  completion.packageId,
                )
                  ? [completion.packageId]
                  : []),
              ]);
              const taskSetBeforeCompletion = await this.ctx.specification.tasks(
                lifecycle.identity.changeId,
                signal,
              );
              const taskIdsToComplete: string[] = [];
              for (const task of taskSetBeforeCompletion.tasks) {
                const required = plan.packages.filter((entry) =>
                  entry.taskIds.includes(task.taskId),
                );
                if (
                  task.status === 'pending' &&
                  required.length > 0 &&
                  required.every((entry) => completedIds.has(entry.packageId))
                ) {
                  taskIdsToComplete.push(task.taskId);
                }
              }
              const projectedTaskValues = taskSetBeforeCompletion.tasks.map((task) =>
                taskIdsToComplete.includes(task.taskId)
                  ? {
                      ...task,
                      status: 'completed' as const,
                      completion: {
                        source: 'runtime-work' as const,
                        workId: lifecycle.currentWork!.workId,
                      },
                    }
                  : task,
              );
              const nextPackage = readyBuildPackage(plan, completedIds);
              const nextKind = nextPackage ? 'build.execute' : 'build.check';
              if (!nextPackage && completedIds.size !== plan.packages.length) {
                throw new Error('Build Plan has incomplete packages but no ready package');
              }
              const composition = buildActionSkillComposition({
                action: nextPackage ? 'execute' : 'check',
                tddMode: strategy.tddMode,
              });
              // 1.2 accepted empty paths. Settle the validated predecessor without dispatching an invalid successor.
              const invalid =
                nextPackage && invalidPackageScope(nextPackage.packageKey, nextPackage.writeScopes);
              const skills = invalid
                ? null
                : await this.resolveLifecycleWorkSkills(
                    nextKind,
                    signal,
                    composition.augmentationSkills,
                    runId,
                  );
              const nextWork =
                skills &&
                createBuildActionWork({
                  runId,
                  checkEpoch: lifecycle.checkEpoch + 1,
                  definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
                  kind: nextKind,
                  actionSkill: skills.actionSkill,
                  augmentationSkills: skills.augmentationSkills,
                  skillComposition: skills.skillComposition,
                  compositionDigest: current.composition.compositionDigest,
                  projectConfigDigest,
                  projectSnapshotDigest: current.projectSnapshotDigest,
                  workspaceRepositoryId,
                  repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
                  strategyId: strategy.strategyId,
                  bindingId: binding.bindingId,
                  executionMode: strategy.executionMode,
                  tddMode: strategy.tddMode,
                  planId: plan.planId,
                  planRevision: plan.revision,
                  ...(nextPackage
                    ? {
                        packageId: nextPackage.packageId,
                        writeScopes: nextPackage.writeScopes,
                      }
                    : {}),
                  stableInput: nextPackage
                    ? {
                        strategyDigest: strategy.semanticDigest,
                        bindingStateDigest: binding.stateDigest,
                        workspaceCheckpointDigest: workspaceCheckpoint.digest,
                        planDigest: plan.digest,
                        packageDigest: nextPackage.digest,
                        verifyRepairDigest: protocol.verifyRepair?.digest ?? null,
                        completedPackageIds: [...completedIds].sort(),
                      }
                    : {
                        strategyDigest: strategy.semanticDigest,
                        bindingStateDigest: binding.stateDigest,
                        workspaceCheckpointDigest: workspaceCheckpoint.digest,
                        planDigest: plan.digest,
                        verifyRepairDigest: protocol.verifyRepair?.digest ?? null,
                        completedPackageIds: [...completedIds].sort(),
                      },
                });
              const packageObservation = {
                kind: 'build-package-completed',
                completion,
                ...(repairRetention?.invalidation
                  ? { retentionInvalidation: repairRetention.invalidation }
                  : {}),
                workspaceCheckpoint,
                work: nextWork,
                tasks: projectedTaskValues,
              } as const;
              if (executeExecution?.status === 'submitted') {
                if (executeCandidate?.kind !== 'candidate') {
                  throw new Error('Build Execute submission has no acceptance candidate');
                }
                const acceptance = await this.buildOutcomeAcceptance.accept({
                  runId,
                  candidate: executeCandidate,
                  validatorId: lifecycle.currentWork.validatorProfile.id,
                  validationBase: current,
                  validationInput: {
                    completion,
                    workspaceCheckpoint,
                    taskSetBeforeCompletion,
                    taskIdsToComplete,
                    repairRetention,
                    planDigest: plan.digest,
                    projectSnapshotDigest: current.projectSnapshotDigest,
                  },
                  reobserveValidationInput: async () => {
                    const [refreshedTasks, refreshedProjectSnapshot] = await Promise.all([
                      this.ctx.specification.tasks(lifecycle.identity.changeId, signal),
                      this.ctx.runStore.loadProjectSnapshot(runId),
                    ]);
                    const refreshedWorkspaceCheckpoint = await this.advanceBuildWorkspaceProgress(
                      current,
                      lifecycle,
                      refreshedProjectSnapshot,
                      protocol.workspaceCheckpoint!,
                      workPackage.writeScopes.map((scope) => scope.repositoryId),
                    );
                    return {
                      completion,
                      workspaceCheckpoint: refreshedWorkspaceCheckpoint,
                      taskSetBeforeCompletion: refreshedTasks,
                      taskIdsToComplete,
                      repairRetention: await this.observeVerifyRepairRetention(current),
                      planDigest: plan.digest,
                      projectSnapshotDigest: refreshedProjectSnapshot.digest,
                    };
                  },
                  transition: packageObservation,
                  assertTransitionFeasible: (state) =>
                    this.coordinator.assertChangeObservationFeasible(state, packageObservation),
                });
                if (acceptance.kind === 'processing-error') {
                  return {
                    value: await this.coordinator.status(runId),
                    diagnostics: [
                      {
                        level: 'warning',
                        code: 'change.build-package-outcome-processing-error',
                        message: acceptance.diagnostic,
                      },
                    ],
                  };
                }
              } else {
                this.coordinator.assertChangeObservationFeasible(current, packageObservation);
              }
              for (const taskId of taskIdsToComplete) {
                const task = taskSetBeforeCompletion.tasks.find(
                  (candidate) => candidate.taskId === taskId,
                )!;
                await this.ctx.specification.completeTask({
                  changeId: lifecycle.identity.changeId,
                  taskId,
                  taskRevision: task.taskRevision,
                  workId: lifecycle.currentWork.workId,
                  ...(signal ? { signal } : {}),
                });
              }
              const completedTaskSet = await this.ctx.specification.tasks(
                lifecycle.identity.changeId,
                signal,
              );
              if (canonicalJson(completedTaskSet.tasks) !== canonicalJson(projectedTaskValues)) {
                throw new Error(
                  'Specification Task completion did not match the validated lifecycle projection',
                );
              }
              for (const skill of skills
                ? [skills.actionSkill, ...skills.augmentationSkills]
                : []) {
                await this.coordinator.bindSkill(runId, skill);
              }
              const completed = await this.coordinator.acceptChangeObservation(
                runId,
                packageObservation,
                {
                  reobserve: async (latest) =>
                    this.assertVerifyRepairRetentionCurrent(latest, repairRetention),
                },
              );
              if (!nextWork)
                return {
                  ...completed,
                  diagnostics: [
                    ...completed.diagnostics,
                    {
                      level: 'warning',
                      code: 'change.invalid-package-scope',
                      message:
                        invalid +
                        '. Use run next to correct the Plan or run recover --to verify with the completed candidate.',
                    },
                  ],
                };
              await this.ctx.workExecutionAuthority.recordWorkCreated(runId, nextWork);
              return { ...completed, value: await this.coordinator.status(runId) };
            }
            if (
              lifecycle.phase === 'build' &&
              lifecycle.currentWork?.kind === 'build.check' &&
              current.workExecution?.status === 'outcome' &&
              !current.workExecution.acceptedSubmission
            ) {
              const reason =
                'Pre-release Build Check checkpoint has no accepted submission and requires migration';
              const migrated = await this.coordinator.acceptChangeObservation(runId, {
                kind: 'work-execution-migration-required',
                reason,
                evidenceIds: current.workExecution.actionOutcome?.outcomeId
                  ? [current.workExecution.actionOutcome.outcomeId]
                  : [],
              });
              return {
                ...migrated,
                value: await this.coordinator.status(runId),
                diagnostics: [
                  ...migrated.diagnostics,
                  {
                    level: 'error' as const,
                    code: 'change.build-check-migration-required',
                    message: reason,
                  },
                ],
              };
            }
            const checkExecution = current.workExecution;
            const checkCandidate =
              lifecycle.phase === 'build' && lifecycle.currentWork?.kind === 'build.check'
                ? this.buildOutcomeAcceptance.inspect({
                    work: lifecycle.currentWork,
                    execution: checkExecution,
                  })
                : null;
            if (
              checkCandidate &&
              checkCandidate.kind !== 'candidate' &&
              checkCandidate.kind !== 'accepted'
            ) {
              await this.buildOutcomeAcceptance.reject(runId, checkCandidate);
              return {
                value: await this.coordinator.status(runId),
                diagnostics: [
                  {
                    level: 'warning',
                    code: 'change.build-check-outcome-rejected',
                    message: checkCandidate.diagnostic,
                  },
                ],
              };
            }
            const checkHostOutcome =
              checkCandidate?.kind === 'candidate' ? checkCandidate.outcome : undefined;
            if (
              lifecycle.phase === 'build' &&
              lifecycle.currentWork?.kind === 'build.check' &&
              checkHostOutcome?.status === 'succeeded'
            ) {
              const protocol = lifecycle.buildProtocol;
              const strategy = protocol?.strategy;
              const binding = protocol?.binding;
              const plan = protocol?.plan;
              const hostOutcome = checkHostOutcome;
              const result = hostOutcome?.result;
              if (
                !protocol ||
                !strategy ||
                !binding ||
                !plan ||
                !hostOutcome ||
                !protocol.workspaceCheckpoint
              ) {
                throw new Error('Build Check Outcome has no current Plan');
              }
              const invocationHost = checkExecution?.hostInvocation?.host;
              if (!invocationHost || invocationHost.id !== hostOutcome.hostId) {
                throw new Error('Build Check Host does not match the persisted invocation');
              }
              const bindingDrift = await this.executionBindingDrift(
                current,
                lifecycle,
                projectSnapshot,
                binding,
                invocationHost,
              );
              if (bindingDrift) {
                return this.dispatchExecutionBindingRevalidation({
                  state: current,
                  lifecycle,
                  projectSnapshot,
                  projectConfigDigest,
                  workspaceRepositoryId,
                  reasonCode: bindingDrift,
                  ...(signal ? { signal } : {}),
                });
              }
              try {
                await this.assertBuildWorkspaceCheckpointCurrent(
                  current,
                  lifecycle,
                  projectSnapshot,
                  protocol.workspaceCheckpoint,
                );
              } catch (error) {
                const diagnostic = error instanceof Error ? error.message : String(error);
                await this.buildOutcomeAcceptance.reject(runId, {
                  kind: 'correctable-rejection',
                  reasonCode: 'outcome-rejected',
                  diagnostic,
                });
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    {
                      level: 'warning' as const,
                      code: 'change.build-check-workspace-stale',
                      message: diagnostic,
                    },
                  ],
                };
              }
              const rejectSubmission = async (
                reasonCode: 'output-invalid' | 'outcome-rejected' | 'outcome-processing-error',
                diagnostic: string,
              ) => {
                await this.buildOutcomeAcceptance.reject(
                  runId,
                  reasonCode === 'outcome-processing-error'
                    ? { kind: 'processing-error', reasonCode, diagnostic }
                    : { kind: 'correctable-rejection', reasonCode, diagnostic },
                );
                return {
                  value: await this.coordinator.status(runId),
                  diagnostics: [
                    {
                      level: 'warning' as const,
                      code:
                        reasonCode === 'outcome-processing-error'
                          ? 'change.build-check-outcome-processing-error'
                          : 'change.build-check-outcome-rejected',
                      message: diagnostic,
                    },
                  ],
                };
              };
              if (result?.kind !== 'build-check-candidate') {
                return rejectSubmission(
                  'output-invalid',
                  'Build Check Host must return a structured check candidate',
                );
              }
              if (result.reviewerExecutionId !== hostOutcome.invocationId) {
                return rejectSubmission(
                  'outcome-rejected',
                  'Build Check reviewer identity does not match the managed invocation',
                );
              }
              if (
                protocol.packageCompletions.some(
                  (completion) => completion.executionId === result.reviewerExecutionId,
                )
              ) {
                return rejectSubmission(
                  'outcome-rejected',
                  'Standard review requires an independent reviewer execution',
                );
              }
              const expectedPackages = plan.packages.map((entry) => entry.packageId).sort();
              if (
                canonicalJson([...result.completedPackageIds].sort()) !==
                canonicalJson(expectedPackages)
              ) {
                return rejectSubmission(
                  'outcome-rejected',
                  'Build Check does not cover every required package',
                );
              }
              const expectedTasks = [
                ...new Set(plan.packages.flatMap((entry) => entry.taskIds)),
              ].sort();
              if (
                canonicalJson([...result.acceptedTaskIds].sort()) !== canonicalJson(expectedTasks)
              ) {
                return rejectSubmission(
                  'outcome-rejected',
                  'Build Check does not cover every Task acceptance',
                );
              }
              const repairRetention = await this.observeVerifyRepairRetention(current);
              let checkEvidence: ReturnType<typeof createBuildCheckEvidence>;
              try {
                const normalizedFindings = normalizeWorkExecutionFindings(hostOutcome);
                const knownTaskIds = (lifecycle.tasks ?? []).map((task) => task.taskId);
                const knownRequirementRefs = (lifecycle.tasks ?? []).flatMap(
                  (task) => task.requirementRefs,
                );
                const knownPackageIds = plan.packages.map((entry) => entry.packageId);
                const knownEvidenceIds = [
                  ...(protocol.planEvidence ? [protocol.planEvidence.evidenceId] : []),
                  ...protocol.packageCompletions.flatMap((completion) => [
                    completion.completionId,
                    ...completion.acceptanceEvidenceIds,
                    ...completion.testEvidenceIds,
                  ]),
                  ...result.testEvidenceIds,
                ];
                assertWorkExecutionFindingReferences(normalizedFindings, {
                  requirementIds: knownRequirementRefs,
                  taskIds: knownTaskIds,
                  packageIds: knownPackageIds,
                  evidenceIds: knownEvidenceIds,
                });
                if (
                  normalizedFindings.some((finding) =>
                    [
                      'authority_conflict',
                      'evidence_mismatch',
                      'evidence_unavailable',
                      'external_result_unknown',
                    ].includes(finding.kind),
                  )
                ) {
                  throw new Error(
                    'Build finding requires Runtime recovery classification before lifecycle application',
                  );
                }
                const findings = normalizedFindings.map((finding) => {
                  const classification =
                    finding.kind === 'implementation_failure'
                      ? ('implementation' as const)
                      : finding.kind === 'plan_constraint'
                        ? ('planning' as const)
                        : ('unknown' as const);
                  const packageIds =
                    finding.packageIds.length > 0
                      ? finding.packageIds
                      : plan.packages
                          .filter((entry) =>
                            entry.taskIds.some((taskId) => finding.taskIds.includes(taskId)),
                          )
                          .map((entry) => entry.packageId)
                          .sort();
                  return {
                    findingId: finding.identity,
                    classification,
                    blocking: true,
                    requirementRefs: finding.requirementIds,
                    taskIds: finding.taskIds,
                    packageIds,
                    summary: finding.summary,
                  };
                });
                if (repairRetention?.invalidation)
                  findings.push({
                    findingId: `finding:${repairRetention.invalidation.digest}`,
                    classification: 'implementation',
                    blocking: true,
                    requirementRefs: [],
                    taskIds: [],
                    packageIds: [...repairRetention.invalidation.affectedPackageIds],
                    summary: 'Retained machine evidence inputs changed during Verify repair',
                  });
                const implementationExecutionId = `implementation:${createHash('sha256')
                  .update(
                    canonicalJson(
                      protocol.packageCompletions.map((entry) => entry.executionId).sort(),
                    ),
                  )
                  .digest('hex')}`;
                checkEvidence = createBuildCheckEvidence({
                  strategyDigest: strategy.semanticDigest,
                  bindingStateDigest: binding.stateDigest,
                  planDigest: plan.digest,
                  workspaceCheckpointDigest: protocol.workspaceCheckpoint.digest,
                  implementationDigest: result.implementationDigest,
                  completedPackageIds: result.completedPackageIds,
                  acceptedTaskIds: result.acceptedTaskIds,
                  testEvidenceIds: result.testEvidenceIds,
                  review: {
                    mode: 'standard',
                    implementationExecutionId,
                    reviewerExecutionId: result.reviewerExecutionId,
                  },
                  findings,
                });
              } catch (error) {
                return rejectSubmission(
                  'outcome-rejected',
                  `Build Check candidate rejected: ${error instanceof Error ? error.message : String(error)}`,
                );
              }
              const validator = this.ctx.lifecycleValidators.resolve(
                lifecycle.currentWork.validatorProfile.id,
              );
              let validation;
              try {
                validation = await validator.validate({
                  profileId: lifecycle.currentWork.validatorProfile.id,
                  work: lifecycle.currentWork,
                  fact: checkEvidence,
                });
              } catch (error) {
                return rejectSubmission(
                  'outcome-processing-error',
                  `Build Check Validator failed: ${error instanceof Error ? error.message : String(error)}`,
                );
              }
              if (!validation.accepted) {
                return rejectSubmission(
                  'outcome-rejected',
                  `Build Check Validator rejected: ${validation.diagnostic}`,
                );
              }
              if (!checkEvidence.accepted) {
                const affectedPackageIds = [
                  ...new Set(checkEvidence.findings.flatMap((finding) => finding.packageIds)),
                ];
                const invalidation = createBuildInvalidation({
                  source: 'build-check',
                  plan,
                  classification: checkEvidence.findings[0]?.classification ?? 'unknown',
                  affectedPackageIds: checkEvidence.findings.some(
                    (finding) => finding.packageIds.length === 0,
                  )
                    ? plan.packages.map((workPackage) => workPackage.packageId)
                    : affectedPackageIds,
                  packageCompletions: protocol.packageCompletions,
                  reason: checkEvidence.findings.map((finding) => finding.summary).join('; '),
                });
                const planSkills = await this.resolveLifecycleWorkSkills(
                  'build.plan',
                  signal,
                  [],
                  runId,
                );
                const planWork = createBuildActionWork({
                  runId,
                  checkEpoch: lifecycle.checkEpoch + 1,
                  definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
                  kind: 'build.plan',
                  actionSkill: planSkills.actionSkill,
                  augmentationSkills: planSkills.augmentationSkills,
                  skillComposition: planSkills.skillComposition,
                  compositionDigest: current.composition.compositionDigest,
                  projectConfigDigest,
                  projectSnapshotDigest: current.projectSnapshotDigest,
                  workspaceRepositoryId,
                  repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
                  strategyId: strategy.strategyId,
                  bindingId: binding.bindingId,
                  executionMode: strategy.executionMode,
                  tddMode: strategy.tddMode,
                  planId: plan.planId,
                  planRevision: plan.revision,
                  stableInput: {
                    strategyDigest: strategy.semanticDigest,
                    bindingStateDigest: binding.stateDigest,
                    planDigest: plan.digest,
                    invalidationDigest: invalidation.digest,
                    verifyRepairDigest: protocol.verifyRepair?.digest ?? null,
                  },
                });
                const observation = {
                  kind: 'build-check-rejected',
                  evidence: checkEvidence,
                  invalidation,
                  work: planWork,
                } as const;
                const assertCurrentCheck = async (latest: RunState) => {
                  const currentSnapshot = await this.ctx.runStore.loadProjectSnapshot(runId);
                  await this.assertBuildWorkspaceCheckpointCurrent(
                    latest,
                    lifecycle,
                    currentSnapshot,
                    protocol.workspaceCheckpoint!,
                  );
                  await this.assertVerifyRepairRetentionCurrent(latest, repairRetention);
                };
                if (checkExecution?.status === 'submitted') {
                  if (checkCandidate?.kind !== 'candidate')
                    throw new Error('Build Check submission has no acceptance candidate');
                  const validationInput = {
                    checkEvidence,
                    invalidation,
                    repairRetention,
                    planDigest: plan.digest,
                    projectSnapshotDigest: current.projectSnapshotDigest,
                  };
                  const acceptance = await this.buildOutcomeAcceptance.accept({
                    runId,
                    candidate: checkCandidate,
                    validatorId: lifecycle.currentWork.validatorProfile.id,
                    validationBase: current,
                    validationInput,
                    reobserveValidationInput: async () => {
                      await assertCurrentCheck(current);
                      return validationInput;
                    },
                    transition: observation,
                    assertTransitionFeasible: (state) =>
                      this.coordinator.assertChangeObservationFeasible(state, observation),
                  });
                  if (acceptance.kind === 'processing-error') {
                    return {
                      value: await this.coordinator.status(runId),
                      diagnostics: [
                        {
                          level: 'warning',
                          code: 'change.build-check-outcome-processing-error',
                          message: acceptance.diagnostic,
                        },
                      ],
                    };
                  }
                } else {
                  this.coordinator.assertChangeObservationFeasible(current, observation);
                }
                for (const skill of [planSkills.actionSkill, ...planSkills.augmentationSkills]) {
                  await this.coordinator.bindSkill(runId, skill);
                }
                await this.ctx.workExecutionAuthority.recordCurrentSkillCorrection(
                  runId,
                  'repair-work',
                  'build-check:' + checkEvidence.evidenceId,
                );
                const revised = await this.coordinator.acceptChangeObservation(runId, observation, {
                  reobserve: assertCurrentCheck,
                });
                await this.ctx.workExecutionAuthority.recordWorkCreated(runId, planWork);
                return { ...revised, value: await this.coordinator.status(runId) };
              }
              const checkObservation = {
                kind: 'build-check-accepted',
                evidence: checkEvidence,
              } as const;
              if (checkExecution?.status === 'submitted') {
                if (checkCandidate?.kind !== 'candidate') {
                  throw new Error('Build Check submission has no acceptance candidate');
                }
                const acceptance = await this.buildOutcomeAcceptance.accept({
                  runId,
                  candidate: checkCandidate,
                  validatorId: lifecycle.currentWork.validatorProfile.id,
                  validationBase: current,
                  validationInput: {
                    checkEvidence,
                    repairRetention,
                    planDigest: plan.digest,
                    projectSnapshotDigest: current.projectSnapshotDigest,
                  },
                  reobserveValidationInput: async () => {
                    const refreshedProjectSnapshot =
                      await this.ctx.runStore.loadProjectSnapshot(runId);
                    await this.assertBuildWorkspaceCheckpointCurrent(
                      current,
                      lifecycle,
                      refreshedProjectSnapshot,
                      protocol.workspaceCheckpoint!,
                    );
                    return {
                      checkEvidence,
                      repairRetention: await this.observeVerifyRepairRetention(current),
                      planDigest: plan.digest,
                      projectSnapshotDigest: refreshedProjectSnapshot.digest,
                    };
                  },
                  transition: checkObservation,
                  assertTransitionFeasible: (state) =>
                    this.coordinator.assertChangeObservationFeasible(state, checkObservation),
                });
                if (acceptance.kind === 'processing-error') {
                  return {
                    value: await this.coordinator.status(runId),
                    diagnostics: [
                      {
                        level: 'warning',
                        code: 'change.build-check-outcome-processing-error',
                        message: acceptance.diagnostic,
                      },
                    ],
                  };
                }
              } else {
                this.coordinator.assertChangeObservationFeasible(current, checkObservation);
              }
              await this.coordinator.acceptChangeObservation(runId, checkObservation, {
                reobserve: async (latest) => {
                  await this.assertBuildWorkspaceCheckpointCurrent(
                    latest,
                    lifecycle,
                    projectSnapshot,
                    protocol.workspaceCheckpoint!,
                  );
                  await this.assertVerifyRepairRetentionCurrent(latest, repairRetention);
                },
              });
              return this.prepareChangeVerification(
                await this.ctx.runStore.loadRun(runId),
                workspaceRepositoryId,
                signal,
              );
            }
            if (lifecycle.phase === 'verify' || lifecycle.currentWork) {
              return {
                value: await this.coordinator.status(runId),
                diagnostics: [
                  ...diagnostics,
                  {
                    level: 'info',
                    code: 'change.work-current',
                    message: 'Current lifecycle Work remains valid',
                  },
                ],
              };
            }
          }
          if (assessment.status === 'approved' && assessment.validation) {
            try {
              const approvalHash = assessment.approval?.decision?.approvalHash;
              if (!approvalHash) throw new Error('Approved Design has no approval hash');
              const taskSet = await this.ctx.specification.tasks(
                lifecycle.identity.changeId,
                signal,
              );
              if (!lifecycle.workspaceIntent) {
                throw new Error('Approved Open has no Execution Workspace intent');
              }
              const planningDigest =
                assessment.snapshot?.planningManifestDigest ??
                assessment.validation.validationDigest;
              const suspended = lifecycle.buildProtocol;
              const strategy = this.buildStrategy(current, lifecycle);
              const canRetainBinding = canRetainSuspendedExecutionBinding(suspended, {
                strategy,
                repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
              });
              const workKind = canRetainBinding ? 'build.plan' : 'build.configure';
              const skills = await this.resolveLifecycleWorkSkills(workKind, signal, [], runId);
              if (canRetainBinding) {
                if (!suspended?.binding) {
                  throw new Error('Compatible suspended Execution Binding is missing');
                }
                const binding = suspended.binding;
                const protocol = revalidateSuspendedBuildProtocol(suspended, {
                  planningDigest,
                  strategy,
                  bindingCompatible: true,
                  planCompatible:
                    suspended.plan?.planningDigest === planningDigest &&
                    suspended.plan.taskSetDigest === taskSet.digest,
                  retainedPackageIds: suspended.packageCompletions.map(
                    (completion) => completion.packageId,
                  ),
                });
                build = {
                  tasks: structuredClone(taskSet.tasks),
                  protocol,
                  work: createBuildActionWork({
                    runId,
                    checkEpoch: lifecycle.checkEpoch + 1,
                    definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
                    kind: 'build.plan',
                    actionSkill: skills.actionSkill,
                    augmentationSkills: skills.augmentationSkills,
                    skillComposition: skills.skillComposition,
                    compositionDigest: current.composition.compositionDigest,
                    projectConfigDigest,
                    projectSnapshotDigest: current.projectSnapshotDigest,
                    workspaceRepositoryId,
                    repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
                    stableInput: {
                      planningDigest,
                      taskSetDigest: taskSet.digest,
                      strategyDigest: strategy.semanticDigest,
                      bindingStateDigest: binding.stateDigest,
                      candidatePlanDigest: suspended.plan?.digest ?? null,
                    },
                    strategyId: strategy.strategyId,
                    bindingId: binding.bindingId,
                    executionMode: strategy.executionMode,
                    tddMode: strategy.tddMode,
                  }),
                };
              } else {
                const initial = createInitialBuildWork({
                  runId,
                  checkEpoch: lifecycle.checkEpoch + 1,
                  definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
                  actionSkill: skills.actionSkill,
                  augmentationSkills: skills.augmentationSkills,
                  skillComposition: skills.skillComposition,
                  taskSet,
                  approvalHash,
                  compositionDigest: current.composition.compositionDigest,
                  projectConfigDigest,
                  projectSnapshotDigest: current.projectSnapshotDigest,
                  workspaceRepositoryId,
                  repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
                  strategyId: strategy.strategyId,
                  executionMode: strategy.executionMode,
                  tddMode: strategy.tddMode,
                });
                build = {
                  ...initial,
                  protocol: createBuildProtocolState({
                    runId,
                    planningDigest,
                    strategy: this.buildStrategy(current, lifecycle),
                  }),
                };
              }
              for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
                await this.coordinator.bindSkill(runId, skill);
              }
            } catch (error) {
              assessment = {
                status: 'blocked',
                reason: error instanceof Error ? error.message : 'Build Task planning failed',
                evidenceDigests: assessment.evidenceDigests,
                validation: assessment.validation,
                ...(assessment.snapshot ? { snapshot: assessment.snapshot } : {}),
                ...(assessment.approval ? { approval: assessment.approval } : {}),
              };
            }
          }
          const inputDigest =
            assessment.snapshot?.planningManifestDigest ??
            assessment.validation?.validationDigest ??
            (`sha256:${createHash('sha256')
              .update(canonicalJson({ reason: assessment.reason }))
              .digest('hex')}` as const);
          if (
            lifecycle.phase === 'design' &&
            lifecycle.currentWork?.kind === 'specification.plan' &&
            assessment.status !== 'blocked'
          ) {
            const execution = current.workExecution;
            if (
              (execution?.status !== 'outcome' && execution?.status !== 'validated') ||
              execution.actionOutcome?.status !== 'succeeded'
            ) {
              throw new Error('Design Provider validation requires a succeeded Host Outcome');
            }
            const validator = this.ctx.lifecycleValidators.resolve(
              lifecycle.currentWork.validatorProfile.id,
            );
            const validation = await validator.validate({
              profileId: lifecycle.currentWork.validatorProfile.id,
              work: lifecycle.currentWork,
              fact: {
                validationDigest: assessment.validation?.validationDigest,
                result: assessment.status,
              },
            });
            if (!validation.accepted) {
              throw new Error(`Design Validator rejected: ${validation.diagnostic}`);
            }
            if (execution.status === 'outcome') {
              await this.ctx.workExecutionAuthority.markValidated({
                intent: await this.ctx.workExecutionAuthority.loadIntent(runId),
                validatorId: lifecycle.currentWork.validatorProfile.id,
                continuation: assessment.status === 'waiting' ? 'ask' : 'execute',
              });
            }
          }
          const advanced = await this.coordinator.acceptChangeObservation(
            runId,
            {
              kind: 'design-gate',
              ...(codeArtsPlanningHost(current.workExecution)
                ? { presentationHost: 'codearts' as const }
                : {}),
              ...(assessment.status !== 'blocked'
                ? { strategyProposal: this.strategyProposal(current, lifecycle) }
                : {}),
              result: assessment.status,
              reason: assessment.reason,
              evidenceIds: assessment.evidenceDigests,
              inputDigest,
              ...((assessment.status === 'waiting' || assessment.status === 'approved') &&
              assessment.approval
                ? {
                    requestId: assessment.approval.decisionRequest.requestId,
                    proposalDigest: assessment.approval.decisionRequest.proposalHash,
                  }
                : {}),
              ...(assessment.status === 'approved' && build
                ? { tasks: build.tasks, work: build.work, buildProtocol: build.protocol }
                : {}),
            },
            assessment.status === 'approved'
              ? this.specificationGateAcceptance(
                  lifecycle,
                  'design',
                  assessment,
                  signal,
                  build?.tasks,
                )
              : undefined,
          );
          if (advanced.value.state.changeLifecycle?.currentWork) {
            await this.ctx.workExecutionAuthority.recordWorkCreated(
              runId,
              advanced.value.state.changeLifecycle.currentWork,
            );
          }
          return {
            ...advanced,
            diagnostics: [...diagnostics, ...advanced.diagnostics],
          };
        }
        const skillCompatibility = await this.assertSkillCompatibility(runId, signal);
        const specificationCompatibility = await this.assertSpecificationCompatibility(runId);
        const result = await this.coordinator.next(runId, confirmations);
        const action = result.value.nextAction;
        if (action && result.value.state.pendingActionId === action.id) {
          await this.ctx.actionDispatcher.propose(runId, action, result.value.state.composition);
        }
        return {
          ...result,
          value: { ...result.value, skillCompatibility, specificationCompatibility },
        };
      },
    );
    const result = await operation.catch((error: unknown) => {
      if (planningObservationUnavailableError(error))
        return this.planningObservationUnavailable(runId);
      throw error;
    });
    if (
      result.value.continuation?.workspaceCorrection ||
      result.diagnostics.some(
        (diagnostic) => diagnostic.code === 'runtime.planning-observation-unavailable',
      )
    )
      return result;
    const afterNext = await this.ctx.runStore.loadRun(runId);
    const beforeWait = beforeNext.changeLifecycle?.waitCondition;
    const afterWait = afterNext.changeLifecycle?.waitCondition;
    if (!beforeWait && afterWait) {
      await this.ctx.workExecutionAuthority.recordWaitBoundary({
        runId,
        waitId: afterWait.waitId,
        stage: 'started',
        kind: afterWait.kind,
        reason: afterWait.reason,
      });
    } else if (beforeWait && !afterWait) {
      await this.ctx.workExecutionAuthority.recordWaitBoundary({
        runId,
        waitId: beforeWait.waitId,
        stage: 'ended',
        kind: beforeWait.kind,
        reason: beforeWait.reason,
      });
    }
    const recoveredContinuation = await this.ctx.workExecutionAuthority.recovery(runId);
    const continuation =
      result.value.continuation?.reason === 'open-observation-unavailable'
        ? result.value.continuation
        : afterWait?.kind === 'human-decision'
          ? await this.humanDecisions.preparePlanningAsk(runId, afterWait, recoveredContinuation)
          : recoveredContinuation;
    await this.ctx.workExecutionAuthority.recordContinuation(runId, continuation);
    const refreshed = await this.coordinator.status(runId);
    return {
      ...result,
      value: {
        ...refreshed,
        ...(continuation.planningPresentation &&
        refreshed.state.changeLifecycle?.waitCondition?.waitId === afterWait?.waitId
          ? { continuation }
          : {}),
        ...(result.value.skillCompatibility
          ? { skillCompatibility: result.value.skillCompatibility }
          : {}),
        ...(result.value.specificationCompatibility
          ? { specificationCompatibility: result.value.specificationCompatibility }
          : {}),
      },
    };
  }

  async record(
    options: {
      runId: string;
      actionId: string;
      status: ActionOutcome['status'];
      summary: string;
      eventId?: string;
      evidenceAttemptId?: string;
      correlationReceiptId?: `sha256:${string}`;
    },
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    return this.operations.run({ cancellable: false, signal }, async () => {
      const state = await this.ctx.runStore.loadRun(options.runId);
      if (state.changeLifecycle) {
        throw new Error('Generic Action outcomes cannot advance a Change Run lifecycle');
      }
      const skillCompatibility = await this.assertSkillCompatibility(options.runId, signal);
      const specificationCompatibility = await this.assertSpecificationCompatibility(options.runId);
      const eventId = options.eventId ?? randomUUID();
      const receipt = await this.ctx.actionDispatcher.completeManual({
        runId: options.runId,
        actionId: options.actionId,
        status: options.status,
        summary: options.summary,
        eventId,
      });
      const result = await this.coordinator.record({
        ...options,
        eventId,
        actionReceiptId: receipt.receiptId,
      });
      return {
        ...result,
        value: { ...result.value, skillCompatibility, specificationCompatibility },
      };
    });
  }

  private async assertVerifyRepairRetentionCurrent(
    state: RunState,
    expected: Awaited<ReturnType<WorkflowRuns['observeVerifyRepairRetention']>>,
  ) {
    if (canonicalJson(await this.observeVerifyRepairRetention(state)) !== canonicalJson(expected))
      throw new Error('Retained machine evidence changed before the protected lifecycle commit');
  }

  private async observeVerifyRepairRetention(state: RunState) {
    const protocol = state.changeLifecycle?.buildProtocol;
    if (protocol) assertBuildProtocolState(protocol);
    const repair = protocol?.verifyRepair;
    if (!repair || !protocol.plan) return null;
    const retained = repair.retained.filter((r) =>
      protocol.packageCompletions.some(
        (c) => c.completionId === r.completionId && c.packageDigest === r.packageDigest,
      ),
    );
    const assessments = await this.ctx.evidenceCoordinator.assessSelectedReceiptInputs(
      repair.source.attemptId,
      state.runId,
      retained.flatMap((r) => r.receiptIds),
    );
    const drifted = retained.filter((r) => r.receiptIds.some((id) => assessments[id] !== 'same'));
    return {
      repairDigest: repair.digest,
      retainedCompletionIds: retained.map((r) => r.completionId).sort(),
      invalidation: drifted.length
        ? createBuildInvalidation({
            source: 'verify',
            plan: protocol.plan,
            classification: 'implementation',
            affectedPackageIds: drifted.map((r) => r.packageId),
            packageCompletions: protocol.packageCompletions,
            reason:
              'Previously retained machine evidence inputs changed during implementation repair',
          })
        : null,
    };
  }

  private async createVerifyFailureContinuation(
    state: RunState,
    result: 'implementation-failure' | 'evidence-drift' | 'evidence-unavailable',
    signal?: AbortSignal,
    attemptId?: string,
    observed?: Awaited<ReturnType<EvidenceCoordinator['verifyRepairFacts']>>,
  ): Promise<{
    tasks?: SpecificationTask[];
    work: WorkDescriptor;
    invalidation?: ReturnType<typeof createBuildInvalidation>;
    verificationInput?: ReturnType<typeof rebaseVerificationInput>;
    verifyRepair?: VerifyRepair;
  }> {
    const lifecycle = state.changeLifecycle;
    if (
      !lifecycle?.verificationInput ||
      lifecycle.verificationInput.schemaVersion !== 4 ||
      lifecycle.phase !== 'verify'
    ) {
      throw new Error('Verify failure continuation requires an active verification input');
    }
    const projectSnapshot = await this.ctx.runStore.loadProjectSnapshot(state.runId);
    const projectConfigDigest = state.trigger?.facts.projectConfigDigest;
    const specificationRoot = state.trigger?.facts.specificationRoot as
      | { repositoryId?: unknown }
      | undefined;
    if (
      typeof projectConfigDigest !== 'string' ||
      !/^sha256:[a-f0-9]{64}$/u.test(projectConfigDigest) ||
      typeof specificationRoot?.repositoryId !== 'string'
    ) {
      throw new Error('Verify failure continuation trigger identities are missing');
    }
    if (result !== 'implementation-failure') {
      const skills = await this.resolveLifecycleWorkSkills(
        'evidence.verify',
        signal,
        [],
        state.runId,
      );
      const refreshed =
        result === 'evidence-drift'
          ? await this.ctx.evidenceCoordinator.plan(
              lifecycle.verificationInput.evidenceProfile.id,
              state.runId,
            )
          : null;
      const verificationInput = refreshed
        ? createVerificationInput({
            runId: state.runId,
            checkEpoch: lifecycle.checkEpoch + 1,
            tasks: lifecycle.tasks ?? [],
            fingerprint: refreshed.fingerprint,
            plan: refreshed.plan,
            projectConfigDigest: `sha256:${refreshed.plan.configDigest}`,
            compositionDigest: state.composition.compositionDigest,
            skills: lifecycle.verificationInput.skills,
          })
        : rebaseVerificationInput(lifecycle.verificationInput, lifecycle.checkEpoch + 1);
      const work = createVerifyWork({
        definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
        checkEpoch: lifecycle.checkEpoch + 1,
        verification: verificationInput,
        actionSkill: skills.actionSkill,
        augmentationSkills: skills.augmentationSkills,
        skillComposition: skills.skillComposition,
        workspaceRepositoryId: specificationRoot.repositoryId,
        repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
      });
      for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
        await this.coordinator.bindSkill(state.runId, skill);
      }
      return { work, verificationInput };
    }
    if (
      !lifecycle.planningDigest ||
      !lifecycle.buildProtocol?.plan ||
      !lifecycle.buildProtocol.binding
    ) {
      throw new Error('Build Plan revision requires an approved Design digest');
    }
    const protocol = lifecycle.buildProtocol;
    const plan = protocol.plan!;
    const strategy = protocol.strategy;
    const binding = protocol.binding!;
    if (!attemptId) throw new Error('Verify repair requires the failed machine Attempt');
    const facts =
      observed ?? (await this.ctx.evidenceCoordinator.verifyRepairFacts(state, attemptId));
    const invalidation = this.verifyRepairInvalidation(protocol, facts.affectedPackageIds);
    const verifyRepair = createVerifyRepair({
      source: {
        attemptId: facts.attemptId,
        bundleId: facts.bundleId,
        verificationInputDigest: lifecycle.verificationInput.digest,
        checkEpoch: lifecycle.checkEpoch,
        planDigest: plan.digest,
      },
      scope: {
        failedNodeIds: facts.failedNodeIds,
        failedAcceptanceIds: facts.failedAcceptanceIds,
        affectedPackageIds: invalidation.affectedPackageIds,
        invalidationDigest: invalidation.digest,
      },
      retained: facts.retained.filter(
        (r) => !invalidation.affectedPackageIds.includes(r.packageId),
      ),
    });
    const skills = await this.resolveLifecycleWorkSkills('build.plan', signal, [], state.runId);
    const work = createBuildActionWork({
      runId: state.runId,
      checkEpoch: lifecycle.checkEpoch + 1,
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      kind: 'build.plan',
      actionSkill: skills.actionSkill,
      augmentationSkills: skills.augmentationSkills,
      skillComposition: skills.skillComposition,
      compositionDigest: state.composition.compositionDigest,
      projectConfigDigest: projectConfigDigest as `sha256:${string}`,
      projectSnapshotDigest: state.projectSnapshotDigest,
      workspaceRepositoryId: specificationRoot.repositoryId,
      repositoryIds: projectSnapshot.repositories.map((repository) => repository.id),
      strategyId: strategy.strategyId,
      bindingId: binding.bindingId,
      executionMode: strategy.executionMode,
      tddMode: strategy.tddMode,
      planId: plan.planId,
      planRevision: plan.revision,
      stableInput: {
        planningDigest: lifecycle.planningDigest,
        taskRevisions: (lifecycle.tasks ?? []).map(({ taskId, taskRevision }) => ({
          taskId,
          taskRevision,
        })),
        reason: 'verify-implementation-revision',
        invalidationDigest: invalidation.digest,
        verifyRepairDigest: verifyRepair.digest,
      },
    });
    for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
      await this.coordinator.bindSkill(state.runId, skill);
    }
    return {
      tasks: Array.from(lifecycle.tasks ?? [], (task) => structuredClone(task)),
      work,
      invalidation,
      verifyRepair,
    };
  }

  private async applyVerifyRecovery(
    state: RunState,
    lifecycle: ChangeLifecycleState,
    result: 'implementation-failure' | 'evidence-drift' | 'evidence-unavailable',
    attemptId: string,
    bundleId: string | null,
    reason: string,
    continuation: Awaited<ReturnType<WorkflowRuns['createVerifyFailureContinuation']>> &
      Pick<LifecycleRecoveryMaterialization, 'observedVerifyGate'>,
    signal?: AbortSignal,
    approval?: LifecycleRecoveryMaterialization['verifyRepairApproval'],
  ): Promise<RuntimeResult<RunStatusView>> {
    const evidenceIds = [attemptId, ...(bundleId ? [bundleId] : [])];
    if (result === 'implementation-failure') {
      if (!continuation.invalidation || !continuation.verifyRepair) {
        throw new Error('Verify implementation failure requires a Plan invalidation');
      }
      return this.classifyAndApplyRecovery({
        state,
        lifecycle,
        observationId: this.recoveryObservationId('verify-plan', {
          attemptId,
          bundleId,
          invalidationDigest: continuation.invalidation.digest,
        }),
        layers: {
          work: {
            status: 'implementation-failed',
            reasonCode: 'implementation-failed',
            changedIdentities: ['package-completion'],
          },
        },
        materialization: {
          work: continuation.work,
          invalidation: continuation.invalidation,
          verifyRepair: continuation.verifyRepair,
          ...(continuation.observedVerifyGate
            ? { observedVerifyGate: continuation.observedVerifyGate }
            : {}),
          evidenceIds,
          ...(approval ? { verifyRepairApproval: approval } : {}),
        },
        reobserve: async (latest) => {
          if (approval) {
            const wait = lifecycle.waitCondition;
            if (wait?.kind !== 'human-decision' || !wait.verifyRepair)
              throw new Error('Verify repair approval requires a paused Verify');
            await this.assertVerifyRepairDecisionCurrent(latest, state, wait.verifyRepair, signal);
          } else {
            await this.assertEvidenceWorkspaceAuthorityCurrent(latest, signal);
          }
          const facts = await this.ctx.evidenceCoordinator.verifyRepairFacts(latest, attemptId);
          const latestProtocol = latest.changeLifecycle!.buildProtocol!;
          const invalidation = this.verifyRepairInvalidation(
            latestProtocol,
            facts.affectedPackageIds,
          );
          if (
            facts.attemptId !== attemptId ||
            facts.bundleId !== bundleId ||
            canonicalJson(facts.failedNodeIds) !==
              canonicalJson(continuation.verifyRepair!.scope.failedNodeIds) ||
            canonicalJson(facts.failedAcceptanceIds) !==
              canonicalJson(continuation.verifyRepair!.scope.failedAcceptanceIds) ||
            invalidation.digest !== continuation.invalidation!.digest ||
            canonicalJson(
              facts.retained.filter((r) => !invalidation.affectedPackageIds.includes(r.packageId)),
            ) !== canonicalJson(continuation.verifyRepair!.retained)
          )
            throw new VerifyRepairUnavailableError(
              'inputs changed before the protected acceptance commit',
            );
        },
      });
    }
    if (!continuation.verificationInput) {
      throw new Error('Verify infrastructure retry requires a rebased verification input');
    }
    return this.classifyAndApplyRecovery({
      state,
      lifecycle,
      observationId: this.recoveryObservationId('verify-infrastructure', {
        attemptId,
        bundleId,
        verificationInputDigest: continuation.verificationInput.digest,
      }),
      layers: {
        evidence: {
          status: result === 'evidence-drift' ? 'drift' : 'unavailable',
          reasonCode:
            result === 'evidence-drift'
              ? 'declared-input-changed'
              : 'evidence-provider-unavailable',
          changedIdentities: result === 'evidence-drift' ? ['evidence-dependency'] : [],
        },
      },
      materialization: {
        work: continuation.work,
        verificationInput: continuation.verificationInput,
        ...(continuation.observedVerifyGate
          ? { observedVerifyGate: continuation.observedVerifyGate }
          : {}),
        evidenceIds,
      },
      reobserve: async (latest) => {
        await this.assertEvidenceWorkspaceAuthorityCurrent(latest, signal);
        if (result !== 'evidence-drift') return;
        const profile = continuation.verificationInput!.evidenceProfile;
        const current = await this.ctx.evidenceCoordinator.plan(profile.id, state.runId);
        if (current.fingerprint.digest !== profile.fingerprintDigest)
          throw new Error('The refreshed Verify input changed before acceptance');
        const wait = lifecycle.waitCondition;
        if (
          wait?.kind === 'human-decision' &&
          wait.verifyRepair &&
          !(await this.pausedVerifyInputsChanged(latest, wait.verifyRepair))
        )
          throw new Error('The paused Verify input observation changed before acceptance');
      },
    });
  }

  private verifyRepairInvalidation(
    protocol: NonNullable<ChangeLifecycleState['buildProtocol']>,
    affectedPackageIds: readonly string[],
  ) {
    return createBuildInvalidation({
      source: 'verify',
      plan: protocol.plan!,
      classification: 'implementation',
      affectedPackageIds,
      packageCompletions: protocol.packageCompletions,
      reason: 'Required machine evidence rejected the implementation',
    });
  }

  private async pausedVerifyInputsChanged(
    state: RunState,
    failure: NonNullable<HumanDecisionWaitCondition['verifyRepair']>,
  ): Promise<boolean> {
    if (
      (await this.ctx.evidenceCoordinator.assessInputs(failure.attemptId, state.runId)) === 'drift'
    )
      return true;
    const facts = await this.ctx.evidenceCoordinator.verifyRepairFacts(state, failure.attemptId);
    const invalidation = this.verifyRepairInvalidation(
      state.changeLifecycle!.buildProtocol!,
      facts.affectedPackageIds,
    );
    return (
      canonicalJson(invalidation.affectedPackageIds) !== canonicalJson(failure.affectedPackageIds)
    );
  }

  private async assertVerifyRepairDecisionCurrent(
    latest: RunState,
    expected: RunState,
    failure: NonNullable<HumanDecisionWaitCondition['verifyRepair']>,
    signal?: AbortSignal,
  ): Promise<void> {
    const lifecycle = latest.changeLifecycle;
    const prior = expected.changeLifecycle;
    if (
      lifecycle?.phase !== 'verify' ||
      !prior?.currentWork ||
      latest.status !== expected.status ||
      lifecycle.revision !== prior.revision ||
      lifecycle.checkEpoch !== prior.checkEpoch ||
      lifecycle.currentWork?.workId !== prior.currentWork.workId ||
      lifecycle.waitCondition?.waitId !== prior.waitCondition?.waitId ||
      latest.workExecution?.status !== 'validated' ||
      latest.workExecution.workId !== lifecycle.currentWork.workId ||
      latest.workExecution.checkEpoch !== lifecycle.checkEpoch ||
      latest.workExecution.receiptId !== expected.workExecution?.receiptId
    )
      throw new Error('Verify failure belongs to a stale checkpoint');
    await this.assertEvidenceWorkspaceAuthorityCurrent(latest, signal);
    if (await this.pausedVerifyInputsChanged(latest, failure))
      throw new Error('Verify failed inputs changed before the protected decision');
    const facts = await this.ctx.evidenceCoordinator.verifyRepairFacts(latest, failure.attemptId);
    const current = await this.verifyRepairDecisionBasis(
      latest,
      failure.attemptId,
      failure.bundleId,
      facts,
    );
    if (
      current?.failureSignature !== failure.failureSignature ||
      current.reasonCode !== failure.reasonCode ||
      canonicalJson(current.affectedPackageIds) !== canonicalJson(failure.affectedPackageIds) ||
      canonicalJson(facts.failedNodeIds) !== canonicalJson(failure.failedNodeIds) ||
      canonicalJson(facts.failedAcceptanceIds) !== canonicalJson(failure.failedAcceptanceIds)
    )
      throw new Error('Verify failure scope changed before the protected decision');
  }

  private async verifyRepairDecisionBasis(
    state: RunState,
    attemptId: string,
    bundleId: string,
    facts: Awaited<ReturnType<EvidenceCoordinator['verifyRepairFacts']>>,
  ): Promise<Pick<
    NonNullable<HumanDecisionWaitCondition['verifyRepair']>,
    'failureSignature' | 'reasonCode' | 'affectedPackageIds'
  > | null> {
    const protocol = state.changeLifecycle!.buildProtocol!;
    const invalidation = this.verifyRepairInvalidation(protocol, facts.affectedPackageIds);
    const repeated = protocol.verifyRepair
      ? await this.ctx.evidenceCoordinator.verifyRepairStagnation(state, attemptId, bundleId)
      : null;
    if (repeated)
      return { failureSignature: repeated, affectedPackageIds: invalidation.affectedPackageIds };
    if (
      protocol.packageCompletions.length < 2 ||
      !protocol.packageCompletions.every(({ packageId }) =>
        invalidation.affectedPackageIds.includes(packageId),
      )
    )
      return null;
    return {
      failureSignature: `sha256:${createHash('sha256')
        .update(canonicalJson({ attemptId, bundleId, invalidation: invalidation.digest }))
        .digest('hex')}`,
      reasonCode: 'all-completions-affected',
      affectedPackageIds: invalidation.affectedPackageIds,
    };
  }

  private async pauseVerifyRepair(
    state: RunState,
    attemptId: string,
    bundleId: string,
    reason: string,
    facts: Awaited<ReturnType<EvidenceCoordinator['verifyRepairFacts']>>,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView> | null> {
    const lifecycle = state.changeLifecycle!;
    if (!lifecycle.buildProtocol?.plan) return null;
    if (
      !lifecycle.buildProtocol.verifyRepair &&
      lifecycle.buildProtocol.packageCompletions.length < 2
    )
      return null;
    const basis = await this.verifyRepairDecisionBasis(state, attemptId, bundleId, facts);
    if (!basis) return null;
    const work = lifecycle.currentWork!;
    const verifyRepair = {
      attemptId,
      bundleId,
      ...basis,
      failedNodeIds: facts.failedNodeIds,
      failedAcceptanceIds: facts.failedAcceptanceIds,
    };
    const proposalDigest = `sha256:${createHash('sha256')
      .update(
        canonicalJson({
          runId: state.runId,
          workId: work.workId,
          checkEpoch: lifecycle.checkEpoch,
          verifyRepair,
        }),
      )
      .digest('hex')}` as const;
    const requestId = `human-decision:${proposalDigest.slice(7)}`;
    return this.coordinator.acceptChangeObservation(
      state.runId,
      {
        kind: 'verify-repair-decision-required',
        expectedRevision: lifecycle.revision,
        checkEpoch: lifecycle.checkEpoch,
        workId: work.workId,
        wait: {
          schemaVersion: 1,
          kind: 'human-decision',
          waitId: `verify-repair:${requestId}`,
          requestId,
          proposalDigest,
          inputDigest: work.inputDigest,
          verifyRepair,
          reason:
            basis.reasonCode === 'all-completions-affected'
              ? `Verify would invalidate every completed package. Review the failed checks and correct any Verify configuration first, or approve one Build repair. ${reason}`
              : `Verify repeated the same failure with unchanged inputs. Approve one repair to continue. ${reason}`,
        },
      },
      {
        reobserve: (latest) =>
          this.assertVerifyRepairDecisionCurrent(latest, state, verifyRepair, signal),
      },
    );
  }

  verifyChange(
    input: VerifyChangeRunInput,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<VerifyChangeRunResult>> {
    return this.settleVerify(input, signal);
  }

  // next already observed these checkouts. Reuse only this pull's observation,
  // never a previous process's view, and re-observe after a concurrent transition.
  private settleVerify(
    input: VerifyChangeRunInput,
    signal?: AbortSignal,
    preflight?: { stateVersion: number; observed: RuntimeResult<ResumeView> | null },
    recovery?: { receiptId: string; revision: number },
  ): Promise<RuntimeResult<VerifyChangeRunResult>> {
    return this.operations.run({ cancellable: false, signal }, async () => {
      const observed =
        preflight &&
        preflight.observed?.value.state.stateVersion === preflight.stateVersion &&
        (await this.ctx.runStore.loadRun(input.runId)).stateVersion === preflight.stateVersion
          ? preflight.observed
          : await this.recoverEvidenceWorkspace(input.runId, signal);
      if (
        observed &&
        (observed.value.state.reconciliationRequired ||
          observed.value.continuation?.continuation === 'reobserve' ||
          observed.value.changeLifecycle?.phase !== 'verify' ||
          observed.diagnostics.some((entry) => entry.code === 'change.evidence-inputs-refreshed'))
      ) {
        return {
          value: {
            attemptId: input.attemptId ?? '',
            bundleId: null,
            gate: 'blocked' as const,
            run: observed.value,
          },
          diagnostics: observed.diagnostics,
        };
      }
      const state = await this.ctx.runStore.loadRun(input.runId);
      const lifecycle = state.changeLifecycle;
      if (!lifecycle) throw new Error(`Run is not a Change Run: ${input.runId}`);
      if (
        recovery &&
        (recovery.revision !== lifecycle.revision ||
          recovery.receiptId !== state.workExecution?.receiptId)
      )
        throw new Error('Stale recovery review');
      const wait = lifecycle.waitCondition;
      if (state.status === 'waiting' && wait?.kind === 'human-decision' && wait.verifyRepair) {
        return {
          value: {
            attemptId: wait.verifyRepair.attemptId,
            bundleId: wait.verifyRepair.bundleId,
            gate: 'blocked',
            run: observed?.value ?? (await this.coordinator.status(input.runId)),
          },
          diagnostics: observed?.diagnostics ?? [],
        };
      }
      const current = { ...structuredClone(lifecycle), status: state.status };
      if (
        current.phase !== 'verify' ||
        current.status !== 'running' ||
        current.currentWork?.kind !== 'evidence.verify' ||
        !current.verificationInput
      ) {
        throw new Error(`Change Run has no active Verify Work: ${input.runId}`);
      }
      const execution = state.workExecution;
      if (
        current.candidate &&
        execution?.workId === current.currentWork.workId &&
        execution.checkEpoch === current.checkEpoch &&
        execution.inputDigest === current.verificationInput.digest &&
        (execution.status === 'outcome' || execution.status === 'validated') &&
        execution.receiptId &&
        execution.actionOutcome?.status === 'failed' &&
        execution.hostOutcome?.status === 'failed'
      ) {
        const findings = execution.hostOutcome.findings ?? [];
        if (
          findings.some((f) => f.kind === 'external_result_unknown') ||
          (await this.ctx.evidenceCoordinator.hasUnsettledWorkAttempt(
            input.runId,
            current.currentWork.workId,
          ))
        )
          return this.preserveUnsettledVerify(
            state,
            input.attemptId ?? '',
            null,
            'Resolve unknown Verify effects before rework',
          );
        const affected = findings.flatMap((f) => f.taskIds ?? []);
        const known = new Set(current.tasks?.map((t) => t.taskId));
        const updated = await this.coordinator.acceptChangeObservation(input.runId, {
          kind: 'tasks-rework',
          expectedRevision: current.revision,
          reason: execution.hostOutcome.summary,
          affectedTaskIds:
            findings.length &&
            findings.every((f) => f.taskIds?.length) &&
            affected.every((id) => known.has(id))
              ? affected
              : [...known],
        });
        return {
          value: { attemptId: '', bundleId: null, gate: 'blocked', run: updated.value },
          diagnostics: updated.diagnostics,
        };
      }
      const reviewOutcomeIsReusable =
        execution?.workId === current.currentWork.workId &&
        (execution.status === 'outcome' ||
          (execution.status === 'validated' &&
            execution.validatorId === current.currentWork.validatorProfile.id)) &&
        execution.actionOutcome?.status === 'succeeded' &&
        Boolean(execution.receiptId);
      if (!reviewOutcomeIsReusable || !execution?.receiptId) {
        throw new Error('Verify Evidence requires a succeeded managed Host review Outcome');
      }
      if (current.candidate) {
        assertTaskReviewer(
          !!current.scope?.requireIndependentReview,
          current.candidate,
          execution.hostInvocation?.executor?.runnerId ?? execution.hostInvocation?.host.id,
        );
      }
      if (execution.status === 'outcome') {
        const validator = this.ctx.lifecycleValidators.resolve(
          current.currentWork.validatorProfile.id,
        );
        const validation = await validator.validate({
          profileId: current.currentWork.validatorProfile.id,
          work: current.currentWork,
          fact: { receiptId: execution.receiptId, review: 'host-succeeded' },
        });
        if (!validation.accepted) {
          throw new Error(`Verify Validator rejected: ${validation.diagnostic}`);
        }
        await this.ctx.workExecutionAuthority.markValidated({
          intent: await this.ctx.workExecutionAuthority.loadIntent(input.runId),
          validatorId: current.currentWork.validatorProfile.id,
          continuation: 'wait',
        });
      }
      const verification = current.verificationInput;
      if (verification.schemaVersion === 'host-review-v1') {
        const work = current.currentWork;
        const review = execution.hostOutcome?.result;
        if (
          !current.candidate ||
          !execution.hostOutcome ||
          execution.hostOutcome.status !== 'succeeded' ||
          execution.hostOutcome.findings?.length ||
          execution.checkEpoch !== current.checkEpoch ||
          execution.inputDigest !== verification.digest ||
          input.attemptId
        )
          throw new Error('Expected a current host review without a machine attempt');
        assertVerificationReview(
          review,
          verification.digest,
          verification.acceptanceCriteria.map((c) => c.acceptanceId),
          current.candidate.checks,
        );
        // Store only a redacted archive reference. The original outcome owns the reasoning.
        const report = await new FileArtifactStore(this.workspaceRoot).put(
          canonicalJson({
            kind: 'host-review',
            verification: verification.digest,
            acceptanceSet: verification.acceptanceSetHash,
            reviewDigest: evidenceInputDigest(review),
            receiptId: execution.receiptId,
          }),
          { artifactType: 'verification-report', mediaType: 'application/json', redacted: true },
        );
        const id = 'review-' + report.sha256;
        const accepted = await this.coordinator.acceptChangeObservation(
          input.runId,
          {
            kind: 'tasks-reviewed',
            expectedRevision: current.revision,
            workId: work.workId,
            inputDigest: verification.digest,
            review: { id, report },
          },
          {
            reobserve: async (latest) => {
              if (
                latest.workExecution?.receiptId !== execution.receiptId ||
                latest.changeLifecycle?.verificationInput?.digest !== verification.digest ||
                latest.workExecution?.status !== 'validated' ||
                latest.workExecution.validatorId !== work.validatorProfile.id ||
                canonicalJson(latest.workExecution.hostOutcome?.result) !== canonicalJson(review)
              )
                throw new Error('Verify review changed before acceptance');
              await this.assertReviewPolicy(latest, verification);
              await this.assertEvidenceWorkspaceAuthorityCurrent(latest, signal);
            },
          },
        );
        return {
          value: { attemptId: id, bundleId: null, gate: 'satisfied', run: accepted.value },
          diagnostics: accepted.diagnostics,
        };
      }
      if (current.verificationInput.schemaVersion !== 4)
        throw new Error('Machine verification requires a legacy binding');
      const { id: profileId } = current.verificationInput.evidenceProfile;
      const checkEpoch = current.checkEpoch;
      let unresolved;
      try {
        unresolved = await this.ctx.evidenceCoordinator.unsettledWorkAttemptIds(
          input.runId,
          current.currentWork.workId,
        );
      } catch (error) {
        signal?.throwIfAborted();
        return this.preserveUnsettledVerify(
          state,
          input.attemptId ?? '',
          null,
          error instanceof Error ? error.message : 'Unable to read the current Evidence Attempt',
          'reobserve',
        );
      }
      if (unresolved.length > 1) {
        return this.preserveUnsettledVerify(
          state,
          unresolved[0]!,
          null,
          'Resolve the original Evidence Attempt before selecting another attempt identity',
        );
      }
      let attemptId =
        unresolved[0] ??
        input.attemptId ??
        `verify-${createHash('sha256')
          .update(
            canonicalJson({
              runId: input.runId,
              workId: current.currentWork.workId,
              workAttempt: execution.attempt,
              verificationInputDigest: current.verificationInput.digest,
            }),
          )
          .digest('hex')}`;
      let result;
      try {
        result = await this.ctx.evidenceCoordinator.runOrResume(
          profileId,
          attemptId,
          input.runId,
          signal,
          {
            workId: current.currentWork.workId,
            checkEpoch,
            inputDigest: current.currentWork.inputDigest,
            reviewReceiptId: execution.receiptId,
          },
        );
        attemptId = result.context.attemptId;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (
          error instanceof VerifyEvidenceCheckpointError ||
          error instanceof ResourceLeaseConflictError
        ) {
          const run = await this.coordinator.status(input.runId);
          const wait = run.state.changeLifecycle?.waitCondition;
          const paused = wait?.kind === 'human-decision' ? wait.verifyRepair : null;
          const activeIds =
            !paused && run.state.changeLifecycle?.currentWork?.workId === current.currentWork.workId
              ? await this.ctx.evidenceCoordinator.unsettledWorkAttemptIds(
                  input.runId,
                  current.currentWork.workId,
                )
              : [];
          return {
            value: {
              attemptId: paused?.attemptId ?? (activeIds.length === 1 ? activeIds[0]! : ''),
              bundleId: paused?.bundleId ?? null,
              gate: 'blocked',
              run,
            },
            diagnostics: [
              { level: 'warning', code: 'change.verify-attempt-not-current', message: reason },
            ],
          };
        }
        try {
          if (
            await this.ctx.evidenceCoordinator.hasUnsettledWorkAttempt(
              input.runId,
              current.currentWork.workId,
            )
          ) {
            return this.preserveUnsettledVerify(state, attemptId, null, reason);
          }
        } catch (error) {
          signal?.throwIfAborted();
          return this.preserveUnsettledVerify(
            state,
            attemptId,
            null,
            error instanceof Error ? error.message : reason,
            'reobserve',
          );
        }
        if (!reason.includes('input fingerprint changed before Evidence execution')) {
          return this.preserveUnsettledVerify(state, attemptId, null, reason, 'reobserve');
        }
        if (lifecycle.protocol === 'tasks-v1') {
          const updated = await this.coordinator.acceptChangeObservation(input.runId, {
            kind: 'tasks-rework',
            expectedRevision: lifecycle.revision,
            reason,
          });
          return {
            value: { attemptId, bundleId: null, gate: 'blocked', run: updated.value },
            diagnostics: updated.diagnostics,
          };
        }
        const classification = 'evidence-drift' as const;
        const continuation = await this.createVerifyFailureContinuation(
          state,
          classification,
          signal,
        );
        const fallback = await this.applyVerifyRecovery(
          state,
          lifecycle,
          classification,
          attemptId,
          null,
          reason,
          continuation,
        );
        await this.ctx.workExecutionAuthority.recordWorkCreated(input.runId, continuation.work);
        return {
          value: { attemptId, bundleId: null, gate: 'blocked', run: fallback.value },
          diagnostics: fallback.diagnostics,
        };
      }
      if (!result.bundle) {
        throw new Error(`Evidence attempt has no completed bundle: ${attemptId}`);
      }
      let gate;
      try {
        gate = await this.ctx.evidenceCoordinator.evaluate({
          workflowRunId: input.runId,
          workflowActionId: current.currentWork.workId,
          workflowStepId: 'verify',
          checkEpoch,
          profileId,
          attemptId,
        });
      } catch (error) {
        return this.preserveUnsettledVerify(
          state,
          attemptId,
          result.bundle.bundleId,
          error instanceof Error ? error.message : 'Evidence input observation unavailable',
          'reobserve',
        );
      }
      const observedVerifyGate = observeBoundVerifyGate(
        gate,
        attemptId,
        input.runId,
        current.currentWork.workId,
        checkEpoch,
      );
      const preserveEvaluated = (
        reason: string,
        continuation: 'reobserve' | 'reconcile' = 'reconcile',
      ) =>
        this.preserveUnsettledVerify(
          state,
          attemptId,
          gate.bundleId,
          reason,
          continuation,
          observedVerifyGate,
        );
      if (gate.status === 'blocked') {
        const incompleteNodes = result.bundle.checks.filter(
          (check) => check.required && check.status !== 'passed',
        );
        const evidenceDiagnostic: RuntimeDiagnostic = {
          level: 'warning',
          code: 'change.verify-evidence-blocked',
          message: [
            gate.reason,
            incompleteNodes.length > 0
              ? `Required nodes: ${incompleteNodes.map(({ nodeId, status }) => `${nodeId} (${status})`).join(', ')}.`
              : '',
            `Inspect this attempt with repoctopus evidence inspect --attempt ${attemptId}.`,
          ]
            .filter(Boolean)
            .join(' '),
        };
        if (
          result.bundle.findings.some(
            (finding) => finding.code === 'recovery-uncertain-side-effect',
          )
        ) {
          return preserveEvaluated(
            'The original Evidence Attempt contains an uncertain node result',
          );
        }
        const planning = await this.observeChangePlanning(state, lifecycle, signal);
        if (planning.status === 'unavailable') {
          return preserveEvaluated(planning.reason, 'reobserve');
        }
        if (planning.status === 'invalid') {
          const revised = await this.returnToDesignForPlanningRevision(
            state,
            lifecycle,
            planning,
            planning.projectSnapshot,
            planning.projectConfigDigest,
            planning.workspaceRepositoryId,
            signal,
            observedVerifyGate,
          );
          return {
            value: { attemptId, bundleId: gate.bundleId, gate: 'blocked', run: revised.value },
            diagnostics: [...revised.diagnostics, evidenceDiagnostic],
          };
        }
        const rejected = rejectVerifyGate({
          runId: input.runId,
          lifecycle: current,
          gate,
          attemptId,
          checkEpoch,
          result:
            gate.failureKind === 'input-drift'
              ? 'evidence-drift'
              : gate.failureKind === 'unavailable'
                ? 'evidence-unavailable'
                : 'implementation-failure',
        });
        if (
          rejected.result === 'evidence-unavailable' &&
          !result.bundle.findings.some((finding) => finding.code === 'evidence-not-collected')
        ) {
          return preserveEvaluated(rejected.reason, 'reobserve');
        }
        if (lifecycle.protocol === 'tasks-v1') {
          const updated = await this.coordinator.acceptChangeObservation(input.runId, {
            kind: 'tasks-rework',
            expectedRevision: lifecycle.revision,
            reason: rejected.reason,
            attemptId,
          });
          return {
            value: { attemptId, bundleId: gate.bundleId, gate: 'blocked', run: updated.value },
            diagnostics: [...updated.diagnostics, evidenceDiagnostic],
          };
        }
        let continuation: Awaited<ReturnType<WorkflowRuns['createVerifyFailureContinuation']>>;
        try {
          const observed =
            rejected.result === 'implementation-failure'
              ? await this.ctx.evidenceCoordinator.verifyRepairFacts(state, attemptId)
              : undefined;
          if (observed && rejected.bundleId) {
            const paused = await this.pauseVerifyRepair(
              state,
              attemptId,
              rejected.bundleId,
              rejected.reason,
              observed,
              signal,
            );
            if (paused)
              return {
                value: {
                  attemptId,
                  bundleId: rejected.bundleId,
                  gate: 'blocked',
                  run: paused.value,
                },
                diagnostics: [...paused.diagnostics, evidenceDiagnostic],
              };
          }
          continuation = await this.createVerifyFailureContinuation(
            state,
            rejected.result,
            signal,
            attemptId,
            observed,
          );
        } catch (error) {
          return preserveEvaluated(
            error instanceof Error ? error.message : String(error),
            'reobserve',
          );
        }
        const fallback = await this.applyVerifyRecovery(
          state,
          lifecycle,
          rejected.result,
          attemptId,
          rejected.bundleId,
          rejected.reason,
          {
            ...continuation,
            ...(observedVerifyGate ? { observedVerifyGate } : {}),
          },
          signal,
        ).catch((error: unknown) => {
          if (error instanceof VerifyRepairUnavailableError) return error;
          if (planningObservationUnavailableError(error)) return null;
          throw error;
        });
        if (fallback instanceof VerifyRepairUnavailableError)
          return preserveEvaluated(fallback.message, 'reobserve');
        if (!fallback) {
          return preserveEvaluated(
            'Planning authority is unavailable during protected Verify recovery',
            'reobserve',
          );
        }
        await this.ctx.workExecutionAuthority.recordWorkCreated(input.runId, continuation.work);
        return {
          value: {
            attemptId,
            bundleId: gate.bundleId,
            gate: 'blocked',
            run: fallback.value,
          },
          diagnostics: [...fallback.diagnostics, evidenceDiagnostic],
        };
      }
      const accepted = acceptVerifyGate({
        runId: input.runId,
        lifecycle: current,
        gate,
        attemptId,
        checkEpoch,
      });
      const advanced = await this.coordinator
        .acceptChangeObservation(
          input.runId,
          {
            kind: 'verify-gate-satisfied',
            ...accepted,
          },
          {
            reobserve: async (latest) => {
              if (
                latest.changeLifecycle?.currentWork?.workId !== accepted.workId ||
                latest.reconciliationRequired
              )
                throw new Error('Verify acceptance authority changed');
              await this.assertEvidenceWorkspaceAuthorityCurrent(latest, signal);
              const gate = await this.ctx.evidenceCoordinator.evaluate({
                workflowRunId: input.runId,
                workflowActionId: accepted.workId,
                workflowStepId: 'verify',
                checkEpoch,
                profileId,
                attemptId,
              });
              if (gate.status !== 'satisfied')
                throw new Error('Verify inputs changed before the protected acceptance commit');
            },
          },
        )
        .catch((error: unknown) => {
          if (planningObservationUnavailableError(error)) return null;
          throw error;
        });
      if (!advanced) {
        return preserveEvaluated(
          'Planning authority is unavailable during protected acceptance',
          'reobserve',
        );
      }
      return {
        value: {
          attemptId,
          bundleId: accepted.bundleId,
          gate: 'satisfied',
          run: advanced.value,
        },
        diagnostics: advanced.diagnostics,
      };
    });
  }

  reserveVerifyEvidenceAttempt(
    runId: string,
    persist: (state: RunState) => Promise<void>,
  ): Promise<void> {
    return this.coordinator.reserveVerifyEvidenceAttempt(runId, persist);
  }

  private async assertReviewPolicy(state: RunState, input: HostReviewInput) {
    const config = await loadProjectConfig(this.workspaceRoot);
    assertVerifierConfig(config.shared);
    if (
      state.changeLifecycle?.protocol !== 'tasks-v1' ||
      state.runId !== input.runId ||
      state.trigger?.facts.projectConfigDigest !== input.projectConfigDigest ||
      'sha256:' + config.effectiveDigest !== input.projectConfigDigest
    )
      throw new Error('Restore the approved Verify policy before continuing Tasks');
  }

  private async assertArchiveReview(state: RunState, id: string) {
    const review =
      state.changeLifecycle?.hostReview ?? state.changeLifecycle?.legacyHandoff?.archiveReview;
    const host = !!state.changeLifecycle?.hostReview;
    const verification = state.changeLifecycle?.verificationInput;
    if (
      !review ||
      !verification ||
      review.id !== id ||
      review.id !== (host ? 'review-' : 'recovery-') + review.report.sha256
    )
      throw new Error('Use the current approved review ID for Archive');
    const report: unknown = JSON.parse(
      (await new FileArtifactStore(this.workspaceRoot).read(review.report)).toString('utf8'),
    );
    if (
      !report ||
      typeof report !== 'object' ||
      !('kind' in report) ||
      !('verification' in report) ||
      !('acceptanceSet' in report) ||
      report.kind !== (host ? 'host-review' : 'recovery-review') ||
      report.verification !== verification.digest ||
      report.acceptanceSet !== verification.acceptanceSetHash
    )
      throw new Error('Approved review does not match the current input');
    if (verification.schemaVersion === 'host-review-v1') {
      if (!host) throw new Error('Missing approved verifier review');
      await this.assertReviewPolicy(state, verification);
      return review;
    }
    if (host) throw new Error('Team checks require machine verification');
    const { plan, fingerprint } = await this.ctx.evidenceCoordinator.plan(
      verification.evidenceProfile.id,
      state.runId,
    );
    if (
      plan.nodes.length !== 1 ||
      plan.nodes[0]?.type !== 'host-review' ||
      fingerprint.digest !== verification.evidenceProfile.fingerprintDigest
    )
      throw new Error('Recovery inputs changed. Restore the reviewed candidate and policy.');
    return review;
  }

  private async reverifyArchiveIfFingerprintChanged(
    runId: string,
    state: RunState,
    lifecycle: ChangeLifecycleState,
    signal?: AbortSignal,
    force = false,
  ): Promise<RuntimeResult<RunStatusView> | null> {
    if (
      lifecycle.phase !== 'archive' ||
      !lifecycle.verificationInput ||
      lifecycle.specificationClosure ||
      lifecycle.publicationReceipt
    ) {
      return null;
    }
    if (lifecycle.verificationInput.schemaVersion === 'host-review-v1') {
      await this.assertArchiveReview(state, lifecycle.hostReview?.id ?? '');
      return null;
    }
    if (lifecycle.legacyHandoff?.archiveReview) {
      await this.assertArchiveReview(state, lifecycle.legacyHandoff.archiveReview.id);
      if (force) throw new Error('Recovery review needs a fresh candidate');
      return null;
    }
    const bundleId =
      lifecycle.archiveDeliveryInput?.evidenceBundleId ?? state.acceptedEvidenceBundleIds.at(-1);
    if (!bundleId) throw new Error('Archive is missing its accepted Evidence Bundle');
    const assessment = await this.ctx.evidenceCoordinator.assessBundleInputs(
      bundleId,
      runId,
      lifecycle.verificationInput.digest,
      lifecycle.protocol === 'tasks-v1' && !lifecycle.legacyHandoff
        ? lifecycle.verificationInput.evidenceProfile
        : undefined,
    );
    if (
      !force &&
      assessment === 'same' &&
      lifecycle.protocol === 'tasks-v1' &&
      !lifecycle.legacyHandoff
    )
      return null;
    const refreshed = await this.ctx.evidenceCoordinator.plan(
      lifecycle.verificationInput.evidenceProfile.id,
      runId,
    );
    if (
      !force &&
      assessment === 'same' &&
      refreshed.fingerprint.digest === lifecycle.verificationInput.evidenceProfile.fingerprintDigest
    ) {
      return null;
    }
    const projectConfigDigest = state.trigger?.facts.projectConfigDigest;
    const specificationRoot = state.trigger?.facts.specificationRoot as
      | { repositoryId?: unknown }
      | undefined;
    if (
      typeof projectConfigDigest !== 'string' ||
      !/^sha256:[a-f0-9]{64}$/u.test(projectConfigDigest) ||
      typeof specificationRoot?.repositoryId !== 'string'
    ) {
      throw new Error('Archive reverify trigger identities are missing');
    }
    const skills = await this.resolveLifecycleWorkSkills('evidence.verify', signal, [], runId);
    const verificationInput = createVerificationInput({
      runId,
      ...(lifecycle.candidate ? { candidateDigest: evidenceInputDigest(lifecycle.candidate) } : {}),
      checkEpoch: lifecycle.checkEpoch + 1,
      tasks: lifecycle.tasks ?? [],
      fingerprint: refreshed.fingerprint,
      plan: refreshed.plan,
      projectConfigDigest: `sha256:${refreshed.plan.configDigest}`,
      compositionDigest: state.composition.compositionDigest,
      skills: [
        ...(state.skillUsageSnapshots ?? []),
        skills.actionSkill,
        ...skills.augmentationSkills,
      ].filter(
        (skill, index, all) =>
          all.findIndex(
            (candidate) => candidate.name === skill.name && candidate.provider === skill.provider,
          ) === index,
      ),
    });
    const work = createVerifyWork({
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      checkEpoch: lifecycle.checkEpoch + 1,
      verification: verificationInput,
      actionSkill: skills.actionSkill,
      augmentationSkills: skills.augmentationSkills,
      skillComposition: skills.skillComposition,
      workspaceRepositoryId: specificationRoot.repositoryId,
      repositoryIds: (
        lifecycle.candidate?.commits ?? refreshed.fingerprint.manifest.repositories
      ).map((repository) => repository.repositoryId),
    });
    for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
      await this.coordinator.bindSkill(runId, skill);
    }
    const fallback = await this.coordinator.acceptChangeObservation(runId, {
      kind: 'archive-reverify-required',
      reason: 'Verification input changed before Archive side effects',
      verificationInput,
      work,
    });
    await this.ctx.workExecutionAuthority.recordWorkCreated(runId, work);
    return {
      ...fallback,
      value: await this.coordinator.status(runId),
      diagnostics: [
        ...fallback.diagnostics,
        {
          level: 'warning',
          code: 'change.archive-reverify',
          message: 'Archive returned to Verify before any closure or publication side effect',
        },
      ],
    };
  }

  private archiveOperation<T>(
    runId: string,
    signal: AbortSignal | undefined,
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.operations.run({ cancellable: false, signal }, () =>
      this.archiveLeases.withLease(`archive-run:${runId}`, operation),
    );
  }

  private async assertBusinessPublicationScope(
    state: RunState,
    repositoryId: string,
    checkoutPath: string,
    sourceBranch: string,
    head: string,
    targetHead: string,
  ): Promise<void> {
    const { scope, candidate } = state.changeLifecycle ?? {};
    if (scope) {
      const original = scope.binding.repositories.find(
        (repo) => repo.repositoryId === repositoryId,
      );
      const accepted = candidate?.commits.find((repo) => repo.repositoryId === repositoryId);
      if (
        !original ||
        original.branch !== sourceBranch ||
        accepted?.head !== head ||
        !scope.writeScopes.some((item) => item.repositoryId === repositoryId)
      )
        throw new Error(
          'Archive requires a writable repository and its accepted candidate: ' + repositoryId,
        );
      const git = this.ctx.executionWorkspace;
      if (
        original.head !== targetHead &&
        !(await git.isAncestor(checkoutPath, original.head, targetHead))
      )
        throw new Error(
          'Archive target does not contain the approved Shape base in ' + repositoryId,
        );
      assertTaskChanges(scope, repositoryId, await git.commitPaths(checkoutPath, targetHead, head));
      return;
    }
    const protocol = state.changeLifecycle?.buildProtocol;
    if (
      !protocol?.plan ||
      !protocol.planEvidence ||
      !protocol.binding ||
      !protocol.workspaceCheckpoint
    ) {
      return;
    }
    const original = protocol.binding.repositories.find(
      (repository) => repository.repositoryId === repositoryId,
    );
    const accepted = protocol.workspaceCheckpoint.repositories.find(
      (repository) => repository.repositoryId === repositoryId,
    );
    const scopes = protocol.plan.packages
      .flatMap(({ writeScopes }) => writeScopes)
      .filter((scope) => scope.repositoryId === repositoryId);
    if (!original || !accepted || accepted.branchRef !== sourceBranch) {
      throw new Error(`Archive lacks an accepted Build checkout for ${repositoryId}`);
    }
    try {
      const git = this.ctx.executionWorkspace;
      const requiredTargetHistory = [
        ['Build binding base', original.headRevision],
        ...(accepted.externalInputHead
          ? [['external input', accepted.externalInputHead] as const]
          : []),
        ...(head !== accepted.headRevision ? [['unaccepted source HEAD', head] as const] : []),
      ] as const;
      for (const [label, oid] of requiredTargetHistory) {
        if (!(await git.isAncestor(checkoutPath, oid, targetHead))) {
          throw new Error(
            `target ${targetHead} does not contain ${label} ${oid} for source ${sourceBranch}; accepted source HEAD is ${accepted.headRevision}`,
          );
        }
      }
      const paths = await git.commitPaths(checkoutPath, targetHead, head);
      if (
        paths.some(
          (file) =>
            !scopes.some((scope) =>
              scope.paths.some((pattern) => runtimeWritePathMatches(pattern, file)),
            ),
        )
      ) {
        throw new Error('the actual PR range contains files outside accepted Package write scopes');
      }
    } catch (error) {
      throw new Error(
        `Archive would publish an unaccepted Business revision in ${repositoryId}: ${error instanceof Error ? error.message : String(error)}. Use the approved source and target, or isolate unrelated commits before preparing Archive again. An accepted source can be published while its merge request is open.`,
        { cause: error },
      );
    }
  }

  private async inspectBusinessPublicationScopes(
    state: RunState,
    routes: DeliveryIntentV3['businessDeliveries'],
    heads: ReadonlyMap<string, string>,
    policy: DeliveryPolicy,
    project: ProjectSnapshot,
    binding?: ExecutionWorkspaceBinding,
  ): Promise<void> {
    const lifecycle = state.changeLifecycle!;
    if ((!lifecycle.scope && !lifecycle.buildProtocol?.planEvidence) || routes.length === 0) return;
    const observed = binding ?? (await this.bindExecutionWorkspace(state, lifecycle, project));
    await Promise.all(
      routes.map(async ({ repositoryId, sourceBranch, targetBranch }) => {
        if (
          isProtectedBranch(
            sourceBranch,
            normalizeProtectedBranchPatterns(policy.checkpoint.protectedBranches, targetBranch),
          )
        )
          throw new Error(
            `Archive source branch is protected by the publication policy in ${repositoryId}: ${sourceBranch}`,
          );
        const current = observed.repositories.find(
          (repository) => repository.repositoryId === repositoryId,
        );
        const head = heads.get(repositoryId);
        if (!current || current.head !== head || current.branch !== sourceBranch) {
          throw new Error(
            `Archive Business checkout no longer matches the frozen OID: ${repositoryId}`,
          );
        }
        const target = await this.ctx.project.targetBranch({
          repositoryId,
          repositoryPath: current.checkoutPath,
          remote: policy.publication.remote,
          targetBranch,
          fetchMissingTarget: true,
        });
        await this.assertBusinessPublicationScope(
          state,
          repositoryId,
          current.checkoutPath,
          sourceBranch,
          head,
          target.remoteOid,
        );
      }),
    );
  }

  private verifyIntegratedTargets(state: RunState) {
    return verifyIntegratedTargets(
      state.changeLifecycle?.buildProtocol?.workspaceCheckpoint,
      () => this.ctx.project.snapshot(this.projectInput!),
      this.ctx.project,
      this.ctx.executionWorkspace,
    );
  }

  private async reviewedWorkspace(state: RunState): Promise<ReviewedWorkspace> {
    const intent = state.changeLifecycle?.workspaceIntent;
    if (!intent || !this.projectInput) throw new Error('Missing reviewed Archive workspace');
    const workspace = this.ctx.executionWorkspace;
    if (workspace.observeWorkspace)
      return workspace.observeWorkspace(this.projectInput, {
        intent,
        checkouts: this.executionCheckouts(state),
      });
    const project = await this.ctx.project.snapshot(this.projectInput);
    return { project, binding: await this.bindExecutionWorkspaceIntent(state, intent, project) };
  }

  private async reviewedPlanning(state: RunState) {
    const lifecycle = state.changeLifecycle!;
    const phase = lifecycle.mode === 'hotfix' ? 'open' : 'design';
    const approval = await this.ctx.specificationPlanning.status(
      lifecycle.identity.changeId,
      phase,
    );
    if (
      !approval ||
      approval.status !== 'approved' ||
      approval.decision?.decision !== 'approve' ||
      approval.snapshot.changeId !== lifecycle.identity.changeId ||
      approval.snapshot.approvalPhase !== phase ||
      approval.decision.snapshotDigest !== approval.snapshot.digest ||
      approval.snapshot.planningManifestDigest !== lifecycle.planningDigest ||
      approval.snapshot.buildStrategyDigest !== this.approvedStrategyDigest(state, lifecycle)
    )
      throw new Error('Archive no longer has the reviewed Shape approval');
    assertSpecificationApprovalState(approval);
    return approval.snapshot;
  }

  archiveLocal(
    input: { runId: string; agentHost?: string; totalTokens?: number | null },
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    return this.archiveOperation(input.runId, signal, async () => {
      const state = await this.ctx.runStore.loadRun(input.runId);
      const lifecycle = state.changeLifecycle;
      if (!lifecycle?.localArchive)
        throw new Error('Resume the original Archive protocol for this Run');
      if (state.status === 'completed' && lifecycle.localArchive.status === 'archived')
        return { value: await this.coordinator.status(input.runId), diagnostics: [] };
      const result = await this.coordinator.withArchiveEffectAuthority(state, async (latest) => {
        const current = latest.changeLifecycle!;
        if (
          latest.stateVersion !== state.stateVersion ||
          current.localArchive?.status !== 'pending' ||
          latest.status !== 'running' ||
          current.currentWork ||
          !current.hostReview ||
          !current.scope ||
          !current.candidate ||
          latest.workExecution ||
          current.verificationInput?.schemaVersion !== 'host-review-v1' ||
          current.archiveDeliveryInput
        )
          throw new Error('Local Archive requires an accepted Verify review');
        const provider = this.ctx.specification;
        if (!provider.archiveLocal)
          throw new Error('Specification provider does not support local Archive');
        const reviewId = current.hostReview.id;
        await this.assertArchiveReview(latest, reviewId);
        const approval = await this.reviewedPlanning(latest);
        const { project, binding } = await this.reviewedWorkspace(latest);
        await this.assertEvidenceWorkspaceAuthorityCurrent(latest, signal, false, project, binding);
        const source = binding.repositories.find(
          (r) => r.repositoryId === approval.specificationRoot.repositoryId,
        );
        if (!source || isProtectedBranch(source.branch, frozenProtectedBranches(latest)))
          throw new Error('Local Archive requires a non-protected Workspace branch');
        const { clearCheckpoint, ...archived } = await provider.archiveLocal({
          runId: input.runId,
          reviewId,
          sourceOid: source.head,
          changeId: current.identity.changeId,
          approval,
          checkWorkspace: (pending) => this.assertTaskFiles(latest, binding, project, pending),
          ...(signal ? { signal } : {}),
        });
        const bases = current.scope.binding.repositories;
        const changed = binding.repositories.flatMap((r) => {
          const base = bases.find((b) => b.repositoryId === r.repositoryId)!;
          return r.head === base.head
            ? []
            : [{ repositoryId: r.repositoryId, head: r.head, remoteTargetOid: base.head }];
        });
        return {
          clearCheckpoint,
          kind: 'tasks-archived' as const,
          expectedRevision: current.revision,
          reviewId,
          ...archived,
          archiveMetrics: {
            agentHost: archiveAgentHost(input.agentHost) ?? ('unknown' as const),
            codeLines: await measureArchiveCodeLines(project, changed),
            totalTokens: nonnegativeCount(input.totalTokens) ? input.totalTokens : null,
          },
        };
      });
      const { clearCheckpoint, ...observation } = result;
      const accepted = await this.coordinator.acceptChangeObservation(input.runId, observation);
      // Only retire recovery data once the durable Run owns the completed result.
      if (accepted.value.state.status === 'completed') await clearCheckpoint?.().catch(() => {});
      return accepted;
    });
  }

  archiveAuthorized(
    input: Omit<PrepareArchiveDeliveryInput, 'attemptId'> & {
      revision: string;
      agentHost?: string;
      totalTokens?: number | null;
    },
    signal?: AbortSignal,
  ) {
    return this.archiveOperation<
      RuntimeResult<
        { run: RunStatusView } & Partial<
          Pick<ExecuteArchiveDeliveryResult, 'branchHandoff' | 'stage' | 'worktreeCleanupRunId'>
        >
      >
    >(input.runId, signal, async () => {
      const view = await this.coordinator.status(input.runId);
      const state = view.state;
      if (state.changeLifecycle?.localArchive)
        throw new Error('Use run archive --run <id> without publication flags for local Archive');
      const attemptId = view.changeLifecycle?.evidence.latestAttemptId;
      const lifecycle = state.changeLifecycle;
      if (
        lifecycle?.protocol !== 'tasks-v1' ||
        !lifecycle.candidate ||
        lifecycle.phase !== 'archive' ||
        lifecycle.currentWork ||
        state.status !== 'running' ||
        state.workExecution ||
        state.reconciliationRequired ||
        lifecycle.specificationClosure ||
        lifecycle.archiveDeliveryInput ||
        !attemptId ||
        String(lifecycle.revision) !== input.revision
      )
        throw new Error(
          'Stale or unavailable publication preview. Resume this Run and review its current delivery intent.',
        );
      const [close, publish] = await Promise.all(
        (['specification.close', 'delivery.publish'] as const).map((kind) =>
          this.resolveLifecycleWorkSkills(kind, signal, [], input.runId),
        ),
      );
      const direct =
        builtinArchiveAction('specification.close', close?.skillComposition) &&
        builtinArchiveAction('delivery.publish', publish?.skillComposition) &&
        !lifecycle.legacyHandoff &&
        typeof this.ctx.specification.closeReviewed === 'function' &&
        !(await this.ctx.specification.closureExecutionStarted(lifecycle.identity.changeId))
          ? await this.ctx.runStore.loadProjectSnapshot(state.runId)
          : undefined;
      const prepared = await this.prepareArchive(
        { ...input, attemptId },
        signal,
        direct,
        input.revision,
      );
      const diagnostics = [...prepared.diagnostics];
      let run = prepared.value;
      const digest = run.changeLifecycle?.archiveDeliveryInput?.digest;
      if (!direct || !digest) return { value: { run }, diagnostics };
      for (const kind of ['specification.close', 'delivery.publish'] as const) {
        const work = run.changeLifecycle?.currentWork;
        if (!work || !authorizedArchiveWork(run.state, kind, digest, work)) break;
        const result = await this.executeArchive({ ...input, project: direct }, signal, {
          kind,
          digest,
          work,
        });
        diagnostics.push(...result.diagnostics);
        run = result.value.run;
        const { stage, branchHandoff, worktreeCleanupRunId } = result.value;
        if (stage !== 'specification-closed')
          return {
            value: {
              run,
              stage,
              ...(branchHandoff ? { branchHandoff } : {}),
              ...(worktreeCleanupRunId ? { worktreeCleanupRunId } : {}),
            },
            diagnostics,
          };
      }
      return { value: { run }, diagnostics };
    });
  }

  prepareArchiveDelivery(
    input: PrepareArchiveDeliveryInput,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    return this.archiveOperation(input.runId, signal, () => this.prepareArchive(input, signal));
  }

  private async prepareArchive(
    input: PrepareArchiveDeliveryInput,
    signal?: AbortSignal,
    direct?: ProjectSnapshot,
    revision?: string,
  ): Promise<RuntimeResult<RunStatusView>> {
    try {
      if ((await this.ctx.runStore.loadRun(input.runId)).changeLifecycle?.localArchive)
        throw new Error('Use run archive --run <id> for local Archive');
      await this.assertSpecificationChange(input.runId, input.intent.changeId);
      assertDeliveryIntentV3(input.intent);
      if (validateDeliveryPolicy(input.policy).length)
        throw new Error('Invalid Archive delivery policy');
      const legacySettings =
        input.policy.publication.provider === 'github' ||
        input.intent.businessDeliveries.some((d) => d.actions.includes('merge_request'));
      input = {
        ...input,
        policy: branchPolicy(input.policy),
        intent: {
          ...input.intent,
          businessDeliveries: input.intent.businessDeliveries.map((d) => ({
            ...d,
            actions: ['push'],
          })),
        },
      };
      const recovery = await this.recoverEvidenceWorkspace(input.runId, signal);
      if (
        recovery &&
        (recovery.value.state.reconciliationRequired ||
          (recovery.value.continuation?.continuation === 'reobserve' &&
            recovery.value.continuation.reason !== 'publication-checkpoint-stale') ||
          recovery.value.changeLifecycle?.phase !== 'archive')
      )
        return recovery;
      const [state, projectSnapshot] = await Promise.all([
        this.ctx.runStore.loadRun(input.runId),
        this.ctx.runStore.loadProjectSnapshot(input.runId),
      ]);
      const lifecycle = state.changeLifecycle;
      if (
        !lifecycle ||
        state.status !== 'running' ||
        lifecycle.phase !== 'archive' ||
        (lifecycle.currentWork !== null &&
          (lifecycle.currentWork.kind !== 'specification.close' ||
            !lifecycle.archiveDeliveryInput ||
            lifecycle.specificationClosure ||
            lifecycle.publicationReceipt)) ||
        !lifecycle.verificationInput
      ) {
        throw new Error(`Change Run is not ready to plan Archive Delivery: ${input.runId}`);
      }
      if (
        revision !== undefined &&
        (lifecycle.currentWork || state.workExecution || String(lifecycle.revision) !== revision)
      )
        throw new Error('Archive preview changed during preparation');
      const replacing = lifecycle.currentWork !== null;
      if (
        replacing &&
        ((state.workExecution && ['invoking', 'unknown'].includes(state.workExecution.status)) ||
          (await this.ctx.specification.closureExecutionStarted(lifecycle.identity.changeId)))
      ) {
        throw new Error(
          'Archive has a started or uncertain original execution; reconcile it before replacing preflight',
        );
      }
      const verification = lifecycle.verificationInput;
      const review = lifecycle.hostReview ?? lifecycle.legacyHandoff?.archiveReview;
      const anchor = await (async () => {
        if (review) return this.assertArchiveReview(state, input.attemptId);
        if (verification.schemaVersion !== 4) throw new Error('Missing approved host review');
        const evidence = await this.ctx.evidenceCoordinator.status(input.attemptId);
        if (!evidence.bundle || !evidence.bundle.verificationReport) {
          throw new Error('Archive Delivery requires a completed formal verification report');
        }
        if (
          evidence.context.workflowBinding?.workflowRunId !== input.runId ||
          evidence.bundle.acceptanceTrace?.verificationInputDigest !== verification.digest ||
          evidence.bundle.acceptanceTrace.acceptanceSetHash !== verification.acceptanceSetHash ||
          evidence.bundle.inputFingerprint !== verification.evidenceProfile.fingerprintDigest
        ) {
          throw new Error(
            'Archive preflight requires the Bundle accepted for the current immutable Verification Input',
          );
        }
        return { id: evidence.bundle.bundleId, report: evidence.bundle.verificationReport };
      })();
      if (direct) {
        await this.reviewedPlanning(state);
      } else {
        const planningAuthority = await this.observeChangePlanning(state, lifecycle, signal);
        if (planningAuthority.status === 'unavailable')
          return this.planningObservationUnavailable(input.runId);
        if (planningAuthority.status === 'invalid') {
          return this.returnToDesignForPlanningRevision(
            state,
            lifecycle,
            planningAuthority,
            projectSnapshot,
            planningAuthority.projectConfigDigest,
            planningAuthority.workspaceRepositoryId,
            signal,
          );
        }
      }
      if (!review) {
        const reverify = await this.reverifyArchiveIfFingerprintChanged(
          input.runId,
          state,
          lifecycle,
          signal,
        );
        if (reverify) return reverify;
      }
      await this.ctx.delivery.validateArchiveIntent(
        input.intent,
        input.policy,
        this.archiveExecutionContext(state),
        signal,
      );
      await this.verifyIntegratedTargets(state);
      const intent = remainingArchiveIntent(
        input.intent,
        lifecycle.buildProtocol?.workspaceCheckpoint,
        input.policy.publication.remote,
      );
      // Freeze what was reviewed. Only the guarded effect below observes and
      // compares the live checkout. Never adopt a newer HEAD during preflight.
      const publicationProject = direct ?? (await this.ctx.project.snapshot(this.projectInput!));
      const coordinates = direct
        ? {
            repositories: direct.repositories.map(({ id, remoteIdentity }) => ({
              id,
              remoteIdentity,
              branch:
                lifecycle.scope?.binding.repositories.find((r) => r.repositoryId === id)?.branch ??
                null,
              head: lifecycle.candidate?.commits.find((r) => r.repositoryId === id)?.head ?? '',
            })),
          }
        : publicationProject;
      const publicationCheckpoint = createArchivePublicationCheckpoint(coordinates, intent);
      const businessHeads = new Map(
        publicationCheckpoint.repositories.map(({ repositoryId, head }) => [repositoryId, head]),
      );
      if (
        direct &&
        businessHeads.get(intent.changeBranch.repositoryId) !== intent.changeBranch.remoteOid
      )
        throw new Error(
          'Archive requires the reviewed Workspace HEAD on the published Change branch',
        );
      if (!direct)
        await this.inspectBusinessPublicationScopes(
          state,
          intent.businessDeliveries,
          businessHeads,
          input.policy,
          publicationProject,
        );
      const archiveInput = createArchiveDeliveryInput({
        runId: input.runId,
        changeId: lifecycle.identity.changeId,
        verificationInputDigest: lifecycle.verificationInput.digest,
        acceptedEvidenceBundleIds: state.acceptedEvidenceBundleIds,
        recoveryReviewId: review?.id,
        evidenceBundleId: anchor.id,
        verificationReport: anchor.report,
        intent,
        policy: input.policy,
        planningCompositionDigest: state.composition.compositionDigest,
        evidenceCompositionDigest: lifecycle.verificationInput
          .compositionDigest as `sha256:${string}`,
        publicationCheckpoint,
      });
      if (replacing && lifecycle.archiveDeliveryInput?.digest === archiveInput.digest)
        return { value: await this.coordinator.status(input.runId), diagnostics: [] };
      const repositoryIds = Array.isArray(state.trigger?.facts.repositoryIds)
        ? state.trigger.facts.repositoryIds.filter(
            (repositoryId): repositoryId is string => typeof repositoryId === 'string',
          )
        : [];
      const archiveSkills = await this.resolveLifecycleWorkSkills(
        'specification.close',
        signal,
        [],
        input.runId,
      );
      const work = createSpecificationCloseWork({
        definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
        checkEpoch: lifecycle.checkEpoch + 1,
        archive: archiveInput,
        actionSkill: archiveSkills.actionSkill,
        skillComposition: archiveSkills.skillComposition,
        workspaceRepositoryId: input.intent.changeBranch.repositoryId,
        repositoryIds,
      });
      await this.coordinator.bindSkill(input.runId, archiveSkills.actionSkill);
      const created = await this.coordinator.acceptChangeObservation(
        input.runId,
        {
          kind: 'archive-preflight-ready',
          archiveInput,
          work,
          ...(replacing ? { priorArchiveInputDigest: lifecycle.archiveDeliveryInput!.digest } : {}),
        },
        {
          reobserve: async (latest) => {
            if (
              revision !== undefined &&
              (String(latest.changeLifecycle?.revision) !== revision ||
                latest.workExecution ||
                latest.changeLifecycle?.currentWork)
            )
              throw new Error('Archive preview changed before preflight commit');
            if (direct) return;
            await this.assertEvidenceWorkspaceAuthorityCurrent(latest, signal);
            if (review) await this.assertArchiveReview(latest, input.attemptId);
            else if (
              (await this.ctx.evidenceCoordinator.assessInputs(input.attemptId, input.runId)) !==
              'same'
            )
              throw new Error('Archive Evidence changed before preflight commit');
            await this.verifyIntegratedTargets(latest);
            const currentProject = await this.ctx.project.snapshot(this.projectInput!);
            const checkpoint = createArchivePublicationCheckpoint(currentProject, intent);
            if (checkpoint.digest !== archiveInput.publicationCheckpoint.digest)
              throw new Error('Archive publication coordinates changed during preflight');
            await this.inspectBusinessPublicationScopes(
              latest,
              intent.businessDeliveries,
              businessHeads,
              input.policy,
              currentProject,
            );
            if (
              replacing &&
              (await this.ctx.specification.closureExecutionStarted(lifecycle.identity.changeId))
            )
              throw new Error(
                'The original Archive execution started before preflight replacement',
              );
          },
        },
      );
      if (!direct) await this.ctx.workExecutionAuthority.recordWorkCreated(input.runId, work);
      return {
        ...created,
        value: direct ? created.value : await this.coordinator.status(input.runId),
        diagnostics: legacySettings
          ? [
              ...created.diagnostics,
              {
                level: 'warning',
                code: 'archive.git-handoff',
                message:
                  'Archive now delivers Git branches only. Remove legacy provider, MR actions, templates and API credentials for new Runs. Create MRs manually.',
              },
            ]
          : created.diagnostics,
      };
    } catch (error) {
      if (!planningObservationUnavailableError(error)) throw error;
      return this.planningObservationUnavailable(input.runId);
    }
  }

  private archiveExecutionContext(state: RunState): ArchiveExecutionContext {
    const lifecycle = state.changeLifecycle;
    if (
      !lifecycle ||
      lifecycle.phase !== 'archive' ||
      state.status !== 'running' ||
      !retainsTaskComposition(state, this.ctx.compositionIdentity.current())
    ) {
      throw new Error('Archive execution requires the current adopted Run composition');
    }
    return {
      runId: state.runId,
      changeId: lifecycle.identity.changeId,
      compositionDigest: state.composition.compositionDigest,
      ...(lifecycle.mode === 'hotfix'
        ? {
            hotfixStrategyDigest: this.approvedStrategyDigest(state, lifecycle),
          }
        : {}),
    };
  }

  private withArchiveEffectAuthority<T>(
    state: RunState,
    effect: (
      execution: ArchiveExecutionContext,
      project: ProjectSnapshot,
      binding?: ExecutionWorkspaceBinding,
    ) => Promise<T>,
    signal?: AbortSignal,
    direct?: DirectArchive,
    closingPolicy?: DeliveryPolicy,
  ): Promise<T> {
    return this.coordinator.withArchiveEffectAuthority(state, async (latest) => {
      if (
        direct &&
        (state.stateVersion !== latest.stateVersion ||
          !authorizedArchiveWork(latest, direct.kind, direct.digest, direct.work))
      )
        throw new Error('Archive authorization changed before execution');
      await this.verifyIntegratedTargets(latest);
      const closing =
        latest.changeLifecycle!.currentWork?.kind === 'specification.close' &&
        !(await this.ctx.specification.closureExecutionStarted(
          latest.changeLifecycle!.identity.changeId,
        ));
      // One fresh observation per protected effect. Never carry preflight facts across the lock.
      if (direct?.kind === 'specification.close' && !closing)
        throw new Error('Resume the original Specification closure');
      const fresh = direct ? await this.reviewedWorkspace(latest) : undefined;
      const project = fresh?.project ?? (await this.ctx.project.snapshot(this.projectInput!));
      await this.assertEvidenceWorkspaceAuthorityCurrent(
        latest,
        signal,
        closing && !direct,
        project,
        fresh?.binding,
      );
      if (direct && !closing) {
        await this.reviewedPlanning(latest);
        if (latest.changeLifecycle!.hostReview)
          await this.assertArchiveReview(
            latest,
            latest.changeLifecycle!.archiveDeliveryInput!.evidenceBundleId,
          );
      }
      if (closing) {
        const archive = latest.changeLifecycle!.archiveDeliveryInput!;
        const checkpoint = createArchivePublicationCheckpoint(project, {
          schemaVersion: 3,
          changeId: archive.changeId,
          changeBranch: archive.changeBranch,
          businessDeliveries: archive.businessDeliveries,
          ...(archive.businessSplitReason
            ? { businessSplitReason: archive.businessSplitReason }
            : {}),
        });
        if (checkpoint.digest !== archive.publicationCheckpoint.digest)
          throw new Error('Archive publication checkpoint changed before protected closure');
        if (latest.changeLifecycle!.protocol === 'tasks-v1') {
          if (!closingPolicy) throw new Error('Missing Archive closure policy');
          // A paused direct preflight may be resumed through the manual path.
          // Both paths must check scopes before the first protected effect.
          await Promise.all([
            ...(fresh
              ? fresh.binding.repositories.map(async (repo) => {
                  if (
                    !(await this.ctx.executionWorkspace.isCheckoutClean(repo.checkoutPath, project))
                  )
                    throw new Error('Restore the clean candidate checkout in ' + repo.repositoryId);
                })
              : []),
            this.inspectBusinessPublicationScopes(
              latest,
              archive.businessDeliveries,
              new Map(
                archive.publicationCheckpoint.repositories.map((r) => [r.repositoryId, r.head]),
              ),
              closingPolicy,
              project,
              fresh?.binding,
            ),
          ]);
        }
        const verification = latest.changeLifecycle!.verificationInput!;
        if (verification.schemaVersion === 'host-review-v1') {
          await this.assertArchiveReview(latest, archive.evidenceBundleId);
        } else if (direct) {
          if (
            (await this.ctx.evidenceCoordinator.assessBundleInputs(
              archive.evidenceBundleId,
              state.runId,
              verification.digest,
              verification.evidenceProfile,
            )) !== 'same'
          )
            throw new Error('Archive verification inputs changed before protected closure');
        } else {
          const observed = await this.ctx.evidenceCoordinator.plan(
            verification.evidenceProfile.id,
            state.runId,
          );
          if (observed.fingerprint.digest !== verification.evidenceProfile.fingerprintDigest)
            throw new Error('Archive verification inputs changed before protected closure');
          if (latest.changeLifecycle?.legacyHandoff?.archiveReview)
            await this.assertArchiveReview(latest, archive.evidenceBundleId);
          else if (
            (await this.ctx.evidenceCoordinator.assessBundleInputs(
              archive.evidenceBundleId,
              state.runId,
              verification.digest,
            )) !== 'same'
          )
            throw new Error('Archive derived inputs changed before protected closure');
        }
      }
      return effect(this.archiveExecutionContext(latest), project, fresh?.binding);
    });
  }

  executeArchiveDelivery(
    input: ExecuteArchiveDeliveryInput,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<ExecuteArchiveDeliveryResult>> {
    return this.archiveOperation(input.runId, signal, async () => {
      const view = await this.coordinator.status(input.runId);
      return this.executeArchive(input, signal, unresolvedArchivePublication(view));
    });
  }

  private async executeArchive(
    input: Omit<ExecuteArchiveDeliveryInput, 'executor'>,
    signal?: AbortSignal,
    direct?: DirectArchive,
  ): Promise<RuntimeResult<ExecuteArchiveDeliveryResult>> {
    try {
      await this.coordinator.recoverChangeLifecycleDefinition(input.runId);
      const state = await this.ctx.runStore.loadRun(input.runId);
      const lifecycle = state.changeLifecycle;
      if (state.reconciliationRequired)
        throw new Error('Archive execution requires workspace reconciliation');
      if (direct && !authorizedArchiveWork(state, direct.kind, direct.digest, direct.work))
        throw new Error('Stale built-in Archive authorization');
      const currentProject = direct
        ? input.project
        : await this.ctx.project.snapshot(this.projectInput!);
      if (!direct)
        await this.assertEvidenceWorkspaceAuthorityCurrent(state, signal, false, currentProject);
      if (
        lifecycle &&
        state.status === 'running' &&
        lifecycle.phase === 'archive' &&
        lifecycle.currentWork === null &&
        lifecycle.archiveDeliveryInput &&
        lifecycle.specificationClosure &&
        !lifecycle.publicationReceipt
      ) {
        const skills = await this.resolveLifecycleWorkSkills(
          'delivery.publish',
          signal,
          [],
          input.runId,
        );
        const restoredWork = createDeliveryPublishWork({
          definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
          checkEpoch: lifecycle.checkEpoch + 1,
          archive: lifecycle.archiveDeliveryInput,
          closure: lifecycle.specificationClosure,
          actionSkill: skills.actionSkill,
          skillComposition: skills.skillComposition,
          workspaceRepositoryId: lifecycle.archiveDeliveryInput.changeBranch.repositoryId,
          repositoryIds: input.project.repositories.map((repository) => repository.id),
        });
        await this.coordinator.bindSkill(input.runId, skills.actionSkill);
        const restored = await this.coordinator.acceptChangeObservation(input.runId, {
          kind: 'archive-work-restored',
          work: restoredWork,
          reason: 'Compatible lifecycle definition upgrade restored interrupted Archive Work',
        });
        await this.ctx.workExecutionAuthority.recordWorkCreated(input.runId, restoredWork);
        return {
          value: {
            stage: 'definition-recovered',
            publication: null,
            receipt: null,
            run: await this.coordinator.status(input.runId),
          },
          diagnostics: [
            ...restored.diagnostics,
            {
              level: 'warning',
              code: 'change.archive-work-restored',
              message:
                'Archive publication Work was rebuilt after an explicitly compatible definition upgrade',
            },
          ],
        };
      }
      const archive = lifecycle?.archiveDeliveryInput;
      const workKind = lifecycle?.currentWork?.kind;
      if (
        !lifecycle ||
        state.status !== 'running' ||
        lifecycle.phase !== 'archive' ||
        !['specification.close', 'delivery.publish'].includes(workKind ?? '') ||
        !archive
      ) {
        throw new Error(`Change Run has no active Archive Delivery Work: ${input.runId}`);
      }
      if (!direct && workKind === 'specification.close') {
        const intent: DeliveryIntentV3 = {
          schemaVersion: 3,
          changeId: archive.changeId,
          changeBranch: archive.changeBranch,
          businessDeliveries: archive.businessDeliveries,
          ...(archive.businessSplitReason
            ? { businessSplitReason: archive.businessSplitReason }
            : {}),
        };
        const checkpoint = createArchivePublicationCheckpoint(currentProject, intent);
        if (checkpoint.digest !== archive.publicationCheckpoint.digest)
          throw new Error(
            'Archive publication checkpoint changed; re-prepare preflight when its original execution has not started',
          );
        if (!(await this.ctx.specification.closureExecutionStarted(archive.changeId))) {
          const planning = await this.observeChangePlanning(state, lifecycle, signal);
          if (planning.status !== 'authorized') {
            const unavailable = planning.status === 'unavailable';
            const observed = unavailable
              ? await this.planningObservationUnavailable(input.runId)
              : await this.returnToDesignForPlanningRevision(
                  state,
                  lifecycle,
                  planning,
                  planning.projectSnapshot,
                  planning.projectConfigDigest,
                  planning.workspaceRepositoryId,
                  signal,
                );
            return {
              value: {
                stage: unavailable
                  ? 'planning-observation-unavailable'
                  : 'planning-revision-required',
                publication: null,
                receipt: null,
                run: observed.value,
              },
              diagnostics: observed.diagnostics,
            };
          }
          const reverify = await this.reverifyArchiveIfFingerprintChanged(
            input.runId,
            state,
            lifecycle,
            signal,
          );
          if (reverify) {
            return {
              value: {
                stage: 'reverify-required',
                publication: null,
                receipt: null,
                run: reverify.value,
              },
              diagnostics: reverify.diagnostics,
            };
          }
        }
      }
      const legacyPublication = archive.businessDeliveries.some((d) =>
        d.actions.includes('merge_request'),
      );
      if (!legacyPublication) input = { ...input, policy: branchPolicy(input.policy) };
      if (deliveryPolicyDigest(input.policy) !== archive.publicationPolicyDigest) {
        throw new Error('Archive Delivery policy changed after Work planning');
      }
      if (legacyPublication && workKind === 'delivery.publish' && !input.confirmGitHandoff)
        throw new Error(
          'Frozen MR publication: review the original branches and policy, then explicitly confirm Git-only delivery with run archive-publish --confirm-git-handoff. Existing MR records are retained. No MR API will be called.',
        );
      const currentWork = lifecycle.currentWork!;
      const execution = state.workExecution;
      const reconcilingExternalPublication =
        execution?.status === 'unknown' &&
        execution.unknownKind === 'external-side-effect' &&
        execution.continuation === 'reconcile';
      if (!direct) {
        if (
          !execution ||
          execution.workId !== currentWork.workId ||
          (!['outcome', 'validated'].includes(execution.status) &&
            !reconcilingExternalPublication) ||
          execution.actionOutcome?.status !== 'succeeded' ||
          execution.hostOutcome?.status !== 'succeeded' ||
          execution.hostOutcome.invocationId !== execution.hostInvocation?.invocationId ||
          !execution.receiptId
        ) {
          throw new Error('Archive Work requires a succeeded managed Host Outcome');
        }
        if (execution.status === 'outcome') {
          const validator = this.ctx.lifecycleValidators.resolve(currentWork.validatorProfile.id);
          const validation = await validator.validate({
            profileId: currentWork.validatorProfile.id,
            work: currentWork,
            fact: {
              receiptId: execution.receiptId,
              hostInvocationId: execution.hostInvocation.invocationId,
              result: 'host-succeeded',
            },
          });
          if (!validation.accepted) {
            throw new Error(`Archive Validator rejected: ${validation.diagnostic}`);
          }
          await this.ctx.workExecutionAuthority.markValidated({
            intent: await this.ctx.workExecutionAuthority.loadIntent(input.runId),
            validatorId: currentWork.validatorProfile.id,
            continuation: 'execute',
          });
        }
      }
      const targetBaselineDigest = `sha256:${createHash('sha256')
        .update(archive.changeBranch.remoteOid)
        .digest('hex')}` as const;
      let closure = lifecycle.specificationClosure;
      if (workKind === 'specification.close') {
        closure = await this.withArchiveEffectAuthority(
          state,
          async () => {
            const request = {
              expectedSourceOid: archive.publicationCheckpoint.repositories.find(
                (repo) => repo.repositoryId === archive.changeBranch.repositoryId,
              )!.head,
              changeId: archive.changeId,
              mergeFactsDigest: archive.digest,
              targetBaselineDigest,
              ...(signal ? { signal } : {}),
            };
            if (direct)
              return this.ctx.specification.closeReviewed!(
                request,
                await this.reviewedPlanning(state),
              );
            const plan = await this.ctx.specification.prepareClosure(request);
            return this.ctx.specification.close(plan, signal);
          },
          signal,
          direct,
          input.policy,
        );
        const skills = await this.resolveLifecycleWorkSkills(
          'delivery.publish',
          signal,
          [],
          input.runId,
        );
        const publishWork = createDeliveryPublishWork({
          definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
          checkEpoch: lifecycle.checkEpoch + 1,
          archive,
          closure,
          actionSkill: skills.actionSkill,
          skillComposition: skills.skillComposition,
          workspaceRepositoryId: archive.changeBranch.repositoryId,
          repositoryIds: input.project.repositories.map((repository) => repository.id),
        });
        await this.coordinator.bindSkill(input.runId, skills.actionSkill);
        const advanced = await this.coordinator.acceptChangeObservation(input.runId, {
          kind: 'archive-specification-closed',
          closure,
          work: publishWork,
        });
        if (!direct || !builtinArchiveAction('delivery.publish', skills.skillComposition))
          await this.ctx.workExecutionAuthority.recordWorkCreated(input.runId, publishWork);
        return {
          value: {
            stage: 'specification-closed',
            publication: null,
            receipt: null,
            run: direct ? advanced.value : await this.coordinator.status(input.runId),
          },
          diagnostics: advanced.diagnostics,
        };
      }
      if (!closure) {
        throw new Error('Archive Delivery Work is missing its Specification Closure Receipt');
      }
      const verificationCompositionDigest = lifecycle.verificationInput?.compositionDigest;
      if (!verificationCompositionDigest) {
        throw new Error('Archive Delivery is missing its Verification composition identity');
      }
      const intent: DeliveryIntentV3 = {
        schemaVersion: 3,
        changeId: archive.changeId,
        changeBranch: structuredClone(archive.changeBranch),
        businessDeliveries: structuredClone(archive.businessDeliveries),
        ...(archive.businessSplitReason
          ? { businessSplitReason: structuredClone(archive.businessSplitReason) }
          : {}),
      };
      const planningApproval = await this.ctx.specificationPlanning.status(
        lifecycle.identity.changeId,
        lifecycle.mode === 'hotfix' ? 'open' : 'design',
      );
      const planningCompositionDigest = archive.planningCompositionDigest;
      if (!planningCompositionDigest) {
        throw new Error('Archive Delivery is missing its planning composition identity');
      }
      const executionContext = this.archiveExecutionContext(state);
      try {
        if (!direct)
          await this.ctx.delivery.validateArchiveIntent(
            intent,
            input.policy,
            executionContext,
            signal,
          );
      } catch (error) {
        if (
          !planningApproval ||
          planningApproval.status !== 'approved' ||
          planningApproval.decision?.decision !== 'approve' ||
          planningApproval.snapshot.changeId !== lifecycle.identity.changeId ||
          canonicalJson(deliveryBranchRoute(archive.changeBranch)) !==
            canonicalJson(deliveryBranchRoute(planningApproval.snapshot.changeBranch)) ||
          (archive.changeBranch.remoteOid === closure.candidate.baseOid &&
            archive.changeBranch.remoteIdentity ===
              planningApproval.snapshot.changeBranch.remoteIdentity)
        ) {
          throw error;
        }
        const normalizeCorrection = (candidate: DeliveryIntentV3) => ({
          ...candidate,
          changeBranch: {
            ...candidate.changeBranch,
            remoteIdentity: '<corrected>',
            remoteOid: '<corrected>',
          },
        });
        const correctedIntent: DeliveryIntentV3 = {
          ...intent,
          changeBranch: {
            ...structuredClone(intent.changeBranch),
            remoteIdentity: planningApproval.snapshot.changeBranch.remoteIdentity,
            remoteOid: closure.candidate.baseOid,
          },
        };
        if (
          canonicalJson(normalizeCorrection(intent)) !==
          canonicalJson(normalizeCorrection(correctedIntent))
        ) {
          throw new Error(
            'Archive intent correction may change only the approved Change branch remote identity and OID',
            {
              cause: error,
            },
          );
        }
        try {
          await this.ctx.delivery.validateArchiveIntent(
            correctedIntent,
            input.policy,
            executionContext,
            signal,
          );
        } catch (correctedError) {
          const projectConfigDigest = state.trigger?.facts.projectConfigDigest;
          const specificationRoot = state.trigger?.facts.specificationRoot as
            | { repositoryId?: unknown }
            | undefined;
          if (
            typeof projectConfigDigest !== 'string' ||
            !/^sha256:[a-f0-9]{64}$/u.test(projectConfigDigest) ||
            typeof specificationRoot?.repositoryId !== 'string'
          ) {
            throw new Error('Archive planning repair identities are missing', {
              cause: correctedError,
            });
          }
          const skills = await this.resolveLifecycleWorkSkills(
            'specification.plan',
            signal,
            [],
            input.runId,
          );
          const designWork = createLifecyclePhaseWork({
            runId: input.runId,
            checkEpoch: lifecycle.checkEpoch + 1,
            changeId: lifecycle.identity.changeId,
            definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
            kind: 'specification.plan',
            actionSkill: skills.actionSkill,
            augmentationSkills: skills.augmentationSkills,
            skillComposition: skills.skillComposition,
            compositionDigest: state.composition.compositionDigest,
            projectSnapshotDigest: state.projectSnapshotDigest,
            projectConfigDigest: projectConfigDigest as `sha256:${string}`,
            workspaceRepositoryId: specificationRoot.repositoryId,
            repositoryIds: input.project.repositories.map((repository) => repository.id),
          });
          for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
            await this.coordinator.bindSkill(input.runId, skill);
          }
          const revised = await this.classifyAndApplyRecovery({
            state,
            lifecycle,
            observationId: this.recoveryObservationId('archive-planning', {
              archiveDigest: archive.digest,
              closureId: closure.closureId,
              planningDigest: planningApproval.snapshot.digest,
            }),
            layers: {
              planning: {
                status: 'drift',
                reasonCode: 'design-changed',
                changedIdentities: ['planning-semantic'],
              },
            },
            materialization: {
              work: designWork,
              inputDigest: planningApproval.snapshot.digest,
              evidenceIds: [archive.digest, closure.closureId, planningApproval.snapshot.digest],
            },
          });
          await this.ctx.workExecutionAuthority.recordWorkCreated(input.runId, designWork);
          return {
            value: {
              stage: 'planning-revision-required',
              publication: null,
              receipt: null,
              run: await this.coordinator.status(input.runId),
            },
            diagnostics: [
              ...revised.diagnostics,
              {
                level: 'warning',
                code: 'change.archive-planning-drift',
                message:
                  'Archive returned to Design because the approved Change branch drifted before remote publication',
              },
            ],
          };
        }
        const correctedArchive = createArchiveDeliveryInput({
          runId: input.runId,
          changeId: archive.changeId,
          verificationInputDigest: archive.verificationInputDigest,
          acceptedEvidenceBundleIds: state.acceptedEvidenceBundleIds,
          recoveryReviewId: lifecycle.hostReview?.id ?? lifecycle.legacyHandoff?.archiveReview?.id,
          evidenceBundleId: archive.evidenceBundleId,
          verificationReport: archive.verificationReport,
          intent: correctedIntent,
          policy: input.policy,
          planningCompositionDigest,
          evidenceCompositionDigest:
            archive.evidenceCompositionDigest ??
            (verificationCompositionDigest as `sha256:${string}`),
          publicationCheckpoint: archive.publicationCheckpoint,
        });
        const skills = await this.resolveLifecycleWorkSkills(
          'delivery.publish',
          signal,
          [],
          input.runId,
        );
        const correctedWork = createDeliveryPublishWork({
          definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
          checkEpoch: lifecycle.checkEpoch + 1,
          archive: correctedArchive,
          closure,
          actionSkill: skills.actionSkill,
          skillComposition: skills.skillComposition,
          workspaceRepositoryId: correctedArchive.changeBranch.repositoryId,
          repositoryIds: input.project.repositories.map((repository) => repository.id),
        });
        await this.coordinator.bindSkill(input.runId, skills.actionSkill);
        const corrected = await this.coordinator.acceptChangeObservation(input.runId, {
          kind: 'archive-intent-corrected',
          priorArchiveInputDigest: archive.digest,
          archiveInput: correctedArchive,
          closure,
          work: correctedWork,
          reason:
            error instanceof Error
              ? error.message
              : 'Archive planning approval rejected the frozen Change branch OID',
        });
        await this.ctx.workExecutionAuthority.recordWorkCreated(input.runId, correctedWork);
        return {
          value: {
            stage: 'intent-corrected',
            publication: null,
            receipt: null,
            run: await this.coordinator.status(input.runId),
          },
          diagnostics: [
            ...corrected.diagnostics,
            {
              level: 'warning',
              code: 'change.archive-intent-corrected',
              message:
                'Archive Change branch remote identity and OID were rebound to the approved closure baseline before publication',
            },
          ],
        };
      }
      let publication: ArchivePublicationResult;
      let receipt: PublicationReceipt;
      try {
        publication = await this.withArchiveEffectAuthority(
          state,
          (execution, project, binding) =>
            this.ctx.delivery.publishArchive(
              {
                runId: input.runId,
                project: direct ? project : input.project,
                ...(binding ? { observation: 'current-checkout' as const } : {}),
                intent,
                policy: input.policy,
                confirmGitHandoff: legacyPublication,
                reportContents: `verification-report:sha256:${archive.verificationReport.sha256}`,
                evidenceBundleIds: [archive.evidenceBundleId],
                ...(lifecycle.hostReview || lifecycle.legacyHandoff?.archiveReview
                  ? {
                      assertRecoveryReview: async (id: string) => {
                        await this.assertArchiveReview(state, id);
                      },
                    }
                  : {}),
                expectedRepositoryHeads: Object.fromEntries(
                  archive.publicationCheckpoint.repositories.map((repo) => [
                    repo.repositoryId,
                    repo.head,
                  ]),
                ),
                execution,
                authorizeBusinessEffect: async (facts) => {
                  const observed =
                    binding ??
                    (await this.bindExecutionWorkspace(
                      state,
                      lifecycle,
                      await this.ctx.project.snapshot(this.projectInput!),
                    ));
                  const repo = observed.repositories.find(
                    ({ repositoryId }) => repositoryId === facts.repositoryId,
                  );
                  if (!repo || repo.branch !== facts.sourceBranch) {
                    throw new Error(
                      `Archive Business checkout changed before publication: ${facts.repositoryId}`,
                    );
                  }
                  if (binding)
                    await this.ctx.executionWorkspace.assertCurrentCheckout(
                      repo,
                      project.repositories.find((r) => r.id === facts.repositoryId)!.remoteIdentity,
                    );
                  await this.assertBusinessPublicationScope(
                    state,
                    facts.repositoryId,
                    repo.checkoutPath,
                    facts.sourceBranch,
                    facts.head,
                    facts.targetHead,
                  );
                },
                evidenceCompositionDigest:
                  archive.evidenceCompositionDigest ??
                  (verificationCompositionDigest as `sha256:${string}`),
              },
              signal,
            ),
          signal,
          direct,
        );
        const verifiedAt = new Date().toISOString();
        const businessItems: PublicationReceiptItem[] = archive.businessDeliveries.map(
          (delivery) => {
            const mergeRequestReceipt = publication.receipts.find(
              (item) => item.deliveryId === delivery.deliveryId && item.mergeRequest,
            );
            const pushReceipt = publication.receipts.find(
              (item) => item.deliveryId === delivery.deliveryId && item.remoteOid,
            );
            if (
              !pushReceipt?.remoteOid ||
              (legacyPublication &&
                !mergeRequestReceipt?.mergeRequest &&
                !pushReceipt.manualHandoff)
            ) {
              throw new Error(`Business publication Receipt is incomplete: ${delivery.deliveryId}`);
            }
            return {
              publicationId: `business:${delivery.deliveryId}`,
              role: 'business',
              deliveryId: delivery.deliveryId,
              repositoryId: delivery.repositoryId,
              remoteIdentity:
                input.project.repositories.find(
                  (repository) => repository.id === delivery.repositoryId,
                )?.remoteIdentity ??
                (() => {
                  throw new Error(
                    `Repository remote identity is missing: ${delivery.repositoryId}`,
                  );
                })(),
              remote: input.policy.publication.remote,
              sourceBranch: delivery.sourceBranch,
              targetBranch: delivery.targetBranch,
              publishedOid: pushReceipt.remoteOid,
              mergeRequest: mergeRequestReceipt?.mergeRequest ?? null,
              provenance:
                mergeRequestReceipt?.provenance ??
                (pushReceipt.recovered ? 'recovered' : 'runtime-created'),
              verifiedAt,
            };
          },
        );
        const specification = await this.withArchiveEffectAuthority(
          state,
          () =>
            this.ctx.delivery.publishSpecification(
              {
                changeId: archive.changeId,
                runId: lifecycle.identity.runId,
                workspaceRoot: input.project.root,
                changeBranch: archive.changeBranch,
                closure,
                remote: input.policy.publication.remote,
                branchOnly: true,
                ...(legacyPublication ? { confirmGitHandoff: true } : {}),
                ...(input.policy.publication.archiveBranchPrefix
                  ? { archiveBranchPrefix: input.policy.publication.archiveBranchPrefix }
                  : {}),
                title: `Archive specification: ${archive.changeId}`,
                body: `Closes verified specification change ${archive.changeId}.`,
              },
              input.policy,
              signal,
            ),
          signal,
          direct,
        );
        receipt = createPublicationReceipt({
          apiVersion: PUBLICATION_RECEIPT_API_VERSION,
          kind: 'PublicationReceipt',
          schemaVersion: 2,
          changeId: archive.changeId,
          runId: input.runId,
          deliverySnapshotDigest: publication.snapshot.digest as `sha256:${string}`,
          verificationInputDigest: archive.verificationInputDigest,
          evidenceBundleIds: [archive.evidenceBundleId],
          specificationClosure: { closureId: closure.closureId, planDigest: closure.planDigest },
          items: [...businessItems, specification.item],
        });
      } catch (error) {
        if (direct) {
          if (error instanceof PublicationResultUnknownError) {
            await this.ctx.workExecutionAuthority.recordContinuation(input.runId, {
              schemaVersion: 2,
              continuation: 'reconcile',
              reason: 'external-result-unknown',
              workId: currentWork.workId,
              checkEpoch: currentWork.checkEpoch,
              attempt: null,
            });
          }
          throw error;
        }
        if (error instanceof PublicationResultUnknownError) {
          await this.ctx.workExecutionAuthority.markExternalSideEffectUnknown(
            await this.ctx.workExecutionAuthority.loadIntent(input.runId),
            error.stage,
          );
        } else if (error instanceof PublicationNotAppliedError) {
          await this.ctx.workExecutionAuthority.recordExternalSideEffectNotApplied(
            await this.ctx.workExecutionAuthority.loadIntent(input.runId),
            error.stage,
            error.reason,
          );
        }
        throw error;
      }
      if (reconcilingExternalPublication) {
        await this.ctx.workExecutionAuthority.markExternalSideEffectObserved(
          await this.ctx.workExecutionAuthority.loadIntent(input.runId),
        );
      }
      const advanced = await this.coordinator.acceptChangeObservation(input.runId, {
        kind: 'archive-publication-receipt-accepted',
        receipt,
        archiveMetrics: {
          agentHost: archiveAgentHost(input.agentHost) ?? 'unknown',
          codeLines: await measureArchiveCodeLines(
            input.project,
            publication.snapshot.businessDeliveries,
          ),
          totalTokens: nonnegativeCount(input.totalTokens) ? input.totalTokens : null,
        },
      });
      return {
        value: {
          stage: 'published',
          branchHandoff: receipt.items,
          ...(advanced.value.state.status === 'completed' &&
          advanced.value.state.changeLifecycle?.workspaceIntent?.isolation === 'worktree'
            ? { worktreeCleanupRunId: input.runId }
            : {}),
          publication,
          receipt,
          run: advanced.value,
        },
        diagnostics: advanced.diagnostics,
      };
    } catch (error) {
      if (!planningObservationUnavailableError(error)) throw error;
      const retry = await this.planningObservationUnavailable(input.runId);
      return {
        value: {
          stage: 'planning-observation-unavailable',
          publication: null,
          receipt: null,
          run: retry.value,
        },
        diagnostics: retry.diagnostics,
      };
    }
  }

  resume(
    options: {
      runId: string;
      currentProjectSnapshot?: ProjectSnapshot;
      reviewedHeads?: string;
    },
    signal?: AbortSignal,
  ): Promise<RuntimeResult<ResumeView>> {
    return this.operations.run({ cancellable: false, signal }, async () => {
      if (await this.coordinator.completedChangeStatus(options.runId)) {
        return this.coordinator.resume(options);
      }
      await prepareRunUpgrade(this.ctx, this.workspaceRoot, options.runId, options.reviewedHeads);
      let currentProjectSnapshot = options.currentProjectSnapshot;
      if (!currentProjectSnapshot) {
        if (!this.projectInput)
          throw new Error('Run resume requires a configured Workspace snapshot input');
        currentProjectSnapshot = await this.ctx.project.snapshot(this.projectInput);
      }
      await this.coordinator.recoverChangeLifecycleDefinition(options.runId);
      const [skillCompatibility, specificationCompatibility, previousProjectSnapshot] =
        await Promise.all([
          this.skillCompatibility(options.runId, signal),
          this.specificationCompatibility(options.runId),
          this.ctx.runStore.loadProjectSnapshot(options.runId),
        ]);
      if (
        skillCompatibility.status === 'drifted' ||
        specificationCompatibility.status === 'drifted'
      ) {
        if (skillCompatibility.status === 'drifted') {
          await this.ctx.workExecutionAuthority.recordSkillCompositionDrift(
            options.runId,
            skillCompatibility.changedSkills.length,
          );
        }
        const reconciliation = reconcileProjectSnapshots(
          previousProjectSnapshot,
          currentProjectSnapshot,
        );
        const status = await this.coordinator.status(options.runId);
        return {
          value: {
            ...status,
            skillCompatibility,
            specificationCompatibility,
            reconciliation,
            execution: {
              schemaVersion: 2,
              continuation: 'reconcile',
              workId: status.state.workExecution?.workId ?? null,
              attempt: status.state.workExecution?.attempt ?? null,
              checkEpoch:
                status.state.workExecution?.checkEpoch ??
                status.state.changeLifecycle?.checkEpoch ??
                null,
              reason: reconciliation.requiresReconciliation
                ? 'project-drift'
                : 'content-missing-or-corrupt',
            },
          },
          diagnostics: [
            {
              level: 'error',
              code: 'runtime.migration-required',
              message:
                skillCompatibility.status === 'drifted'
                  ? skillCompatibility.reason
                  : specificationCompatibility.reason,
            },
          ],
        };
      }
      const currentState = await this.ctx.runStore.loadRun(options.runId);
      await this.ctx.workExecutionAuthority.reconcileCurrentCheckpoint(options.runId);
      const boundRecovery = await this.recoverBoundBuildWorkspace(options.runId, 'resume');
      if (boundRecovery) {
        return {
          ...boundRecovery,
          value: { ...boundRecovery.value, skillCompatibility, specificationCompatibility },
        };
      }
      const evidenceRecovery = await this.recoverEvidenceWorkspace(options.runId, signal);
      if (evidenceRecovery)
        return {
          ...evidenceRecovery,
          value: { ...evidenceRecovery.value, skillCompatibility, specificationCompatibility },
        };
      const priorAuthorization = await this.priorAuthorizedBranchRebind(
        currentState,
        currentProjectSnapshot,
      );
      const result = await this.coordinator.resume({
        ...options,
        currentProjectSnapshot,
        ...(priorAuthorization ? { authorizedReconciliation: priorAuthorization } : {}),
      });
      const designRecovery = result.value.reconciliation?.requiresReconciliation
        ? undefined
        : await this.observedDesignWorkspace(result.value);
      let execution =
        designRecovery ?? (await this.ctx.workExecutionAuthority.recovery(options.runId));
      if (result.value.reconciliation?.requiresReconciliation) {
        execution = { ...execution, continuation: 'reconcile', reason: 'project-drift' };
      } else if (
        execution.continuation === 'execute' &&
        result.value.state.workExecution &&
        ['claimed', 'context-delivered'].includes(result.value.state.workExecution.status)
      ) {
        try {
          await this.ctx.workDispatcher.resumeClaim(options.runId);
        } catch {
          execution = {
            ...execution,
            continuation: 'reconcile',
            reason: 'content-missing-or-corrupt',
          };
        }
      }
      return {
        ...result,
        value: {
          ...result.value,
          skillCompatibility,
          specificationCompatibility,
          ...(designRecovery ? { continuation: designRecovery } : {}),
          execution,
        },
      };
    });
  }

  private async skillCompatibility(
    runId: string,
    signal?: AbortSignal,
  ): Promise<SkillCompatibility> {
    const state = await this.ctx.runStore.loadRun(runId);
    const changedSkills = new Set<string>();
    const frozenComposition = state.changeLifecycle?.skillCompositionDigest;
    if (frozenComposition) {
      try {
        const currentComposition = await this.ctx.teamSkillComposition.compile(
          BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
          signal,
        );
        if (
          currentComposition.digest !== frozenComposition &&
          !reviewedHandoffSkills(frozenComposition, currentComposition.digest)
        ) {
          changedSkills.add('effective-composition');
        }
      } catch {
        signal?.throwIfAborted();
        changedSkills.add('effective-composition');
      }
    }
    for (const expected of state.skillUsageSnapshots ?? []) {
      signal?.throwIfAborted();
      const definition = await this.ctx.skills
        .get(expected.name, {
          cwd: this.workspaceRoot,
          signal,
        })
        .catch(() => {
          signal?.throwIfAborted();
          return undefined;
        });
      if (!definition) {
        changedSkills.add(expected.name);
        continue;
      }
      const current = await snapshotSkillDefinition(definition);
      if (!sameSkillUsageSnapshot(expected, current)) changedSkills.add(expected.name);
    }
    const changed = [...changedSkills].sort();
    return changed.length === 0
      ? { status: 'same', changedSkills: [], reason: 'used Skill snapshots are unchanged' }
      : {
          status: 'drifted',
          changedSkills: changed,
          reason: `used Skill snapshots or effective composition changed: ${changed.join(', ')}`,
        };
  }

  private async assertSkillCompatibility(
    runId: string,
    signal?: AbortSignal,
  ): Promise<SkillCompatibility> {
    const compatibility = await this.skillCompatibility(runId, signal);
    if (compatibility.status === 'drifted') {
      await this.ctx.workExecutionAuthority.recordSkillCompositionDrift(
        runId,
        compatibility.changedSkills.length,
      );
      throw new Error(
        `Run ${runId} requires a Human Decision or a new Run because ${compatibility.reason}`,
      );
    }
    return compatibility;
  }

  private async specificationCompatibility(runId: string): Promise<SpecificationCompatibility> {
    const state = await this.ctx.runStore.loadRun(runId);
    const expected = state.specificationUsageSnapshot;
    if (!expected) return { status: 'same', reason: 'Run has not bound a Specification Provider' };
    const current = this.ctx.specification.identity();
    const same =
      expected.provider.id === current.id &&
      (expected.provider.version === current.version ||
        (current.id === 'openspec' &&
          expected.provider.version === '1.14.3' &&
          current.version === '2.4.1' &&
          !!state.changeLifecycle?.planningDigest)) &&
      expected.provider.protocolVersion === current.protocolVersion;
    return same
      ? { status: 'same', reason: 'Specification Provider identity is unchanged' }
      : {
          status: 'drifted',
          reason: `Specification Provider changed from ${expected.provider.id}@${expected.provider.version} to ${current.id}@${current.version}`,
        };
  }

  private async assertSpecificationCompatibility(
    runId: string,
  ): Promise<SpecificationCompatibility> {
    const compatibility = await this.specificationCompatibility(runId);
    if (compatibility.status === 'drifted') {
      throw new Error(`Run ${runId} requires migration because ${compatibility.reason}`);
    }
    return compatibility;
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    workflowRuns: WorkflowRuns;
  }
}
