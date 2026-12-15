import { isCodeHubRemote } from '../../domains/delivery/publication-journal.js';
import type { PublicationReceiptItem } from '../../domains/delivery/publication-receipt.js';
import {
  createSpecificationPublicationJournal,
  recordSpecificationMergeRequestInvocation,
  recordSpecificationMergeRequestNotApplied,
  recordSpecificationMergeRequestUnknown,
  recordSpecificationPublicationCommit,
  recordSpecificationPublicationCompletion,
  recordSpecificationPublicationPush,
  recordSpecificationPushInvocation,
  recordSpecificationPushUnknown,
  type SpecificationPublicationJournal,
  type SpecificationPublicationJournalStore,
} from '../../domains/delivery/specification-publication-journal.js';
import type { MergeRequestInput, MergeRequestPort } from '../../domains/delivery/ports.js';
import {
  observeMergeRequest,
  observeOrCreateMergeRequest,
  type StableMergeRequestResult,
} from '../../domains/delivery/stable-publication.js';
import { PublicationResultUnknownError } from '../../domains/delivery/publication-result-unknown.js';
import { PublicationNotAppliedError } from '../../domains/delivery/publication-not-applied.js';
import type {
  SpecificationPublicationRequest,
  SpecificationPublicationResult,
} from '../../domains/delivery/specification-publication.js';
import type { MergeRequestStatus } from '../../domains/delivery/types.js';
import { GitSpecificationCheckoutManager } from '../git/specification-checkout.js';
import { executeArchiveGit } from '../git/archive-git.js';
import { FileSpecificationPublicationJournalStore } from './file-specification-publication-journal-store.js';

export type SpecificationPublicationFaultPoint = 'after-commit' | 'after-push' | 'after-mr';

async function git(cwd: string, args: string[]): Promise<string> {
  return (await executeArchiveGit(cwd, args)).stdout.trim();
}

function nulPaths(output: string): string[] {
  return output
    .split('\0')
    .filter(Boolean)
    .map((value) => value.replaceAll('\\', '/'))
    .sort();
}

function samePaths(actual: readonly string[], expected: readonly string[]): boolean {
  return JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());
}

async function changedPaths(cwd: string): Promise<string[]> {
  const [unstaged, staged, untracked] = await Promise.all([
    executeArchiveGit(cwd, ['diff', '--name-only', '--no-renames', '-z']).then((value) =>
      nulPaths(value.stdout),
    ),
    executeArchiveGit(cwd, ['diff', '--cached', '--name-only', '--no-renames', '-z']).then(
      (value) => nulPaths(value.stdout),
    ),
    executeArchiveGit(cwd, ['ls-files', '--others', '--exclude-standard', '-z']).then((value) =>
      nulPaths(value.stdout),
    ),
  ]);
  return [...new Set([...unstaged, ...staged, ...untracked])].sort();
}

async function remoteOid(cwd: string, remote: string, branch: string): Promise<string | null> {
  const output = await git(cwd, ['ls-remote', '--heads', remote, `refs/heads/${branch}`]);
  return output.split(/\s+/u)[0] || null;
}

export interface SpecificationPublicationGitPort {
  observeRemoteOid(cwd: string, remote: string, branch: string): Promise<string | null>;
  push(cwd: string, remote: string, oid: string, branch: string): Promise<void>;
}

const DEFAULT_PUBLICATION_GIT: SpecificationPublicationGitPort = {
  observeRemoteOid: remoteOid,
  async push(cwd, remote, oid, branch) {
    await git(cwd, ['push', remote, `${oid}:refs/heads/${branch}`]);
  },
};

function mergeRequestInput(request: SpecificationPublicationRequest): MergeRequestInput {
  return {
    repositoryId: request.changeBranch.repositoryId,
    remoteIdentity: request.changeBranch.remoteIdentity,
    sourceBranch: `repoctopus/archive/${request.changeId}-${request.closure.closureId.slice(7, 19)}`,
    targetBranch: request.changeBranch.targetBranch,
    title: request.title,
    body: request.body,
  };
}

function exactStatus(
  status: MergeRequestStatus,
  request: MergeRequestInput,
  publishedOid: string,
): boolean {
  return (
    status.repositoryId === request.repositoryId &&
    status.sourceBranch === request.sourceBranch &&
    status.targetBranch === request.targetBranch &&
    status.headCommit === publishedOid
  );
}

