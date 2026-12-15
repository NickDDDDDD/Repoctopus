import {
  adoptReviewedDesignCheckpoint,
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
  reviewedTargets?: string,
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
        await confirmDesignTargets(
          ctx.project,
          project,
          config.shared.delivery?.publication.remote ?? 'origin',
          reviewedTargets,
        ),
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
        updated.event.data.invalidatedPackages = revision.invalidation?.affectedPackageIds ?? [];
        updated.event.data.previousCheckEvidenceId = protocol.checkEvidence?.evidenceId;
      }
      return {
        ...updated,
        value: { adopted: true, runId, stateVersion: updated.state.stateVersion },
      };
    },
  );
}

type ReviewedTarget = {
  remote: string;
  remoteIdentity: string;
  targetBranch: string;
  remoteOid: string;
};

export async function confirmDesignTargets(
  provider: Pick<Context['project'], 'targetBranch'>,
  project: ProjectSnapshot,
  remote: string,
  requested?: string,
) {
  const targets = new Map<string, ReviewedTarget>();
  if (!requested) return targets;
  for (const item of requested.split(',')) {
    const match = /^([^=,]+)=(.+)@([a-f0-9]{40}(?:[a-f0-9]{24})?)$/u.exec(item);
    const repo = project.repositories.find((r) => r.id === match?.[1]);
    const branch = match?.[2];
    if (
      !repo?.remoteIdentity ||
      !branch ||
      branch === repo.branch ||
      targets.has(repo.id) ||
      branch.startsWith('-') ||
      branch.startsWith('refs/') ||
      branch.includes('@{')
    ) {
      throw new Error(
        'migration_required: expected unique --reviewed-targets repo=target-branch@full-oid for business targets distinct from the source',
      );
    }
    const target = await provider.targetBranch({
      repositoryId: repo.id,
      repositoryPath: repo.path,
      remote,
      targetBranch: branch,
      fetchMissingTarget: true,
    });
    if (
      target.remoteIdentity !== repo.remoteIdentity ||
      target.repositoryId !== repo.id ||
      target.remote !== remote ||
      target.targetBranch !== branch ||
      target.remoteOid !== match?.[3]
    ) {
      throw new Error(
        'migration_required: reviewed target does not match the published branch in ' + repo.id,
      );
    }
    targets.set(repo.id, {
      remote,
      remoteIdentity: target.remoteIdentity,
      targetBranch: branch,
      remoteOid: target.remoteOid,
    });
  }
  return targets;
}

