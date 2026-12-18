import { canonicalJson } from '../workflow-contract/canonical.js';
import type { RunState } from '../engine/types.js';
import type { CompositionIdentitySnapshot } from '../composition/types.js';
import { compareCompositions } from '../composition/compatibility.js';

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

export function compareRunCompositions(state: RunState, target: CompositionIdentitySnapshot) {
  const source = state.composition;
  const scoped = taskCompatibility(state, target);
  if (scoped) return scoped;
  return compareCompositions(source, target, compositionDependencyClosure(state));
}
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
