import { hashProjectConfig } from '../project-configuration/config.js';
import type { EffectiveProjectConfig } from '../project-configuration/types.js';
import { createHash } from 'node:crypto';
import type { CompositionIdentitySnapshot } from '../composition/types.js';
import type { RunState } from '../engine/types.js';
import type { TrajectoryEvent } from '../trajectory/types.js';
import { canonicalJson } from '../workflow-contract/canonical.js';

import { DESIGN_TARGET } from './upgrade-targets.js';

// Source is the ordered builtin catalog from the published Windows package.
// Workspace-specific config is checked independently, including each plugin's config.
const SOURCE = '40fadadf2eabf5e7ea519f10d294ccea77f1b49d5f5162bc853ad29951a8784a';

// Durable event key for the protocol introduced in v1.0.0. Do not key upgrades by the CLI label.
export const UPGRADE = 'design-revision/v0.1.10-to-v1.0.0';

function implementation(identity: CompositionIdentitySnapshot) {
  return createHash('sha256')
    .update(
      canonicalJson(
        identity.plugins.map((plugin) => {
          const copy: Partial<typeof plugin> = { ...plugin };
          delete copy.configDigest;
          return copy;
        }),
      ),
    )
    .digest('hex');
}

function hash(value: unknown) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

// In v0.1.10 execution included delivery settings. v1.0.0 freezes these at
// publication instead. Prove the old binding before deriving the new identity.
function legacyConfiguration(config: EffectiveProjectConfig, includeProfiles: boolean) {
  const shared = { ...config.shared };
  delete shared.telemetry;
  if (!includeProfiles) shared.profiles = [];
  const sharedDigest = hashProjectConfig(shared);
  const localDigest = config.local ? hashProjectConfig(config.local) : null;
  return { sharedDigest, localDigest, effectiveDigest: hash({ sharedDigest, localDigest }) };
}

export function isDesignUpgradePair(
  source: CompositionIdentitySnapshot,
  target: CompositionIdentitySnapshot,
) {
  return (
    source.id === 'repoctopus-project' &&
    source.kind === 'project' &&
    target.kind === source.kind &&
    target.id === source.id &&
    implementation(source) === SOURCE &&
    implementation(target) === DESIGN_TARGET
  );
}

export function assertUpgradePair(
  source: CompositionIdentitySnapshot,
  target: CompositionIdentitySnapshot,
  config: EffectiveProjectConfig,
  boundDigest: unknown,
) {
  if (!isDesignUpgradePair(source, target)) {
    throw new Error(
      'migration_required: unsupported project implementation. Check the source and target implementation fingerprints.',
    );
  }
  if (
    !source.configuration ||
    canonicalJson(source.configuration) !== canonicalJson(legacyConfiguration(config, false)) ||
    boundDigest !== 'sha256:' + legacyConfiguration(config, true).effectiveDigest ||
    source.plugins.some((plugin, index) => {
      if (plugin.id === 'delivery-file') {
        const workspaceRoot = '@repoctopus/workspace-root';
        const githubTokenVariable = config.shared.delivery?.publication.apiCredential?.variable;
        return (
          plugin.configDigest !==
            'sha256:' +
              hash({ workspaceRoot, ...(githubTokenVariable ? { githubTokenVariable } : {}) }) ||
          target.plugins[index]?.configDigest !== 'sha256:' + hash({ workspaceRoot })
        );
      }
      return plugin.configDigest !== target.plugins[index]?.configDigest;
    })
  ) {
    throw new Error(
      'migration_required: restore the original Workspace configuration before recovery.',
    );
  }
}

