import { createHash } from 'node:crypto';
import type { CommandRouter } from '../../services/command-router.js';
import type {
  ExternalWorkClaimResult,
  ManagedWorkExecutionResult,
} from '../../services/managed-work-executor.js';
import type { RunStatusView } from '../../domains/runtime/types.js';
import type { WorkExecutorIdentity } from '../../domains/action/types.js';
import type { ExternalWorkExecutionOutcome } from '../../domains/work-execution/types.js';
import { canonicalJson } from '../../domains/workflow-contract/canonical.js';

const actions = {
  'specification.close': {
    name: 'repoctopus-archive-change',
    capabilities: ['repository.read', 'specification.write'],
  },
  'delivery.publish': {
    name: 'repoctopus-publish-branches',
    capabilities: ['git.publish', 'repository.read'],
  },
};

// A deterministic consumer of the two shipped contracts only. Never attest to a
// team Skill, an earlier invocation, an external tool call or a future effect.
export async function reviewAuthorizedArchive(
  router: Pick<CommandRouter, 'execute'>,
  view: RunStatusView,
  kind: keyof typeof actions,
  authorizedDigest: string,
  executor: WorkExecutorIdentity,
) {
  const lifecycle = view.changeLifecycle;
  const work = lifecycle?.currentWork;
  const archive = lifecycle?.archiveDeliveryInput;
  const action = actions[kind];
  if (
    !work ||
    lifecycle?.protocol !== 'tasks-v1' ||
    work.kind !== kind ||
    !archive ||
    archive.digest !== authorizedDigest ||
    view.state.reconciliationRequired ||
    work.actionSkill?.name !== action.name ||
    work.actionSkill.provider !== 'repoctopus-lifecycle' ||
    work.augmentationSkills.length ||
    work.capabilities.some((c) => !action.capabilities.includes(c)) ||
    !['work-unclaimed', 'checkpoint-superseded'].includes(view.continuation?.reason ?? '')
  )
    return false;
  const runId = view.state.runId;
  const claim = await router.execute<unknown, ExternalWorkClaimResult>('run.work.claim', {
    runId,
    adapter: 'manual',
    attempt: 1,
    hostCapabilities: action.capabilities,
    executor,
  });
  if (!claim.executionAcquired) return false;
  const { packet, invocation } = claim;
  const skills = packet.context.layers.filter(
    (l) => l.kind === 'action-skill' || l.kind === 'augmentation-skill',
  );
  const layer = skills[0];
  const input = JSON.parse(
    packet.context.layers.find((l) => l.kind === 'change-inputs')?.content ?? '{}',
  ) as { archiveDeliveryInput?: unknown };
  if (
    packet.work.workId !== work.workId ||
    packet.work.inputDigest !== work.inputDigest ||
    skills.length !== 1 ||
    layer?.kind !== 'action-skill' ||
    !layer.content.includes(kind) ||
    canonicalJson(input.archiveDeliveryInput ?? null) !== canonicalJson(archive) ||
    (kind === 'delivery.publish' && !lifecycle.specificationClosure)
  )
    throw new Error(
      'Archive packet does not match the authorized built-in action. Inspect the active Work.',
    );
  const outcome: ExternalWorkExecutionOutcome = {
    schemaVersion: 3,
    runId,
    invocationId: invocation.invocationId,
    hostId: invocation.host.id,
    packetDigest: packet.identity.packetDigest,
    submissionId:
      'archive-' + createHash('sha256').update(packet.identity.packetDigest).digest('hex'),
    status: 'succeeded',
    summary:
      'Runtime checked the authorized ' +
      kind +
      ' packet for ' +
      archive.changeId +
      ' against preflight ' +
      authorizedDigest +
      '. No publication asserted.',
    consumedLayerDigests: [layer.digest],
  };
  const result = await router.execute<unknown, ManagedWorkExecutionResult>(
    'run.work.outcome',
    outcome,
  );
  return result.executionAcquired && !result.outcomeCorrection;
}
