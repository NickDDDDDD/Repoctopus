import path from 'node:path';

import type {
  CheckpointResult,
  DeliveryPolicy,
  DeliveryRepositoryFacts,
  DeliveryRepositoryIntent,
  PublicationAction,
} from '../../domains/delivery/types.js';
import type { RepositorySnapshot } from '../../domains/project/types.js';
import { isProtectedBranch } from '../../domains/delivery/branch-policy.js';
import { execute } from '../process/execute.js';
import { remoteBranchOids, ensureObservedTargetCommit } from './change-branch.js';

async function git(cwd: string, args: string[]): Promise<string> {
  return (await execute('git', args, { cwd })).stdout.trim();
}

interface GitWorktree {
  path: string;
  branch: string | null;
}

function parseGitWorktrees(output: string): GitWorktree[] {
  const worktrees: GitWorktree[] = [];
  let current: GitWorktree | null = null;
  for (const line of output.split(/\r?\n/u)) {
    if (line.startsWith('worktree ')) {
      if (current) worktrees.push(current);
      current = { path: line.slice('worktree '.length), branch: null };
    } else if (current && line.startsWith('branch refs/heads/')) {
      current.branch = line.slice('branch refs/heads/'.length);
    }
  }
  if (current) worktrees.push(current);
  return worktrees;
}

async function deliveryWorktree(repositoryPath: string, sourceBranch: string): Promise<string> {
  await git(repositoryPath, ['check-ref-format', '--branch', sourceBranch]);
  const worktrees = parseGitWorktrees(
    await git(repositoryPath, ['worktree', 'list', '--porcelain']),
  ).filter((worktree) => worktree.branch === sourceBranch);
  if (worktrees.length !== 1) {
    throw new Error(
      worktrees.length === 0
        ? `Source branch requires a checked-out Git worktree: ${sourceBranch}`
        : `Source branch has ambiguous Git worktrees: ${sourceBranch}`,
    );
  }
  return path.resolve(worktrees[0]!.path);
}

async function remoteOid(cwd: string, remote: string, branch: string): Promise<string | null> {
  return (await remoteBranchOids(cwd, remote, [branch]))[0] ?? null;
}

async function publishCheckpoint(
  cwd: string,
  remote: string,
  branch: string,
  expectedHead: string,
): Promise<CheckpointResult['publication']> {
  await git(cwd, ['push', '--set-upstream', remote, `${branch}:refs/heads/${branch}`]);
  const published = await remoteOid(cwd, remote, branch);
  if (published !== expectedHead)
    throw new Error(`Checkpoint remote verification failed for ${branch}`);
  const upstream = await git(cwd, [
    'rev-parse',
    '--abbrev-ref',
    '--symbolic-full-name',
    '@{upstream}',
  ]);
  const expectedUpstream = `${remote}/${branch}`;
  if (upstream !== expectedUpstream)
    throw new Error(
      `Checkpoint upstream verification failed for ${branch}: expected ${expectedUpstream}, received ${upstream}`,
    );
  return { remote, branch, remoteOid: published, upstream };
}

export class GitDeliveryAdapter {
  async checkpoint(
    repository: RepositorySnapshot,
    intent: DeliveryRepositoryIntent,
    policy: DeliveryPolicy,
  ): Promise<CheckpointResult> {
    if (!policy.checkpoint.automatic) throw new Error('Automatic checkpoint commits are disabled');
    const cwd = await deliveryWorktree(repository.path, intent.sourceBranch);
    const branch = await git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
    if (!branch) throw new Error(`Detached HEAD cannot be checkpointed: ${repository.id}`);
    if (branch !== intent.sourceBranch)
      throw new Error(
        `Source branch mismatch for ${repository.id}: expected ${intent.sourceBranch}, received ${branch}`,
      );
    if (isProtectedBranch(branch, policy.checkpoint.protectedBranches))
      throw new Error(`Protected branch cannot be checkpointed: ${branch}`);
    if (!new RegExp(policy.checkpoint.commitMessagePattern).test(intent.commitMessage))
      throw new Error(`Commit message does not match policy for ${repository.id}`);
    const checks = [
      ...(policy.checkpoint.quickChecks['*'] ?? []),
      ...(policy.checkpoint.quickChecks[repository.id] ?? []),
    ];
    const results: CheckpointResult['checks'] = [];
    for (const check of checks) {
      await execute(check.command, check.args, { cwd });
      results.push({ command: check.command, passed: true });
    }
    const status = await git(cwd, ['status', '--porcelain=v1', '--untracked-files=all']);
    const created = status.length > 0;
    if (created) {
      await git(cwd, ['add', '--all']);
      await git(cwd, ['commit', '-m', intent.commitMessage]);
    }
    const head = await git(cwd, ['rev-parse', 'HEAD']);
    return {
      repositoryId: repository.id,
      created,
      head,
      checks: results,
      publication: await publishCheckpoint(cwd, policy.publication.remote, branch, head),
    };
  }

