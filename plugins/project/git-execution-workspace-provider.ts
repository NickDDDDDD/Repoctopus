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

  private async observe(workspace: WorkspaceSnapshotInput, localRegistration?: ProjectSnapshot) {
    const facts = new Map<string, ExecutionCheckoutFacts>();
    const project = await snapshotWorkspaceRepositories({
      ...workspace,
      inspect: async (root) => {
        // Local operations use the registered origin as metadata. Branch,
        // repository root, ownership and HEAD are always read from Git.
        const registration = localRegistration?.repositories.find((r) => r.path === root);
        const { checkout, repository } = await observeExecutionRepository(
          root,
          registration?.remoteIdentity,
        );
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

  // Shape needs ownership, branch and commit, never an invented cleanliness value.
  override async bindShape(
    workspace: WorkspaceSnapshotInput,
    input: BindExecutionWorkspaceInput,
    refreshOrigin = true,
  ) {
    const { project } = input;
    if (
      workspace.workspaceId !== project.projectId ||
      workspace.repositories.length !== project.repositories.length ||
      (await realpath(workspace.workspaceRoot)) !== project.root
    )
      throw new Error('Shape workspace identity changed');
    const facts = new Map<string, ExecutionCheckoutFacts>();
    await Promise.all(
      workspace.repositories.map(async (repo) => {
        const previous = project.repositories.find((r) => r.id === repo.id);
        const checkout = refreshOrigin
          ? await this.inspect(repo.path)
          : await inspectExecutionCheckout(repo.path, undefined, previous?.remoteIdentity);
        if (
          !previous ||
          checkout.checkoutPath !== previous.path ||
          checkout.branch !== previous.branch ||
          checkout.remoteIdentity !== previous.remoteIdentity ||
          !input.checkouts.some(
            (c) => c.repositoryId === repo.id && c.checkoutPath === previous.path,
          )
        )
          throw new Error(
            'Shape workspace identity changed. Restore the registered repositories, branches and remotes.',
          );
        facts.set(checkout.checkoutPath, checkout);
      }),
    );
    return this.bindObserved(input, facts);
  }

  override async observeWorkspace(
    workspace: WorkspaceSnapshotInput,
    input: Omit<BindExecutionWorkspaceInput, 'project'>,
    localRegistration?: ProjectSnapshot,
  ) {
    const { project, facts } = await this.observe(workspace, localRegistration);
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

  override pendingTaskPaths(checkoutPath: string, dirty?: boolean, paths?: readonly string[]) {
    return pendingTaskPaths(checkoutPath, dirty, paths);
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
