import type { ChangeBranchReference } from '../../domains/specification/types.js';
import { PlanningWorkspaceError, type TargetBranchSnapshot } from '../../domains/project/types.js';
import { execute } from '../process/execute.js';
import { normalizeRemoteIdentity } from './remote-identity.js';

async function git(cwd: string, args: string[]): Promise<string> {
  return (await execute('git', args, { cwd })).stdout.trim();
}

export async function remoteBranchOids(
  cwd: string,
  remote: string,
  branches: readonly string[],
): Promise<(string | null)[]> {
  const refs = branches.map((branch) => 'refs/heads/' + branch);
  const output = await git(cwd, ['ls-remote', '--heads', '--', remote, ...new Set(refs)]);
  const results = new Map<string, string>();
  for (const line of output.split(/\r?\n/u).filter(Boolean)) {
    const [oid, ref, ...extra] = line.split('\t');
    if (
      !oid ||
      !ref ||
      extra.length ||
      !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(oid) ||
      results.has(ref)
    )
      throw new Error('Invalid or ambiguous remote branch observation');
    // ls-remote also matches suffixes. Only an exact ref can authorize delivery.
    results.set(ref, oid);
  }
  return refs.map((ref) => results.get(ref) ?? null);
}

export async function ensureObservedTargetCommit(
  cwd: string,
  remote: string,
  branch: string,
  observedOid: string,
): Promise<void> {
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(observedOid))
    throw new Error('The observed remote target OID is invalid');
  const commit = `${observedOid}^{commit}`;
  if (
    await git(cwd, ['cat-file', '-e', commit]).then(
      () => true,
      () => false,
    )
  )
    return;
  try {
    await git(cwd, [
      'fetch',
      '--no-tags',
      '--no-recurse-submodules',
      '--no-write-fetch-head',
      '--refmap=',
      '--',
      remote,
      `refs/heads/${branch}`,
    ]);
    await git(cwd, ['cat-file', '-e', commit]);
  } catch (error) {
    throw new Error(
      `Could not retrieve observed target ${remote}/${branch} at ${observedOid}. Verify access to the remote and retry against its current target.`,
      { cause: error },
    );
  }
}

export async function inspectRemoteTargetBranch(input: {
  repositoryPath: string;
  repositoryId: string;
  remote: string;
  targetBranch: string;
  fetchMissingTarget?: boolean;
}): Promise<TargetBranchSnapshot> {
  if (!input.repositoryId.trim()) throw new Error('Workspace Repository ID is required');
  await git(input.repositoryPath, ['check-ref-format', '--branch', input.targetBranch]);
  const remoteUrl = await git(input.repositoryPath, ['remote', 'get-url', input.remote]);
  const [targetOid] = await remoteBranchOids(input.repositoryPath, input.remote, [
    input.targetBranch,
  ]);
  if (!targetOid) throw new Error(`Change target branch is not published: ${input.targetBranch}`);
  if (input.fetchMissingTarget)
    await ensureObservedTargetCommit(
      input.repositoryPath,
      input.remote,
      input.targetBranch,
      targetOid,
    );
  return {
    repositoryId: input.repositoryId,
    remote: input.remote,
    remoteIdentity: normalizeRemoteIdentity(remoteUrl),
    targetBranch: input.targetBranch,
    remoteOid: targetOid,
  };
}

export async function inspectPublishedChangeBranch(input: {
  planningChangeId?: string;
  repositoryPath: string;
  repositoryId: string;
  remote: string;
  sourceBranch: string;
  targetBranch: string;
}): Promise<ChangeBranchReference> {
  const published = await inspectRemoteChangeBranch(input);
  // Read the branch, commit and scoped changes from one status. Ignore
  // upstream ahead/behind counts, which may change after a background fetch.
  const { stdout } = await execute(
    'git',
    [
      'status',
      '--porcelain=v2',
      '--branch',
      '--no-ahead-behind',
      '-z',
      '--untracked-files=all',
      ...(input.planningChangeId
        ? [
            '--',
            'repoctopus.yaml',
            'openspec/config.yaml',
            'openspec/specs',
            'openspec/changes/' + input.planningChangeId,
          ]
        : []),
    ],
    { cwd: input.repositoryPath },
  );
  const header = /^# branch\.oid ([^\0]+)\0# branch\.head ([^\0]+)\0(?:# branch\.[^\0]+\0)*/u.exec(
    stdout,
  );
  const currentBranch = header?.[2],
    localOid = header?.[1];
  const worktreeStatus = stdout.slice(header?.[0].length ?? 0);
  if (currentBranch !== input.sourceBranch) {
    throw new PlanningWorkspaceError(
      'workspace-branch-mismatch',
      `Specification workspace must be checked out at Change branch: ${input.sourceBranch}`,
    );
  }
  if (localOid !== published.remoteOid) {
    throw new PlanningWorkspaceError(
      'workspace-unpublished',
      `Change branch is not synchronized with ${input.remote}: ${input.sourceBranch}. Inspect the local and remote commits, then publish the reviewed workspace HEAD before approval.`,
    );
  }
  if (worktreeStatus) {
    throw new PlanningWorkspaceError(
      'workspace-dirty',
      `Specification workspace must be clean before planning approval. Inspect git status in ${input.repositoryId}, commit the intended planning files on ${input.sourceBranch}, and publish that commit to ${input.remote}.`,
    );
  }
  return published;
}

export async function inspectCurrentPublishedChangeBranch(input: {
  planningChangeId?: string;
  repositoryPath: string;
  repositoryId: string;
  remote: string;
  targetBranch: string;
}): Promise<ChangeBranchReference> {
  const sourceBranch = await git(input.repositoryPath, ['branch', '--show-current']);
  if (!sourceBranch)
    throw new PlanningWorkspaceError(
      'workspace-branch-mismatch',
      'Specification workspace must be on a named Change branch. Restore its published working branch before approval.',
    );
  return inspectPublishedChangeBranch({ ...input, sourceBranch });
}

export async function inspectRemoteChangeBranch(input: {
  repositoryPath: string;
  repositoryId: string;
  remote: string;
  sourceBranch: string;
  targetBranch: string;
}): Promise<ChangeBranchReference> {
  if (!input.repositoryId.trim()) throw new Error('Workspace Repository ID is required');
  await Promise.all([
    git(input.repositoryPath, ['check-ref-format', '--branch', input.sourceBranch]),
    git(input.repositoryPath, ['check-ref-format', '--branch', input.targetBranch]),
  ]);
  if (input.sourceBranch === input.targetBranch) {
    throw new PlanningWorkspaceError(
      'workspace-branch-mismatch',
      `Change branch source and target branches must differ. Restore the published Change branch in ${input.repositoryId}; the checkout is currently on target ${input.targetBranch}.`,
    );
  }
  const remoteUrl = await git(input.repositoryPath, ['remote', 'get-url', input.remote]);
  const [sourceOid, targetOid] = await remoteBranchOids(input.repositoryPath, input.remote, [
    input.sourceBranch,
    input.targetBranch,
  ]);
  if (!sourceOid)
    throw new PlanningWorkspaceError(
      'workspace-unpublished',
      `Change branch is not published: ${input.sourceBranch}. Publish the reviewed workspace branch to ${input.remote} before approval.`,
    );
  if (!targetOid) throw new Error(`Change target branch is not published: ${input.targetBranch}`);
  return {
    repositoryId: input.repositoryId,
    remoteIdentity: normalizeRemoteIdentity(remoteUrl),
    sourceBranch: input.sourceBranch,
    targetBranch: input.targetBranch,
    remoteOid: sourceOid,
  };
}