export class SpecificationPublicationAdapter {
  constructor(
    private readonly mergeRequests: MergeRequestPort,
    private readonly injectFault?: (point: SpecificationPublicationFaultPoint) => void,
    private readonly clock: () => Date = () => new Date(),
    private readonly publicationGit: SpecificationPublicationGitPort = DEFAULT_PUBLICATION_GIT,
  ) {}

  private async exactMergeRequests(
    request: MergeRequestInput,
    publishedOid: string,
  ): Promise<MergeRequestStatus[]> {
    const identities = this.mergeRequests.findAll
      ? await this.mergeRequests.findAll(request)
      : await (async () => {
          const identity = await this.mergeRequests.find(request);
          return identity ? [identity] : [];
        })();
    const statuses = await Promise.all(
      identities.map((identity) => this.mergeRequests.status(identity)),
    );
    const exact = statuses.filter((status) => exactStatus(status, request, publishedOid));
    if (statuses.length > 0 && exact.length === 0) {
      throw new Error('Specification merge request candidates do not match the published OID');
    }
    if (exact.length > 1) throw new Error('Specification merge request publication is ambiguous');
    return exact;
  }

  private async verifyCompleted(
    journal: SpecificationPublicationJournal,
    request: SpecificationPublicationRequest,
  ): Promise<PublicationReceiptItem> {
    const result = journal.result;
    if (!result || !journal.publishedOid) {
      throw new Error('Completed Specification publication Journal is incomplete');
    }
    const observedRemote = await this.publicationGit.observeRemoteOid(
      request.workspaceRoot,
      journal.intent.remote,
      journal.intent.sourceBranch,
    );
    if (observedRemote !== journal.publishedOid) {
      throw new Error('Completed Specification publication remote OID drifted');
    }
    if ((journal.intent.branchOnly || journal.manualHandoff) && result.mergeRequest === null)
      return structuredClone(result);
    if (!result.mergeRequest)
      throw new Error('Completed Specification publication has no merge request identity');
    const exact = await this.exactMergeRequests(mergeRequestInput(request), journal.publishedOid);
    if (
      exact.length !== 1 ||
      exact[0]!.provider !== result.mergeRequest.provider ||
      exact[0]!.repositoryId !== result.mergeRequest.repositoryId ||
      exact[0]!.number !== result.mergeRequest.number
    ) {
      throw new Error('Completed Specification publication merge request drifted');
    }
    return structuredClone(result);
  }

  private publicationItem(
    journal: SpecificationPublicationJournal,
    mr: StableMergeRequestResult | null,
    provenance: PublicationReceiptItem['provenance'] = mr?.provenance ?? 'runtime-created',
  ): PublicationReceiptItem {
    return {
      publicationId: `specification:${journal.intent.runId}`,
      role: 'specification',
      repositoryId: journal.intent.repositoryId,
      remoteIdentity: journal.intent.remoteIdentity,
      remote: journal.intent.remote,
      sourceBranch: journal.intent.sourceBranch,
      targetBranch: journal.intent.targetBranch,
      publishedOid: journal.publishedOid!,
      mergeRequest: mr?.identity ?? null,
      provenance,
      verifiedAt: this.clock().toISOString(),
    };
  }

