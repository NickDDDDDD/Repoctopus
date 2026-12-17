import { canonicalJson } from '../workflow-contract/canonical.js';
import type { RunState } from '../engine/types.js';
import { buildValidatedOutcomeId, buildWorkCandidateDigest } from '../work-execution/acceptance.js';
import type { ActionIntent, ClaimedActionOutcome } from '../action/types.js';
import type { TrajectoryEvent } from '../trajectory/types.js';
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
      ...(state.changeLifecycle?.protocol === 'tasks-v1'
        ? [
            'specification-authority',
            'execution-workspace-binding',
            'project-probe',
            'project-configuration-write',
            'lifecycle-definition-registry',
            'lifecycle-validator-registry',
            'lifecycle-extension',
            'lifecycle-extension-registry',
            'skill-registry',
            'team-skill-composition',
            'runtime-work-guard',
            ...(work
              ? [
                  'action-store-write',
                  'action-adapter:manual',
                  'action-adapter:git',
                  'action-adapter:process',
                  'action-adapter:specification',
                  'work-dispatch',
                  'work-context',
                  'work-execution-state',
                  'work-execution-packet-store-write',
                  'work-execution-host-registry',
                  'work-execution-session',
                  'managed-work-execution',
                ]
              : []),
            ...(state.changeLifecycle.verificationInput?.schemaVersion !== 'host-review-v1' &&
            ['build', 'verify', 'archive'].includes(state.changeLifecycle.phase)
              ? [
                  'evidence-gate',
                  'command-evidence-adapter',
                  'browser-evidence-adapter',
                  'visual-evidence-adapter',
                  'service-evidence-adapter',
                ]
              : []),
          ]
        : []),
      ...(work?.capabilities ?? []),
    ],
  };
}

// Retain the original receipt identity for an unrelated implementation update.
// Re-evaluate on every operation: a previously unused provider may become active.
function taskCompatibility(state: RunState, target: CompositionIdentitySnapshot) {
  const source = state.composition;
  if (
    state.changeLifecycle?.protocol !== 'tasks-v1' ||
    source.compositionDigest === target.compositionDigest
  )
    return;
  const blocked = (reason: string, changedPluginIds: string[] = []) => ({
    status: 'migration_required' as const,
    reason,
    changedPluginIds,
  });
  if (
    source.kind !== target.kind ||
    source.id !== target.id ||
    canonicalJson(source.configuration ?? null) !== canonicalJson(target.configuration ?? null) ||
    source.plugins.length !== target.plugins.length
  )
    return blocked('Task composition or project configuration changed');
  const closure = compositionDependencyClosure(state);
  const ignored: string[] = [];
  // The catalog is keyed by plugin id. A reordered catalog cannot mask a change of authority.
  const byId = new Map(target.plugins.map((plugin) => [plugin.id, plugin]));
  if (
    byId.size !== target.plugins.length ||
    new Set(source.plugins.map((p) => p.id)).size !== source.plugins.length
  )
    return blocked('Duplicate plugin identity');
  for (const [index, previous] of source.plugins.entries()) {
    const next = byId.get(previous.id);
    if (
      !next ||
      previous.contractDigest !== next.contractDigest ||
      canonicalJson(previous.authorities) !== canonicalJson(next.authorities) ||
      canonicalJson(previous.stateSchemas) !== canonicalJson(next.stateSchemas) ||
      canonicalJson(previous.compatibleImplementations ?? []) !==
        canonicalJson(next.compatibleImplementations ?? [])
    )
      return blocked('Task plugin contract changed: ' + previous.id, [previous.id]);
    const sameSettings =
      previous.version === next.version && previous.configDigest === next.configDigest;
    if (
      sameSettings &&
      previous.codeDigest === next.codeDigest &&
      previous.descriptorDigest === next.descriptorDigest
    ) {
      if (target.plugins[index]?.id !== previous.id) ignored.push(previous.id);
      continue;
    }
    if (
      !previous.contractDigest ||
      (sameSettings && previous.codeDigest === next.codeDigest) ||
      closure.pluginIds.includes(previous.id) ||
      previous.authorities.some((a) => closure.authorities.includes(a)) ||
      state.reconciliationRequired ||
      state.workExecution?.status === 'unknown'
    )
      return blocked('Current task depends on the changed implementation: ' + previous.id, [
        previous.id,
      ]);
    ignored.push(previous.id);
  }
  if (!ignored.length)
    return blocked('Task composition changed without a known implementation difference');
  return {
    status: 'same' as const,
    changedPluginIds: ignored,
    reason: 'Only catalog order or inactive plugin implementations and settings changed',
  };
}

