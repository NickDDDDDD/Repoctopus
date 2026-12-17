import {
  recoveryCommit,
  recoveryReplay,
  type RecoveryRequest,
  type recoveryPreview,
} from './legacy-recovery.js';
import { hasReviewedHandoffSource, upgradeBoundInstructions } from './design-upgrade.js';
import { compareRunCompositions, executionOrigin, retainsTaskComposition } from './run-upgrade.js';
import { createHash, randomUUID } from 'node:crypto';

import { decide, recordOutcome, startRun } from '../engine/loop.js';
import type { ActionOutcome, EngineAction, RunState, RunTriggerSnapshot } from '../engine/types.js';
import { hashProjectSnapshot, reconcileProjectSnapshots } from '../project/snapshot.js';
import { hashWorkflowDefinition } from '../workflow-contract/hash.js';
import {
  advanceRuntimeOutputCleanupCheckpoint,
  canAcceptBuildRuntimeCleanup,
  hasRejectedStaleBuildInputOutcome,
  isRuntimeOutputCleanupConflict,
  type BuildWorkspaceRecovery,
  type RuntimeOutputCleanupProof,
} from './build-workspace-recovery.js';
import type { EvidenceWorkspaceRecovery } from './evidence-workspace-recovery.js';
import type { ProjectReconciliation, ProjectSnapshot } from '../project/types.js';
import type {
  DesktopActivationFact,
  TrajectoryEvent,
  TrajectoryEventType,
} from '../trajectory/types.js';
import type { WorkflowPackage } from '../workflow-contract/types.js';
import type { CompositionIdentitySnapshot } from '../composition/types.js';
import { sameSkillUsageSnapshot, type SkillUsageSnapshot } from '../skill/types.js';
import type { SpecificationUsageSnapshot } from '../specification/types.js';
import type {
  ResumeView,
  RunStatusView,
  RuntimeDiagnostic,
  RuntimeResult,
  TelemetryPort,
  WorkflowSourcePort,
  EvidenceGatePort,
  RunStorePort,
} from './types.js';
import { requireSatisfiedEvidenceGate } from './evidence-guard.js';
import { canonicalJson } from '../workflow-contract/canonical.js';
import {
  BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
  recoverChangeLifecycleSnapshot,
} from '../change-lifecycle/definition.js';
import {
  applyLifecycleRecoveryDecision,
  evolveChangeLifecycle,
  projectChangeRun,
  type LifecycleRecoveryMaterialization,
  type ChangeLifecycleObservation,
  type ChangeLifecycleSnapshot,
  type ChangeLifecycleState,
  type WorkDescriptor,
} from '../change-lifecycle/transition.js';
import type { RecoveryDecision } from './recovery.js';
import {
  isCompletedChangeRun,
  projectCommittedContinuation,
  projectLifecycleNextActions,
} from '../change-lifecycle/continuation.js';
import {
  compareLifecycleContributorSnapshots,
  type LifecycleContributorSnapshot,
} from '../change-lifecycle/contributors.js';
import {
  projectReconciliationDigest,
  type AuthorizedProtectedBranchRebind,
} from './authorized-rebind.js';

export interface StartWorkflowRunOptions {
  workflow: WorkflowPackage;
  projectSnapshot: ProjectSnapshot;
  runId?: string;
  workflowSource?: string;
  trigger?: RunTriggerSnapshot;
  changeLifecycle?: ChangeLifecycleSnapshot;
}

export type IdempotentStartWorkflowRunOptions = StartWorkflowRunOptions & { runId: string };

interface BuildRuntimeOutputCleanup {
  proof: RuntimeOutputCleanupProof;
  work: WorkDescriptor;
  reobserve: (state: RunState) => Promise<void>;
}

export interface IdempotentStartWorkflowRunResult {
  disposition: 'started' | 'resumed';
  status: RunStatusView;
}

export class RunIdentityConflictError extends Error {
  readonly code: string = 'runtime.run-identity-conflict';

  constructor(runId: string, field: string) {
    super(`Run identity conflict for ${runId}: ${field} changed`);
    this.name = 'RunIdentityConflictError';
  }
}

export class WorkspaceBindingConflictError extends RunIdentityConflictError {
  override readonly code = 'runtime.workspace-binding-conflict';

  constructor(runId: string) {
    super(runId, 'workspace binding');
    this.name = 'WorkspaceBindingConflictError';
  }
}

function stableEventId(...parts: string[]): string {
  return createHash('sha256').update(parts.join(':')).digest('hex');
}

function lifecycleState(snapshot: ChangeLifecycleSnapshot): ChangeLifecycleState {
  return {
    schemaVersion: snapshot.schemaVersion,
    ...(snapshot.protocol ? { protocol: snapshot.protocol } : {}),
    ...(snapshot.localArchive ? { localArchive: structuredClone(snapshot.localArchive) } : {}),
    ...(snapshot.hostReview ? { hostReview: structuredClone(snapshot.hostReview) } : {}),
    ...(snapshot.scope ? { scope: structuredClone(snapshot.scope) } : {}),
    ...(snapshot.rework ? { rework: structuredClone(snapshot.rework) } : {}),
    ...(snapshot.candidate ? { candidate: structuredClone(snapshot.candidate) } : {}),
    identity: structuredClone(snapshot.identity),
    definition: structuredClone(snapshot.definition),
    ...(snapshot.skillCompositionDigest
      ? { skillCompositionDigest: snapshot.skillCompositionDigest }
      : {}),
    revision: snapshot.revision,
    checkEpoch: snapshot.checkEpoch,
    phase: snapshot.phase,
    ...(snapshot.mode ? { mode: snapshot.mode } : {}),
    currentWork: structuredClone(snapshot.currentWork),
    waitCondition: structuredClone(snapshot.waitCondition),
    blocker: structuredClone(snapshot.blocker),
    ...(snapshot.tasks ? { tasks: structuredClone(snapshot.tasks) } : {}),
    ...(snapshot.workspaceIntent
      ? { workspaceIntent: structuredClone(snapshot.workspaceIntent) }
      : {}),
    ...(snapshot.buildProtocol ? { buildProtocol: structuredClone(snapshot.buildProtocol) } : {}),
    ...(snapshot.strategyProposal
      ? { strategyProposal: structuredClone(snapshot.strategyProposal) }
      : {}),
    ...(snapshot.strategyRevisionRequest
      ? { strategyRevisionRequest: structuredClone(snapshot.strategyRevisionRequest) }
      : {}),
    ...(snapshot.openApprovalDigest ? { openApprovalDigest: snapshot.openApprovalDigest } : {}),
    ...(snapshot.openApprovalInvalidated ? { openApprovalInvalidated: true } : {}),
    ...(snapshot.planningDigest ? { planningDigest: snapshot.planningDigest } : {}),
    ...(snapshot.adoptedCompletionClaimDigest
      ? { adoptedCompletionClaimDigest: snapshot.adoptedCompletionClaimDigest }
      : {}),
    ...(snapshot.verificationInput
      ? { verificationInput: structuredClone(snapshot.verificationInput) }
      : {}),
    ...(snapshot.verificationInvalidation
      ? { verificationInvalidation: structuredClone(snapshot.verificationInvalidation) }
      : {}),
    ...(snapshot.archiveDeliveryInput
      ? { archiveDeliveryInput: structuredClone(snapshot.archiveDeliveryInput) }
      : {}),
    ...(snapshot.specificationClosure
      ? { specificationClosure: structuredClone(snapshot.specificationClosure) }
      : {}),
    ...(snapshot.publicationReceipt
      ? { publicationReceipt: structuredClone(snapshot.publicationReceipt) }
      : {}),
  };
}

interface WorkExecutionRetirementFact {
  reason: 'workspace-intent-revision' | 'lifecycle-work-changed';
  retiredWorkId: string;
  retiredCheckEpoch: number;
  nextWorkId: string | null;
  nextCheckEpoch: number;
}

