import { describe, expect, it, vi } from 'vitest';

import {
  ResumablePublicationExecutor,
  createPublicationJournal,
  type PublicationItemExecutor,
  type PublicationJournal,
  type PublicationJournalItemIntent,
  type PublicationJournalStore,
} from '../domains/delivery/publication-journal.js';
import { PublicationResultUnknownError } from '../domains/delivery/publication-result-unknown.js';
import { PublicationNotAppliedError } from '../domains/delivery/publication-not-applied.js';
import type { PublicationReceiptItem } from '../domains/delivery/publication-receipt.js';

class MemoryStore implements PublicationJournalStore {
  journal: PublicationJournal | null = null;
  load(): Promise<PublicationJournal | null> {
    return Promise.resolve(this.journal ? structuredClone(this.journal) : null);
  }
  create(journal: PublicationJournal): Promise<void> {
    this.journal = structuredClone(journal);
    return Promise.resolve();
  }
  compareAndSet(journal: PublicationJournal, expectedDigest: `sha256:${string}`): Promise<void> {
    if (this.journal?.digest !== expectedDigest) throw new Error('CAS conflict');
    this.journal = structuredClone(journal);
    return Promise.resolve();
  }
}

function intent(
  id: string,
  repositoryId: string,
  role: 'business' | 'specification',
): PublicationJournalItemIntent {
  return {
    publicationId: id,
    role,
    ...(role === 'business' ? { deliveryId: id } : {}),
    repositoryId,
    remoteIdentity: `team/${repositoryId}`,
    remote: 'origin',
    sourceBranch: `feature/${id}`,
    targetBranch: 'main',
    mergeRequestTitle: `Publish ${id}`,
    mergeRequestBody: `Verified ${id}`,
    expectedOid: (repositoryId === 'workspace' ? 'c' : id.charAt(0)).repeat(40),
    operation: 'push-and-create-or-adopt-mr',
  };
}

function result(value: PublicationJournalItemIntent): PublicationReceiptItem {
  return {
    publicationId: value.publicationId,
    role: value.role,
    ...(value.deliveryId ? { deliveryId: value.deliveryId } : {}),
    repositoryId: value.repositoryId,
    remoteIdentity: value.remoteIdentity,
    remote: value.remote,
    sourceBranch: value.sourceBranch,
    targetBranch: value.targetBranch,
    publishedOid: value.expectedOid,
    mergeRequest: {
      provider: 'github',
      repositoryId: value.repositoryId,
      number: value.publicationId.length,
      url: `https://github.com/${value.remoteIdentity}/pull/${value.publicationId.length}`,
    },
    provenance: 'runtime-created',
    verifiedAt: '2026-10-24T00:00:00.000Z',
  };
}

function adapter(input: {
  remoteOids: Map<string, string>;
  mergeRequests: Map<string, PublicationReceiptItem>;
  push?: PublicationItemExecutor['push'];
  createMergeRequest?: PublicationItemExecutor['createMergeRequest'];
}): PublicationItemExecutor {
  return {
    observePush: (candidate) =>
      Promise.resolve(input.remoteOids.get(candidate.publicationId) ?? null),
    push:
      input.push ??
      ((candidate) => {
        input.remoteOids.set(candidate.publicationId, candidate.expectedOid);
        return Promise.resolve(candidate.expectedOid);
      }),
    observeMergeRequest: (candidate) =>
      Promise.resolve(input.mergeRequests.get(candidate.publicationId) ?? null),
    createMergeRequest:
      input.createMergeRequest ??
      ((candidate) => {
        const receipt = result(candidate);
        input.mergeRequests.set(candidate.publicationId, receipt);
        return Promise.resolve(receipt);
      }),
  };
}