export function retainsTaskComposition(state: RunState, target: CompositionIdentitySnapshot) {
  return (
    state.composition.compositionDigest === target.compositionDigest ||
    taskCompatibility(state, target)?.status === 'same'
  );
}

// The scoped-skills release shipped alongside the older direct predecessor.
// Recognize only reviewed full catalogs. Never broaden a plugin's
// predecessor declaration or waive a configuration or authority change.
const LEGACY_BUILD = '163213e96b384fa178f82e26c71f0cc6afe7980e66c530b7bc7f6cdb8ad2447d';
const REVIEWED_COORDINATORS = new Set([
  LEGACY_BUILD,
  'd6343957a60caf23c6e51d92911afe28f3c52e80fcb77fc1d228a435c47c1b6a', // v1.0.1 (Windows upgrade fixture)
  'c8a766c5ad43f48a3809211810a9567ac6cf8d64cfc17e0f4e838444bc40a5d8', // previous Archive catalog
  'ee8f4ddf153eb5dbcb48d646f4a7e0a5496494b5f69a85d7d09ee64540ed46d5', // main with Dignos support
  '22ada36b9fc1a6b51fbd2c68897b9d37f6cddb141a30d3d36fd660b067a601d7', // v1.1.0
  '5271f1ce1327a1d4c5ad9ec7fe3c986d40059eb599bd26149c9699174c1bb082', // before the post-publication cleanup signal
]);

export function compareRunCompositions(state: RunState, target: CompositionIdentitySnapshot) {
  const source = state.composition;
  const scoped = taskCompatibility(state, target);
  if (scoped) return scoped;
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

// Only finish the already validated submission. The exception cannot issue a
// new claim or authorize a replacement outcome under the old catalog.
export function matchesSubmittedBuild(
  state: RunState,
  history: readonly TrajectoryEvent[],
  intent: ActionIntent,
  outcome: ClaimedActionOutcome,
  target: CompositionIdentitySnapshot,
): boolean {
  const work = state.changeLifecycle?.currentWork;
  const execution = state.workExecution;
  const pending = execution?.pendingSubmission;
  if (
    state.status !== 'running' ||
    state.changeLifecycle?.phase !== 'build' ||
    state.changeLifecycle.protocol ||
    work?.kind !== 'build.execute' ||
    work.workId !== intent.workId ||
    work.inputDigest !== intent.inputDigest ||
    work.checkEpoch !== intent.checkEpoch ||
    execution?.status !== 'submitted' ||
    execution.intentId !== intent.intentId ||
    execution.workId !== work.workId ||
    execution.attempt !== intent.attempt ||
    execution.checkEpoch !== intent.checkEpoch ||
    execution.claimToken !== intent.claimToken ||
    execution.inputDigest !== intent.inputDigest ||
    state.runId !== intent.runId ||
    !pending ||
    pending.outcome.status !== 'succeeded' ||
    outcome.status !== pending.outcome.status ||
    !pending.outcome.result ||
    outcome.outcomeId !==
      buildValidatedOutcomeId({
        work,
        submission: pending,
        candidateDigest: buildWorkCandidateDigest(pending.outcome.result),
      }) ||
    outcome.summary !== pending.outcome.summary ||
    intent.compositionDigest !== intent.composition.compositionDigest ||
    catalogFingerprint(intent.composition) !== LEGACY_BUILD ||
    catalogFingerprint(target) !== DESIGN_TARGET ||
    compareRunCompositions({ ...state, composition: intent.composition }, target).status !==
      'compatible'
  )
    return false;
  const submitted = history.findLast((event) => event.type === 'work.outcome-submitted');
  if (
    !submitted ||
    submitted.runId !== state.runId ||
    submitted.compositionDigest !== intent.compositionDigest ||
    submitted.data.workId !== work.workId ||
    submitted.data.attempt !== intent.attempt ||
    submitted.data.checkEpoch !== intent.checkEpoch ||
    submitted.data.submissionId !== pending.submissionId ||
    submitted.data.submissionDigest !== pending.payloadDigest
  )
    return false;
  if (state.composition.compositionDigest === intent.compositionDigest) return true;
  const adopted = history.findLast((event) => event.type === 'composition.changed');
  return (
    state.composition.compositionDigest === target.compositionDigest &&
    adopted?.compositionDigest === target.compositionDigest &&
    adopted.data.previousCompositionDigest === intent.compositionDigest &&
    adopted.sequence > submitted.sequence
  );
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