function retireMismatchedExecution(
  state: RunState,
  snapshot: ChangeLifecycleSnapshot,
  observationKind: string,
  options: { authorizedRejectedCorrection?: boolean } = {},
): { state: RunState; fact: WorkExecutionRetirementFact | null } {
  const execution = state.workExecution;
  if (
    !execution ||
    (execution.workId === snapshot.currentWork?.workId &&
      execution.checkEpoch === snapshot.checkEpoch)
  ) {
    return { state, fact: null };
  }
  const staleBuildInputCanBeRetired =
    observationKind === 'build-read-inputs-reobserved' && hasRejectedStaleBuildInputOutcome(state);
  const rejectedCorrectionCanBeRetired =
    execution.status === 'invoking' &&
    execution.continuation === 'awaiting-correction' &&
    execution.pendingSubmission === null &&
    execution.rejectedSubmissions?.some(
      (submission) =>
        submission.rejection.reasonCode === 'outcome-rejected' &&
        ((options.authorizedRejectedCorrection === true &&
          submission.outcome.result?.kind === 'build-plan-candidate') ||
          (['workspace-intent-revision-required', 'workspace-intent-revised'].includes(
            observationKind,
          ) &&
            submission.outcome.result?.kind === 'execution-binding-candidate')),
    ) === true;
  if (
    ['invoking', 'submitted', 'unknown'].includes(execution.status) &&
    !rejectedCorrectionCanBeRetired &&
    !staleBuildInputCanBeRetired
  ) {
    throw new Error(
      'Lifecycle cannot replace an unresolved Work execution; reconcile the authoritative invocation first',
    );
  }
  const stateWithoutExecution = structuredClone(state);
  delete stateWithoutExecution.workExecution;
  return {
    state: stateWithoutExecution,
    fact: {
      reason: ['workspace-intent-revision-required', 'workspace-intent-revised'].includes(
        observationKind,
      )
        ? 'workspace-intent-revision'
        : 'lifecycle-work-changed',
      retiredWorkId: execution.workId,
      retiredCheckEpoch: execution.checkEpoch,
      nextWorkId: snapshot.currentWork?.workId ?? null,
      nextCheckEpoch: snapshot.checkEpoch,
    },
  };
}

function event(options: {
  eventId: string;
  sequence: number;
  timestamp: string;
  type: TrajectoryEventType;
  state: RunState;
  data?: Record<string, unknown>;
}): TrajectoryEvent {
  const lifecycle = options.state.changeLifecycle;
  const build = lifecycle?.phase === 'build' ? lifecycle.buildProtocol : undefined;
  const progress =
    options.type === 'change.lifecycle.transitioned' && build?.plan
      ? {
          buildPackageTotal: build.plan.packages.length,
          buildPackageCompleted: build.packageCompletions.length,
        }
      : undefined;
  const reconciliation =
    lifecycle &&
    ['change.lifecycle.transitioned', 'recovery.reconciled', 'run.resumed'].includes(options.type)
      ? { workspaceReconciliationRequired: options.state.reconciliationRequired }
      : undefined;
  return {
    schemaVersion: 1,
    sequence: options.sequence,
    eventId: options.eventId,
    timestamp: options.timestamp,
    type: options.type,
    runId: options.state.runId,
    stateVersion: options.state.stateVersion,
    compositionDigest: options.state.composition.compositionDigest,
    data: { ...options.data, ...progress, ...reconciliation },
  };
}

export class WorkflowRunCoordinator {
  /** Keep lifecycle authorization stable while its owner performs an external effect. */
  withArchiveEffectAuthority<T>(
    expected: RunState,
    effect: (latest: RunState) => Promise<T>,
  ): Promise<T> {
    return this.store.commitGuarded(expected.runId, async ({ state: latest }) => {
      this.assertWritableComposition(latest);
      if (
        latest.status !== 'running' ||
        latest.reconciliationRequired ||
        latest.composition.compositionDigest !== expected.composition.compositionDigest ||
        latest.changeLifecycle?.phase !== 'archive' ||
        latest.changeLifecycle.currentWork?.workId !==
          expected.changeLifecycle?.currentWork?.workId ||
        latest.changeLifecycle.checkEpoch !== expected.changeLifecycle?.checkEpoch ||
        latest.changeLifecycle.archiveDeliveryInput?.digest !==
          expected.changeLifecycle?.archiveDeliveryInput?.digest
      )
        throw new Error('Archive effect authority changed before execution');
      return { value: await effect(latest) };
    });
  }

  constructor(
    private readonly store: RunStorePort,
    private readonly telemetry: TelemetryPort,
    private readonly composition: CompositionIdentitySnapshot,
    private readonly clock: () => Date = () => new Date(),
    private readonly uuid: () => string = () => randomUUID(),
    private readonly workflowSource?: WorkflowSourcePort,
    private readonly evidenceGate?: EvidenceGatePort,
    private readonly lifecycleContributors?: LifecycleContributorSnapshot,
    private readonly runtimeVersion?: string,
    private readonly resolveUpgradeSkills?: () => Promise<{
      effectiveComposition: { digest: `sha256:${string}` };
      catalog: ReadonlyMap<string, { snapshot: SkillUsageSnapshot }>;
    }>,
  ) {}

  async start(options: StartWorkflowRunOptions): Promise<RuntimeResult<RunStatusView>> {
    const timestamp = this.clock().toISOString();
    const initial = startRun({
      workflow: options.workflow,
      runId: options.runId ?? this.uuid(),
      projectSnapshotDigest: options.projectSnapshot.digest,
      composition: this.composition,
      timestamp,
      ...(options.workflowSource ? { workflowSource: options.workflowSource } : {}),
      ...(options.trigger ? { trigger: options.trigger } : {}),
    });
    const state: RunState = options.changeLifecycle
      ? {
          ...initial,
          status: options.changeLifecycle.status,
          changeLifecycle: lifecycleState(options.changeLifecycle),
        }
      : initial;
    if (this.lifecycleContributors) {
      state.lifecycleContributorSnapshot = structuredClone(this.lifecycleContributors);
    }
    const started = event({
      eventId: stableEventId(state.runId, 'run.started'),
      sequence: 1,
      timestamp,
      type: 'run.started',
      state,
      data: {
        workflowName: state.workflowName,
        workflowVersion: state.workflowVersion,
        workflowRunResult: 'started',
        ...(this.runtimeVersion ? { runtimeVersion: this.runtimeVersion } : {}),
        workflowDigest: state.workflowDigest,
        projectSnapshotDigest: state.projectSnapshotDigest,
        compositionDigest: state.composition.compositionDigest,
        repositoryCount: options.projectSnapshot.repositories.length,
        ...(state.trigger
          ? {
              triggerKind: state.trigger.kind,
              triggerIdentityDigest: state.trigger.identityDigest,
            }
          : {}),
        ...(state.changeLifecycle
          ? {
              changeId: state.changeLifecycle.identity.changeId,
              phase: state.changeLifecycle.phase,
              checkEpoch: state.changeLifecycle.checkEpoch,
              definition: state.changeLifecycle.definition,
            }
          : {}),
      },
    });
    await this.store.initialize({
      state,
      workflow: options.workflow,
      projectSnapshot: options.projectSnapshot,
      event: started,
    });
    const diagnostics = await this.flushTelemetry(state.runId);
    return { value: await this.status(state.runId), diagnostics };
  }

  async startOrResume(
    options: IdempotentStartWorkflowRunOptions,
  ): Promise<RuntimeResult<IdempotentStartWorkflowRunResult>> {
    try {
      const started = await this.start(options);
      return {
        value: { disposition: 'started', status: started.value },
        diagnostics: started.diagnostics,
      };
    } catch (startError) {
      let existing: RunStatusView;
      try {
        existing = await this.status(options.runId);
      } catch {
        throw startError;
      }
      this.assertSameStartIdentity(existing.state, options);
      if (existing.state.changeLifecycle)
        await this.recoverChangeLifecycleDefinition(options.runId);
      return {
        value: { disposition: 'resumed', status: await this.status(options.runId) },
        diagnostics: [
          {
            level: 'info',
            code: 'runtime.idempotent-start',
            message: `Run already exists and was resumed: ${options.runId}`,
          },
        ],
      };
    }
  }

  async acceptHandoff(
    expected: RunState,
    input: RecoveryRequest,
    preview: ReturnType<typeof recoveryPreview>,
    next: RunState,
    reobserve: () => Promise<void>,
  ) {
    const result = await this.store.commitGuarded<
      ReturnType<typeof recoveryCommit>['value'] | NonNullable<ReturnType<typeof recoveryReplay>>
    >(input.runId, async ({ state, trajectory }) => {
      const replay = recoveryReplay(trajectory, input);
      if (replay) return { value: replay };
      if (
        input.to === 'end' ||
        canonicalJson(state) !== canonicalJson(expected) ||
        next.runId !== state.runId ||
        next.changeLifecycle?.phase !== input.to ||
        next.status !== 'running'
      )
        throw new Error('Run changed. Preview again.');
      this.assertWritableComposition(next);
      await reobserve();
      return recoveryCommit(state, trajectory.length + 1, input, preview, next);
    });
    await this.flushTelemetry(input.runId);
    return result;
  }

