import type { RunState } from '../engine/types.js';
import type { CompositionIdentitySnapshot } from '../composition/types.js';
import { compareCompositions } from '../composition/compatibility.js';
import { DESIGN_TARGET } from './upgrade-targets.js';
import { catalogFingerprint, isDesignUpgradePair, UPGRADE } from './design-upgrade.js';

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

// The scoped-skills release shipped alongside the older direct predecessor.
// Recognize only reviewed full catalogs. Never broaden a plugin's
// predecessor declaration or waive a configuration or authority change.
const REVIEWED_COORDINATORS = new Set([
  '163213e96b384fa178f82e26c71f0cc6afe7980e66c530b7bc7f6cdb8ad2447d', // v1.2.0 legacy Build
  'd6343957a60caf23c6e51d92911afe28f3c52e80fcb77fc1d228a435c47c1b6a', // v1.0.1 (Windows upgrade fixture)
  'c8a766c5ad43f48a3809211810a9567ac6cf8d64cfc17e0f4e838444bc40a5d8', // previous Archive catalog
  'ee8f4ddf153eb5dbcb48d646f4a7e0a5496494b5f69a85d7d09ee64540ed46d5', // main with Dignos support
  '22ada36b9fc1a6b51fbd2c68897b9d37f6cddb141a30d3d36fd660b067a601d7', // v1.1.0
  '5271f1ce1327a1d4c5ad9ec7fe3c986d40059eb599bd26149c9699174c1bb082', // before the post-publication cleanup signal
]);

export function compareRunCompositions(state: RunState, target: CompositionIdentitySnapshot) {
  const source = state.composition;
  const result = compareCompositions(source, target, compositionDependencyClosure(state));
  if (
    result.status !== 'migration_required' ||
    source.id !== 'repoctopus-project' ||
    source.kind !== 'project' ||
    target.id !== source.id ||
    target.kind !== source.kind ||
    // Both complete catalogs (including descriptors, state schemas and authorities)
    // must be reviewed. Configuration digests are compared separately below.
    source.plugins.length !== target.plugins.length ||
    !REVIEWED_COORDINATORS.has(catalogFingerprint(source)) ||
    catalogFingerprint(target) !== DESIGN_TARGET ||
    source.plugins.some(
      (plugin, i) =>
        plugin.id !== target.plugins[i]?.id ||
        plugin.configDigest !== target.plugins[i]?.configDigest,
    )
  )
    return result;
  return {
    ...result,
    status: 'compatible' as const,
    reason: 'reviewed Git delivery and lifecycle catalog update',
  };
}

// Match persisted protocols, never the package version supplied by a caller.
const adapters = [{ id: UPGRADE, matches: isDesignUpgradePair }] as const;

export function planRunUpgrade(state: RunState, target: CompositionIdentitySnapshot) {
  if (
    state.status === 'completed' ||
    state.status === 'failed' ||
    state.status === 'manually_ended'
  )
    return { kind: 'terminal' as const };
  const compatibility = compareRunCompositions(state, target);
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
