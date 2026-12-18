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

  private readonly startFacts = new WeakMap<ProjectSnapshot, Map<string, ExecutionCheckoutFacts>>();

  private async observe(workspace: WorkspaceSnapshotInput) {
    const facts = new Map<string, ExecutionCheckoutFacts>();
    const project = await snapshotWorkspaceRepositories({
      ...workspace,
      inspect: async (root) => {
        const { checkout, repository } = await observeExecutionRepository(root);
        facts.set(root, checkout);
        return repository;
      },
    });
    return { project, facts };
  }

  override async startSnapshot(workspace: WorkspaceSnapshotInput) {
    const { project, facts } = await this.observe(workspace);
    this.startFacts.set(project, facts);
    return { project, linked: [...facts.values()].some((f) => !!f.worktreeId) };
  }

  private bindObserved(
    input: BindExecutionWorkspaceInput,
    facts: Map<string, ExecutionCheckoutFacts>,
  ) {
    return bindExecutionWorkspace(
      input,
      async (checkout) => facts.get(await realpath(checkout)) ?? this.inspect(checkout),
    );
  }

  override async bind(input: BindExecutionWorkspaceInput) {
    // Only the exact start snapshot may consume these facts, and only once.
    const facts = this.startFacts.get(input.project);
    this.startFacts.delete(input.project);
    return facts ? this.bindObserved(input, facts) : super.bind(input);
  }

  override async observeWorkspace(
    workspace: WorkspaceSnapshotInput,
    input: Omit<BindExecutionWorkspaceInput, 'project'>,
  ) {
    const { project, facts } = await this.observe(workspace);
    return { project, binding: await this.bindObserved({ ...input, project }, facts) };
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

  override pendingTaskPaths(checkoutPath: string, dirty?: boolean) {
    return pendingTaskPaths(checkoutPath, dirty);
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