  async completedChangeStatus(runId: string): Promise<RunStatusView | null> {
    const state = await this.store.loadRun(runId);
    const checkpoint = await this.store.loadCheckpoint(runId);
    return state.status === 'manually_ended' ||
      isCompletedChangeRun(state) ||
      (checkpoint.runStatus === 'completed' && checkpoint.changeLifecycle !== undefined)
      ? this.status(runId)
      : null;
  }

  async status(runId: string): Promise<RunStatusView> {
    const [state, workflow, checkpoint, trajectory] = await Promise.all([
      this.store.loadRun(runId),
      this.store.loadWorkflow(runId),
      this.store.loadCheckpoint(runId),
      this.store.loadTrajectory(runId),
    ]);
    if (
      isCompletedChangeRun(state) ||
      (checkpoint.runStatus === 'completed' && checkpoint.changeLifecycle !== undefined)
    ) {
      const originalSnapshot = await this.store.loadProjectSnapshot(runId);
      const lastEvent = trajectory.at(-1);
      if (
        !isCompletedChangeRun(state) ||
        state.runId !== runId ||
        checkpoint.runId !== runId ||
        checkpoint.stateVersion !== state.stateVersion ||
        checkpoint.runStatus !== 'completed' ||
        checkpoint.workflowDigest !== state.workflowDigest ||
        workflow.digest !== state.workflowDigest ||
        hashWorkflowDefinition(workflow.definition) !== state.workflowDigest ||
        checkpoint.compositionDigest !== state.composition.compositionDigest ||
        checkpoint.projectSnapshotDigest !== state.projectSnapshotDigest ||
        originalSnapshot.digest !== state.projectSnapshotDigest ||
        hashProjectSnapshot(originalSnapshot) !== state.projectSnapshotDigest ||
        checkpoint.trajectoryOffset !== trajectory.length ||
        lastEvent?.runId !== runId ||
        lastEvent.stateVersion !== state.stateVersion ||
        state.changeLifecycle!.currentWork !== null ||
        canonicalJson(checkpoint.changeLifecycle) !== canonicalJson(state.changeLifecycle) ||
        canonicalJson(checkpoint.acceptedEvidenceBundleIds) !==
          canonicalJson(state.acceptedEvidenceBundleIds)
      ) {
        throw new Error(`Completed Change Run checkpoint is inconsistent: ${runId}`);
      }
    }
    const preview = state.changeLifecycle ? null : decide(workflow, state, state.updatedAt);
    const pendingStep = state.pendingActionId
      ? workflow.definition.steps.find((step) => step.id === state.currentStep)
      : undefined;
    const pendingAction =
      pendingStep && state.pendingActionId
        ? { ...pendingStep.action, id: state.pendingActionId, stepId: pendingStep.id }
        : null;
    const workflowDrift = await this.inspectWorkflowDrift(state);
    const compositionCompatibility = compareRunCompositions(state, this.composition);
    const lifecycleContributorCompatibility =
      state.lifecycleContributorSnapshot && this.lifecycleContributors
        ? compareLifecycleContributorSnapshots(
            state.lifecycleContributorSnapshot,
            this.lifecycleContributors,
          )
        : undefined;
    const verifyWait = state.changeLifecycle?.waitCondition;
    const pausedVerify = verifyWait?.kind === 'human-decision' ? verifyWait.verifyRepair : null;
    // In Tasks, only Archive owns a satisfied gate. A new candidate must never
    // inherit a previous attempt's verdict after rework or re-verification.
    const lifecycle = state.changeLifecycle;
    const latestVerifyObservation =
      lifecycle?.hostReview || lifecycle?.legacyHandoff?.archiveReview
        ? undefined
        : lifecycle?.protocol === 'tasks-v1' && lifecycle.phase !== 'archive'
          ? lifecycle.rework && { kind: 'tasks-rework', attemptId: lifecycle.rework.attemptId }
          : ([...trajectory]
              .reverse()
              .find(
                (entry) =>
                  entry.data.observationKind === 'verify-gate-satisfied' ||
                  entry.data.observationKind === 'verify-gate-rejected',
              )?.data.observation as { kind?: string; attemptId?: string } | undefined);
    const persistedContinuation = state.changeLifecycle
      ? projectCommittedContinuation(checkpoint, pausedVerify ? [] : trajectory)
      : undefined;
    const continuation =
      state.changeLifecycle &&
      state.status !== 'manually_ended' &&
      state.reconciliationRequired &&
      !isCompletedChangeRun(state)
        ? {
            schemaVersion: 2 as const,
            continuation: 'reconcile' as const,
            workId: state.changeLifecycle.currentWork?.workId ?? null,
            attempt: state.workExecution?.attempt ?? null,
            checkEpoch: state.changeLifecycle.checkEpoch,
            reason: 'project-drift' as const,
          }
        : persistedContinuation;
    const changeLifecycle = state.changeLifecycle
      ? projectChangeRun(
          { ...structuredClone(state.changeLifecycle), status: state.status },
          {
            taskProgress: {
              total: state.changeLifecycle.tasks?.length ?? 0,
              completed:
                state.changeLifecycle.tasks?.filter((task) => task.status === 'completed').length ??
                0,
              currentTaskId: state.changeLifecycle.currentWork?.taskId ?? null,
            },
            evidence: {
              gateStatus:
                pausedVerify || state.changeLifecycle.rework
                  ? 'failed'
                  : lifecycle?.hostReview ||
                      latestVerifyObservation?.kind === 'verify-gate-satisfied'
                    ? 'satisfied'
                    : latestVerifyObservation?.kind === 'verify-gate-rejected'
                      ? 'failed'
                      : state.changeLifecycle.phase === 'verify'
                        ? 'pending'
                        : 'not-evaluated',
              acceptedBundleIds: [...state.acceptedEvidenceBundleIds],
              latestAttemptId:
                lifecycle?.hostReview?.id ??
                lifecycle?.legacyHandoff?.archiveReview?.id ??
                pausedVerify?.attemptId ??
                latestVerifyObservation?.attemptId ??
                null,
            },
            nextActions: projectLifecycleNextActions(
              {
                ...structuredClone(state.changeLifecycle),
                status: state.status,
              },
              continuation,
            ),
            freshness: {
              stateVersion: state.stateVersion,
              trajectoryOffset: trajectory.length,
              observedAt: state.updatedAt,
            },
          },
        )
      : undefined;
    return {
      state,
      checkpoint,
      trajectoryLength: trajectory.length,
      nextAction: state.changeLifecycle ? null : (pendingAction ?? preview?.action ?? null),
      workflowDrift,
      compositionCompatibility,
      ...(lifecycleContributorCompatibility ? { lifecycleContributorCompatibility } : {}),
      ...(changeLifecycle ? { changeLifecycle } : {}),
      ...(continuation ? { continuation } : {}),
      ...(preview?.reason ? { reason: preview.reason } : {}),
    };
  }

  async recoverChangeLifecycleDefinition(runId: string): Promise<void> {
    await this.prepareWritableComposition(runId);
    await this.store.commitGuarded(runId, ({ state, trajectory }) => {
      if (!state.changeLifecycle) return { value: undefined };
      const recovered = recoverChangeLifecycleSnapshot({
        persisted: { ...structuredClone(state.changeLifecycle), status: state.status },
        currentDefinition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      });
      if (!recovered.changed) return { value: undefined };
      const timestamp = this.clock().toISOString();
      const { status, ...changeLifecycle } = recovered.snapshot;
      const nextState: RunState = {
        ...state,
        status,
        changeLifecycle,
        stateVersion: state.stateVersion + 1,
        updatedAt: timestamp,
      };
      return {
        state: nextState,
        event: event({
          eventId: stableEventId(runId, recovered.current.digest, 'definition-drift'),
          sequence: trajectory.length + 1,
          timestamp,
          type: 'change.lifecycle.transitioned',
          state: nextState,
          data: {
            reason:
              recovered.compatibility === 'compatible'
                ? 'compatible-definition-upgrade'
                : 'definition-drift',
            expectedDefinition: recovered.expected,
            currentDefinition: recovered.current,
            phase: changeLifecycle.phase,
            status,
          },
        }),
        value: undefined,
      };
    });
  }

