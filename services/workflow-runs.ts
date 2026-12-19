import { batchWorkTelemetry, offerReview, takeReview, resetTaskReads } from './task-observation.js';
import { recoveryPreview, type RecoveryRequest } from '../domains/runtime/task-recovery.js';
import { createHash, randomUUID } from 'node:crypto';
import { PRODUCT_VERSION } from '../platform/product/version.js';
import { measureArchiveCodeLines } from '../platform/git/archive-code-lines.js';
import { archiveAgentHost, nonnegativeCount } from '../domains/telemetry/archive-change-metrics.js';

import { Service, type Context } from '@deepseek-ai/cordis';
import {
  LifecycleHumanDecisions,
  type ReadLifecycleDecisionInput,
  type LifecycleHumanDecisionView,
} from './lifecycle-human-decisions.js';
import { openCodeArtsReview, showTerminalReview } from '../platform/process/codearts-review.js';
import type { HumanDecisionInteraction } from '../domains/change-lifecycle/human-decision.js';
import type { SkillDefinition } from '@deepseek-ai/dsh-skill';

import type { ActionOutcome, RunState, RunTriggerSnapshot } from '../domains/engine/types.js';
import type { ProjectSnapshot } from '../domains/project/types.js';
import { reconcileProjectSnapshots } from '../domains/project/snapshot.js';
import { isTrackedRuntimeOutput } from '../domains/runtime/build-workspace-recovery.js';
import type { WorkspaceSnapshotInput } from './project.js';
import { runtimeWritePathMatches } from '../domains/change-lifecycle/work-guard.js';
import {
  WorkflowRunCoordinator,
  WorkspaceBindingConflictError,
} from '../domains/runtime/workflow-runs.js';
import type { ResumeView, RunStatusView, RuntimeResult } from '../domains/runtime/types.js';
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
} from '../domains/specification/types.js';
import { assertSpecificationApprovalState } from '../domains/specification/planning-approval.js';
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
import type { PlanningAuthorityObservation } from './specification-planning.js';
import {
  createExecutionWorkspaceIntent,
  type ExecutionWorkspaceBinding,
  type ExecutionWorkspaceIntent,
  type ExecutionIsolation,
} from '../domains/change-lifecycle/build-protocol.js';
import { type ExecutionCheckoutRequest } from './execution-workspace.js';
import {
  createHostReviewInput,
  type HostReviewInput,
} from '../domains/change-lifecycle/verification-input.js';
import { approvedAcceptanceSet } from '../domains/change-lifecycle/acceptance-coverage.js';
import { assertVerifierConfig } from '../domains/project-configuration/config.js';
import { loadProjectConfig } from '../platform/project-configuration/file-config.js';
import {
  candidateFromReport,
  type CandidateReport,
  assertTaskReviewer,
} from '../domains/change-lifecycle/task-acceptance.js';
import { evidenceInputDigest } from '../domains/evidence/input-snapshot.js';
import { checkReview } from './task-observation.js';
import { createVerifyWork } from '../domains/change-lifecycle/verify-work.js';
import { type ObservedVerifyGate } from '../domains/change-lifecycle/verify-gate.js';
import type { SpecificationTask } from '../domains/specification/types.js';
import {
  createShapeScope,
  assertTaskChanges,
  candidateRepositories,
  assertCandidateHeads,
  type ShapeScope,
  isIncidentalAdvance,
  type TaskScope,
  type TaskCandidate,
} from '../domains/change-lifecycle/task-flow.js';
import { assertSpecificationTaskAcceptance } from '../domains/specification/tasks.js';
import type {
  ChangeLifecycleState,
  ChangeRunProjection,
  WorkDescriptor,
} from '../domains/change-lifecycle/transition.js';
import {
  ChangeStartBindingError,
  createChangeStartBinding,
} from '../domains/change-lifecycle/start-binding.js';
import type { DeliveryIntentV3, DeliveryPolicy } from '../domains/delivery/types.js';
import { FileResourceLeaseManager } from '../platform/runtime/resource-lease.js';
import {
  isProtectedBranch,
  normalizeProtectedBranchPatterns,
} from '../domains/delivery/branch-policy.js';
import type { WorkExecutorIdentity } from '../domains/action/types.js';
import type {
  WorkExecutionCheckpoint,
  WorkExecutionRecovery,
} from '../domains/work-execution/types.js';
import type { ArchivePublicationResult } from '../domains/delivery/service-v3.js';
import {
  type PublicationReceipt,
  type PublicationReceiptItem,
} from '../domains/delivery/publication-receipt.js';
import { lifecycleContributorSnapshot } from '../domains/change-lifecycle/contributors.js';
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
  protocol?: 'tasks-v1';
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
  isolation?: ExecutionIsolation;
  mode?: 'full' | 'hotfix';
  protectedBranches?: readonly string[];
}