export function assertDesignRevision(state: RunState, history: readonly TrajectoryEvent[]) {
  const l = state.changeLifecycle,
    build = l?.buildProtocol,
    work = l?.currentWork;
  if (
    state.schemaVersion !== 1 ||
    state.workflowName !== 'change-lifecycle-host' ||
    state.workflowVersion !== '4.12.0' ||
    state.workflowDigest !== '8014b883a97c7b75580fb6141e0d131154fb77cce8b206af177ed6e50dc0a90b' ||
    state.status !== 'running' ||
    state.pendingActionId !== null ||
    state.reconciliationRequired !== false ||
    state.workExecution ||
    l?.schemaVersion !== 2 ||
    l.identity.runId !== state.runId ||
    l.definition.digest !==
      'sha256:7eebe322d5319097e2cf854bdc5ffad58dbf5937ea191b8aee157ad568cb959a' ||
    l.phase !== 'design' ||
    l.mode ||
    l.waitCondition ||
    l.blocker ||
    l.strategyProposal ||
    l.strategyRevisionRequest ||
    l.archiveDeliveryInput ||
    l.specificationClosure ||
    l.publicationReceipt ||
    work?.kind !== 'specification.plan' ||
    work.phase !== 'design' ||
    work.checkEpoch !== l.checkEpoch ||
    build?.schemaVersion !== 3 ||
    build.status !== 'suspended-for-design' ||
    build.suspension?.reasonCode !== 'semantic-drift' ||
    !build.checkEvidence?.accepted ||
    !build.packageCompletions.length ||
    !state.acceptedEvidenceBundleIds.length
  ) {
    throw new Error(
      'migration_required: expected an unclaimed Design revision after Verify with no pending action or publication. Inspect run status in the original version.',
    );
  }
  const transitions = history.flatMap((e) =>
    e.data.changeLifecycleTransition ? [e.data.changeLifecycleTransition] : [],
  );
  const last = transitions.at(-1);
  while (transitions.at(-1)?.transitionId === 'design.work-repaired') transitions.pop();
  if (
    last?.transitionId !== 'design.work-repaired' ||
    last.workId !== work.workId ||
    last.revision !== l.revision ||
    last.to.phase !== 'design' ||
    last.to.checkEpoch !== l.checkEpoch ||
    transitions.at(-1)?.transitionId !== 'archive.planning-drift' ||
    transitions.at(-2)?.transitionId !== 'verify.satisfied'
  ) {
    throw new Error(
      'migration_required: Design repair history does not match this checkpoint. Preserve the original Run.',
    );
  }
}

export function assertSkillUpgrade(
  state: RunState,
  targetSkills: RunState['skillUsageSnapshots'],
  effective: string,
) {
  if (
    state.changeLifecycle?.skillCompositionDigest !==
      'sha256:fe4ed954250954a30a62b12de420ddf903a374a061fc8fbcc121d7df19534d84' ||
    effective !== 'sha256:aa6a83f9c18d40a19ba0b06e213d8d5abad45f3ae86c2e0bd62202a76da5ec8e' ||
    !state.skillUsageSnapshots ||
    hash(state.skillUsageSnapshots) !==
      '0726eb68287210bde956afa234779df830a35e834a11343f2c4115035bfd0738' ||
    !targetSkills ||
    hash(targetSkills) !== 'b7e6eeb6af092a8c5436856b36cc9a4810ab54a86c120b834ad84256218f3887'
  ) {
    throw new Error(
      'migration_required: Skill bindings do not match the reviewed builtin snapshots.',
    );
  }
}
export function designUpgradeCommit(
  previous: RunState,
  target: CompositionIdentitySnapshot,
  sequence: number,
  timestamp: string,
  projectConfigDigest: string,
  skills: NonNullable<RunState['skillUsageSnapshots']>,
  skillCompositionDigest: `sha256:${string}`,
) {
  if (
    !previous.trigger ||
    !previous.changeLifecycle ||
    previous.trigger.identityDigest !== 'sha256:' + hash(previous.trigger.facts)
  )
    throw new Error('migration_required: missing trigger');
  const facts = { ...previous.trigger.facts, projectConfigDigest };
  const state: RunState = {
    ...previous,
    skillUsageSnapshots: skills,
    changeLifecycle: { ...previous.changeLifecycle, skillCompositionDigest },
    trigger: { ...previous.trigger, identityDigest: `sha256:${hash(facts)}`, facts },
    composition: target,
    updatedAt: timestamp,
    stateVersion: previous.stateVersion + 1,
  };
  const previousCompositionDigest = previous.composition.compositionDigest;
  const compositionDigest = target.compositionDigest;
  const event: TrajectoryEvent = {
    schemaVersion: 1,
    sequence,
    eventId: createHash('sha256')
      .update(
        [state.runId, previousCompositionDigest, compositionDigest, 'composition.changed'].join(
          ':',
        ),
      )
      .digest('hex'),
    timestamp,
    type: 'composition.changed',
    runId: state.runId,
    stateVersion: state.stateVersion,
    compositionDigest,
    data: {
      upgrade: UPGRADE,
      previousSkills: previous.skillUsageSnapshots,
      previousSkillCompositionDigest: previous.changeLifecycle.skillCompositionDigest,
      skillCompositionDigest,
      previousTriggerDigest: previous.trigger.identityDigest,
      previousProjectConfigDigest: previous.trigger.facts.projectConfigDigest,
      projectConfigDigest,
      previousCompositionDigest,
      compositionDigest,
      changedPluginIds: target.plugins
        .filter((p, i) => p.descriptorDigest !== previous.composition.plugins[i]?.descriptorDigest)
        .map((p) => p.id),
    },
  };
  return { state, event };
}
