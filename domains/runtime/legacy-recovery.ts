import { assertTaskChanges, createShapeScope } from '../change-lifecycle/task-flow.js';
import type { ExecutionWorkspaceBinding } from '../change-lifecycle/build-protocol.js';
import type { ProjectSnapshot } from '../project/types.js';
import { changeRunId } from '../change-lifecycle/host-workflow.js';
import { transitionResult, type ChangeLifecycleState } from '../change-lifecycle/transition.js';
import type { TaskCandidate } from '../change-lifecycle/task-acceptance.js';
import { evidenceInputDigest } from '../evidence/input-snapshot.js';
import type { RunState } from '../engine/types.js';
import { RECOVERY_TRANSITIONS } from '../trajectory/recovery-transitions.js';
import type { TrajectoryEvent } from '../trajectory/types.js';
import type { RunStorePort } from './types.js';

export interface RecoveryRequest {
  runId: string;
  to: keyof typeof RECOVERY_TRANSITIONS;
  actor: string;
  implementationRunnerId?: string;
  confirm?: string;
  reason?: string;
  evidence?: { candidate: TaskCandidate; review?: unknown };
}

export function recoveryScope(
  lifecycle: ChangeLifecycleState,
  binding: ExecutionWorkspaceBinding,
  project: ProjectSnapshot,
  paths: readonly { repositoryId: string; paths: readonly string[] }[],
  protectedBranches: readonly string[],
) {
  const protocol = lifecycle.buildProtocol;
  if (!lifecycle.workspaceIntent || !protocol)
    throw new Error('Restore the approved workspace and strategy.');
  const original = binding.repositories.map(({ repositoryId, branch }) => {
    const base = protocol.binding?.repositories.find((r) => r.repositoryId === repositoryId);
    const registered = project.repositories.find((r) => r.id === repositoryId);
    if (
      !registered ||
      registered.branch !== branch ||
      (protocol.binding &&
        (!base ||
          base.branchRef !== branch ||
          protocol.binding.localOverlayRef !==
            'execution-workspace:' + binding.localDigest.slice(-24)))
    )
      throw new Error('Restore the approved checkout and branch for ' + repositoryId);
    return { repositoryId, branch, head: base?.headRevision ?? registered.head };
  });
  // Without a Plan, only the exact changed files are proposed for confirmation.
  // An existing envelope always limits the proposed scope, even during repair.
  const envelope = protocol.authorizationEnvelope ?? protocol.planEvidence?.authorizationEnvelope;
  const scope = createShapeScope(
    {
      intent: lifecycle.workspaceIntent,
      binding: { ...binding, repositories: original },
      writeScopes: paths.filter((p) => p.paths.length),
      constraints: [],
    },
    protectedBranches,
  );
  if (envelope) {
    const allowed = {
      ...scope,
      writeScopes: original.map(({ repositoryId }) => ({
        repositoryId,
        paths: envelope.writeScopes
          .filter((p) => p.startsWith(repositoryId + ':'))
          .map((p) => p.slice(repositoryId.length + 1)),
      })),
    };
    for (const repo of paths) assertTaskChanges(allowed, repo.repositoryId, repo.paths);
  } else if (protocol.plan && paths.length)
    throw new Error('Restore the approved write authorization or isolate the changed commits.');
  return scope;
}

export function recoveryPreview(state: RunState, input: RecoveryRequest, facts: unknown = null) {
  const lifecycle = state.changeLifecycle;
  if (
    !lifecycle ||
    state.runId !== input.runId ||
    lifecycle.identity.runId !== state.runId ||
    changeRunId(lifecycle.identity) !== state.runId
  )
    throw new Error('Cannot identify the local Change Run');
  const {
    phase,
    currentWork,
    waitCondition,
    blocker,
    publicationReceipt,
    specificationClosure,
    archiveDeliveryInput,
  } = lifecycle;
  const end = input.to === 'end';
  if (
    !['running', 'waiting', 'blocked'].includes(state.status) ||
    ![
      'build',
      'verify',
      ...(end ? ['archive', ...(lifecycle.protocol === 'tasks-v1' ? ['shape'] : [])] : []),
    ].includes(phase) ||
    (lifecycle.protocol !== undefined && lifecycle.protocol !== 'tasks-v1')
  )
    throw new Error('Recovery requires an active eligible Change Run.');
  const execution = state.workExecution;
  const unresolved =
    execution &&
    ['invoking', 'unknown', 'submitted', 'claimed', 'context-delivered'].includes(execution.status);
  const pending = unresolved
    ? ['Check the original invocation and any external effects. Ending locally cannot cancel them.']
    : [];
  if (phase === 'archive' && !publicationReceipt)
    pending.push('No final publication receipt. Verify remote OIDs before any later delivery.');
  const skipped =
    end || lifecycle.protocol === 'tasks-v1'
      ? []
      : [
          ...(phase === 'build' ? ['remaining Build'] : []),
          ...(input.to === 'archive' ? ['Verify'] : []),
        ];
  return {
    runId: state.runId,
    to: input.to,
    actor: input.actor,
    phase,
    runStatus: state.status,
    stateVersion: state.stateVersion,
    changeId: lifecycle.identity.changeId,
    skipped,
    workId: currentWork?.workId ?? null,
    waitId: waitCondition?.waitId ?? null,
    blocker,
    execution: execution
      ? {
          workId: execution.workId,
          status: execution.status,
          attempt: execution.attempt,
          unknownKind: execution.unknownKind ?? null,
        }
      : null,
    pending,
    archive: {
      prepared: archiveDeliveryInput?.digest ?? null,
      closure: specificationClosure?.closureId ?? null,
      publicationReceipt: publicationReceipt ?? null,
      unarchived: !specificationClosure,
      remainingTasks:
        lifecycle.tasks?.filter((task) => task.status !== 'completed').map((task) => task.taskId) ??
        [],
    },
    ...(end
      ? {
          retainedCheckouts:
            lifecycle.scope?.binding.repositories.map(({ repositoryId, branch }) => ({
              repositoryId,
              branch,
            })) ?? [],
          published:
            publicationReceipt?.items.map(({ repositoryId, sourceBranch, publishedOid }) => ({
              repositoryId,
              sourceBranch,
              publishedOid,
            })) ?? [],
          unconfirmedRepositories: publicationReceipt
            ? []
            : [
                ...new Set([
                  ...(archiveDeliveryInput?.businessDeliveries.map((item) => item.repositoryId) ??
                    []),
                  ...(archiveDeliveryInput ? [archiveDeliveryInput.changeBranch.repositoryId] : []),
                ]),
              ],
        }
      : {}),
    acceptedEvidenceBundleIds: state.acceptedEvidenceBundleIds,
    completedPackages:
      lifecycle.buildProtocol?.packageCompletions?.map((item) => item.packageId) ?? [],
    confirmation: evidenceInputDigest({
      state,
      to: input.to,
      actor: input.actor,
      ...(input.implementationRunnerId
        ? { implementationRunnerId: input.implementationRunnerId }
        : {}),
      evidence: input.evidence ?? null,
      facts,
    }),
  };
}

