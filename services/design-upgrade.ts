import {
  advanceBuildWorkspaceCheckpoint,
  createBuildInvalidation,
  type BuildProtocolState,
} from '../domains/change-lifecycle/build-protocol.js';
import { runtimeWritePathMatches } from '../domains/change-lifecycle/work-guard.js';
import type { ProjectSnapshot } from '../domains/project/types.js';
import { BUILTIN_CHANGE_LIFECYCLE_DEFINITION } from '../domains/change-lifecycle/definition.js';
import { snapshotSkillDefinition } from '../platform/skill/snapshot.js';
import type { Context } from '@deepseek-ai/cordis';
import { lifecycleContributorSnapshot } from '../domains/change-lifecycle/contributors.js';
import { reconcileProjectSnapshots } from '../domains/project/snapshot.js';
import {
  assertDesignRevision,
  assertSkillUpgrade,
  assertUpgradePair,
  designUpgradeCommit,
  UPGRADE,
} from '../domains/runtime/design-upgrade.js';
import { canonicalJson } from '../domains/workflow-contract/canonical.js';
import { loadProjectConfig } from '../platform/project-configuration/file-config.js';

// One-shot bridge. The target composition is the unmodified release's own identity.
// No work, planning, evidence or remote delivery operation is performed here.
export async function recoverDesign(
  ctx: Context,
  workspaceRoot: string,
  runId: string,
  reviewedHeads?: string,
) {
  const target = ctx.compositionIdentity.current();
  const contributors = lifecycleContributorSnapshot([
    ...ctx.lifecycleDefinitions.snapshot().contributors,
    ...ctx.workDispatcher.snapshot().contributors,
    ...ctx.lifecycleValidators.snapshot().contributors,
    ...ctx.lifecycleExtensions.snapshot().contributors,
  ]);
  const previous = await ctx.runStore.loadProjectSnapshot(runId);
  return ctx.runStore.commitGuarded<{ adopted: boolean; runId: string; stateVersion: number }>(
    runId,
    async ({ state, trajectory, workflow }) => {
      if (
        state.runId !== runId ||
        workflow.digest !== state.workflowDigest ||
        previous.digest !== state.projectSnapshotDigest ||
        canonicalJson(state.lifecycleContributorSnapshot) !== canonicalJson(contributors)
      ) {
        throw new Error(
          'migration_required: original workflow, project or lifecycle contributors could not be verified.',
        );
      }
      const already = trajectory.some(
        (e) =>
          e.type === 'composition.changed' &&
          e.data.upgrade === UPGRADE &&
          e.compositionDigest === target.compositionDigest,
      );
      if (already && state.composition.compositionDigest === target.compositionDigest) {
        return { value: { adopted: false, runId, stateVersion: state.stateVersion } };
      }

      const execution = assertDesignRevision(state, trajectory);
      if (execution?.reason === 'validator-pending') {
        const { intent } = await ctx.workExecutionAuthority.loadAuthoritativePacket(runId);
        if (intent.compositionDigest !== state.composition.compositionDigest) {
          throw new Error('migration_required: pending Design intent has a different composition.');
        }
      }
      const config = await loadProjectConfig(workspaceRoot);
      assertUpgradePair(
        state.composition,
        target,
        config,
        state.trigger?.facts.projectConfigDigest,
      );
      const project = await ctx.project.snapshot({
        workspaceRoot,
        workspaceId: config.shared.workspace.id,
        workspaceRepositoryId: config.shared.workspace.repositoryId,
        repositories: config.repositories.map((repo) => ({ id: repo.id, path: repo.resolvedPath })),
      });
      const binding = state.changeLifecycle?.buildProtocol?.binding;
      if (
        !binding ||
        project.diagnostics.length ||
        reconcileProjectSnapshots(previous, project).changeClass === 'identity' ||
        binding.repositories.some(
          (bound) =>
            !project.repositories.some(
              (repo) => repo.id === bound.repositoryId && repo.branch === bound.branchRef,
            ),
        ) ||
        project.repositories.some((repo) => repo.worktree.dirty)
      ) {
        throw new Error(
          'migration_required: restore the original configuration, clean checkouts, remotes and bound branches before recovery.',
        );
      }
      const effective = await ctx.teamSkillComposition.compile(BUILTIN_CHANGE_LIFECYCLE_DEFINITION);
      const skills = await Promise.all(
        (state.skillUsageSnapshots ?? []).map(async (used) => {
          const definition = await ctx.skills.get(used.name, { cwd: workspaceRoot });
          if (!definition)
            throw new Error('migration_required: restore missing Skill ' + used.name);
          return snapshotSkillDefinition(definition);
        }),
      );
      assertSkillUpgrade(state, skills, effective.digest);
      const protocol = state.changeLifecycle!.buildProtocol!;
      const revision = await reviewRevision(
        ctx.executionWorkspace,
        protocol,
        project,
        config.shared.workspace.repositoryId,
        reviewedHeads,
      );
      const changeId = state.changeLifecycle!.identity.changeId;
      if (await ctx.specification.closureExecutionStarted(changeId)) {
        throw new Error('migration_required: a closure journal already exists for this Change.');
      }
      const { tasks } = await ctx.specification.tasks(changeId);
      const stale = tasks
        .filter((task) => task.status === 'completed' && task.completion?.source !== 'runtime-work')
        .map((task) => task.taskId);
      if (stale.length) {
        throw new Error(
          'migration_required: checked tasks without matching Runtime receipts: ' +
            stale.join(', ') +
            '. Restore mistaken task IDs or reopen revised tasks in tasks.md ([ ]), commit, then retry. Keep valid completions.',
        );
      }
      const updated = designUpgradeCommit(
        state,
        target,
        trajectory.length + 1,
        new Date().toISOString(),
        'sha256:' + config.effectiveDigest,
        skills,
        effective.digest,
        execution,
      );
      if (revision) {
        updated.state.changeLifecycle!.buildProtocol = revision.protocol;
        updated.event.data.reviewedRevisions = revision.reviewed;
        updated.event.data.invalidatedPackages = revision.invalidation.affectedPackageIds;
        updated.event.data.previousCheckEvidenceId = protocol.checkEvidence?.evidenceId;
      }
      return {
        ...updated,
        value: { adopted: true, runId, stateVersion: updated.state.stateVersion },
      };
    },
  );
}

