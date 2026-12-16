import type { BuildWorkspaceCheckpoint } from '../domains/change-lifecycle/build-protocol.js';
import type { DeliveryIntentV3 } from '../domains/delivery/types.js';
import type { ProjectSnapshot } from '../domains/project/types.js';
import type { ProjectService } from './project.js';
import type { ExecutionWorkspaceService } from './execution-workspace.js';

// Only an explicit Design review can establish this fact. A merge is not a
// publication made by this Run, so it must not produce a push or MR receipt.
export function remainingArchiveIntent(
  intent: DeliveryIntentV3,
  checkpoint: BuildWorkspaceCheckpoint | null | undefined,
  remote: string,
): DeliveryIntentV3 {
  const businessDeliveries = intent.businessDeliveries.filter((delivery) => {
    const repo = checkpoint?.repositories.find((r) => r.repositoryId === delivery.repositoryId);
    const proof = repo?.integratedTarget;
    if (!proof) return true;
    if (
      proof.remote !== remote ||
      repo.branchRef !== delivery.sourceBranch ||
      proof.targetBranch !== delivery.targetBranch
    )
      throw new Error(
        'Archive route differs from the reviewed integrated target: ' + delivery.repositoryId,
      );
    return false;
  });
  if (businessDeliveries.length === intent.businessDeliveries.length) return intent;
  if (!businessDeliveries.length)
    throw new Error(
      'All reviewed business HEADs are already integrated. Archive v3 requires a pending business delivery. No publication was attempted.',
    );
  const result = { ...intent, businessDeliveries };
  if (businessDeliveries.length === 1) delete result.businessSplitReason;
  return result;
}

export async function verifyIntegratedTargets(
  checkpoint: BuildWorkspaceCheckpoint | null | undefined,
  snapshot: () => Promise<ProjectSnapshot>,
  project: Pick<ProjectService, 'targetBranch'>,
  git: Pick<ExecutionWorkspaceService, 'isAncestor'>,
) {
  if (!checkpoint?.repositories.some((r) => r.integratedTarget)) return;
  const current = await snapshot();
  for (const {
    repositoryId,
    headRevision,
    branchRef,
    integratedTarget: proof,
    externalInputHead,
  } of checkpoint.repositories) {
    if (!proof) continue;
    const repo = current.repositories.find((r) => r.id === repositoryId);
    if (
      !repo ||
      repo.branch !== branchRef ||
      repo.head !== headRevision ||
      repo.remoteIdentity !== proof.remoteIdentity ||
      repo.worktree.dirty ||
      externalInputHead !== proof.remoteOid
    )
      throw new Error('Integrated business checkout changed: ' + repositoryId);
    const observed = await project.targetBranch({
      repositoryId,
      repositoryPath: repo.path,
      remote: proof.remote,
      targetBranch: proof.targetBranch,
      fetchMissingTarget: true,
    });
    if (
      observed.remoteIdentity !== proof.remoteIdentity ||
      observed.repositoryId !== repositoryId ||
      observed.remote !== proof.remote ||
      observed.targetBranch !== proof.targetBranch ||
      !(await git.isAncestor(repo.path, proof.remoteOid, observed.remoteOid)) ||
      !(await git.isAncestor(repo.path, headRevision, observed.remoteOid))
    )
      throw new Error('Archive cannot confirm the reviewed integrated history: ' + repositoryId);
  }
}