export function recoveryReplay(trajectory: readonly TrajectoryEvent[], input: RecoveryRequest) {
  if (!input.confirm) return;
  if (!input.reason?.trim() || !input.actor.trim())
    throw new Error('Confirmation requires an operator and --reason');
  const saved = trajectory.find(
    (e) =>
      e.runId === input.runId &&
      e.type === 'change.lifecycle.transitioned' &&
      e.eventId === 'recover:' + input.confirm,
  );
  if (!saved) return;
  if (saved.data.requestDigest !== evidenceInputDigest(input))
    throw new Error('Recovery request does not match the original confirmation');
  return {
    status: 'replayed' as const,
    runId: input.runId,
    to: input.to,
    stateVersion: saved.stateVersion,
    reviewId: saved.data.reviewId,
  };
}

export function recoveryCommit(
  state: RunState,
  sequence: number,
  input: RecoveryRequest,
  preview: ReturnType<typeof recoveryPreview>,
  next: RunState,
) {
  if (!input.reason?.trim() || !input.actor.trim() || preview.confirmation !== input.confirm)
    throw new Error('Stale recovery confirmation or missing --reason. Preview this Run again.');
  const lifecycle = state.changeLifecycle!;
  const timestamp = new Date().toISOString();
  const updated = { ...next, updatedAt: timestamp, stateVersion: state.stateVersion + 1 };
  const { fact } = transitionResult(
    { ...lifecycle, status: state.status },
    { ...updated.changeLifecycle!, status: updated.status },
    RECOVERY_TRANSITIONS[input.to],
  );
  const reviewId = updated.changeLifecycle?.legacyHandoff?.archiveReview?.id ?? null;
  const event: TrajectoryEvent = {
    schemaVersion: 1,
    sequence,
    eventId: 'recover:' + input.confirm,
    timestamp,
    type: 'change.lifecycle.transitioned',
    runId: state.runId,
    stateVersion: updated.stateVersion,
    compositionDigest: updated.composition.compositionDigest,
    data: {
      changeLifecycleTransition: fact,
      requestDigest: evidenceInputDigest(input),
      preview,
      reason: input.reason,
      reviewId,
      previousLifecycle: lifecycle,
      previousSkills: state.skillUsageSnapshots ?? [],
      previousCompositionDigest: state.composition.compositionDigest,
      ...(input.evidence ? { evidence: input.evidence } : {}),
      ...(input.to === 'end' ? { workflowRunResult: 'manually_ended' } : {}),
    },
  };
  return {
    state: updated,
    event,
    value: {
      status: 'applied' as const,
      runId: input.runId,
      to: input.to,
      stateVersion: updated.stateVersion,
      reviewId,
      preview,
    },
  };
}

// Only the local journal participates. Do not resolve project configuration, Git,
// provider, or a possibly obsolete Build/Verify schema on the termination path.
export async function endLocalRun(
  store: Pick<RunStorePort, 'inspect' | 'commit' | 'recover'>,
  input: RecoveryRequest,
) {
  if (input.to !== 'end' || input.evidence) throw new Error('Expected --to end without evidence');
  if (input.confirm) await store.recover(input.runId);
  const { state, trajectory, pendingTransition } = await store.inspect(input.runId);
  if (!state || pendingTransition)
    throw new Error(
      'Missing Run or incomplete local journal. Reconcile the local transition first.',
    );
  const replay = recoveryReplay(trajectory, input);
  if (replay) return replay;
  const preview = recoveryPreview(state, input);
  if (!input.confirm) return { status: 'preview' as const, ...preview };
  const lifecycle = state.changeLifecycle!;
  const ended: ChangeLifecycleState = {
    ...lifecycle,
    revision: lifecycle.revision + 1,
    checkEpoch: lifecycle.checkEpoch + 1,
    currentWork: null,
    waitCondition: null,
    blocker: null,
  };
  const {
    value,
    event,
    state: updated,
  } = recoveryCommit(state, trajectory.length + 1, input, preview, {
    ...state,
    status: 'manually_ended',
    changeLifecycle: ended,
    pendingActionId: null,
  });
  await store.commit({ state: updated, event, previousStateVersion: state.stateVersion });
  return value;
}