  async acceptChangeObservation(
    runId: string,
    observation: ChangeLifecycleObservation,
    options?: {
      reobserve?: (state: RunState) => Promise<void>;
      specificationAcceptance?: {
        expectedRevision: number;
        expectedCheckEpoch: number;
        expectedWorkId: string | null;
        expectedWaitId: string | null;
        snapshot: SpecificationUsageSnapshot;
      };
      authorizedRebind?: {
        entrypoint: 'next' | 'resume';
        evidence: AuthorizedProtectedBranchRebind;
      };
    },
  ): Promise<RuntimeResult<RunStatusView>> {
    await this.recoverChangeLifecycleDefinition(runId);
    await this.store.commitGuarded(runId, async ({ state, trajectory }) => {
      if (!state.changeLifecycle) throw new Error(`Run is not a Change Run: ${runId}`);
      if (
        ['build', 'verify', 'archive'].includes(state.changeLifecycle.phase) &&
        state.reconciliationRequired &&
        !options?.authorizedRebind
      ) {
        throw new Error('Build workspace requires reconciliation before advancing the Run');
      }
      const acceptance = options?.specificationAcceptance;
      const observationDigest = createHash('sha256')
        .update(canonicalJson(acceptance ? { observation, acceptance } : observation))
        .digest('hex');
      const replayed = trajectory.some(
        (entry) =>
          entry.type === 'change.lifecycle.transitioned' &&
          (entry.data.observationDigest === observationDigest ||
            (!acceptance &&
              entry.data.observation !== undefined &&
              canonicalJson(entry.data.observation) === canonicalJson(observation))),
      );
      if (replayed) return { value: undefined };
      const approvesSpecification =
        observation.kind === 'shape-approved' ||
        ((observation.kind === 'open-gate' || observation.kind === 'design-gate') &&
          observation.result === 'approved');
      if (approvesSpecification !== Boolean(acceptance))
        throw new Error(
          'Specification evidence is required only for an approved planning transition',
        );
      if (acceptance) {
        const lifecycle = state.changeLifecycle;
        const expectedProvider =
          state.specificationUsageSnapshot?.provider ?? state.trigger?.facts.specificationProvider;
        if (
          acceptance.expectedRevision !== lifecycle.revision ||
          acceptance.expectedCheckEpoch !== lifecycle.checkEpoch ||
          acceptance.expectedWorkId !== (lifecycle.currentWork?.workId ?? null) ||
          acceptance.expectedWaitId !== (lifecycle.waitCondition?.waitId ?? null)
        )
          throw new Error('Specification evidence belongs to a stale lifecycle checkpoint');
        if (
          (observation.kind !== 'open-gate' &&
            observation.kind !== 'design-gate' &&
            observation.kind !== 'shape-approved') ||
          (observation.kind === 'open-gate'
            ? 'open'
            : observation.kind === 'shape-approved'
              ? 'shape'
              : 'design') !== lifecycle.phase ||
          !observation.requestId ||
          !observation.proposalDigest ||
          (lifecycle.waitCondition?.kind === 'human-decision' &&
            (lifecycle.waitCondition.requestId !== observation.requestId ||
              lifecycle.waitCondition.proposalDigest !== observation.proposalDigest)) ||
          acceptance.snapshot.changeId !== lifecycle.identity.changeId ||
          !observation.evidenceIds.includes(acceptance.snapshot.validationDigest) ||
          (expectedProvider &&
            canonicalJson(expectedProvider) !== canonicalJson(acceptance.snapshot.provider))
        )
          throw new Error('Specification evidence does not match the current planning authority');
        if (!options?.reobserve)
          throw new Error(
            'Specification acceptance requires fresh Provider and approval observation',
          );
      }
      await options?.reobserve?.(state);
      const authorizedRebind = options?.authorizedRebind;
      if (authorizedRebind) {
        if (observation.kind !== 'build-binding-revalidation-required') {
          throw new Error('Authorized branch rebind can only dispatch Binding revalidation');
        }
        if (
          state.changeLifecycle.phase !== 'build' ||
          state.changeLifecycle.currentWork?.kind !== 'build.plan' ||
          state.changeLifecycle.buildProtocol?.binding?.bindingId !==
            authorizedRebind.evidence.bindingId ||
          state.reconciliationRequired !== authorizedRebind.evidence.poisonRecovery
        ) {
          throw new Error('Authorized branch rebind evidence is stale');
        }
        const execution = state.workExecution;
        if (
          !execution ||
          execution.workId !== state.changeLifecycle.currentWork.workId ||
          execution.checkEpoch !== state.changeLifecycle.checkEpoch ||
          execution.status !== 'invoking' ||
          execution.continuation !== 'awaiting-correction' ||
          execution.pendingSubmission !== null ||
          execution.rejectedSubmissions?.some(
            (submission) =>
              submission.rejection.reasonCode === 'outcome-rejected' &&
              submission.outcome.result?.kind === 'build-plan-candidate',
          ) !== true
        ) {
          throw new Error('Authorized branch rebind does not match a rejected Plan checkpoint');
        }
      }
      if (
        (observation.kind === 'verify-gate-satisfied' ||
          observation.kind === 'verify-gate-rejected') &&
        observation.checkEpoch !== state.changeLifecycle.checkEpoch
      ) {
        throw new Error('Verify Gate is bound to a stale lifecycle checkEpoch');
      }
      const current: ChangeLifecycleSnapshot = {
        ...structuredClone(state.changeLifecycle),
        status: state.status,
      };
      const reduced = evolveChangeLifecycle({
        definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
        current,
        observation,
      });
      if (!reduced.fact) return { value: undefined };
      const timestamp = this.clock().toISOString();
      const { status, ...changeLifecycle } = reduced.snapshot;
      const retirement = retireMismatchedExecution(state, reduced.snapshot, observation.kind, {
        authorizedRejectedCorrection: Boolean(authorizedRebind),
      });
      const nextState: RunState = {
        ...retirement.state,
        status,
        changeLifecycle,
        ...(acceptance ? { specificationUsageSnapshot: structuredClone(acceptance.snapshot) } : {}),
        reconciliationRequired: authorizedRebind ? false : state.reconciliationRequired,
        acceptedEvidenceBundleIds:
          observation.kind === 'verify-gate-satisfied'
            ? [...new Set([...state.acceptedEvidenceBundleIds, observation.bundleId])]
            : state.acceptedEvidenceBundleIds,
        stateVersion: state.stateVersion + 1,
        updatedAt: timestamp,
      };
      return {
        state: nextState,
        event: event({
          eventId: stableEventId(runId, String(reduced.fact.revision), observationDigest),
          sequence: trajectory.length + 1,
          timestamp,
          type: 'change.lifecycle.transitioned',
          state: nextState,
          data: {
            changeLifecycleTransition: reduced.fact,
            observationKind: observation.kind,
            observationDigest,
            observation: structuredClone(observation),
            ...(acceptance
              ? { specificationAcceptance: structuredClone(acceptance.snapshot) }
              : {}),
            ...(authorizedRebind
              ? {
                  authorizedBranchRebind: {
                    schemaVersion: 1,
                    entrypoint: authorizedRebind.entrypoint,
                    classification: authorizedRebind.evidence.kind,
                    result: 'dispatched',
                    poisonRecovery: authorizedRebind.evidence.poisonRecovery,
                    repositoryCount: authorizedRebind.evidence.repositoryCount,
                    authorizationDigest: authorizedRebind.evidence.authorizationDigest,
                    projectReconciliationDigest:
                      authorizedRebind.evidence.projectReconciliationDigest,
                  },
                }
              : {}),
            ...(retirement.fact ? { executionRetirement: structuredClone(retirement.fact) } : {}),
            ...(status === 'completed' || status === 'failed'
              ? {
                  workflowName: state.workflowName,
                  workflowVersion: state.workflowVersion,
                  workflowRunResult: status,
                  workflowRunDurationMs: Math.max(
                    0,
                    Date.parse(timestamp) - Date.parse(state.createdAt),
                  ),
                }
              : {}),
          },
        }),
        value: undefined,
      };
    });
    const diagnostics = await this.flushTelemetry(runId);
    return { value: await this.status(runId), diagnostics };
  }

  async reserveVerifyEvidenceAttempt(
    runId: string,
    persist: (state: RunState) => Promise<void>,
  ): Promise<void> {
    await this.store.commitGuarded(runId, async ({ state }) => {
      this.assertWritableComposition(state);
      await persist(state);
      return { value: undefined };
    });
  }

  assertChangeObservationFeasible(state: RunState, observation: ChangeLifecycleObservation): void {
    if (!state.changeLifecycle) throw new Error(`Run is not a Change Run: ${state.runId}`);
    const current: ChangeLifecycleSnapshot = {
      ...structuredClone(state.changeLifecycle),
      status: state.status,
    };
    const reduced = evolveChangeLifecycle({
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      current,
      observation,
    });
    if (!reduced.fact) {
      throw new Error(`Change lifecycle transition is infeasible for ${observation.kind}`);
    }
  }

