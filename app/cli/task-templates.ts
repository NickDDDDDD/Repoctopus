import type { RunStatusView } from '../../domains/runtime/types.js';
import type { TargetBranchSnapshot } from '../../domains/project/types.js';
import type { SpecificationTask } from '../../domains/specification/types.js';
import {
  criteriaForReview,
  type TaskCandidate,
} from '../../domains/change-lifecycle/task-acceptance.js';
import type { ExternalWorkClaimResult } from '../../services/managed-work-executor.js';

export function shapeTemplate({ state, changeLifecycle }: RunStatusView) {
  const preferences = state.trigger?.facts.buildStrategyPreference as
    | { executionMode?: string; tddMode?: string }
    | undefined;
  return {
    instruction:
      'Use existing OpenSpec documents or create them once. Explain the approach, scope and checks before approval. Write free text in shape.json.',
    createSpecArgv: [
      'repoctopus',
      'spec',
      'create',
      '--change',
      changeLifecycle!.identity.changeId,
      '--json',
    ],
    schema: 'spec-driven',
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
    },
  };
}

export function candidateTemplate({ state, changeLifecycle }: RunStatusView) {
  const { revision, scope, tasks = [], rework } = changeLifecycle!;
  const criteria = criteriaForReview(tasks);
  return {
    instruction:
      'Commit authorized changes. Report check names, results and observations in candidate.json. Use covers for the numbered criteria. Runtime reads HEADs and binds IDs.' +
      (scope?.requireIndependentReview
        ? ' Identify the actual builder. Another runner must claim Verify.'
        : ' To claim Verify now, add --runner and --host-capabilities with actual values.'),
    currentTask: tasks.find((task) => task.status === 'pending') ?? null,
    criteria: criteria.map(({ taskId, text }, i) => ({ number: i + 1, taskId, text })),
    ...(rework ? { rework } : {}),
    resultTemplate: {
      runId: state.runId,
      expectedRevision: revision,
      ...(scope?.requireIndependentReview ? { implementationRunnerId: '' } : {}),
      checks: criteria.map((_, i) => ({
        name: '',
        result: 'unknown',
        note: '',
        ...(criteria.length > 1 ? { covers: [i + 1] } : {}),
      })),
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
