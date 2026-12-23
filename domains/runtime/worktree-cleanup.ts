import type { RunState } from '../engine/types.js';
import { assertPublicationReceipt } from '../delivery/publication-receipt.js';
import { changeAttempt, changeRunId } from '../change-lifecycle/host-workflow.js';

export interface ManagedCheckout {
  id: string;
  branch?: string;
  primary: string;
  root: string;
  registration: string;
  directoryId: string;
  commonDirectoryId: string;
  remoteHash: string;
  stage: 'created' | 'removing' | 'removed';
  reason?: string;
}

export interface WorktreeRecord {
  version: 1;
  primary: string;
  workspaceId: string;
  workspaceRepositoryId: string;
  changeId: string;
  runId: string;
  branch: string;
  remote: string;
  checkouts: ManagedCheckout[];
  snapshot?: string;
}

export function ownsWorktreeRun(record: WorktreeRecord, runId: string) {
  return record.runId === changeRunId(record) && changeAttempt(record.runId, runId) > 0;
}

export function delivered(record: WorktreeRecord, state: RunState) {
  const lifecycle = state.changeLifecycle;
  const receipt = lifecycle?.publicationReceipt;
  if (
    !receipt ||
    !lifecycle ||
    record.runId !== changeRunId(record) ||
    state.runId !== record.runId ||
    state.status !== 'completed' ||
    state.reconciliationRequired ||
    state.pendingActionId ||
    lifecycle.identity.runId !== record.runId ||
    lifecycle.identity.workspaceId !== record.workspaceId ||
    lifecycle.identity.changeId !== record.changeId ||
    lifecycle.workspaceIntent?.isolation !== 'worktree' ||
    receipt.runId !== record.runId ||
    receipt.changeId !== record.changeId
  ) {
    throw new Error('delivery-not-confirmed');
  }
  assertPublicationReceipt(receipt);
  return receipt;
}

export function publicationFor(record: WorktreeRecord, checkout: ManagedCheckout, state: RunState) {
  const receipt = delivered(record, state);
  const binding = state.changeLifecycle?.buildProtocol?.binding?.repositories.find(
    (repo) => repo.repositoryId === checkout.id,
  );
  if (
    !binding ||
    binding.isolation !== 'worktree' ||
    binding.branchRef !== (checkout.branch ?? record.branch) ||
    binding.worktreeId !== checkout.registration
  )
    throw new Error('execution-binding-changed');
  const items = receipt.items.filter((item) => item.repositoryId === checkout.id);
  if (
    items.some(
      (item) =>
        item.remote !== record.remote ||
        (item.role === 'business' && item.sourceBranch !== (checkout.branch ?? record.branch)),
    )
  ) {
    throw new Error('published-branch-changed');
  }
  return items;
}