// A change to a managed business checkout needs a separate, explicit Git
// review. It can invalidate work, but can never establish a new completion.
export async function reviewRevision(
  git: Pick<Context['executionWorkspace'], 'isAncestor' | 'commitPaths'>,
  protocol: BuildProtocolState,
  project: ProjectSnapshot,
  workspaceId: string,
  requested?: string,
  targets: ReadonlyMap<string, ReviewedTarget> = new Map(),
) {
  const checkpoint = protocol.workspaceCheckpoint,
    plan = protocol.plan;
  if (!checkpoint || !plan || protocol.verifyRepair || protocol.readInputRevalidations?.length)
    throw new Error('migration_required: incomplete or unsettled Build checkpoint');
  const reviewed: {
    repositoryId: string;
    from: string;
    head: string;
    targetBranch?: string;
    targetHead?: string;
    integrated?: true;
  }[] = [];
  const targetHeads = new Map<string, string>();
  const integrated = new Map<string, ReviewedTarget>();
  const rewritten = new Set<string>();
  for (const baseline of checkpoint.repositories) {
    const repo = project.repositories.find((r) => r.id === baseline.repositoryId);
    if (!repo || repo.branch !== baseline.branchRef)
      throw new Error('migration_required: checkout changed');
    if (repo.id === workspaceId || (repo.head === baseline.headRevision && !targets.has(repo.id)))
      continue;
    const scopes = plan.packages
      .flatMap((p) => p.writeScopes)
      .filter((s) => s.repositoryId === repo.id);
    const target = targets.get(repo.id);
    const forward = await git.isAncestor(repo.path, baseline.headRevision, repo.head);
    if (!scopes.length || (!forward && !target))
      throw new Error('migration_required: unrelated or divergent repository ' + repo.id);
    if (target) {
      const base = protocol.binding?.repositories.find(
        (r) => r.repositoryId === repo.id,
      )?.headRevision;
      if (
        !base ||
        target.targetBranch === repo.branch ||
        !(await git.isAncestor(repo.path, base, target.remoteOid)) ||
        !(await git.isAncestor(repo.path, base, repo.head)) ||
        !(await git.isAncestor(repo.path, base, baseline.headRevision)) ||
        (baseline.externalInputHead &&
          !(await git.isAncestor(repo.path, baseline.externalInputHead, target.remoteOid)))
      ) {
        throw new Error(
          'migration_required: unrelated target or missing original history in ' + repo.id,
        );
      }
      if (!forward) rewritten.add(repo.id);
      targetHeads.set(repo.id, target.remoteOid);
    }
    const files = await git.commitPaths(
      repo.path,
      target?.remoteOid ?? baseline.headRevision,
      repo.head,
    );
    // A zero-path range alone is ambiguous (e.g. an empty source commit).
    if (!files.length && target && (await git.isAncestor(repo.path, repo.head, target.remoteOid))) {
      integrated.set(repo.id, target);
    } else if (
      !files.length ||
      repo.head === baseline.headRevision ||
      files.some(
        (file) =>
          !scopes.some((s) => s.paths.some((pattern) => runtimeWritePathMatches(pattern, file))),
      )
    ) {
      throw new Error('migration_required: commits outside approved write scopes in ' + repo.id);
    }
    reviewed.push({
      repositoryId: repo.id,
      from: baseline.headRevision,
      head: repo.head,
      ...(target ? { targetBranch: target.targetBranch, targetHead: target.remoteOid } : {}),
      ...(integrated.has(repo.id) ? { integrated: true as const } : {}),
    });
  }
  if (targetHeads.size !== targets.size)
    throw new Error('migration_required: remove stale or non-business target reviews');
  const expected = reviewed
    .map((r) => r.repositoryId + '=' + r.head)
    .sort()
    .join(',');
  if ((requested ?? '').split(',').sort().join(',') !== expected) {
    throw new Error(
      'migration_required: review every commit before accepting these changes: ' +
        reviewed
          .map((r) => r.repositoryId + ' ' + (r.targetHead ?? r.from) + '..' + r.head)
          .join(', ') +
        '. ' +
        (expected
          ? 'Only if all commits belong to this Change, repeat with --reviewed-heads ' + expected
          : 'Remove stale --reviewed-heads.'),
    );
  }
  if (!reviewed.length) return;
  const heads = new Map(
    reviewed.filter((r) => r.from !== r.head).map((r) => [r.repositoryId, r.head]),
  );
  const invalidation = heads.size
    ? createBuildInvalidation({
        source: 'workspace-input',
        classification: 'implementation',
        plan,
        packageCompletions: protocol.packageCompletions,
        affectedPackageIds: plan.packages
          .filter((p) => p.repositoryIds.some((id) => heads.has(id)))
          .map((p) => p.packageId),
        reason: 'Reviewed business revisions before resuming Design',
      })
    : null;
  const workspaceCheckpoint = adoptReviewedDesignCheckpoint(
    {
      current: checkpoint,
      observed: checkpoint.repositories.map((r) => {
        const proof = integrated.get(r.repositoryId);
        return {
          ...r,
          headRevision: heads.get(r.repositoryId) ?? r.headRevision,
          ...(proof ? { integratedTarget: proof } : {}),
        };
      }),
      writableRepositoryIds: [...heads.keys()],
      relations: Object.fromEntries(
        checkpoint.repositories.map((r) => [
          r.repositoryId,
          rewritten.has(r.repositoryId)
            ? 'non-fast-forward'
            : heads.has(r.repositoryId)
              ? 'fast-forward'
              : 'unchanged',
        ]),
      ),
    },
    targetHeads,
  );
  return {
    reviewed,
    invalidation,
    protocol: {
      ...protocol,
      workspaceCheckpoint,
      ...(invalidation
        ? {
            checkEvidence: null,
            packageCompletions: protocol.packageCompletions.filter((c) =>
              invalidation.retainedCompletionIds.includes(c.completionId),
            ),
            invalidations: [...protocol.invalidations, invalidation],
          }
        : {}),
      revision: protocol.revision + 1,
    },
  };
}
