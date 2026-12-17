import type { RunStatusView } from '../../domains/runtime/types.js';

type ChangeRunProjection = NonNullable<RunStatusView['changeLifecycle']>;

export function changeProjection(value: unknown): ChangeRunProjection | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as { changeLifecycle?: unknown };
  if (
    !candidate.changeLifecycle ||
    typeof candidate.changeLifecycle !== 'object' ||
    !('identity' in candidate.changeLifecycle)
  )
    return null;
  return candidate.changeLifecycle as ChangeRunProjection;
}

type Handoff = Pick<
  NonNullable<ChangeRunProjection['publicationReceipt']>['items'][number],
  'role' | 'repositoryId' | 'sourceBranch' | 'targetBranch' | 'publishedOid'
>;
export function renderBranchHandoff(items: readonly Handoff[]): string[] {
  return [
    'Branches delivered. Check existing MRs or create them manually. Merge status is managed by your team.',
    ...items.map(
      (i) =>
        `- [${i.role}] ${i.repositoryId}  ${i.sourceBranch} -> ${i.targetBranch}  ${i.publishedOid}`,
    ),
  ];
}

export function renderChangeProjection(projection: ChangeRunProjection): string[] {
  const lines = [
    `Change: ${projection.identity.changeId} [${projection.identity.runId}]`,
    `Phase: ${projection.phase}`,
    `Check epoch: ${projection.checkEpoch}`,
    `Status: ${projection.status}`,
    `Work: ${projection.currentWork ? `${projection.currentWork.kind} [${projection.currentWork.workId}]` : '-'}`,
    `Tasks: ${projection.taskProgress.completed}/${projection.taskProgress.total}${projection.taskProgress.currentTaskId ? ` (current ${projection.taskProgress.currentTaskId})` : ''}`,
    `Evidence: ${projection.evidence.gateStatus} (${projection.evidence.acceptedBundleIds.length} accepted)`,
  ];
  const currentTask =
    projection.protocol === 'tasks-v1' && projection.phase === 'build'
      ? projection.tasks?.find((task) => task.status === 'pending')
      : projection.tasks?.find((task) => task.taskId === projection.taskProgress.currentTaskId);
  if (projection.build) {
    const build = projection.build;
    lines.push(
      `Build action: ${build.action ?? '-'} (attempt ${build.actionAttempt})`,
      `Build strategy: ${build.strategyId}; execution=${build.executionMode ?? '-'}; tdd=${build.tddMode ?? '-'}; isolation=${build.isolation}`,
      `Execution binding: ${build.bindingId ?? '-'}${build.bindingRevision === null ? '' : ` (revision ${build.bindingRevision})`}`,
      `Build plan: ${build.planId ?? '-'}${build.planRevision === null ? '' : ` (revision ${build.planRevision})`}`,
      `Build packages: ${build.completedPackages}/${build.totalPackages}${build.packageId ? ` (current ${build.packageId})` : ''}`,
      `Build check: ${build.checkAccepted ? 'accepted' : 'pending'}`,
    );
  }
  if (currentTask) {
    lines.push(`Build scope: ${currentTask.title}`);
    if (currentTask.acceptanceCriteria.length > 0) {
      lines.push(
        `Acceptance: ${currentTask.acceptanceCriteria.map((criterion) => criterion.text).join('; ')}`,
      );
    }
    if (currentTask.requirementRefs.length > 0) {
      lines.push(`Requirement mappings: ${currentTask.requirementRefs.join(', ')}`);
    }
  }
  if (projection.waitCondition) {
    lines.push(`Wait: ${projection.waitCondition.kind} - ${projection.waitCondition.reason}`);
  }
  if (projection.blocker) {
    lines.push(`Blocker: ${projection.blocker.code} - ${projection.blocker.message}`);
  }
  if (projection.nextActions.length > 0) {
    lines.push(
      'Lifecycle next actions:',
      ...projection.nextActions.map((action) => `- ${action.label} [${action.id}]`),
    );
  }
  if (projection.localArchive?.status === 'archived')
    lines.push(
      'Archived locally. Git delivery is separate.',
      ...projection.localArchive.changedFiles,
    );
  if (projection.publicationReceipt)
    lines.push(...renderBranchHandoff(projection.publicationReceipt.items));
  return lines;
}