  assertRecoveryDecisionFeasible(
    state: RunState,
    decision: RecoveryDecision,
    materialization: LifecycleRecoveryMaterialization,
  ): void {
    if (!state.changeLifecycle) throw new Error(`Run is not a Change Run: ${state.runId}`);
    const current: ChangeLifecycleSnapshot = {
      ...structuredClone(state.changeLifecycle),
      status: state.status,
    };
    const reduced = applyLifecycleRecoveryDecision({
      definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      current,
      decision,
      materialization,
    });
    if (!reduced.fact) {
      throw new Error('Change lifecycle recovery transition is infeasible');
    }
  }

  async acceptRecoveryDecision(
    runId: string,
    decision: RecoveryDecision,
    materialization: LifecycleRecoveryMaterialization,
    options?: { reobserve(state: RunState): Promise<void> },
  ): Promise<RuntimeResult<RunStatusView>> {
    await this.recoverChangeLifecycleDefinition(runId);
    await this.store.commitGuarded(runId, async ({ state, trajectory }) => {
      if (!state.changeLifecycle) throw new Error(`Run is not a Change Run: ${runId}`);
      if (
        ['build', 'verify', 'archive'].includes(state.changeLifecycle.phase) &&
        state.reconciliationRequired
      ) {
        throw new Error('Build workspace requires reconciliation before applying recovery');
      }
      if (decision.runId !== runId) throw new Error('Recovery decision Run identity is invalid');
      const replayed = trajectory.find(
        (entry) =>
          entry.type === 'change.lifecycle.transitioned' &&
          (entry.data.recoveryDecision as { decisionId?: unknown } | undefined)?.decisionId ===
            decision.decisionId,
      );
      const approval = materialization.verifyRepairApproval;
      const approvalObservation = approval
        ? { kind: 'verify-repair-decision', ...approval }
        : undefined;
      if (replayed) {
        if (
          approvalObservation &&
          canonicalJson(replayed.data.observation ?? null) !== canonicalJson(approvalObservation)
        )
          throw new Error('Verify repair decision conflicts with the committed response');
        return { value: undefined };
      }
      await options?.reobserve(state);
      const current: ChangeLifecycleSnapshot = {
        ...structuredClone(state.changeLifecycle),
        status: state.status,
      };
      const reduced = applyLifecycleRecoveryDecision({
        definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
        current,
        decision,
        materialization,
      });
      if (!reduced.fact) throw new Error('Recovery decision did not materialize a transition');
      const timestamp = this.clock().toISOString();
      const { status, ...changeLifecycle } = reduced.snapshot;
      const retirement = retireMismatchedExecution(
        state,
        reduced.snapshot,
        'runtime-recovery-decision',
      );
      const nextState: RunState = {
        ...retirement.state,
        status,
        changeLifecycle,
        stateVersion: state.stateVersion + 1,
        updatedAt: timestamp,
      };
      return {
        state: nextState,
        event: event({
          eventId: stableEventId(runId, decision.decisionId),
          sequence: trajectory.length + 1,
          timestamp,
          type: 'change.lifecycle.transitioned',
          state: nextState,
          data: {
            observationKind: 'runtime-recovery-decision',
            ...(approvalObservation ? { observation: approvalObservation } : {}),
            recoveryDecision: structuredClone(decision),
            ...(materialization.observedVerifyGate
              ? { observedVerifyGate: materialization.observedVerifyGate }
              : {}),
            ...(materialization.verifyRepair
              ? {
                  verifyRepair: {
                    digest: materialization.verifyRepair.digest,
                    affectedPackageCount:
                      materialization.verifyRepair.scope.affectedPackageIds.length,
                    retainedPackageCount: materialization.verifyRepair.retained.length,
                    attemptId: materialization.verifyRepair.source.attemptId,
                    bundleId: materialization.verifyRepair.source.bundleId,
                  },
                }
              : {}),
            changeLifecycleTransition: reduced.fact,
            ...(retirement.fact ? { executionRetirement: structuredClone(retirement.fact) } : {}),
          },
        }),
        value: undefined,
      };
    });
    await this.recordRecoveryTrajectory(runId, decision);
    const diagnostics = await this.flushTelemetry(runId);
    return { value: await this.status(runId), diagnostics };
  }

  private async recordRecoveryTrajectory(runId: string, decision: RecoveryDecision): Promise<void> {
    const stages = [
      {
        type: 'recovery.observed' as const,
        data: { authority: decision.authority, reasonCode: decision.reasonCode },
      },
      {
        type: 'recovery.classified' as const,
        data: {
          authority: decision.authority,
          action: decision.action,
          reasonCode: decision.reasonCode,
        },
      },
      {
        type: 'recovery.applied' as const,
        data: {
          authority: decision.authority,
          action: decision.action,
          result: 'applied',
          retainedCount: decision.retainedIdentities.length,
          invalidatedCount: decision.invalidatedIdentities.length,
        },
      },
      ...(decision.action === 'invalidate-evidence'
        ? [
            {
              type: 'evidence.invalidated' as const,
              data: {
                authority: decision.authority,
                reasonCode: decision.reasonCode,
                retainedCount: decision.retainedIdentities.length,
                invalidatedCount: decision.invalidatedIdentities.length,
              },
            },
          ]
        : []),
    ];
    for (const stage of stages) {
      await this.store.commitGuarded(runId, ({ state, trajectory }) => {
        const eventId = stableEventId(runId, decision.decisionId, stage.type);
        if (trajectory.some((candidate) => candidate.eventId === eventId)) {
          return { value: undefined };
        }
        const timestamp = this.clock().toISOString();
        const nextState = {
          ...state,
          stateVersion: state.stateVersion + 1,
          updatedAt: timestamp,
        };
        return {
          state: nextState,
          event: event({
            eventId,
            sequence: trajectory.length + 1,
            timestamp,
            type: stage.type,
            state: nextState,
            data: { decisionId: decision.decisionId, ...stage.data },
          }),
          value: undefined,
        };
      });
    }
  }

  private assertSameStartIdentity(
    state: RunState,
    options: IdempotentStartWorkflowRunOptions,
  ): void {
    if (state.workflowDigest !== options.workflow.digest) {
      throw new RunIdentityConflictError(options.runId, 'workflow digest');
    }
    if (!state.changeLifecycle && state.projectSnapshotDigest !== options.projectSnapshot.digest) {
      throw new RunIdentityConflictError(options.runId, 'project snapshot digest');
    }
    if (state.workflowSource !== (options.workflowSource ?? null)) {
      throw new RunIdentityConflictError(options.runId, 'workflow source');
    }
    const existingBinding = state.trigger?.facts.changeStartBinding;
    const candidateBinding = options.trigger?.facts.changeStartBinding;
    if (canonicalJson(existingBinding ?? null) !== canonicalJson(candidateBinding ?? null)) {
      throw new WorkspaceBindingConflictError(options.runId);
    }
    if (canonicalJson(state.trigger ?? null) !== canonicalJson(options.trigger ?? null)) {
      throw new RunIdentityConflictError(options.runId, 'trigger facts');
    }
  }

  async bindSkill(runId: string, snapshot: SkillUsageSnapshot): Promise<SkillUsageSnapshot> {
    await this.prepareWritableComposition(runId);
    const result = await this.store.commitGuarded(runId, ({ state, trajectory }) => {
      this.assertWritableComposition(state);
      const existing = (state.skillUsageSnapshots ?? []).find(
        (item) => item.name === snapshot.name,
      );
      if (existing) {
        if (!sameSkillUsageSnapshot(existing, snapshot)) {
          throw new Error(
            `Skill drift detected for ${snapshot.name}: Run is bound to ${existing.provider} ${existing.contentDigest}, current is ${snapshot.provider} ${snapshot.contentDigest}`,
          );
        }
        return { value: existing };
      }
      const timestamp = this.clock().toISOString();
      const nextState: RunState = {
        ...state,
        skillUsageSnapshots: [...(state.skillUsageSnapshots ?? []), structuredClone(snapshot)].sort(
          (left, right) => left.name.localeCompare(right.name),
        ),
        stateVersion: state.stateVersion + 1,
        updatedAt: timestamp,
      };
      const bound = event({
        eventId: stableEventId(runId, snapshot.name, snapshot.contentDigest, 'skill.bound'),
        sequence: trajectory.length + 1,
        timestamp,
        type: 'skill.bound',
        state: nextState,
        data: {
          skillName: snapshot.name,
          skillProvider: snapshot.provider,
          contentDigest: snapshot.contentDigest,
          resourceManifestDigest: snapshot.resourceManifestDigest,
        },
      });
      return { state: nextState, event: bound, value: snapshot };
    });
    await this.flushTelemetry(runId);
    return result;
  }

