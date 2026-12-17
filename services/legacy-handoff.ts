import {
  recoveryScope,
  recoveryPreview,
  recoveryReplay,
  type RecoveryRequest,
} from '../domains/runtime/legacy-recovery.js';
import { compareRunCompositions } from '../domains/runtime/run-upgrade.js';
import { assertVerificationReview } from '../domains/change-lifecycle/verification-review.js';
import { FileArtifactStore } from '../platform/evidence/file-artifact-store.js';
import type { Context } from '@deepseek-ai/cordis';
import type { WorkflowRunCoordinator } from '../domains/runtime/workflow-runs.js';
import type { RunState } from '../domains/engine/types.js';
import type { ChangeLifecycleState } from '../domains/change-lifecycle/transition.js';
import type {
  ExecutionWorkspaceIntent,
  ExecutionWorkspaceBinding,
} from '../domains/change-lifecycle/build-protocol.js';
import { BUILTIN_CHANGE_LIFECYCLE_DEFINITION } from '../domains/change-lifecycle/definition.js';
import { createVerificationInput } from '../domains/change-lifecycle/verification-input.js';
import { createVerifyWork } from '../domains/change-lifecycle/verify-work.js';
import {
  assertCandidateChecks,
  type TaskCandidate,
} from '../domains/change-lifecycle/task-acceptance.js';
import { completedTasks } from '../domains/change-lifecycle/task-flow.js';
import { approvedAcceptanceSet } from '../domains/change-lifecycle/acceptance-coverage.js';
import { evidenceInputDigest } from '../domains/evidence/input-snapshot.js';
import { canonicalJson } from '../domains/workflow-contract/canonical.js';
import type { PlanningAuthorityObservation } from './specification-planning.js';

interface HandoffAuthority {
  workspaceRoot: string;
  coordinator: WorkflowRunCoordinator;
  protectedBranches: (state: RunState) => readonly string[];
  bind: (state: RunState, intent: ExecutionWorkspaceIntent) => Promise<ExecutionWorkspaceBinding>;
  checkCandidate: (state: RunState, candidate: TaskCandidate) => Promise<void>;
  planning: (
    state: RunState,
    lifecycle: ChangeLifecycleState,
  ) => Promise<
    PlanningAuthorityObservation & {
      workspaceRepositoryId: string;
      projectConfigDigest: `sha256:${string}`;
    }
  >;
}

