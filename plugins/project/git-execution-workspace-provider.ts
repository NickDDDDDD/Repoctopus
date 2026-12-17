import { realpath } from 'node:fs/promises';
import { snapshotWorkspaceRepositories } from '../../platform/git/probe.js';
import type { WorkspaceSnapshotInput } from '../../services/project.js';
import type { ProjectSnapshot } from '../../domains/project/types.js';
import type { Context } from '@deepseek-ai/cordis';

import {
  pendingTaskPaths,
  executionCommitPaths,
  observeExecutionRepository,
  inspectExecutionCheckout,
  isExecutionCheckoutClean,
  hasVisibleIndex,
  isExecutionRevisionAncestor,
  observeExecutionCleanupCommit,
  readTrackedExecutionInputs,
} from '../../platform/git/execution-workspace.js';
import {
  bindExecutionWorkspace,
  type BindExecutionWorkspaceInput,
  ExecutionWorkspaceService,
  type ExecutionCheckoutFacts,
  type ExpectedTaskProjection,
} from '../../services/execution-workspace.js';

export class GitExecutionWorkspaceProvider extends ExecutionWorkspaceService {
  constructor(context: Context) {
    super(context);
  }

  override async observeWorkspace(
    workspace: WorkspaceSnapshotInput,
    input: Omit<BindExecutionWorkspaceInput, 'project'>,
  ) {
    // Scoped to this single observation. A distinct linked checkout needs its own facts.
    const facts = new Map<string, ExecutionCheckoutFacts>();
    const project = await snapshotWorkspaceRepositories({
      ...workspace,
      inspect: async (root) => {
        const { checkout, repository } = await observeExecutionRepository(root);
        facts.set(root, checkout);
        return repository;
      },
    });
    const binding = await bindExecutionWorkspace(
      { ...input, project },
      async (checkout) => facts.get(await realpath(checkout)) ?? this.inspect(checkout),
    );
    return { project, binding };
  }

  protected inspect(checkoutPath: string): Promise<ExecutionCheckoutFacts> {
    return inspectExecutionCheckout(checkoutPath);
  }

  protected revisionIsAncestor(
    checkoutPath: string,
    ancestor: string,
    descendant: string,
  ): Promise<boolean> {
    return isExecutionRevisionAncestor(checkoutPath, ancestor, descendant);
  }

  readTrackedInputs(checkoutPath: string, head: string): Promise<readonly string[]> {
    return readTrackedExecutionInputs(checkoutPath, head);
  }

  override pendingTaskPaths(checkoutPath: string) {
    return pendingTaskPaths(checkoutPath);
  }

  async isCheckoutClean(checkoutPath: string, observed?: ProjectSnapshot): Promise<boolean> {
    const current = observed?.repositories.find((r) => r.path === checkoutPath);
    if (current) return !current.worktree.dirty && hasVisibleIndex(checkoutPath);
    return isExecutionCheckoutClean(checkoutPath);
  }

  commitPaths(
    checkoutPath: string,
    previousHead: string,
    head: string,
  ): Promise<readonly string[]> {
    return executionCommitPaths(checkoutPath, previousHead, head);
  }

  observeCleanupCommit(
    checkoutPath: string,
    previousHead: string,
    head: string,
    expectedTasks?: () => Promise<ExpectedTaskProjection | undefined>,
  ): Promise<readonly string[] | null> {
    return observeExecutionCleanupCommit(checkoutPath, previousHead, head, expectedTasks);
  }
}