  /** Persists one idempotent application-side fact without changing lifecycle phase or Work. */
  async recordDesktopActivation(
    runId: string,
    intentId: `sha256:${string}`,
    fact: DesktopActivationFact,
  ): Promise<RuntimeDiagnostic[]> {
    if (!/^sha256:[a-f0-9]{64}$/u.test(intentId)) {
      throw new Error('Desktop activation intent identity must be a sha256 digest');
    }
    await this.prepareWritableComposition(runId);
    await this.store.commitGuarded(runId, ({ state, trajectory }) => {
      this.assertWritableComposition(state);
      const eventId = stableEventId(runId, intentId, 'desktop.activation');
      if (trajectory.some((candidate) => candidate.eventId === eventId)) {
        return { value: undefined };
      }
      const timestamp = this.clock().toISOString();
      const nextState: RunState = {
        ...state,
        stateVersion: state.stateVersion + 1,
        updatedAt: timestamp,
      };
      return {
        state: nextState,
        event: event({
          eventId,
          sequence: trajectory.length + 1,
          timestamp,
          type: 'desktop.activation',
          state: nextState,
          data: { ...fact },
        }),
        value: undefined,
      };
    });
    return this.flushTelemetry(runId);
  }

  async next(
    runId: string,
    confirmations: ReadonlySet<string> = new Set(),
  ): Promise<RuntimeResult<RunStatusView>> {
    const completed = await this.completedChangeStatus(runId);
    if (completed) {
      const value = completed;
      return { value, diagnostics: await this.flushTelemetry(runId) };
    }
    await this.prepareWritableComposition(runId);
    const [state, workflow, trajectory] = await Promise.all([
      this.store.loadRun(runId),
      this.store.loadWorkflow(runId),
      this.store.loadTrajectory(runId),
    ]);
    const timestamp = this.clock().toISOString();
    const decision = decide(workflow, state, timestamp, confirmations);
    if (!decision.action) {
      return {
        value: await this.status(runId),
        diagnostics: decision.reason
          ? [{ level: 'warning', code: 'runtime.no-action', message: decision.reason }]
          : [],
      };
    }
    const proposed = event({
      eventId: stableEventId(runId, String(state.stateVersion), decision.action.id, 'proposed'),
      sequence: trajectory.length + 1,
      timestamp,
      type: 'action.proposed',
      state: decision.state,
      data: { action: decision.action },
    });
    await this.store.commit({
      state: decision.state,
      event: proposed,
      previousStateVersion: state.stateVersion,
    });
    const diagnostics = await this.flushTelemetry(runId);
    return { value: await this.status(runId), diagnostics };
  }

  async record(options: {
    runId: string;
    actionId: string;
    status: ActionOutcome['status'];
    summary: string;
    eventId?: string;
    evidenceAttemptId?: string;
    actionReceiptId?: string;
    correlationReceiptId?: `sha256:${string}`;
  }): Promise<RuntimeResult<RunStatusView>> {
    const eventId = options.eventId ?? this.uuid();
    const duplicate = await this.store.findEvent(options.runId, eventId);
    if (duplicate) {
      return {
        value: await this.status(options.runId),
        diagnostics: [
          {
            level: 'info',
            code: 'runtime.idempotent-replay',
            message: `Event already recorded: ${eventId}`,
          },
        ],
      };
    }
    const timestamp = this.clock().toISOString();
    if (
      options.correlationReceiptId &&
      !/^sha256:[a-f0-9]{64}$/u.test(options.correlationReceiptId)
    ) {
      throw new Error('Workflow correlation Receipt ID must be a sha256 digest');
    }
    await this.prepareWritableComposition(options.runId);
    await this.store.commitGuarded(options.runId, async ({ state, workflow, trajectory }) => {
      this.assertWritableComposition(state);
      const step = workflow.definition.steps.find((item) => item.id === state.currentStep);
      const requiredProfile = step?.action.evidenceProfile;
      let evidenceGate;
      if (options.status === 'succeeded' && requiredProfile) {
        if (!step || !state.pendingActionId) {
          throw new Error('Evidence-protected transition has no current pending action');
        }
        evidenceGate = await requireSatisfiedEvidenceGate({
          gate: this.evidenceGate,
          workflowRunId: options.runId,
          workflowActionId: state.pendingActionId,
          workflowStepId: step.id,
          workflowStateVersion: state.stateVersion,
          profileId: requiredProfile,
          attemptId: options.evidenceAttemptId,
          compositionDigest: state.composition.compositionDigest,
        });
      }
      const outcome: ActionOutcome = {
        eventId,
        actionId: options.actionId,
        status: options.status,
        summary: options.summary,
      };
      const recordedState = recordOutcome(workflow, state, outcome, timestamp);
      const nextState = evidenceGate
        ? {
            ...recordedState,
            acceptedEvidenceBundleIds: [
              ...new Set([...recordedState.acceptedEvidenceBundleIds, evidenceGate.bundleId]),
            ],
          }
        : recordedState;
      const completed = event({
        eventId,
        sequence: trajectory.length + 1,
        timestamp,
        type: 'action.completed',
        state: nextState,
        data: {
          actionId: options.actionId,
          result: options.status,
          summary: options.summary,
          ...(options.evidenceAttemptId ? { evidenceAttemptId: options.evidenceAttemptId } : {}),
          ...(options.actionReceiptId ? { actionReceiptId: options.actionReceiptId } : {}),
          ...(options.correlationReceiptId
            ? { correlationReceiptId: options.correlationReceiptId }
            : {}),
          ...(evidenceGate ? { evidenceGate } : {}),
          ...(nextState.status === 'completed' || nextState.status === 'failed'
            ? {
                workflowName: state.workflowName,
                workflowVersion: state.workflowVersion,
                workflowRunResult: nextState.status,
                workflowRunDurationMs: Math.max(
                  0,
                  Date.parse(timestamp) - Date.parse(state.createdAt),
                ),
              }
            : {}),
        },
      });
      return { state: nextState, event: completed, value: undefined };
    });
    const diagnostics = await this.flushTelemetry(options.runId);
    return { value: await this.status(options.runId), diagnostics };
  }

  async reconcileBuildWorkspace(
    runId: string,
    observation: BuildWorkspaceRecovery,
    cleanup?: BuildRuntimeOutputCleanup,
    reobserve?: (state: RunState) => Promise<void>,
  ): Promise<
    RuntimeResult<
      ResumeView & { reconciliation: ProjectReconciliation; reissuedWork?: WorkDescriptor }
    >
  > {
    return this.reconcileBoundWorkspace(
      runId,
      observation,
      'buildWorkspaceRecovery',
      cleanup,
      reobserve,
    );
  }

  async reconcileEvidenceWorkspace(
    runId: string,
    observation: EvidenceWorkspaceRecovery,
  ): Promise<RuntimeResult<ResumeView & { reconciliation: ProjectReconciliation }>> {
    return this.reconcileBoundWorkspace(runId, observation, 'evidenceWorkspaceRecovery');
  }

