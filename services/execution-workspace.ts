import { Service, type Context } from '@deepseek-ai/cordis';

import {
  createExecutionWorkspaceBinding,
  type ExecutionWorkspaceBinding,
  type ExecutionWorkspaceIntent,
} from '../domains/change-lifecycle/build-protocol.js';
import type { WorkspaceSnapshotInput } from './project.js';
import type { ProjectSnapshot } from '../domains/project/types.js';

export interface ExecutionCheckoutRequest {
  repositoryId: string;
  checkoutPath: string;
}

export interface ExecutionCheckoutFacts {
  checkoutPath: string;
  branch: string;
  head: string;
  remoteIdentity: string | null;
  gitDirectory: string;
  commonDirectory: string;
  worktreeId: string | null;
}

export interface ExpectedTaskProjection {
  path: string;
  rawDigest: `sha256:${string}`;
  matchesCommittedDocument(document: string): boolean;
}

export interface BindExecutionWorkspaceInput {
  intent: ExecutionWorkspaceIntent;
  project: ProjectSnapshot;
  checkouts: readonly ExecutionCheckoutRequest[];
}

export type ExecutionWorkspaceBindingErrorCode =
  | 'workspace-identity-mismatch'
  | 'repository-topology-drift'
  | 'remote-identity-drift'
  | 'current-checkout-mismatch'
  | 'current-linked-worktree'
  | 'worktree-ownership-missing';

export type ExecutionWorkspaceBindingRecovery = 'intent-revision' | 'binding-retry' | 'halt';

export class ExecutionWorkspaceBindingError extends Error {
  override readonly name = 'ExecutionWorkspaceBindingError';

  constructor(
    message: string,
    readonly code: ExecutionWorkspaceBindingErrorCode,
    readonly recovery: ExecutionWorkspaceBindingRecovery,
  ) {
    super(message);
  }
}

export async function bindExecutionWorkspace(
  input: BindExecutionWorkspaceInput,
  inspect: (checkoutPath: string) => Promise<ExecutionCheckoutFacts>,
): Promise<ExecutionWorkspaceBinding> {
  if (input.project.projectId !== input.intent.workspaceId) {
    throw new ExecutionWorkspaceBindingError(
      'Execution workspace project does not match the approved intent',
      'workspace-identity-mismatch',
      'halt',
    );
  }
  const expected = [...input.project.repositories].sort((left, right) =>
    left.id.localeCompare(right.id),
  );
  const requested = [...input.checkouts].sort((left, right) =>
    left.repositoryId.localeCompare(right.repositoryId),
  );
  if (
    requested.length !== expected.length ||
    requested.some((entry, index) => entry.repositoryId !== expected[index]?.id) ||
    new Set(requested.map((entry) => entry.repositoryId)).size !== requested.length
  ) {
    throw new ExecutionWorkspaceBindingError(
      'Execution workspace checkout set does not match repository topology',
      'repository-topology-drift',
      'halt',
    );
  }
  const repositories = await Promise.all(
    requested.map(async (request, index) => {
      const projectRepository = expected[index]!;
      const facts = await inspect(request.checkoutPath);
      if (
        projectRepository.remoteIdentity &&
        facts.remoteIdentity !== projectRepository.remoteIdentity
      ) {
        throw new ExecutionWorkspaceBindingError(
          `Execution checkout identity drifted: ${request.repositoryId}`,
          'remote-identity-drift',
          'halt',
        );
      }
      if (input.intent.isolation === 'current') {
        if (facts.checkoutPath.toLowerCase() !== projectRepository.path.toLowerCase()) {
          throw new ExecutionWorkspaceBindingError(
            `Current isolation requires the registered checkout: ${request.repositoryId}`,
            'current-checkout-mismatch',
            'binding-retry',
          );
        }
        if (facts.worktreeId) {
          throw new ExecutionWorkspaceBindingError(
            `Current isolation cannot bind a linked worktree: ${request.repositoryId}`,
            'current-linked-worktree',
            'intent-revision',
          );
        }
      }
      if (input.intent.isolation === 'worktree' && !facts.worktreeId) {
        throw new ExecutionWorkspaceBindingError(
          `Worktree isolation lacks ownership facts: ${request.repositoryId}`,
          'worktree-ownership-missing',
          'binding-retry',
        );
      }
      return {
        repositoryId: request.repositoryId,
        checkoutPath: facts.checkoutPath,
        branch: facts.branch,
        head: facts.head,
        worktreeId: facts.worktreeId,
        workspaceOwned: true,
      };
    }),
  );
  return createExecutionWorkspaceBinding({ intent: input.intent, repositories });
}

export abstract class ExecutionWorkspaceService extends Service {
  constructor(context: Context) {
    super(context, 'executionWorkspace');
  }

  startSnapshot?(
    workspace: WorkspaceSnapshotInput,
  ): Promise<{ project: ProjectSnapshot; linked: boolean }>;

  observeWorkspace?(
    workspace: WorkspaceSnapshotInput,
    input: Omit<BindExecutionWorkspaceInput, 'project'>,
    localRegistration?: ProjectSnapshot,
  ): Promise<{ project: ProjectSnapshot; binding: ExecutionWorkspaceBinding }>;
  protected abstract inspect(checkoutPath: string): Promise<ExecutionCheckoutFacts>;
  protected abstract revisionIsAncestor(
    checkoutPath: string,
    ancestor: string,
    descendant: string,
  ): Promise<boolean>;

  bindShape?(
    workspace: WorkspaceSnapshotInput,
    input: BindExecutionWorkspaceInput,
    refreshOrigin?: boolean,
  ): Promise<ExecutionWorkspaceBinding>;
  pendingTaskPaths?(
    checkoutPath: string,
    dirty?: boolean,
    paths?: readonly string[],
  ): Promise<string[]>;
  abstract isCheckoutClean(checkoutPath: string, observed?: ProjectSnapshot): Promise<boolean>;
  abstract commitPaths(
    checkoutPath: string,
    previousHead: string,
    head: string,
  ): Promise<readonly string[]>;
  abstract observeCleanupCommit(
    checkoutPath: string,
    previousHead: string,
    head: string,
    expectedTasks?: () => Promise<ExpectedTaskProjection | undefined>,
  ): Promise<readonly string[] | null>;

  async bind(input: BindExecutionWorkspaceInput): Promise<ExecutionWorkspaceBinding> {
    return bindExecutionWorkspace(input, (checkoutPath) => this.inspect(checkoutPath));
  }

  async assertCurrentCheckout(
    expected: ExecutionWorkspaceBinding['repositories'][number],
    remoteIdentity: string | null,
  ) {
    const current = await this.inspect(expected.checkoutPath);
    if (
      current.checkoutPath !== expected.checkoutPath ||
      current.worktreeId !== expected.worktreeId ||
      current.branch !== expected.branch ||
      current.head !== expected.head ||
      current.remoteIdentity !== remoteIdentity
    )
      throw new Error(
        'Archive Business checkout changed before publication: ' + expected.repositoryId,
      );
  }

  async isAncestor(checkoutPath: string, ancestor: string, descendant: string): Promise<boolean> {
    return this.revisionIsAncestor(checkoutPath, ancestor, descendant);
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    executionWorkspace: ExecutionWorkspaceService;
  }
}
