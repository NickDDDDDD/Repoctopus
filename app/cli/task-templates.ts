import type { RunStatusView } from '../../domains/runtime/types.js';
import type { TargetBranchSnapshot } from '../../domains/project/types.js';
import type { SpecificationTask } from '../../domains/specification/types.js';
import type { TaskCandidate } from '../../domains/change-lifecycle/task-acceptance.js';
import type { ExternalWorkClaimResult } from '../../services/managed-work-executor.js';

export function shapeTemplate({ state, changeLifecycle }: RunStatusView) {
  const hotfix = changeLifecycle?.mode === 'hotfix';
  const preferences = state.trigger?.facts.buildStrategyPreference as
    | { executionMode?: string; tddMode?: string }
    | undefined;
  return {
    // A previously started quick-fix must keep its own schema and documents.
    ...(!hotfix
      ? {
          createSpecArgv: [
            'repoctopus',
            'spec',
            'create',
            '--change',
            changeLifecycle!.identity.changeId,
            '--json',
          ],
        }
      : {}),
    schema: hotfix ? 'quick-fix' : 'spec-driven',
    repositoryIds: state.trigger?.facts.repositoryIds,
    preferences,
    resultTemplate: {
      runId: state.runId,
      isolation: state.trigger?.facts.plannedIsolation ?? '',
      writeScopes: [],
      constraints: [
        ...(preferences?.executionMode ? ['executionMode=' + preferences.executionMode] : []),
        ...(preferences?.tddMode ? ['tddMode=' + preferences.tddMode] : []),
      ],
      requireIndependentReview: false,
      ...(hotfix ? { specBehaviorChanged: null } : {}),
    },
  };
}

export function candidateTemplate({ state, changeLifecycle }: RunStatusView) {
  const { revision, scope, tasks = [], rework } = changeLifecycle!;
  const repositories = scope?.binding.repositories ?? [];
  const independent = !!scope?.requireIndependentReview;
  return {
    currentTask: tasks.find((task) => task.status === 'pending') ?? null,
    ...(rework ? { rework } : {}),
    resultTemplate: {
      runId: state.runId,
      expectedRevision: revision,
      candidate: {
        ...(independent ? { implementationRunnerId: '' } : {}),
        taskIds: tasks.map((task) => task.taskId),
        commits: repositories.map(({ repositoryId }) => ({ repositoryId, head: '' })),
        checks: tasks.map((task) => ({
          name: '',
          result: 'unknown',
          note: '',
          acceptanceIds: task.acceptanceCriteria.map((c) => c.acceptanceId),
        })),
      },
    },
  };
}

export function archiveTemplate({ state, changeLifecycle }: RunStatusView) {
  const { identity, scope } = changeLifecycle!;
  const target = state.trigger?.facts.targetBranch as TargetBranchSnapshot | undefined;
  const repositories = scope?.binding.repositories ?? [];
  const workspace = repositories.find((r) => r.repositoryId === target?.repositoryId);
  // Offer only the approved write repositories. The caller must confirm the actual publication set.
  const businessDeliveries = repositories
    .filter((repo) => scope?.writeScopes.some((s) => s.repositoryId === repo.repositoryId))
    .map(({ repositoryId, branch }, index) => ({
      deliveryId: 'delivery-' + (index + 1),
      repositoryId,
      sourceBranch: branch,
      targetBranch: repositoryId === target?.repositoryId ? target.targetBranch : '',
      commitMessage: '',
      actions: ['push'],
    }));
  return {
    schemaVersion: 3,
    changeId: identity.changeId,
    changeBranch: {
      repositoryId: target?.repositoryId,
      remoteIdentity: target?.remoteIdentity,
      sourceBranch: workspace?.branch,
      targetBranch: target?.targetBranch,
      remoteOid: '',
    },
    businessDeliveries,
    ...(businessDeliveries.length > 1
      ? { businessSplitReason: { kind: 'multi_repository', summary: '' } }
      : {}),
  };
}

export function outcomeStep({ packet, invocation, executionAcquired }: ExternalWorkClaimResult) {
  if (
    !executionAcquired ||
    !['evidence.verify', 'specification.close', 'delivery.publish'].includes(packet.work.kind)
  )
    return undefined;
  const verify = packet.work.kind === 'evidence.verify';
  const mcp = packet.hostRequirement.capabilities.some((capability) =>
    capability.startsWith('mcp:'),
  );
  const fields = [
    'submission-id',
    'status',
    'summary',
    'consumed-layers',
    ...(mcp ? ['mcp-calls'] : []),
  ];
  const step = {
    kind: 'outcome',
    requiredInputs: [...fields, ...(verify ? ['result-file'] : [])],
    argv: [
      'repoctopus',
      'run',
      'work-outcome',
      '--run',
      packet.claim.runId,
      '--invocation-id',
      invocation.invocationId,
      '--host-id',
      invocation.host.id,
      '--packet-digest',
      packet.identity.packetDigest,
      ...fields.flatMap((field) => ['--' + field, '<' + field + '>']),
      ...(verify ? ['--result-file', 'review.json'] : []),
      '--auto',
      '--json',
    ],
  };
  if (!verify) return step;
  const input = JSON.parse(
    packet.context.layers.find((layer) => layer.kind === 'change-inputs')?.content ?? '{}',
  ) as {
    tasks?: SpecificationTask[];
    candidate?: TaskCandidate;
  };
  return {
    ...step,
    resultTemplate: {
      schemaVersion: 1,
      kind: 'verification-review',
      inputDigest: packet.work.inputDigest,
      entries: (input.tasks ?? []).flatMap((task) =>
        task.acceptanceCriteria.map(({ acceptanceId }) => ({
          acceptanceId,
          status: '',
          evidenceRef:
            input.candidate?.checks.find((check) => check.acceptanceIds.includes(acceptanceId))
              ?.name ?? '',
        })),
      ),
    },
  };
}