  observeSource(repository: RepositorySnapshot, remote: string, branch: string) {
    return remoteOid(repository.path, remote, branch);
  }

  async inspect(
    repository: RepositorySnapshot,
    intent: DeliveryRepositoryIntent,
    policy: DeliveryPolicy,
    observation?: 'current-checkout',
  ): Promise<DeliveryRepositoryFacts> {
    // Scoped to the same guarded observation. Push and journal retries never pass this hint.
    const current = observation === 'current-checkout' && repository.branch === intent.sourceBranch;
    const cwd = current
      ? repository.path
      : await deliveryWorktree(repository.path, intent.sourceBranch);
    return this.inspectAt(cwd, repository, intent, policy, current);
  }

  private async inspectAt(
    cwd: string,
    repository: RepositorySnapshot,
    intent: DeliveryRepositoryIntent,
    policy: DeliveryPolicy,
    current: boolean,
  ): Promise<DeliveryRepositoryFacts> {
    const branch = current
      ? repository.branch
      : await git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
    if (!branch) throw new Error(`Detached HEAD cannot be delivered: ${repository.id}`);
    if (branch !== intent.sourceBranch)
      throw new Error(
        `Source branch mismatch for ${repository.id}: expected ${intent.sourceBranch}, received ${branch}`,
      );
    const [revision, status, [remoteSourceOid, remoteTargetOid]] = await Promise.all([
      git(cwd, ['rev-parse', 'HEAD', 'HEAD^{tree}']),
      current
        ? repository.worktree.dirty
          ? 'dirty'
          : ''
        : git(cwd, [
            'status',
            '--porcelain=v1',
            '-z',
            '--untracked-files=all',
            '--ignore-submodules=none',
          ]),
      remoteBranchOids(cwd, policy.publication.remote, [intent.sourceBranch, intent.targetBranch]),
    ]);
    const [head, tree] = revision.split(/\r?\n/u);
    if (current && head !== repository.head)
      throw new Error('Archive HEAD changed during publication');
    if (!head || !tree || remoteSourceOid === undefined)
      throw new Error('Incomplete Archive Git observation');
    if (!remoteTargetOid)
      throw new Error(
        `Remote target branch is missing for ${repository.id}: ${intent.targetBranch}`,
      );
    await ensureObservedTargetCommit(
      cwd,
      policy.publication.remote,
      intent.targetBranch,
      remoteTargetOid,
    );
    return {
      repositoryId: repository.id,
      repositoryName: repository.name,
      remoteIdentity: repository.remoteIdentity,
      sourceBranch: branch,
      targetBranch: intent.targetBranch,
      head,
      tree,
      remoteSourceOid,
      remoteTargetOid,
      clean: status.length === 0,
    };
  }

  async push(
    repository: RepositorySnapshot,
    action: PublicationAction,
    policy: DeliveryPolicy,
  ): Promise<string> {
    if (action.type !== 'git.push') throw new Error(`Unsupported Git action: ${action.type}`);
    const intent: DeliveryRepositoryIntent = {
      repositoryId: action.repositoryId,
      sourceBranch: action.sourceBranch,
      targetBranch: action.targetBranch,
      commitMessage: 'not-used',
      actions: ['push'],
    };
    const cwd = await deliveryWorktree(repository.path, intent.sourceBranch);
    const facts = await this.inspectAt(cwd, repository, intent, policy, false);
    if (!facts.clean) throw new Error('Business checkout is dirty before push: ' + repository.id);
    if (facts.head !== action.expectedHead)
      throw new Error(`Local HEAD drifted for ${repository.id}`);
    if (facts.remoteTargetOid !== action.expectedRemoteTargetOid)
      throw new Error(`Remote target drifted for ${repository.id}`);
    if (facts.remoteSourceOid !== action.expectedRemoteSourceOid) {
      if (facts.remoteSourceOid === facts.head) return facts.head;
      throw new Error(`Remote source drifted for ${repository.id}`);
    }
    if (facts.remoteSourceOid === facts.head) return facts.head;
    await git(cwd, [
      'push',
      policy.publication.remote,
      `${action.expectedHead}:refs/heads/${action.sourceBranch}`,
    ]);
    const published = await remoteOid(cwd, policy.publication.remote, action.sourceBranch);
    if (published !== facts.head)
      throw new Error(`Remote source verification failed for ${repository.id}`);
    return published;
  }
}