  private async adoptOrCommit(
    journal: SpecificationPublicationJournal,
    checkoutRoot: string,
  ): Promise<string> {
    const { intent } = journal;
    const head = await git(checkoutRoot, ['rev-parse', 'HEAD']);
    if (head === intent.baseOid) {
      const changed = await changedPaths(checkoutRoot);
      if (!samePaths(changed, intent.changedFiles)) {
        throw new Error('Specification candidate diff escaped the Closure Receipt allowlist');
      }
      await git(checkoutRoot, ['add', '--all', '--', ...intent.changedFiles]);
      const staged = nulPaths(
        (
          await executeArchiveGit(checkoutRoot, [
            'diff',
            '--cached',
            '--name-only',
            '--no-renames',
            '-z',
          ])
        ).stdout,
      );
      if (!samePaths(staged, intent.changedFiles)) {
        throw new Error(
          'Specification candidate staged diff escaped the Closure Receipt allowlist',
        );
      }
      await git(checkoutRoot, ['commit', '-m', intent.commitMessage]);
      const committed = await git(checkoutRoot, ['rev-parse', 'HEAD']);
      this.injectFault?.('after-commit');
      return committed;
    }

    const [parent, count, message, committedPaths] = await Promise.all([
      git(checkoutRoot, ['rev-parse', 'HEAD^']),
      git(checkoutRoot, ['rev-list', '--count', `${intent.baseOid}..HEAD`]),
      git(checkoutRoot, ['log', '-1', '--format=%s']),
      executeArchiveGit(checkoutRoot, [
        'diff',
        '--name-only',
        '--no-renames',
        '-z',
        intent.baseOid,
        'HEAD',
      ]).then((value) => nulPaths(value.stdout)),
    ]);
    if (
      parent !== intent.baseOid ||
      count !== '1' ||
      message !== intent.commitMessage ||
      !samePaths(committedPaths, intent.changedFiles) ||
      (await changedPaths(checkoutRoot)).length > 0
    ) {
      throw new Error('Specification candidate commit cannot be safely adopted');
    }
    return head;
  }

