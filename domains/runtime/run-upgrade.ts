import type { RunState } from '../engine/types.js';
import type { CompositionIdentitySnapshot } from '../composition/types.js';
import { compareCompositions } from '../composition/compatibility.js';
import { isDesignUpgradePair, UPGRADE } from './design-upgrade.js';

export function compositionDependencyClosure(state: RunState): {
  pluginIds: string[];
  authorities: string[];
} {
  const work = state.changeLifecycle?.currentWork;
  return {
    pluginIds: [
      work?.actionSkill?.provider,
      ...(work?.augmentationSkills?.map((skill) => skill.provider) ?? []),
      ...(work?.skillComposition?.layers.map((layer) => layer.skill.provider) ?? []),
    ].filter((value): value is string => Boolean(value)),
    authorities: [
      'run-store-write',
      'workflow-transition',
      'lifecycle-definition',
      'lifecycle-validator',
      ...(state.changeLifecycle?.phase === 'archive' && state.status !== 'completed'
        ? ['specification-authority', 'delivery-state-write']
        : []),
      ...(work?.capabilities ?? []),
    ],
  };
}

// Match persisted protocols, never the package version supplied by a caller.
const adapters = [{ id: UPGRADE, matches: isDesignUpgradePair }] as const;

export function planRunUpgrade(state: RunState, target: CompositionIdentitySnapshot) {
  if (state.status === 'completed' || state.status === 'failed')
    return { kind: 'terminal' as const };
  const compatibility = compareCompositions(
    state.composition,
    target,
    compositionDependencyClosure(state),
  );
  if (compatibility.status !== 'migration_required')
    return { kind: compatibility.status, reason: compatibility.reason };
  const candidates = adapters.filter((a) => a.matches(state.composition, target));
  if (candidates.length === 1) return { kind: 'convert' as const, adapter: candidates[0]!.id };
  return { kind: 'blocked' as const, reason: compatibility.reason };
}

// Snapshot provenance before changing any binding. Historical receipts and claims stay intact.
export function executionOrigin(state: RunState) {
  return {
    stateVersion: state.stateVersion,
    workflowDigest: state.workflowDigest,
    workflowVersion: state.workflowVersion,
    compositionDigest: state.composition.compositionDigest,
    workId: state.changeLifecycle?.currentWork?.workId ?? null,
    checkEpoch: state.changeLifecycle?.checkEpoch ?? null,
    pendingActionId: state.pendingActionId ?? null,
    workAttempt: state.workExecution?.attempt ?? null,
    skillCompositionDigest: state.changeLifecycle?.skillCompositionDigest ?? null,
  };
}