export async function recoverLegacy(
  ctx: Context,
  authority: HandoffAuthority,
  input: RecoveryRequest,
) {
  const { runId } = input;
  if (input.to === 'end') throw new Error('Use local termination for --to end');
  const { state, trajectory, pendingTransition } = await ctx.runStore.inspect(runId);
  if (!state || pendingTransition)
    throw new Error('Inspect the incomplete local Run journal before recovery');
  const replay = recoveryReplay(trajectory, input);
  if (replay) return replay;
  if (state.changeLifecycle?.protocol === 'tasks-v1')
    throw new Error('Use the active Tasks recovery path');
  const basic = recoveryPreview(state, input);
  const lifecycle = state.changeLifecycle!;
  const tasks = lifecycle.tasks ?? [];
  const profileId = state.trigger?.facts.verificationProfileId;
  const missing: string[] = [];
  const execution = state.workExecution;
  if (
    execution?.status === 'submitted' &&
    lifecycle.currentWork?.kind === 'build.execute' &&
    execution.pendingSubmission?.outcome.status === 'succeeded'
  ) {
    missing.push(
      'Settle the submitted package once with repoctopus run next --run ' +
        runId +
        ' before handoff.',
    );
  } else if (basic.pending.length)
    missing.push('Reconcile the original Work invocation before handoff.');
  if (
    execution?.actionOutcome?.status === 'failed' ||
    execution?.hostOutcome?.status === 'failed' ||
    lifecycle.verificationInvalidation ||
    lifecycle.buildProtocol?.verifyRepair ||
    lifecycle.waitCondition ||
    (lifecycle.blocker && lifecycle.blocker.code !== 'verification-input-pending')
  )
    missing.push('Resolve the recorded failure, blocker or pending decision before handoff.');
  if (
    lifecycle.phase === 'verify' &&
    lifecycle.currentWork &&
    (await ctx.evidenceCoordinator.hasUnsettledWorkAttempt(runId, lifecycle.currentWork.workId))
  )
    missing.push('Reconcile the active Verify attempt first.');
  if (!input.evidence?.candidate)
    missing.push('Supply the current commits and checks with --evidence-file.');
  if (
    !lifecycle.workspaceIntent ||
    !tasks.length ||
    !lifecycle.planningDigest ||
    !lifecycle.buildProtocol?.strategy
  )
    missing.push('Restore the approved Tasks, strategy and workspace intent.');
  const composition = ctx.compositionIdentity.current();
  if (compareRunCompositions(state, composition).status === 'migration_required')
    missing.push('Review catalog or configuration drift with run upgrade-check.');
  const commits: { repositoryId: string; head: string }[] = [];
  const paths: { repositoryId: string; paths: readonly string[] }[] = [];
  const template = () => ({
    candidate: {
      taskIds: tasks.map((t) => t.taskId),
      commits,
      checks: tasks.map((task) => ({
        name: '',
        result: 'unknown',
        note: '',
        acceptanceIds: task.acceptanceCriteria.map((c) => c.acceptanceId),
      })),
    },
    ...(input.to === 'archive'
      ? {
          review: tasks.flatMap((t) =>
            t.acceptanceCriteria.map(({ acceptanceId }) => ({
              acceptanceId,
              status: '',
              evidenceRef: '',
            })),
          ),
        }
      : {}),
  });
  const blocked = () => {
    if (input.confirm) throw new Error(missing.join(' '));
    return {
      ...basic,
      status: 'blocked' as const,
      confirmation: null,
      missing,
      commits,
      paths,
      resultTemplate: template(),
    };
  };
  try {
    if (typeof profileId !== 'string') throw new Error('Restore the approved Verify profile.');
    const plan = await ctx.evidenceCoordinator.compile(profileId);
    if (
      input.to === 'archive' &&
      (plan.nodes.length !== 1 || plan.nodes[0]?.type !== 'host-review')
    )
      missing.push(
        'Use --to verify for required team checks: ' +
          plan.nodes
            .filter((n) => n.required)
            .map((n) => n.id)
            .join(', '),
      );
    if (!lifecycle.workspaceIntent) return blocked();
    const binding = await authority.bind(state, lifecycle.workspaceIntent);
    const project = await ctx.runStore.loadProjectSnapshot(runId);
    const protocol = lifecycle.buildProtocol;
    for (const { repositoryId, head, checkoutPath } of binding.repositories) {
      commits.push({ repositoryId, head });
      const base =
        protocol?.binding?.repositories.find((r) => r.repositoryId === repositoryId)
          ?.headRevision ?? project.repositories.find((r) => r.id === repositoryId)?.head;
      if (!base) throw new Error('Missing original HEAD in ' + repositoryId);
      if (base !== head)
        paths.push({
          repositoryId,
          paths: await ctx.executionWorkspace.commitPaths(checkoutPath, base, head),
        });
    }
    const scope = recoveryScope(
      lifecycle,
      binding,
      project,
      paths,
      authority.protectedBranches(state),
    );
    if (!input.evidence?.candidate || !protocol || missing.length) return blocked();
    const { candidate, review } = input.evidence;
    const planning = await authority.planning(state, lifecycle);
    if (planning.status !== 'authorized')
      throw new Error(planning.reason + '. Restore or reapprove the changed specification.');
    const completed = completedTasks(tasks, candidate);
    assertCandidateChecks(completed, candidate, [], false, 'legacy-handoff');
    if (input.to === 'archive')
      assertVerificationReview(
        {
          schemaVersion: 1,
          kind: 'verification-review',
          inputDigest: evidenceInputDigest(candidate),
          entries: review,
        },
        evidenceInputDigest(candidate),
        approvedAcceptanceSet(tasks).acceptanceCriteria.map((c) => c.acceptanceId),
        candidate.checks,
        'legacy-handoff',
      );
    // Archive reuses bindings from the original Run. Dropping them here would
    // emit the same skill.bound event a second time when publishing.
    const resolveWork = (kind: string) =>
      ctx.teamSkillComposition.resolveWork(BUILTIN_CHANGE_LIFECYCLE_DEFINITION, kind);
    const skills = await resolveWork('evidence.verify');
    const remaining = [
      skills,
      await resolveWork('specification.close'),
      await resolveWork('delivery.publish'),
    ];
    const bindings = remaining.flatMap((work) => [work.actionSkill, ...work.augmentationSkills]);
    const next: ChangeLifecycleState = {
      schemaVersion: 2,
      identity: lifecycle.identity,
      definition: lifecycle.definition,
      revision: lifecycle.revision + 1,
      checkEpoch: lifecycle.checkEpoch + 1,
      phase: input.to,
      protocol: 'tasks-v1',
      scope,
      candidate,
      tasks: completed,
      workspaceIntent: lifecycle.workspaceIntent,
      legacyHandoff: { strategyDigest: protocol.strategy.semanticDigest },
      skillCompositionDigest: skills.effectiveComposition.digest,
      planningDigest: lifecycle.planningDigest!,
      ...(lifecycle.mode ? { mode: lifecycle.mode } : {}),
      currentWork: null,
      waitCondition: null,
      blocker: null,
    };
    const pending: RunState = {
      ...state,
      status: 'running',
      composition,
      changeLifecycle: next,
      skillUsageSnapshots: [...new Map(bindings.map((skill) => [skill.name, skill])).values()],
    };
    delete pending.workExecution;
    await authority.checkCandidate(pending, candidate);
    const { fingerprint, plan: currentPlan } = await ctx.evidenceCoordinator.planHandoff(
      pending,
      profileId,
    );
    const verification = createVerificationInput({
      runId,
      checkEpoch: next.checkEpoch,
      tasks: completed,
      candidateDigest: evidenceInputDigest(candidate),
      fingerprint,
      plan: currentPlan,
      projectConfigDigest: planning.projectConfigDigest,
      compositionDigest: composition.compositionDigest,
      skills: pending.skillUsageSnapshots!,
    });
    next.verificationInput = verification;
    if (input.to === 'verify')
      next.currentWork = createVerifyWork({
        definition: BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
        checkEpoch: next.checkEpoch,
        verification,
        actionSkill: skills.actionSkill,
        augmentationSkills: skills.augmentationSkills,
        skillComposition: skills.skillComposition,
        workspaceRepositoryId: planning.workspaceRepositoryId,
        repositoryIds: commits.map((r) => r.repositoryId),
      });
    const preview = recoveryPreview(state, input, {
      scope: scope.digest,
      verification: verification.digest,
    });
    if (!input.confirm) return { ...preview, status: 'preview' as const, commits, paths, missing };
    if (preview.confirmation !== input.confirm)
      throw new Error('Stale confirmation. Preview the current Run and candidate again.');
    const applied = await authority.coordinator.acceptHandoff(
      state,
      input,
      preview,
      pending,
      async () => {
        await authority.checkCandidate(pending, candidate);
        const observed = await authority.planning(state, lifecycle);
        if (
          observed.status !== 'authorized' ||
          (await ctx.evidenceCoordinator.planHandoff(pending, profileId)).fingerprint.digest !==
            fingerprint.digest
        )
          throw new Error('Planning or Verify inputs changed. Preview again.');
        if (input.to === 'archive') {
          const report = await new FileArtifactStore(authority.workspaceRoot).put(
            canonicalJson({
              kind: 'recovery-review',
              verification: verification.digest,
              reviewDigest: evidenceInputDigest(review),
              acceptanceSet: verification.acceptanceSetHash,
            }),
            { artifactType: 'verification-report', mediaType: 'application/json', redacted: true },
          );
          next.legacyHandoff!.archiveReview = { id: 'recovery-' + report.sha256, report };
        }
      },
    );
    if (applied.status === 'applied' && next.currentWork)
      await ctx.workExecutionAuthority.recordWorkCreated(runId, next.currentWork);
    return applied;
  } catch (error) {
    if (input.confirm) throw error;
    missing.push(error instanceof Error ? error.message : String(error));
    return blocked();
  }
}