// A change to a managed business checkout needs a separate, explicit Git
// review. It can invalidate work, but can never establish a new completion.
export async function reviewRevision(
  git: Pick<Context['executionWorkspace'], 'isAncestor' | 'commitPaths'>,
  protocol: BuildProtocolState,
  project: ProjectSnapshot,
  workspaceId: string,
  requested?: string,
) {
  const checkpoint = protocol.workspaceCheckpoint,
    plan = protocol.plan;
  if (!checkpoint || !plan || protocol.verifyRepair || protocol.readInputRevalidations?.length)
    throw new Error('migration_required: incomplete or unsettled Build checkpoint');
  const reviewed: { repositoryId: string; from: string; head: string }[] = [];
  for (const baseline of checkpoint.repositories) {
    const repo = project.repositories.find((r) => r.id === baseline.repositoryId);
    if (!repo || repo.branch !== baseline.branchRef)
      throw new Error('migration_required: checkout changed');
    if (repo.head === baseline.headRevision || repo.id === workspaceId) continue;
    const scopes = plan.packages
      .flatMap((p) => p.writeScopes)
      .filter((s) => s.repositoryId === repo.id);
    if (!scopes.length || !(await git.isAncestor(repo.path, baseline.headRevision, repo.head)))
      throw new Error('migration_required: unrelated or divergent repository ' + repo.id);
    const files = await git.commitPaths(repo.path, baseline.headRevision, repo.head);
    if (
      !files.length ||
      files.some(
        (file) =>
          !scopes.some((s) => s.paths.some((pattern) => runtimeWritePathMatches(pattern, file))),
      )
    ) {
      throw new Error('migration_required: commits outside approved write scopes in ' + repo.id);
    }
    reviewed.push({ repositoryId: repo.id, from: baseline.headRevision, head: repo.head });
  }
  const expected = reviewed
    .map((r) => r.repositoryId + '=' + r.head)
    .sort()
    .join(',');
  if ((requested ?? '').split(',').sort().join(',') !== expected) {
    throw new Error(
      'migration_required: review every commit before accepting these changes: ' +
        reviewed.map((r) => r.repositoryId + ' ' + r.from + '..' + r.head).join(', ') +
        '. ' +
        (expected
          ? 'Only if all commits belong to this Change, repeat with --reviewed-heads ' + expected
          : 'Remove stale --reviewed-heads.'),
    );
  }
  if (!reviewed.length) return;
  const heads = new Map(reviewed.map((r) => [r.repositoryId, r.head]));
  const invalidation = createBuildInvalidation({
    source: 'workspace-input',
    classification: 'implementation',
    plan,
    packageCompletions: protocol.packageCompletions,
    affectedPackageIds: plan.packages
      .filter((p) => p.repositoryIds.some((id) => heads.has(id)))
      .map((p) => p.packageId),
    reason: 'Reviewed business revisions before resuming Design',
  });
  const workspaceCheckpoint = advanceBuildWorkspaceCheckpoint({
    current: checkpoint,
    observed: checkpoint.repositories.map((r) => ({
      ...r,
      headRevision: heads.get(r.repositoryId) ?? r.headRevision,
    })),
    writableRepositoryIds: [...heads.keys()],
    relations: Object.fromEntries(
      checkpoint.repositories.map((r) => [
        r.repositoryId,
        heads.has(r.repositoryId) ? 'fast-forward' : 'unchanged',
      ]),
    ),
  });
  return {
    reviewed,
    invalidation,
    protocol: {
      ...protocol,
      workspaceCheckpoint,
      checkEvidence: null,
      packageCompletions: protocol.packageCompletions.filter((c) =>
        invalidation.retainedCompletionIds.includes(c.completionId),
      ),
      invalidations: [...protocol.invalidations, invalidation],
      revision: protocol.revision + 1,
    },
  };
}