describe('resumable multi-repository publication', () => {
  it('hands off the exact pushed CodeHub branch without inventing an MR or repeating a push', async () => {
    const item = {
      ...intent('app', 'app', 'business'),
      remoteIdentity: 'szv-y.codehub.huawei.com/org/team/app',
    };
    const store = new MemoryStore();
    const remoteOids = new Map<string, string>();
    const port = adapter({ remoteOids, mergeRequests: new Map() });
    const push = vi.spyOn(port, 'push');
    const lookup = vi
      .spyOn(port, 'observeMergeRequest')
      .mockRejectedValue(new Error('Unsupported GitHub remote identity'));
    const run = (confirmGitHandoff = false) =>
      new ResumablePublicationExecutor(store, port).publish({
        runId: 'run',
        changeId: 'change',
        items: [item],
        confirmGitHandoff,
      });
    await expect(run()).rejects.toThrow('Unsupported GitHub remote identity');
    expect(store.journal?.items[0]?.status).toBe('pushed');
    remoteOids.set('app', 'b'.repeat(40));
    await expect(run(true)).rejects.toThrow('OID drifted');
    remoteOids.set('app', item.expectedOid);
    const first = await run(true);
    expect(first.items[0]).toMatchObject({
      status: 'published',
      manualHandoff: 'git',
      result: { mergeRequest: null, publishedOid: item.expectedOid },
    });
    expect(await run(true)).toEqual(first);
    await expect(run()).rejects.toThrow(/--confirm-git-handoff/);
    expect(push).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it.each([
    'github.com/org/app',
    'codehub.huawei.com.fake/org/app',
    'codehub-dg-y.huawei.com.fake/org/app',
    'codehub-dg-y.huawei.com@evil.example/org/app',
    'codehub-.huawei.com/org/app',
    'other.example/org/app',
  ])('confirms a Git handoff independently of hostname for %s', async (remoteIdentity) => {
    const item = { ...intent('app', 'app', 'business'), remoteIdentity };
    const port = adapter({ remoteOids: new Map(), mergeRequests: new Map() });
    const result = await new ResumablePublicationExecutor(new MemoryStore(), port).publish({
      runId: 'run',
      changeId: 'change',
      items: [item],
      confirmGitHandoff: true,
    });
    expect(result.items[0]?.result?.mergeRequest).toBeNull();
    expect(result.items[0]?.manualHandoff).toBe('git');
  });

  it('never accepts an initial remote observation as a receipt or as proof on replay', async () => {
    const item = { ...intent('app', 'app', 'business'), operation: 'push-only' as const };
    const store = new MemoryStore();
    const port = adapter({ remoteOids: new Map(), mergeRequests: new Map() });
    const observe = vi
      .fn()
      .mockResolvedValueOnce('b'.repeat(40))
      .mockResolvedValueOnce(item.expectedOid)
      .mockResolvedValueOnce(null);
    const push = vi.fn(port.push.bind(port));
    const publish = () =>
      new ResumablePublicationExecutor(store, { ...port, push, observePush: observe }).publish({
        runId: 'run',
        changeId: 'change',
        items: [item],
        observedSources: new Map([[item.publicationId, item.expectedOid]]),
      });
    await expect(publish()).rejects.toThrow(/remote OID drifted/);
    await expect(publish()).resolves.toMatchObject({ items: [{ status: 'published' }] });
    await expect(publish()).rejects.toThrow();
    expect(observe).toHaveBeenCalledTimes(3);
    expect(push).not.toHaveBeenCalled();
  });

  it('never converts an unknown create result into a manual handoff', async () => {
    const item = {
      ...intent('app', 'app', 'business'),
      remoteIdentity: 'szv-y.codehub.huawei.com/org/team/app',
    };
    const store = new MemoryStore();
    const port = adapter({
      remoteOids: new Map(),
      mergeRequests: new Map(),
      createMergeRequest: () => Promise.reject(new Error('lost')),
    });
    const run = (confirmGitHandoff = false) =>
      new ResumablePublicationExecutor(store, port).publish({
        runId: 'run',
        changeId: 'change',
        items: [item],
        confirmGitHandoff,
      });
    await expect(run()).rejects.toThrow(PublicationResultUnknownError);
    await expect(run(true)).rejects.toThrow();
    expect(store.journal?.items[0]?.status).toBe('mr-unknown');
  });
  it('continues by observation without repeating an uncertain push', async () => {
    const items = [
      intent('app', 'app', 'business'),
      intent('backend', 'backend', 'business'),
      intent('specification', 'workspace', 'specification'),
    ];
    const store = new MemoryStore();
    const remoteOids = new Map<string, string>();
    const mergeRequests = new Map<string, PublicationReceiptItem>();
    const firstPush = vi.fn<PublicationItemExecutor['push']>((candidate) => {
      if (candidate.publicationId === 'backend') {
        return Promise.reject(new Error('push response and observation unavailable'));
      }
      remoteOids.set(candidate.publicationId, candidate.expectedOid);
      return Promise.resolve(candidate.expectedOid);
    });

    await expect(
      new ResumablePublicationExecutor(
        store,
        adapter({ remoteOids, mergeRequests, push: firstPush }),
      ).publish({ changeId: 'resume', runId: 'run-resume', items }),
    ).rejects.toBeInstanceOf(PublicationResultUnknownError);
    expect(
      Object.fromEntries(
        store.journal!.items.map((item) => [item.intent.publicationId, item.status]),
      ),
    ).toEqual({ app: 'published', backend: 'push-unknown', specification: 'pending' });

    remoteOids.set('backend', items[1]!.expectedOid);
    const resumedPush = vi.fn<PublicationItemExecutor['push']>((candidate) => {
      remoteOids.set(candidate.publicationId, candidate.expectedOid);
      return Promise.resolve(candidate.expectedOid);
    });
    const completed = await new ResumablePublicationExecutor(
      store,
      adapter({ remoteOids, mergeRequests, push: resumedPush }),
    ).publish({ changeId: 'resume', runId: 'run-resume', items });

    expect(resumedPush.mock.calls.map(([candidate]) => candidate.publicationId)).toEqual([
      'specification',
    ]);
    expect(completed.items.every((item) => item.status === 'published')).toBe(true);
    expect(completed.items.map((item) => item.result?.provenance)).toEqual([
      'runtime-created',
      'runtime-created',
      'runtime-created',
    ]);
  });

  it('never repeats merge-request creation while its result is unknown', async () => {
    const item = intent('app', 'app', 'business');
    const store = new MemoryStore();
    const remoteOids = new Map([[item.publicationId, item.expectedOid]]);
    const mergeRequests = new Map<string, PublicationReceiptItem>();
    const firstCreate = vi
      .fn<PublicationItemExecutor['createMergeRequest']>()
      .mockRejectedValue(new Error('create response and observation unavailable'));

    await expect(
      new ResumablePublicationExecutor(
        store,
        adapter({ remoteOids, mergeRequests, createMergeRequest: firstCreate }),
      ).publish({ changeId: 'unknown-mr', runId: 'run-unknown-mr', items: [item] }),
    ).rejects.toBeInstanceOf(PublicationResultUnknownError);
    expect(store.journal?.items[0]?.status).toBe('mr-unknown');
    expect(firstCreate).toHaveBeenCalledOnce();

    const forbiddenCreate = vi.fn<PublicationItemExecutor['createMergeRequest']>();
    await expect(
      new ResumablePublicationExecutor(
        store,
        adapter({ remoteOids, mergeRequests, createMergeRequest: forbiddenCreate }),
      ).publish({ changeId: 'unknown-mr', runId: 'run-unknown-mr', items: [item] }),
    ).rejects.toBeInstanceOf(PublicationResultUnknownError);
    expect(forbiddenCreate).not.toHaveBeenCalled();

    const manual = {
      changeId: 'unknown-mr',
      runId: 'run-unknown-mr',
      items: [item],
      confirmGitHandoff: true,
    };
    const transfer = new ResumablePublicationExecutor(
      store,
      adapter({ remoteOids, mergeRequests, createMergeRequest: forbiddenCreate }),
    );
    const prior = structuredClone(store.journal);
    await expect(transfer.publish(manual)).rejects.toThrow(/unresolved merge request/);
    expect(store.journal).toEqual(prior);

    mergeRequests.set(item.publicationId, result(item));
    await expect(
      new ResumablePublicationExecutor(
        store,
        adapter({ remoteOids, mergeRequests, createMergeRequest: forbiddenCreate }),
      ).publish({ changeId: 'unknown-mr', runId: 'run-unknown-mr', items: [item] }),
    ).resolves.toMatchObject({
      items: [{ status: 'published', result: { provenance: 'recovered' } }],
    });
    mergeRequests.clear();
    const recorded = structuredClone(store.journal);
    await expect(transfer.publish(manual)).resolves.toEqual(recorded);
    remoteOids.set(item.publicationId, '0'.repeat(40));
    await expect(transfer.publish(manual)).rejects.toThrow();
    expect(store.journal).toEqual(recorded);
    expect(forbiddenCreate).not.toHaveBeenCalled();
  });

  it('returns a rejected merge-request creation to pushed for the next explicit pull', async () => {
    const item = intent('app', 'app', 'business');
    const store = new MemoryStore();
    const remoteOids = new Map([[item.publicationId, item.expectedOid]]);
    const mergeRequests = new Map<string, PublicationReceiptItem>();
    const rejectedCreate = vi
      .fn<PublicationItemExecutor['createMergeRequest']>()
      .mockRejectedValue(
        new PublicationNotAppliedError(
          item.publicationId,
          'merge-request',
          'permission',
          'Merge request creation was rejected',
        ),
      );

    await expect(
      new ResumablePublicationExecutor(
        store,
        adapter({ remoteOids, mergeRequests, createMergeRequest: rejectedCreate }),
      ).publish({ changeId: 'rejected-mr', runId: 'run-rejected-mr', items: [item] }),
    ).rejects.toBeInstanceOf(PublicationNotAppliedError);
    expect(rejectedCreate).toHaveBeenCalledOnce();
    expect(store.journal?.items[0]).toMatchObject({
      status: 'pushed',
      attempts: 1,
      diagnostic: 'merge-request:not-applied:permission',
    });
    const operationId = store.journal?.items[0]?.operationId;

    const retryCreate = vi.fn<PublicationItemExecutor['createMergeRequest']>((candidate) => {
      const receipt = result(candidate);
      mergeRequests.set(candidate.publicationId, receipt);
      return Promise.resolve(receipt);
    });
    await expect(
      new ResumablePublicationExecutor(
        store,
        adapter({ remoteOids, mergeRequests, createMergeRequest: retryCreate }),
      ).publish({ changeId: 'rejected-mr', runId: 'run-rejected-mr', items: [item] }),
    ).resolves.toMatchObject({ items: [{ status: 'published' }] });
    expect(retryCreate).toHaveBeenCalledOnce();
    expect(store.journal?.items[0]?.attempts).toBe(2);
    expect(store.journal?.items[0]?.operationId).toBe(operationId);
  });

  it('rejects duplicate stable identities and exposes no destructive publication operation', () => {
    const duplicate = intent('app', 'app', 'business');
    expect(() =>
      createPublicationJournal({
        changeId: 'duplicate',
        runId: 'run-duplicate',
        items: [duplicate, duplicate],
      }),
    ).toThrow(/duplicate stable operations/u);
    expect(JSON.stringify(intent('safe', 'app', 'business'))).not.toMatch(
      /force|rebase|delete|merge"/u,
    );
  });
});
