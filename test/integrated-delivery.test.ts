import { it, expect } from 'vitest';
import {
  remainingArchiveIntent,
  verifyIntegratedTargets,
} from '../services/integrated-delivery.js';
import {
  advanceBuildWorkspaceCheckpoint,
  type BuildWorkspaceCheckpoint,
} from '../domains/change-lifecycle/build-protocol.js';
import type { DeliveryIntentV3 } from '../domains/delivery/types.js';
import type { ProjectSnapshot } from '../domains/project/types.js';

const proof = {
  remote: 'origin',
  remoteIdentity: 'example/team/backend',
  targetBranch: 'release',
  remoteOid: 'reviewed',
};
const checkpoint: BuildWorkspaceCheckpoint = {
  schemaVersion: 1,
  revision: 4,
  digest: 'sha256:aa',
  repositories: [
    {
      repositoryId: 'backend',
      branchRef: 'fix',
      headRevision: 'merged',
      externalInputHead: 'reviewed',
      integratedTarget: proof,
    },
    { repositoryId: 'web', branchRef: 'fix', headRevision: 'pending' },
  ],
};
const intent: DeliveryIntentV3 = {
  schemaVersion: 3,
  changeId: 'issue-146',
  changeBranch: {
    repositoryId: 'workspace',
    remoteIdentity: 'example/team/workspace',
    sourceBranch: 'fix',
    targetBranch: 'main',
    remoteOid: 'a'.repeat(40),
  },
  businessDeliveries: ['web', 'backend'].map((repositoryId) => ({
    repositoryId,
    deliveryId: repositoryId,
    sourceBranch: 'fix',
    targetBranch: 'release',
    actions: ['push', 'merge_request'],
    commitMessage: 'fix',
  })),
  businessSplitReason: { kind: 'multi_repository', summary: 'Two repositories' },
};

it('freezes only outstanding routes and never invents a publication receipt for an integrated HEAD', () => {
  const pending = remainingArchiveIntent(intent, checkpoint, 'origin');
  expect(pending.businessDeliveries).toEqual([intent.businessDeliveries[0]]);
  expect(pending.businessSplitReason).toBeUndefined();
  expect(intent.businessDeliveries).toHaveLength(2);
  expect(remainingArchiveIntent(pending, checkpoint, 'origin')).toBe(pending);
  expect(() => remainingArchiveIntent(intent, checkpoint, 'other')).toThrow(/differs/);
  expect(() =>
    remainingArchiveIntent(
      {
        ...intent,
        businessDeliveries: [{ ...intent.businessDeliveries[1]!, targetBranch: 'main' }],
      },
      checkpoint,
      'origin',
    ),
  ).toThrow(/differs/);
  expect(() =>
    remainingArchiveIntent(
      { ...intent, businessDeliveries: [intent.businessDeliveries[1]!] },
      checkpoint,
      'origin',
    ),
  ).toThrow(/already integrated/);
});

it('keeps the fact when another package advances and drops it on a new local revision', () => {
  const advance = (id: string) =>
    advanceBuildWorkspaceCheckpoint({
      current: checkpoint,
      writableRepositoryIds: [id],
      observed: checkpoint.repositories.map((r) =>
        r.repositoryId === id ? { ...r, headRevision: 'new' } : r,
      ),
      relations: {
        backend: id === 'backend' ? 'fast-forward' : 'unchanged',
        web: id === 'web' ? 'fast-forward' : 'unchanged',
      },
    });
  expect(remainingArchiveIntent(intent, advance('web'), 'origin').businessDeliveries).toHaveLength(
    1,
  );
  const next = advance('backend');
  expect(remainingArchiveIntent(intent, next, 'origin')).toBe(intent);
  expect(next.repositories[0]?.externalInputHead).toBe('reviewed');
});

it('rechecks source, identity and both ancestry proofs even after the original target advances', async () => {
  const repo = {
    id: 'backend',
    head: 'merged',
    path: '/backend',
    branch: 'fix',
    remoteIdentity: proof.remoteIdentity,
    worktree: { dirty: false },
  };
  const snapshot = () => Promise.resolve({ repositories: [repo] } as unknown as ProjectSnapshot);
  const target = { ...proof, repositoryId: 'backend', remoteOid: 'later' };
  const provider = { targetBranch: () => Promise.resolve(target) };
  const verify = (missing = '') =>
    verifyIntegratedTargets(checkpoint, snapshot, provider, {
      isAncestor: (_path, oid, head) => Promise.resolve(head === 'later' && oid !== missing),
    });
  await expect(verify()).resolves.toBeUndefined();
  for (const missing of ['reviewed', 'merged'])
    await expect(verify(missing)).rejects.toThrow(/history/);
  target.remoteIdentity = 'different';
  await expect(verify()).rejects.toThrow(/history/);
  repo.head = 'new';
  await expect(verify()).rejects.toThrow(/checkout/);
});
