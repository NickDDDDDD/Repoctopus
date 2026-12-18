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

/** Check the destination name and local remote configuration only. */
export async function localTargetBranch(input: {
  repositoryPath: string;
  repositoryId: string;
  targetBranch: string;
  remote: string;
  localOrigin?: string | null;
}): Promise<TargetBranchSnapshot> {
  const { repositoryPath, repositoryId, targetBranch, remote } = input;
  await git(repositoryPath, ['check-ref-format', '--branch', targetBranch]);
  const remoteIdentity =
    remote === 'origin' && input.localOrigin
      ? input.localOrigin
      : normalizeRemoteIdentity(await git(repositoryPath, ['remote', 'get-url', '--', remote]));
  return { repositoryId, targetBranch, remote, remoteIdentity };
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