function specificationRepository(state: RunState) {
  return (state.trigger?.facts.specificationRoot as { repositoryId?: string } | undefined)
    ?.repositoryId;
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

// Leave the guarded commit before applying a Shape revision or returning a retry.
class PlanningConflict extends Error {
  constructor(readonly observation: PlanningAuthorityObservation) {
    super(observation.reason);
  }
}

export class WorkflowRuns extends Service {
  static inject = [
    'actionDispatcher',
    'actionStore',
    'compositionIdentity',
    'delivery',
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
      if (input.protocol !== undefined && input.protocol !== 'tasks-v1')
        throw new Error('Unsupported Change lifecycle protocol');
      const workspaceId = input.workspaceId.trim();
      const changeId = input.changeId.trim();
      if (!workspaceId) throw new Error('Change Run Workspace id is required');
      if (!changeId) throw new Error('Change Run change id is required');
      if (!/^sha256:[a-f0-9]{64}$/u.test(input.projectConfigDigest)) {
        throw new Error('Change Run project configuration digest is invalid');
      }
      assertVerifierConfig(
        (await loadProjectConfig(this.workspaceRoot)).shared,
        input.verificationProfileId !== undefined || input.verificationProfileExplicit,
      );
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
        localOrigin: workspaceRepository.remoteIdentity,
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
      if (input.mode !== undefined)
        throw new Error('Change modes are retired. Use the default Shape.');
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
        protocol: 'tasks-v1',
        identity: {
          workspaceId,
          changeId,
          runId,
        },
      });
      lifecycle.localArchive = { status: 'pending' };
      const verifySkills = await this.resolveLifecycleWorkSkills('evidence.verify', signal);
      lifecycle.skillCompositionDigest = verifySkills.effectiveComposition.digest;
      const triggerFacts = {
        workspaceId,
        changeId,
        specificationRoot,
        targetBranch,
        protectedBranches,
        changeStartBinding,
        repositoryIds,
        projectConfigDigest: input.projectConfigDigest,
        specificationProvider: this.ctx.specification.identity(),
        ...(plannedIsolation ? { plannedIsolation } : {}),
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
        verifySkills.effectiveComposition.works.flatMap((work) =>
          work.layers.map((layer) => [layer.skill.name, layer.skill] as const),
        ),
      );
      for (const skill of frozenSkills.values()) {
        await this.coordinator.bindSkill(runId, skill);
      }
      await batchWorkTelemetry(() =>
        this.ctx.workExecutionAuthority.recordSkillComposition(
          runId,
          verifySkills.effectiveComposition,
        ),
      );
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
      const diagnostics = started.diagnostics;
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
      if (status.state.changeLifecycle && status.state.changeLifecycle.protocol !== 'tasks-v1')
        return status;
      return {
        ...status,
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

  async claimWork(input: WorkClaimRequest) {
    const state = await this.ctx.runStore.loadRun(input.runId);
    if (state.status === 'manually_ended')
      throw new Error('Manually ended Run cannot dispatch Work');
    const lifecycle = state.changeLifecycle;
    if (!lifecycle || lifecycle.protocol !== 'tasks-v1' || lifecycle.legacyHandoff)
      throw new Error('Read-only historical Run. Use 1.3.0 to finish it.');
    if (
      lifecycle.phase !== 'verify' ||
      lifecycle.currentWork?.kind !== 'evidence.verify' ||
      !lifecycle.candidate ||
      !lifecycle.scope
    )
      throw new Error('Only an active Verify task can be claimed');

    assertTaskReviewer(
      !!lifecycle.scope?.requireIndependentReview,
      lifecycle.candidate,
      input.executor.runnerId,
    );
    if (!takeReview(input.runId, state.stateVersion, lifecycle.currentWork.workId)) {
      resetTaskReads();
      await this.checkReviewedHeads(
        lifecycle.scope,
        lifecycle.candidate,
        await this.taskBinding(state, lifecycle.scope.intent, !lifecycle.localArchive),
        specificationRepository(state),
      );
      const planning = await this.observeChangePlanning(state, lifecycle);
      if (planning.status !== 'authorized') {
        throw new Error(planning.reason);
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
      throw new Error('No pending Shape decision for this Run');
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

  private approvedStrategyDigest(lifecycle: ChangeLifecycleState) {
    if (!lifecycle.scope) throw new Error('Missing approved Shape scope');
    return lifecycle.scope.digest;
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
    const approvalPhase = 'design';
    const base = await this.loadChangePlanningBase(state, lifecycle, approvalPhase);
    const context = {
      projectSnapshot: base.projectSnapshot,
      projectConfigDigest: base.projectConfigDigest,
      workspaceRepositoryId: base.workspaceRepositoryId,
    };
    const buildStrategyDigest = this.approvedStrategyDigest(lifecycle);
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
      const binding = await this.taskBinding(state, intent, false);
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
      const base = await this.loadChangePlanningBase(state, lifecycle, approvalPhase);
      const source = binding.repositories.find(
        (r) => r.repositoryId === base.workspaceRepositoryId,
      );
      const remoteIdentity = base.projectSnapshot.repositories.find(
        (r) => r.id === base.workspaceRepositoryId,
      )?.remoteIdentity;
      if (
        !source ||
        !remoteIdentity ||
        isProtectedBranch(source.branch, frozenProtectedBranches(state))
      )
        throw new Error('Shape requires the registered workspace on a non-protected branch');
      const changeBranch = {
        repositoryId: base.workspaceRepositoryId,
        sourceBranch: source.branch,
        localHead: source.head,
        targetBranch: base.targetBranch,
        remoteIdentity,
      };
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

  private async taskBinding(
    state: RunState,
    intent: ExecutionWorkspaceIntent,
    refreshOrigin = true,
  ) {
    const git = this.ctx.executionWorkspace;
    if (
      git.bindShape &&
      this.projectInput &&
      !state.reconciliationRequired &&
      intent.isolation !== 'worktree'
    ) {
      const [project, config] = await Promise.all([
        this.ctx.runStore.loadProjectSnapshot(state.runId),
        loadProjectConfig(this.workspaceRoot),
      ]);
      if ('sha256:' + config.effectiveDigest !== state.trigger?.facts.projectConfigDigest)
        throw new Error(
          'Project policies changed. Restore the approved constraints before continuing.',
        );
      return git.bindShape(
        this.projectInput,
        { intent, project, checkouts: this.executionCheckouts(state) },
        refreshOrigin,
      );
    }
    return (await this.taskWorkspace(state, intent)).binding;
  }

  private async taskWorkspace(state: RunState, intent: ExecutionWorkspaceIntent) {
    if (!this.projectInput || state.reconciliationRequired)
      throw new Error('Restore the registered workspace before continuing Tasks');
    const previous = await this.ctx.runStore.loadProjectSnapshot(state.runId);
    const [{ project, binding }, config] = await Promise.all([
      this.reviewedWorkspace(state, intent, previous),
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
    return { binding, project };
  }

  private async incidentalAdvances(
    scope: ShapeScope,
    binding: ExecutionWorkspaceBinding,
    workspaceId: string | undefined,
    heads: TaskCandidate['commits'],
    message: string,
  ) {
    if (binding.localDigest !== scope.binding.localDigest) throw new Error(message);
    const git = this.ctx.executionWorkspace;
    const changed = candidateRepositories(scope, binding, workspaceId).filter(
      (r) => !heads.some((c) => c.repositoryId === r.repositoryId && c.head === r.head),
    );
    await Promise.all(
      changed.map(async (repo) => {
        const base = heads.find((c) => c.repositoryId === repo.repositoryId);
        if (
          !base ||
          !(await git.isAncestor(repo.checkoutPath, base.head, repo.head)) ||
          !isIncidentalAdvance(
            scope,
            repo.repositoryId,
            await git.commitPaths(repo.checkoutPath, base.head, repo.head),
          )
        )
          throw new Error(message);
      }),
    );
    return changed.map(({ repositoryId, head }) => ({ repositoryId, head }));
  }

  private async checkReviewedHeads(
    scope: ShapeScope,
    candidate: TaskCandidate,
    binding: ExecutionWorkspaceBinding,
    workspaceId?: string,
  ) {
    const advances = await this.incidentalAdvances(
      scope,
      binding,
      workspaceId,
      candidate.commits,
      'Candidate HEAD changed since review',
    );
    assertCandidateHeads(
      scope,
      candidate,
      binding,
      workspaceId,
      new Set(advances.map((c) => c.repositoryId)),
    );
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
    return this.coordinator.acceptChangeObservation(runId, async (latest) => {
      const current = latest.changeLifecycle;
      if (
        !current ||
        latest.status !== 'waiting' ||
        current.phase !== 'shape' ||
        current.revision !== lifecycle.revision ||
        current.checkEpoch !== lifecycle.checkEpoch ||
        current.waitCondition?.waitId !== wait.waitId ||
        current.scope?.digest !== scope.digest
      )
        throw new Error('Shape proposal changed');
      resetTaskReads();
      const binding = await this.taskBinding(latest, scope.intent, !current.localArchive);
      const implementationBases = await this.incidentalAdvances(
        scope,
        binding,
        specificationRepository(latest),
        scope.binding.repositories,
        'Reconfirm Shape for changed repository or branch',
      );
      const { approval, validation, reused } =
        await this.ctx.specificationPlanning.assertCurrentProposal(
          changeId,
          approvalPhase,
          requestId,
          proposalDigest,
          undefined,
          signal,
        );
      if (
        approval.snapshot.buildStrategyDigest !== scope.digest ||
        approval.snapshot.planningManifestDigest !== inputDigest
      )
        throw new Error('Shape scope or approval changed');
      if (
        !reused &&
        current.tasks &&
        canonicalJson((await this.ctx.specification.tasks(changeId, signal)).tasks) !==
          canonicalJson(current.tasks)
      )
        throw new Error('Design task projection changed before phase acceptance');
      signal?.throwIfAborted();
      // The decision is durable first. A restart can resume it through this same guarded path.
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
        return {
          observation: {
            kind: 'shape-revision',
            expectedRevision: lifecycle.revision,
            reason: decided.status,
          },
        };
      const approvalHash = decided.decision?.approvalHash;
      if (!approvalHash) throw new Error('Missing Shape decision');
      return {
        observation: {
          kind: 'shape-approved',
          ...(implementationBases.length ? { implementationBases } : {}),
          requestId,
          proposalDigest,
          inputDigest,
          evidenceIds: [validation.validationDigest, approvalHash],
        },
        acceptance: {
          expectedRevision: lifecycle.revision,
          expectedCheckEpoch: lifecycle.checkEpoch,
          expectedWorkId: lifecycle.currentWork?.workId ?? null,
          expectedWaitId: wait.waitId,
          snapshot: {
            schemaVersion: 1,
            changeId,
            provider: validation.provider,
            validationDigest: validation.validationDigest,
          },
        },
      };
    });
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
      candidateRepositories(lifecycle.scope!, binding, root?.repositoryId).map(async (repo) => {
        if (!lifecycle.localArchive || !git.pendingTaskPaths) {
          if (await git.isCheckoutClean(repo.checkoutPath, project)) return;
          throw new Error('Restore the clean candidate checkout in ' + repo.repositoryId);
        }
        const base =
          lifecycle.implementationBases?.find((c) => c.repositoryId === repo.repositoryId) ??
          lifecycle.scope!.binding.repositories.find((r) => r.repositoryId === repo.repositoryId)!;
        const workspace = root?.repositoryId === repo.repositoryId;
        const scopes = lifecycle
          .scope!.writeScopes.filter((s) => s.repositoryId === repo.repositoryId)
          .flatMap((s) => s.paths);
        const declared = scopes.filter((p) => p !== '**');
        const changeDir = 'openspec/changes/' + lifecycle.identity.changeId + '/';
        const dirty = await git.pendingTaskPaths(
          repo.checkoutPath,
          project?.repositories.find((r) => r.path === repo.checkoutPath)?.worktree.dirty,
          scopes.includes('**')
            ? undefined
            : [
                ...declared,
                ...(workspace ? ['openspec/config.yaml', changeDir, 'openspec/specs'] : []),
              ],
        );
        if (!dirty.length) return;
        const candidate =
          base.head === repo.head
            ? []
            : await git.commitPaths(repo.checkoutPath, base.head, repo.head);
        const matchingDocuments =
          workspace &&
          dirty.some((file) => file.startsWith(changeDir)) &&
          (await this.ctx.specification.matchesApprovedPlan?.(await this.reviewedPlanning(state)));
        const affectedCapabilities =
          workspace && dirty.some((file) => file.startsWith('openspec/specs/'))
            ? (await this.reviewedPlanning(state)).affectedCapabilities
            : [];
        const affected = dirty.filter((file) => {
          if (
            matchingDocuments &&
            file.startsWith(changeDir) &&
            /^(?:proposal|design|tasks)\.md$|^specs\/[^/]+\/spec\.md$/u.test(
              file.slice(changeDir.length),
            )
          )
            return false;
          if (workspace && pending.includes(file)) return false;
          return (
            candidate.includes(file) ||
            declared.some((pattern) => runtimeWritePathMatches(pattern, file)) ||
            (workspace &&
              (file === 'openspec/config.yaml' ||
                file.startsWith('openspec/changes/' + lifecycle.identity.changeId + '/') ||
                affectedCapabilities.some((id) => file.startsWith('openspec/specs/' + id + '/'))))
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
    { binding, project }: ReviewedWorkspace,
  ) {
    const lifecycle = state.changeLifecycle;
    if (!lifecycle?.scope) throw new Error('No approved Shape');
    const { scope } = lifecycle;
    const workspaceId = specificationRepository(state);
    const taskFile = `openspec/changes/${lifecycle.identity.changeId}/tasks.md`;
    assertCandidateHeads(scope, candidate, binding, workspaceId);
    await this.assertTaskFiles(state, binding, project);
    const git = this.ctx.executionWorkspace;
    await Promise.all(
      candidateRepositories(scope, binding, workspaceId).map(async (repo) => {
        const base =
          lifecycle.implementationBases?.find((c) => c.repositoryId === repo.repositoryId) ??
          scope.binding.repositories.find((item) => item.repositoryId === repo.repositoryId)!;
        if (base.head === repo.head) return;
        if (!(await git.isAncestor(repo.checkoutPath, base.head, repo.head)))
          throw new Error('Unauthorized candidate HEAD in ' + repo.repositoryId);
        const paths = await git.commitPaths(repo.checkoutPath, base.head, repo.head);
        // The planning authority checked immediately after this step compares task
        // semantics independently of checkbox state. Never exempt other paths.
        if (
          !paths.length &&
          !scope.writeScopes.some((item) => item.repositoryId === repo.repositoryId)
        )
          throw new Error('Unauthorized candidate HEAD in ' + repo.repositoryId);
        assertTaskChanges(
          scope,
          repo.repositoryId,
          repo.repositoryId === workspaceId ? paths.filter((file) => file !== taskFile) : paths,
        );
        const policy = this.ctx.repositoryInputPolicies.current();
        const runtime = paths.filter((file) => isTrackedRuntimeOutput(policy, file));
        if (runtime.length)
          throw new BuildConfigureObservationError(
            'change.build-tracked-runtime-output',
            'Candidate changed Runtime output paths in ' +
              repo.repositoryId +
              ': ' +
              runtime.slice(0, 20).join(', '),
          );
      }),
    );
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
      throw new Error('Read-only historical Run. Use 1.3.0 to finish it.');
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
        ? candidateRepositories(
            lifecycle.scope,
            await this.taskBinding(state, lifecycle.scope.intent),
            specificationRepository(state),
          ).map(({ repositoryId, head }) => ({ repositoryId, head }))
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
            await this.settleVerify({ runId }, undefined, {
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
      if (lifecycle.phase !== 'build') {
        if (
          'candidate' in input &&
          lifecycle.candidate &&
          canonicalJson(lifecycle.candidate) === canonicalJson(input.candidate)
        )
          return { value: await this.coordinator.status(runId), diagnostics: [] };
        throw new Error('Stale Build candidate');
      }
      if (input.expectedRevision !== lifecycle.revision) throw new Error('Stale Build candidate');
      const { workspaceRepositoryId } = await this.loadChangePlanningBase(
        state,
        lifecycle,
        'design',
      );
      try {
        return await this.prepareTaskReview(state, workspaceRepositoryId, input, signal);
      } catch (error) {
        if (!(error instanceof PlanningConflict) || error.observation.status !== 'invalid')
          throw error;
        return this.coordinator.acceptChangeObservation(runId, {
          kind: 'shape-revision',
          expectedRevision: lifecycle.revision,
          reason: error.observation.reason,
        });
      }
    });
  }

  private async prepareTaskReview(
    state: RunState,
    workspaceRepositoryId: string,
    input: SubmitCandidateInput,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    const { runId } = state;
    const lifecycle = state.changeLifecycle!;
    const config = await loadProjectConfig(this.workspaceRoot);
    assertVerifierConfig(config.shared);
    const skills = await this.resolveLifecycleWorkSkills('evidence.verify', signal, [], runId);
    for (const skill of [skills.actionSkill, ...skills.augmentationSkills]) {
      const frozen = state.skillUsageSnapshots?.find((s) => s.name === skill.name);
      if (!frozen || !sameSkillUsageSnapshot(frozen, skill))
        await this.coordinator.bindSkill(runId, skill);
    }
    const advanced = await this.coordinator.acceptChangeObservation(runId, async (latest) => {
      const current = latest.changeLifecycle;
      if (
        current?.phase !== 'build' ||
        current.revision !== lifecycle.revision ||
        !current.scope ||
        !current.tasks
      )
        throw new Error('Build candidate changed before Verify');
      resetTaskReads();
      const workspace = await this.taskWorkspace(latest, current.scope.intent);
      const candidate =
        'candidate' in input
          ? input.candidate
          : candidateFromReport(
              current.tasks,
              input,
              candidateRepositories(current.scope, workspace.binding, workspaceRepositoryId).map(
                ({ repositoryId, head }) => ({ repositoryId, head }),
              ),
            );
      if (!candidate || !Array.isArray(candidate.taskIds) || !Array.isArray(candidate.commits))
        throw new Error('Provide candidate.taskIds and candidate.commits for this Build revision');
      const tasks = current.tasks;
      await this.assertTaskCandidate(latest, candidate, workspace);
      const authority = await this.observeChangePlanning(latest, current, signal);
      if (authority.status !== 'authorized') throw new PlanningConflict(authority);
      const verificationInput = createHostReviewInput({
        runId,
        checkEpoch: lifecycle.checkEpoch + 1,
        tasks,
        candidateDigest: evidenceInputDigest(candidate),
        projectConfigDigest: `sha256:${config.effectiveDigest}`,
        compositionDigest: state.composition.compositionDigest,
      });
      const work = createVerifyWork({
        definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
        checkEpoch: verificationInput.checkEpoch,
        verification: verificationInput,
        actionSkill: skills.actionSkill,
        augmentationSkills: skills.augmentationSkills,
        skillComposition: skills.skillComposition,
        workspaceRepositoryId,
        repositoryIds: candidateRepositories(
          current.scope,
          workspace.binding,
          workspaceRepositoryId,
        ).map(({ repositoryId }) => repositoryId),
      });
      await this.assertReviewPolicy(latest, verificationInput);
      return {
        observation: {
          kind: 'tasks-submitted',
          expectedRevision: lifecycle.revision,
          candidate,
          verificationInput,
          work,
        },
      };
    });
    const work = advanced.value.changeLifecycle?.currentWork;
    if (!work) throw new Error('Verify work was not created');
    await this.ctx.workExecutionAuthority.recordWorkCreated(runId, work);
    const value = await this.coordinator.status(runId);
    if (
      value.changeLifecycle?.currentWork?.workId === work.workId &&
      value.changeLifecycle.revision === lifecycle.revision + 1
    )
      offerReview(runId, value.state.stateVersion, work.workId);
    return { ...advanced, value };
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
    const previous = await this.ctx.runStore.loadProjectSnapshot(state.runId);
    const { project: current, binding: observed } =
      project && binding
        ? { project, binding }
        : await this.reviewedWorkspace(state, undefined, previous);
    if (lifecycle.protocol === 'tasks-v1') {
      if (
        !lifecycle.scope ||
        !lifecycle.candidate ||
        reconcileProjectSnapshots(previous, current).requiresReconciliation
      )
        throw new Error('Missing or changed Shape workspace');
      await this.checkReviewedHeads(
        lifecycle.scope,
        lifecycle.candidate,
        observed,
        specificationRepository(state),
      );
    }
    if (checkPlanning) {
      const planning = await this.observeChangePlanning(state, lifecycle, signal);
      if (planning.status !== 'authorized') throw new PlanningConflict(planning);
      if (!lifecycle.specificationClosure) await this.assertTaskFiles(state, observed, current);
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
    if (
      !lifecycle ||
      lifecycle.phase !== 'verify' ||
      state.status !== 'running' ||
      state.reconciliationRequired
    )
      return null;
    if (lifecycle.protocol !== 'tasks-v1')
      throw new Error('Read-only historical Run. Use 1.3.0 to finish it.');
    const planning = await this.observeChangePlanning(state, lifecycle, signal);
    return this.handleVerifyPlanning(runId, lifecycle.revision, planning);
  }

  private async handleVerifyPlanning(
    runId: string,
    revision: number,
    planning: PlanningAuthorityObservation,
  ) {
    if (planning.status === 'unavailable') return this.planningObservationUnavailable(runId);
    if (planning.status === 'invalid')
      return this.coordinator.acceptChangeObservation(runId, {
        kind: 'shape-revision',
        expectedRevision: revision,
        reason: planning.reason,
      });
    return null;
  }
  async next(
    runId: string,
    confirmations: ReadonlySet<string> = new Set(),
    signal?: AbortSignal,
  ): Promise<RuntimeResult<RunStatusView>> {
    if (await this.coordinator.completedChangeStatus(runId)) {
      return this.coordinator.next(runId, confirmations);
    }
    const initial = await this.ctx.runStore.loadRun(runId);
    if (
      initial.changeLifecycle &&
      (initial.changeLifecycle.protocol !== 'tasks-v1' || initial.changeLifecycle.legacyHandoff)
    )
      throw new Error('Read-only historical Run. Use 1.3.0 to finish it.');
    await this.coordinator.recoverChangeLifecycleDefinition(runId);
    await this.ctx.workExecutionAuthority.reconcileCurrentCheckpoint(runId);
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
      const verified = await this.settleVerify({ runId }, signal);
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
    const evidenceRecovery = await this.recoverEvidenceWorkspace(runId, signal);
    if (evidenceRecovery) return evidenceRecovery;
    const operation = this.operations.run<RuntimeResult<RunStatusView>>(
      { cancellable: false, signal },
      async () => {
        const state = await this.ctx.runStore.loadRun(runId);
        const active = state.changeLifecycle?.currentWork;
        const pending = state.workExecution;
        const taskOutcome = active?.kind === 'evidence.verify';
        if (
          state.status === 'running' &&
          active &&
          taskOutcome &&
          pending?.status === 'submitted' &&
          pending.workId === active.workId &&
          pending.checkEpoch === active.checkEpoch &&
          pending.pendingSubmission?.outcome.status === 'succeeded' &&
          pending.pendingSubmission.rawPayload === undefined
        ) {
          await this.ctx.managedWorkExecutor.resumePendingOutcome(runId, pending);
          if (taskOutcome) return { value: await this.coordinator.status(runId), diagnostics: [] };
        }
        if (state.changeLifecycle)
          return { value: await this.coordinator.status(runId), diagnostics: [] };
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
    return operation;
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

  verifyChange(
    input: VerifyChangeRunInput,
    signal?: AbortSignal,
  ): Promise<RuntimeResult<VerifyChangeRunResult>> {
    return this.settleVerify(input, signal);
  }

  private settleVerify(
    input: VerifyChangeRunInput,
    signal?: AbortSignal,
    recovery?: { receiptId: string; revision: number },
  ): Promise<RuntimeResult<VerifyChangeRunResult>> {
    return this.operations.run({ cancellable: false, signal }, async () => {
      const state = await this.ctx.runStore.loadRun(input.runId);
      const blocked = (result: RuntimeResult<RunStatusView>) => ({
        value: {
          attemptId: input.attemptId ?? '',
          bundleId: null,
          gate: 'blocked' as const,
          run: result.value,
        },
        diagnostics: result.diagnostics,
      });
      // Successful reviews check the live plan inside the final guarded write.
      // Failed reviews can enter rework without that write, so still check here.
      if (state.workExecution?.actionOutcome?.status !== 'succeeded') {
        const observed = await this.recoverEvidenceWorkspace(input.runId, signal);
        if (observed) return blocked(observed);
      }
      const lifecycle = state.changeLifecycle;
      if (!lifecycle) throw new Error(`Run is not a Change Run: ${input.runId}`);
      if (
        recovery &&
        (recovery.revision !== lifecycle.revision ||
          recovery.receiptId !== state.workExecution?.receiptId)
      )
        throw new Error('Stale recovery review');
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
      const validator =
        execution.status === 'outcome'
          ? this.ctx.lifecycleValidators.optional(current.currentWork.validatorProfile.id)
          : undefined;
      if (validator) {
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
        checkReview({
          candidate: current.candidate,
          independent: !!current.scope?.requireIndependentReview,
          runner: execution.hostInvocation?.executor?.runnerId ?? execution.hostInvocation?.host.id,
          result: review,
          digest: verification.digest,
          criteria: verification.acceptanceCriteria.map((c) => c.acceptanceId),
        });
        const id = 'review-' + execution.receiptId;
        try {
          const accepted = await this.coordinator.acceptChangeObservation(
            input.runId,
            {
              kind: 'tasks-reviewed',
              expectedRevision: current.revision,
              workId: work.workId,
              inputDigest: verification.digest,
              review: { id, inputDigest: verification.digest },
            },
            {
              reobserve: async (latest) => {
                if (
                  !latest.workExecution ||
                  latest.workExecution.receiptId !== execution.receiptId ||
                  latest.changeLifecycle?.verificationInput?.digest !== verification.digest ||
                  (validator || execution.status === 'validated'
                    ? latest.workExecution.status !== 'validated' ||
                      latest.workExecution.validatorId !== work.validatorProfile.id
                    : latest.workExecution.status !== 'outcome') ||
                  latest.workExecution.hostInvocation?.invocationId !==
                    execution.hostInvocation?.invocationId ||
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
        } catch (error) {
          if (!(error instanceof PlanningConflict)) throw error;
          const result = await this.handleVerifyPlanning(
            input.runId,
            current.revision,
            error.observation,
          );
          if (!result) throw error;
          return blocked(result);
        }
      }
      throw new Error('A tasks-v1 review is required');
    });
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

  private archiveOperation<T>(
    runId: string,
    signal: AbortSignal | undefined,
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.operations.run({ cancellable: false, signal }, () =>
      this.archiveLeases.withLease(`archive-run:${runId}`, operation),
    );
  }

  private async reviewedWorkspace(
    state: RunState,
    intent = state.changeLifecycle?.workspaceIntent,
    registration?: ProjectSnapshot,
  ): Promise<ReviewedWorkspace> {
    if (!intent || !this.projectInput) throw new Error('Missing approved task workspace');
    const workspace = this.ctx.executionWorkspace;
    if (workspace.observeWorkspace)
      return workspace.observeWorkspace(
        this.projectInput,
        { intent, checkouts: this.executionCheckouts(state) },
        state.changeLifecycle?.localArchive && intent.isolation !== 'worktree'
          ? registration
          : undefined,
      );
    const project = await this.ctx.project.snapshot(this.projectInput);
    return { project, binding: await this.bindExecutionWorkspaceIntent(state, intent, project) };
  }

  private async reviewedPlanning(state: RunState) {
    const lifecycle = state.changeLifecycle!;
    const phase = 'design';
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
      approval.snapshot.buildStrategyDigest !== this.approvedStrategyDigest(lifecycle)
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
        if (current.hostReview.inputDigest !== current.verificationInput.digest)
          throw new Error('Approved review does not match the current input');
        await this.assertReviewPolicy(latest, current.verificationInput);
        const approval = await this.reviewedPlanning(latest);
        const { project, binding } = await this.reviewedWorkspace(
          latest,
          undefined,
          await this.ctx.runStore.loadProjectSnapshot(latest.runId),
        );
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
        const bases = [
          ...(current.implementationBases ?? []),
          ...current.scope.binding.repositories,
        ];
        const changed = candidateRepositories(current.scope, binding, source.repositoryId).flatMap(
          (r) => {
            const base = bases.find((b) => b.repositoryId === r.repositoryId)!;
            const head = current.candidate!.commits.find(
              (c) => c.repositoryId === r.repositoryId,
            )!.head;
            return head === base.head
              ? []
              : [{ repositoryId: r.repositoryId, head, remoteTargetOid: base.head }];
          },
        );
        return {
          clearCheckpoint,
          kind: 'tasks-archived' as const,
          expectedRevision: current.revision,
          reviewId,
          ...archived,
          archiveMetrics: {
            agentHost: archiveAgentHost(input.agentHost) ?? ('unknown' as const),
            codeLines: await measureArchiveCodeLines(project, changed, 'verified-ancestor'),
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
      const initial = await this.ctx.runStore.loadRun(options.runId);
      if (initial.changeLifecycle && initial.changeLifecycle.protocol !== 'tasks-v1')
        throw new Error('Read-only historical Run. Use 1.3.0 to finish it.');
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
      await this.ctx.workExecutionAuthority.reconcileCurrentCheckpoint(options.runId);
      const evidenceRecovery = await this.recoverEvidenceWorkspace(options.runId, signal);
      if (evidenceRecovery)
        return {
          ...evidenceRecovery,
          value: { ...evidenceRecovery.value, skillCompatibility, specificationCompatibility },
        };
      const result = await this.coordinator.resume({
        ...options,
        currentProjectSnapshot,
      });
      let execution = await this.ctx.workExecutionAuthority.recovery(options.runId);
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
        if (currentComposition.digest !== frozenComposition) {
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