  async publish(request: SpecificationPublicationRequest): Promise<SpecificationPublicationResult> {
    if (
      request.closure.changeId !== request.changeId ||
      request.closure.status !== 'closed' ||
      request.closure.candidate.baseOid !== request.changeBranch.remoteOid
    ) {
      throw new Error('Specification publication requires the matching isolated Closure Receipt');
    }
    const prefix = request.archiveBranchPrefix ?? 'repoctopus/archive/';
    const sourceBranch = `${prefix}${request.changeId}-${request.closure.closureId.slice(7, 19)}`;
    await git(request.workspaceRoot, ['check-ref-format', '--branch', sourceBranch]);
    const stores: SpecificationPublicationJournalStore =
      new FileSpecificationPublicationJournalStore(request.workspaceRoot);
    let journal = await stores.load(request.runId);
    // An earlier CLI may have pushed this exact branch before rejecting the host at MR lookup.
    const manualResume =
      request.codehubManualMr &&
      request.branchOnly &&
      isCodeHubRemote(request.changeBranch.remoteIdentity) &&
      journal &&
      !journal.intent.branchOnly &&
      (journal.state === 'pushed' || journal.manualHandoff === 'codehub');
    if (!journal) {
      journal = createSpecificationPublicationJournal({
        changeId: request.changeId,
        runId: request.runId,
        closureId: request.closure.closureId,
        planDigest: request.closure.planDigest,
        checkoutId: request.closure.candidate.checkoutId,
        baseOid: request.closure.candidate.baseOid,
        changedFiles: request.closure.changedFiles,
        repositoryId: request.changeBranch.repositoryId,
        remoteIdentity: request.changeBranch.remoteIdentity,
        remote: request.remote,
        sourceBranch,
        targetBranch: request.changeBranch.targetBranch,
        commitMessage: `chore(spec): archive ${request.changeId}`,
        ...(request.branchOnly ? { branchOnly: true } : {}),
      });
      await stores.create(journal);
    } else {
      const expected = createSpecificationPublicationJournal({
        ...journal.intent,
        closureId: request.closure.closureId,
        planDigest: request.closure.planDigest,
        checkoutId: request.closure.candidate.checkoutId,
        baseOid: request.closure.candidate.baseOid,
        changedFiles: request.closure.changedFiles,
        repositoryId: request.changeBranch.repositoryId,
        remoteIdentity: request.changeBranch.remoteIdentity,
        remote: request.remote,
        sourceBranch,
        targetBranch: request.changeBranch.targetBranch,
      });
      if (
        expected.journalId !== journal.journalId ||
        (!manualResume &&
          (journal.manualHandoff || journal.intent.branchOnly !== request.branchOnly))
      ) {
        throw new Error('Specification publication request drifted from its Journal');
      }
    }

    const checkouts = new GitSpecificationCheckoutManager(request.workspaceRoot);
    if (journal.state === 'completed') {
      const item = await this.verifyCompleted(journal, request);
      const checkout = await checkouts.find(journal.intent.checkoutId);
      if (checkout) await checkouts.cleanup(checkout);
      return { expectedPublishedOid: item.publishedOid, item };
    }

    const adopted = request.closure.candidate.adoptedFrom;
    const archiveOid = request.closure.candidate.adoptedArchiveOid ?? journal.intent.baseOid;
    if (
      archiveOid !== journal.intent.baseOid &&
      (!adopted ||
        (await git(request.workspaceRoot, [
          'rev-list',
          '--parents',
          '-n',
          '1',
          journal.intent.baseOid,
        ])) !==
          journal.intent.baseOid + ' ' + archiveOid ||
        (await git(request.workspaceRoot, [
          'diff',
          '--no-renames',
          '--name-only',
          archiveOid,
          journal.intent.baseOid,
        ])) !== 'repoctopus.yaml')
    )
      throw new Error(
        'Recovered archive no longer matches the approved configuration-only successor',
      );
    const checkout = adopted
      ? await checkouts.create(journal.intent.checkoutId, archiveOid)
      : await checkouts.find(journal.intent.checkoutId);
    if (!checkout) throw new Error('Specification publication candidate checkout is missing');
    const currentHead = await git(checkout.root, ['rev-parse', 'HEAD']);
    if (journal.state !== 'prepared' && journal.publishedOid !== currentHead) {
      throw new Error('Specification publication candidate checkout drifted');
    }

    if (journal.state === 'prepared') {
      if (
        adopted &&
        (currentHead !== archiveOid ||
          (await git(checkout.root, ['rev-list', '--parents', '-n', '1', 'HEAD'])) !==
            currentHead + ' ' + adopted ||
          (await changedPaths(checkout.root)).length)
      )
        throw new Error('Recovered Archive candidate changed');
      const committedOid = adopted ? currentHead : await this.adoptOrCommit(journal, checkout.root);
      const committed = recordSpecificationPublicationCommit(journal, committedOid);
      await stores.compareAndSet(committed, journal.digest);
      journal = committed;
    }

    if (journal.state === 'committed') {
      const observed = await this.publicationGit.observeRemoteOid(
        checkout.root,
        journal.intent.remote,
        sourceBranch,
      );
      if (observed && observed !== journal.publishedOid) {
        throw new Error('Specification publication remote branch drifted');
      }
      if (observed === journal.publishedOid) {
        const pushed = recordSpecificationPublicationPush(journal);
        await stores.compareAndSet(pushed, journal.digest);
        journal = pushed;
      } else {
        const invoking = recordSpecificationPushInvocation(journal);
        await stores.compareAndSet(invoking, journal.digest);
        journal = invoking;
        let published: string | null = null;
        let failure: unknown;
        try {
          await this.publicationGit.push(
            checkout.root,
            journal.intent.remote,
            journal.publishedOid!,
            sourceBranch,
          );
          published = await this.publicationGit.observeRemoteOid(
            checkout.root,
            journal.intent.remote,
            sourceBranch,
          );
        } catch (error) {
          failure = error;
          try {
            published = await this.publicationGit.observeRemoteOid(
              checkout.root,
              journal.intent.remote,
              sourceBranch,
            );
          } catch {
            // The persisted invoking state owns recovery when observation is unavailable.
          }
        }
        if (published !== journal.publishedOid) {
          const unknown = recordSpecificationPushUnknown(journal);
          await stores.compareAndSet(unknown, journal.digest);
          journal = unknown;
          throw new PublicationResultUnknownError(
            `specification:${request.runId}`,
            'push',
            'Specification push result is unknown',
            failure === undefined ? {} : { cause: failure },
          );
        }
        this.injectFault?.('after-push');
        const pushed = recordSpecificationPublicationPush(journal);
        await stores.compareAndSet(pushed, journal.digest);
        journal = pushed;
      }
    }

    if (journal.state === 'push-invoking' || journal.state === 'push-unknown') {
      let observed: string | null = null;
      let failure: unknown;
      try {
        observed = await this.publicationGit.observeRemoteOid(
          checkout.root,
          journal.intent.remote,
          sourceBranch,
        );
      } catch (error) {
        failure = error;
      }
      if (observed !== journal.publishedOid) {
        if (journal.state === 'push-invoking') {
          const unknown = recordSpecificationPushUnknown(journal);
          await stores.compareAndSet(unknown, journal.digest);
          journal = unknown;
        }
        throw new PublicationResultUnknownError(
          `specification:${request.runId}`,
          'push',
          'Specification push result remains unknown',
          failure === undefined ? {} : { cause: failure },
        );
      }
      const pushed = recordSpecificationPublicationPush(journal);
      await stores.compareAndSet(pushed, journal.digest);
      journal = pushed;
    }

    const mrInput = mergeRequestInput(request);
    const mrIdentity = () => ({
      changeId: request.changeId,
      runId: request.runId,
      repositoryId: request.changeBranch.repositoryId,
      remoteIdentity: request.changeBranch.remoteIdentity,
      sourceBranch,
      targetBranch: request.changeBranch.targetBranch,
      publishedOid: journal!.publishedOid!,
    });

    if (journal.state === 'pushed' && (journal.intent.branchOnly || manualResume)) {
      if (
        manualResume &&
        (await this.publicationGit.observeRemoteOid(
          request.workspaceRoot,
          journal.intent.remote,
          journal.intent.sourceBranch,
        )) !== journal.publishedOid
      ) {
        throw new Error('Specification manual handoff remote OID drifted');
      }
      const completed = recordSpecificationPublicationCompletion(
        journal,
        this.publicationItem(journal, null),
        manualResume ? 'codehub' : undefined,
      );
      await stores.compareAndSet(completed, journal.digest);
      journal = completed;
    }

    if (journal.state === 'pushed') {
      const existing = await observeMergeRequest({
        port: this.mergeRequests,
        request: mrInput,
        identity: mrIdentity(),
      });
      if (existing) {
        const completed = recordSpecificationPublicationCompletion(
          journal,
          this.publicationItem(journal, existing, 'human-created'),
        );
        await stores.compareAndSet(completed, journal.digest);
        journal = completed;
      } else {
        const invoking = recordSpecificationMergeRequestInvocation(journal);
        await stores.compareAndSet(invoking, journal.digest);
        journal = invoking;
        try {
          const mr = await observeOrCreateMergeRequest({
            port: this.mergeRequests,
            request: mrInput,
            identity: mrIdentity(),
          });
          this.injectFault?.('after-mr');
          const completed = recordSpecificationPublicationCompletion(
            journal,
            this.publicationItem(journal, mr),
          );
          await stores.compareAndSet(completed, journal.digest);
          journal = completed;
        } catch (error) {
          if (error instanceof PublicationNotAppliedError) {
            const retryable = recordSpecificationMergeRequestNotApplied(journal);
            await stores.compareAndSet(retryable, journal.digest);
            journal = retryable;
          } else if (error instanceof PublicationResultUnknownError) {
            const unknown = recordSpecificationMergeRequestUnknown(journal);
            await stores.compareAndSet(unknown, journal.digest);
            journal = unknown;
          }
          throw error;
        }
      }
    }

    if (journal.state === 'mr-invoking' || journal.state === 'mr-unknown') {
      let observed: StableMergeRequestResult | null;
      try {
        observed = await observeMergeRequest({
          port: this.mergeRequests,
          request: mrInput,
          identity: mrIdentity(),
        });
      } catch (error) {
        if (journal.state === 'mr-invoking') {
          const unknown = recordSpecificationMergeRequestUnknown(journal);
          await stores.compareAndSet(unknown, journal.digest);
          journal = unknown;
        }
        throw new PublicationResultUnknownError(
          `specification:${request.runId}`,
          'merge-request',
          'Specification merge request observation is unavailable after invocation',
          { cause: error },
        );
      }
      if (!observed) {
        if (journal.state === 'mr-invoking') {
          const unknown = recordSpecificationMergeRequestUnknown(journal);
          await stores.compareAndSet(unknown, journal.digest);
          journal = unknown;
        }
        throw new PublicationResultUnknownError(
          `specification:${request.runId}`,
          'merge-request',
          'Specification merge request result remains unknown',
        );
      }
      const completed = recordSpecificationPublicationCompletion(
        journal,
        this.publicationItem(journal, observed, 'recovered'),
      );
      await stores.compareAndSet(completed, journal.digest);
      journal = completed;
    }

    const item = await this.verifyCompleted(journal, request);
    await checkouts.cleanup(checkout);
    return { expectedPublishedOid: item.publishedOid, item };
  }
}