  private async reconcileBoundWorkspace(
    runId: string,
    observation: BuildWorkspaceRecovery | EvidenceWorkspaceRecovery,
    recoveryKind: 'buildWorkspaceRecovery' | 'evidenceWorkspaceRecovery',
    cleanup?: BuildRuntimeOutputCleanup,
    reobserve?: (state: RunState) => Promise<void>,
  ): Promise<
    RuntimeResult<
      ResumeView & { reconciliation: ProjectReconciliation; reissuedWork?: WorkDescriptor }
    >
  > {
    const result = await this.store.commitGuarded<{
      blocked: boolean;
      reissuedWork?: WorkDescriptor;
    }>(runId, async ({ state, trajectory }) => {
      this.assertWritableComposition(state);
      const lifecycle = state.changeLifecycle;
      const protocol = lifecycle?.buildProtocol;
      if (
        state.stateVersion !== observation.expectedStateVersion ||
        ('phase' in observation
          ? state.changeLifecycle?.phase !== observation.phase ||
            state.changeLifecycle.verificationInput?.digest !== observation.verificationInputDigest
          : state.changeLifecycle?.phase !== 'build') ||
        protocol?.binding?.bindingId !== observation.bindingId ||
        protocol.workspaceCheckpoint?.digest !== observation.checkpointDigest
      ) {
        throw new Error(
          'Build workspace recovery observation is stale; retry from the current Run',
        );
      }
      await reobserve?.(state);
      const previous = trajectory.findLast((entry) =>
        ['recovery.reconciled', 'run.resumed'].includes(entry.type),
      );
      const previousRecovery = previous?.data[recoveryKind] as
        | (Pick<
            BuildWorkspaceRecovery,
            'observationDigest' | 'bindingId' | 'checkpointDigest' | 'conflicts'
          > & {
            ownsBlocker: boolean;
          })
        | undefined;
      const workspace = state.trigger?.facts.targetBranch as { repositoryId?: string } | undefined;
      const cleanupConflict =
        recoveryKind === 'buildWorkspaceRecovery' &&
        lifecycle?.currentWork?.kind === 'build.execute' &&
        workspace?.repositoryId !== undefined &&
        isRuntimeOutputCleanupConflict(observation, workspace.repositoryId);
      const ownsCleanupConflict =
        !state.reconciliationRequired ||
        (cleanupConflict &&
          previous?.type === 'recovery.reconciled' &&
          previousRecovery?.ownsBlocker === true &&
          previousRecovery.bindingId === observation.bindingId &&
          previousRecovery.checkpointDigest === observation.checkpointDigest &&
          previousRecovery.observationDigest === observation.observationDigest &&
          isRuntimeOutputCleanupConflict(previousRecovery, workspace.repositoryId!));
      if (
        cleanup &&
        lifecycle &&
        cleanupConflict &&
        cleanup.proof.repositoryId === workspace?.repositoryId &&
        canAcceptBuildRuntimeCleanup(state) &&
        ownsCleanupConflict
      ) {
        await cleanup.reobserve(state);
        const workspaceCheckpoint = advanceRuntimeOutputCleanupCheckpoint(
          protocol.workspaceCheckpoint,
          cleanup.proof,
        );
        const reduced = evolveChangeLifecycle({
          definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
          current: { ...lifecycle, status: state.status },
          observation: {
            kind: 'runtime-output-cleanup-observed',
            workspaceCheckpoint,
            work: cleanup.work,
          },
        });
        if (!reduced.fact)
          throw new Error('Runtime output cleanup requires a lifecycle transition');
        const retirement = retireMismatchedExecution(
          state,
          reduced.snapshot,
          'runtime-output-cleanup-observed',
        );
        const { status, ...changeLifecycle } = reduced.snapshot;
        const timestamp = this.clock().toISOString();
        const nextState: RunState = {
          ...retirement.state,
          status,
          changeLifecycle,
          reconciliationRequired: false,
          stateVersion: state.stateVersion + 1,
          updatedAt: timestamp,
        };
        return {
          state: nextState,
          event: event({
            eventId: stableEventId(
              runId,
              reduced.fact.transitionId,
              String(reduced.fact.revision),
              cleanup.proof.digest,
            ),
            sequence: trajectory.length + 1,
            timestamp,
            type: 'change.lifecycle.transitioned',
            state: nextState,
            data: {
              changeLifecycleTransition: reduced.fact,
              observationKind: 'runtime-output-cleanup-observed',
              runtimeOutputCleanup: cleanup.proof,
              ...(retirement.fact ? { executionRetirement: retirement.fact } : {}),
            },
          }),
          value: { blocked: false, reissuedWork: cleanup.work },
        };
      }
      // A newer checkout observation cannot acquire the authority of an existing blocker.
      if (cleanupConflict && !ownsCleanupConflict) return { value: { blocked: true } };
      const matchingSnapshotConflict =
        previousRecovery === undefined &&
        previous?.type === 'recovery.reconciled' &&
        canonicalJson(previous.data.reconciliation) === canonicalJson(observation.reconciliation);
      const ownedBlocker =
        !state.reconciliationRequired ||
        previousRecovery?.ownsBlocker === true ||
        matchingSnapshotConflict;
      const deferredReadInputs = new Set(
        recoveryKind === 'buildWorkspaceRecovery' && reobserve && 'readInputHeads' in observation
          ? observation.readInputHeads?.map(
              ({ repositoryId }) => `build-read-input-changed:${repositoryId}`,
            )
          : [],
      );
      const requiresReconciliation =
        observation.conflicts.some((conflict) => !deferredReadInputs.has(conflict)) ||
        (state.reconciliationRequired && !ownedBlocker);
      const work = recoveryKind === 'buildWorkspaceRecovery' ? lifecycle?.currentWork : null;
      const cleanupTransition =
        work && trajectory.findLast((entry) => entry.type === 'change.lifecycle.transitioned');
      const transition =
        cleanupTransition &&
        (cleanupTransition.data.changeLifecycleTransition as
          | { transitionId: string; workId: string | null }
          | undefined);
      const value = {
        blocked: requiresReconciliation,
        ...(!requiresReconciliation &&
        work &&
        transition?.transitionId === 'build.runtime-output-cleanup-accepted' &&
        transition.workId === work.workId
          ? { reissuedWork: work }
          : {}),
      };
      if (
        previousRecovery?.observationDigest === observation.observationDigest &&
        state.reconciliationRequired === requiresReconciliation
      ) {
        return { value };
      }
      const timestamp = this.clock().toISOString();
      const nextState = {
        ...state,
        reconciliationRequired: requiresReconciliation,
        stateVersion: state.stateVersion + 1,
        updatedAt: timestamp,
      };
      return {
        state: nextState,
        event: event({
          eventId: stableEventId(
            runId,
            recoveryKind,
            previous?.eventId ?? 'initial',
            observation.observationDigest,
          ),
          sequence: trajectory.length + 1,
          timestamp,
          type: requiresReconciliation ? 'recovery.reconciled' : 'run.resumed',
          state: nextState,
          data: {
            reconciliation: observation.reconciliation,
            [recoveryKind]: {
              ...observation,
              ownsBlocker: requiresReconciliation && ownedBlocker,
            },
          },
        }),
        value,
      };
    });
    const diagnostics: RuntimeDiagnostic[] = result.blocked
      ? [
          {
            level: 'warning',
            code: 'runtime.project-changed',
            message: `Build workspace recovery blocked: ${observation.conflicts.join(', ') || 'unresolved project reconciliation'}`,
          },
        ]
      : [];
    diagnostics.push(...(await this.flushTelemetry(runId)));
    return {
      value: {
        ...(await this.status(runId)),
        reconciliation: { ...observation.reconciliation, requiresReconciliation: result.blocked },
        ...(result.reissuedWork ? { reissuedWork: result.reissuedWork } : {}),
      },
      diagnostics,
    };
  }

