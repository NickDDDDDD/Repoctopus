import type { WorkDescriptor } from '../domains/change-lifecycle/transition.js';
import type { EffectiveWorkSkillComposition } from '../domains/skill/composition.js';
import type { RunStatusView } from '../domains/runtime/types.js';
import type { RunState } from '../domains/engine/types.js';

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

type Action = keyof typeof actions;
export function builtinArchiveAction(kind: Action, composition?: EffectiveWorkSkillComposition) {
  const layer = composition?.layers[0];
  return (
    !!layer &&
    composition?.workKind === kind &&
    composition.layers.length === 1 &&
    !composition.mcpCapabilities?.length &&
    layer.role === 'action' &&
    layer.origin === 'builtin' &&
    layer.skill.provider === 'repoctopus-lifecycle' &&
    layer.skill.name === actions[kind].name
  );
}

// A descriptor survives a crash. Automatic execution is limited to the original
// invocation and reconciliation of its unresolved publication.
export function authorizedArchiveWork(
  state: RunState,
  kind: Action,
  digest: string,
  expected: WorkDescriptor,
) {
  const lifecycle = state.changeLifecycle;
  const work = lifecycle?.currentWork;
  return (
    state.status === 'running' &&
    !state.workExecution &&
    !state.reconciliationRequired &&
    lifecycle?.protocol === 'tasks-v1' &&
    lifecycle.phase === 'archive' &&
    lifecycle.archiveDeliveryInput?.digest === digest &&
    !!work &&
    work.kind === kind &&
    work.workId === expected.workId &&
    work.checkEpoch === expected.checkEpoch &&
    work.inputDigest === expected.inputDigest &&
    work.actionSkill?.name === actions[kind].name &&
    work.actionSkill.provider === 'repoctopus-lifecycle' &&
    !work.augmentationSkills.length &&
    work.capabilities.every((c) => actions[kind].capabilities.includes(c)) &&
    builtinArchiveAction(kind, work.skillComposition) &&
    (kind === 'specification.close'
      ? !lifecycle.specificationClosure
      : !!lifecycle.specificationClosure)
  );
}

export function unresolvedArchivePublication(view: RunStatusView) {
  const { state, continuation } = view;
  const lifecycle = state.changeLifecycle;
  const work = lifecycle?.currentWork;
  const archive = lifecycle?.archiveDeliveryInput;
  if (
    !work ||
    !archive ||
    !lifecycle?.verificationInput ||
    lifecycle.verificationInput.digest !== archive.verificationInputDigest ||
    (lifecycle.verificationInput.schemaVersion === 'host-review-v1' &&
      lifecycle.hostReview?.id !== archive.evidenceBundleId) ||
    continuation?.continuation !== 'reconcile' ||
    continuation.reason !== 'external-result-unknown' ||
    continuation.workId !== work.workId ||
    continuation.checkEpoch !== work.checkEpoch ||
    !authorizedArchiveWork(state, 'delivery.publish', archive.digest, work)
  )
    return undefined;
  return { kind: 'delivery.publish' as const, digest: archive.digest, work };
}