  async resume(options: {
    runId: string;
    currentProjectSnapshot?: ProjectSnapshot;
    authorizedReconciliation?: {
      kind: 'authorized-protected-branch-rebind';
      authorizationDigest: `sha256:${string}`;
      projectReconciliationDigest: `sha256:${string}`;
    };
  }): Promise<RuntimeResult<ResumeView>> {
    const recovered = await this.store.recover(options.runId);
    const completed = await this.completedChangeStatus(options.runId);
    if (completed) {
      const value = completed;
      const reconciliation = options.currentProjectSnapshot
        ? {
            ...reconcileProjectSnapshots(
              await this.store.loadProjectSnapshot(options.runId),
              options.currentProjectSnapshot,
            ),
            requiresReconciliation: false,
          }
        : undefined;
      return {
        value: {
          ...value,
          ...(reconciliation ? { reconciliation } : {}),
          ...(value.continuation ? { execution: value.continuation } : {}),
        },
        diagnostics: await this.flushTelemetry(options.runId),
      };
    }
    const currentProjectSnapshot = options.currentProjectSnapshot;
    if (!currentProjectSnapshot)
      throw new Error('Active Run resume requires a current Project snapshot');
    await this.prepareWritableComposition(options.runId);
    const previousSnapshot = await this.store.loadProjectSnapshot(options.runId);
    const reconciliation = reconcileProjectSnapshots(previousSnapshot, currentProjectSnapshot);
    const requestedAuthorizedReconciliation =
      options.authorizedReconciliation?.projectReconciliationDigest ===
      projectReconciliationDigest(reconciliation)
        ? options.authorizedReconciliation
        : undefined;
    const resumeResult = await this.store.commitGuarded(options.runId, ({ state, trajectory }) => {
      this.assertWritableComposition(state);
      const authorizedReconciliation = requestedAuthorizedReconciliation
        ? trajectory.some((entry) => {
            const fact = entry.data.authorizedBranchRebind;
            return (
              fact !== null &&
              typeof fact === 'object' &&
              (fact as Record<string, unknown>).classification ===
                requestedAuthorizedReconciliation.kind &&
              (fact as Record<string, unknown>).authorizationDigest ===
                requestedAuthorizedReconciliation.authorizationDigest &&
              (fact as Record<string, unknown>).projectReconciliationDigest ===
                requestedAuthorizedReconciliation.projectReconciliationDigest
            );
          })
        : false;
      const requiresReconciliation =
        reconciliation.requiresReconciliation && !authorizedReconciliation;
      const resumeBasis = [...trajectory]
        .reverse()
        .find((entry) => entry.type !== 'run.resumed' && entry.type !== 'recovery.reconciled');
      const resumeEventId = stableEventId(
        options.runId,
        resumeBasis?.eventId ?? 'run-start',
        currentProjectSnapshot.digest,
        requiresReconciliation ? 'recovery.reconciled' : 'run.resumed',
      );
      if (trajectory.some((entry) => entry.eventId === resumeEventId)) {
        return { value: { requiresReconciliation } };
      }
      const timestamp = this.clock().toISOString();
      const nextState: RunState = {
        ...state,
        reconciliationRequired: authorizedReconciliation
          ? false
          : state.reconciliationRequired || requiresReconciliation,
        stateVersion: state.stateVersion + 1,
        updatedAt: timestamp,
      };
      return {
        state: nextState,
        event: event({
          eventId: resumeEventId,
          sequence: trajectory.length + 1,
          timestamp,
          type: requiresReconciliation ? 'recovery.reconciled' : 'run.resumed',
          state: nextState,
          data: {
            recoveredTransition: recovered,
            reconciliation,
            ...(authorizedReconciliation && requestedAuthorizedReconciliation
              ? {
                  authorizedBranchRebind: {
                    schemaVersion: 1,
                    entrypoint: 'resume',
                    classification: requestedAuthorizedReconciliation.kind,
                    result: 'idempotent',
                    authorizationDigest: requestedAuthorizedReconciliation.authorizationDigest,
                    projectReconciliationDigest:
                      requestedAuthorizedReconciliation.projectReconciliationDigest,
                  },
                }
              : {}),
          },
        }),
        value: { requiresReconciliation },
      };
    });
    const diagnostics: RuntimeDiagnostic[] = resumeResult.requiresReconciliation
      ? [
          {
            level: 'warning',
            code: 'runtime.project-changed',
            message:
              'Project repositories changed after the checkpoint; dependent decisions require reconciliation',
          },
        ]
      : reconciliation.changeClass === 'content'
        ? [
            {
              level: 'info',
              code: 'runtime.project-content-changed',
              message:
                'Project content changed after the checkpoint; phase authority will revalidate dependent evidence',
            },
          ]
        : [];
    diagnostics.push(...(await this.flushTelemetry(options.runId)));
    return {
      value: { ...(await this.status(options.runId)), reconciliation },
      diagnostics,
    };
  }

  private assertWritableComposition(state: RunState): void {
    if (!retainsTaskComposition(state, this.composition)) {
      throw new Error(
        `Run ${state.runId} requires composition ${state.composition.compositionDigest}; current composition ${this.composition.compositionDigest} is migration_required`,
      );
    }
    if (state.lifecycleContributorSnapshot && this.lifecycleContributors) {
      const compatibility = compareLifecycleContributorSnapshots(
        state.lifecycleContributorSnapshot,
        this.lifecycleContributors,
      );
      if (compatibility.status === 'migration_required') {
        throw new Error(
          `Run ${state.runId} lifecycle Contributors are migration_required: ${compatibility.reason}`,
        );
      }
    }
  }

  private async prepareWritableComposition(runId: string): Promise<void> {
    const [state, trajectory] = await Promise.all([
      this.store.loadRun(runId),
      this.store.loadTrajectory(runId),
    ]);
    const compatibility = compareRunCompositions(state, this.composition);
    const contributorCompatibility =
      state.lifecycleContributorSnapshot && this.lifecycleContributors
        ? compareLifecycleContributorSnapshots(
            state.lifecycleContributorSnapshot,
            this.lifecycleContributors,
          )
        : undefined;
    if (
      compatibility.status === 'same' &&
      (!contributorCompatibility || contributorCompatibility.status === 'same')
    ) {
      return;
    }
    if (compatibility.status === 'migration_required') {
      throw new Error(
        `Run ${state.runId} requires composition ${state.composition.compositionDigest}; current composition ${this.composition.compositionDigest} is migration_required: ${compatibility.reason}`,
      );
    }
    if (contributorCompatibility?.status === 'migration_required') {
      throw new Error(
        `Run ${state.runId} lifecycle Contributors are migration_required: ${contributorCompatibility.reason}`,
      );
    }
    const timestamp = this.clock().toISOString();
    const nextState: RunState = {
      ...state,
      composition: structuredClone(this.composition),
      ...(this.lifecycleContributors
        ? { lifecycleContributorSnapshot: structuredClone(this.lifecycleContributors) }
        : {}),
      stateVersion: state.stateVersion + 1,
      updatedAt: timestamp,
    };
    const source = state.changeLifecycle?.skillCompositionDigest;
    if (
      source &&
      hasReviewedHandoffSource(source) &&
      state.skillUsageSnapshots &&
      this.resolveUpgradeSkills &&
      nextState.changeLifecycle
    ) {
      const { effectiveComposition, catalog } = await this.resolveUpgradeSkills();
      const updated = upgradeBoundInstructions(
        source,
        state.skillUsageSnapshots,
        effectiveComposition.digest,
        catalog,
      );
      if (updated) {
        nextState.skillUsageSnapshots = updated;
        nextState.changeLifecycle = {
          ...nextState.changeLifecycle,
          skillCompositionDigest: effectiveComposition.digest,
        };
      }
    }
    const changed = event({
      eventId: stableEventId(
        runId,
        state.composition.compositionDigest,
        this.composition.compositionDigest,
        'composition.changed',
      ),
      sequence: trajectory.length + 1,
      timestamp,
      type: 'composition.changed',
      state: nextState,
      data: {
        previousCompositionDigest: state.composition.compositionDigest,
        compositionDigest: this.composition.compositionDigest,
        executionOrigin: executionOrigin(state),
        ...(nextState.skillUsageSnapshots !== state.skillUsageSnapshots
          ? {
              previousSkills: state.skillUsageSnapshots,
              previousSkillCompositionDigest: source,
              skillCompositionDigest: nextState.changeLifecycle?.skillCompositionDigest,
            }
          : {}),
        changedPluginIds: compatibility.changedPluginIds,
        ...(contributorCompatibility
          ? { changedContributorIds: contributorCompatibility.changedContributorIds }
          : {}),
      },
    });
    await this.store.commit({
      state: nextState,
      event: changed,
      previousStateVersion: state.stateVersion,
    });
  }

  async flushTelemetry(runId: string): Promise<RuntimeDiagnostic[]> {
    try {
      const [cursor, run, workflow, projectSnapshot, trajectory] = await Promise.all([
        this.store.readTelemetryCursor(runId),
        this.store.loadRun(runId),
        this.store.loadWorkflow(runId),
        this.store.loadProjectSnapshot(runId),
        this.store.loadTrajectory(runId),
      ]);
      const events = trajectory.filter((item) => item.sequence > cursor.trajectoryOffset);
      if (events.length === 0) return [];
      await this.telemetry.export({ run, workflow, projectSnapshot, events, trajectory });
      const last = events.at(-1);
      if (!last) return [];
      await this.store.writeTelemetryCursor({
        schemaVersion: 1,
        runId,
        trajectoryOffset: last.sequence,
        updatedAt: this.clock().toISOString(),
      });
      return [];
    } catch (error) {
      return [
        {
          level: 'warning',
          code: 'telemetry.export-failed',
          message: error instanceof Error ? error.message : String(error),
        },
      ];
    }
  }

  private async inspectWorkflowDrift(state: RunState): Promise<RunStatusView['workflowDrift']> {
    const base = { expectedDigest: state.workflowDigest };
    if (!state.workflowSource || !this.workflowSource) {
      return { ...base, checked: false, changed: false };
    }
    try {
      const current = await this.workflowSource.load(state.workflowSource);
      return {
        ...base,
        checked: true,
        changed: current.digest !== state.workflowDigest,
        currentDigest: current.digest,
      };
    } catch (error) {
      return {
        ...base,
        checked: true,
        changed: true,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

export class NoopTelemetry implements TelemetryPort {
  async export(): Promise<void> {}
}

export function previewAction(status: RunStatusView): EngineAction | null {
  return status.nextAction;
}
