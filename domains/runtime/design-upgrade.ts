import {
  lifecycleContributorSnapshot,
  type LifecycleContributorSnapshot,
} from '../change-lifecycle/contributors.js';
import type { ActionIntent, ClaimedActionOutcome } from '../action/types.js';
import { createWorkExecutionSubmission } from '../work-execution/submission.js';
import { classifyWorkContinuation } from '../change-lifecycle/continuation.js';
import { hashProjectConfig } from '../project-configuration/config.js';
import type { EffectiveProjectConfig } from '../project-configuration/types.js';
import { createHash } from 'node:crypto';
import type { CompositionIdentitySnapshot } from '../composition/types.js';
import { sameSkillUsageSnapshot, type SkillUsageSnapshot } from '../skill/types.js';
import {
  SPECIFICATION_API_VERSION,
  type SpecificationProviderIdentity,
} from '../specification/types.js';
import type { RunState } from '../engine/types.js';
import type { TrajectoryEvent } from '../trajectory/types.js';
import { canonicalJson } from '../workflow-contract/canonical.js';

import { DESIGN_TARGET } from './upgrade-targets.js';

// Source is the ordered builtin catalog from the published Windows package.
// Workspace-specific config is checked independently, including each plugin's config.
const SOURCE = '40fadadf2eabf5e7ea519f10d294ccea77f1b49d5f5162bc853ad29951a8784a';

// Durable event key for the protocol introduced in v1.0.0. Do not key upgrades by the CLI label.
export const UPGRADE = 'design-revision/v0.1.10-to-v1.0.0';

export function catalogFingerprint(identity: CompositionIdentitySnapshot) {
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
    catalogFingerprint(source) === SOURCE &&
    catalogFingerprint(target) === DESIGN_TARGET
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

// A submitted current Work already has a Host result. Keep it attached to the
// original packet. Only the normal validator may accept or reject it after adoption.
function preserveDesignSubmission(
  state: RunState,
  history: readonly TrajectoryEvent[],
  claim: TrajectoryEvent,
) {
  const execution = state.workExecution!;
  const pending = execution.pendingSubmission;
  const invocation = execution.hostInvocation;
  const completed = history.findLast((event) => event.type === 'work.host-completed');
  if (
    !pending ||
    pending.schemaVersion !== 1 ||
    pending.rawPayload !== undefined ||
    !pending.outcome ||
    (pending.outcome.status !== 'succeeded' && pending.outcome.status !== 'failed') ||
    execution.acceptedSubmission ||
    execution.actionOutcome ||
    execution.hostOutcome ||
    execution.validationRecord ||
    execution.receiptId ||
    !invocation?.invocationId ||
    !invocation.host?.id ||
    invocation.packet?.packetDigest !== execution.packet.packetDigest ||
    pending.outcome.invocationId !== invocation.invocationId ||
    pending.outcome.hostId !== invocation.host.id ||
    pending.outcome.packetDigest !== execution.packet.packetDigest ||
    !completed ||
    completed.runId !== state.runId ||
    history.indexOf(completed) <= history.indexOf(claim) ||
    completed.data.workId !== execution.workId ||
    completed.data.checkEpoch !== execution.checkEpoch ||
    completed.data.attempt !== execution.attempt ||
    completed.data.invocationId !== invocation.invocationId ||
    completed.data.hostId !== invocation.host.id ||
    completed.data.packetDigest !== execution.packet.packetDigest ||
    completed.data.submissionId !== pending.submissionId ||
    completed.data.submissionDigest !== pending.payloadDigest ||
    completed.data.result !== pending.outcome.status
  ) {
    throw new Error(
      'migration_required: cannot verify the pending Design submission. Preserve the original Run and submission.',
    );
  }
  try {
    const expected = createWorkExecutionSubmission(pending.submissionId, pending.outcome);
    if (
      expected.submissionId !== pending.submissionId ||
      expected.payloadDigest !== pending.payloadDigest ||
      expected.submittedAt !== pending.submittedAt
    )
      throw new Error('Submission mismatch');
  } catch {
    throw new Error(
      'migration_required: pending Design submission identity is invalid. Preserve the original Run.',
    );
  }
  return {
    reason: 'validator-pending' as const,
    workId: execution.workId,
    checkEpoch: execution.checkEpoch,
    attempt: execution.attempt,
    intentId: execution.intentId,
    submissionIdDigest: hash(pending.submissionId),
    submissionDigest: pending.payloadDigest,
  };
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
      'migration_required: expected a Design revision after Verify with no pending action or publication. Inspect run status in the original version.',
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

  const execution = state.workExecution;
  if (!execution) return;
  // The regular pull cannot reconcile before composition adoption. Classify
  // without writing, then require this Run's original claim before the repair.
  const recovery = classifyWorkContinuation({ runStatus: state.status, lifecycle: l, execution });
  const claim = history.findLast((e) => e.type === 'work.claimed');
  const repairIndex = history.findLastIndex((e) => e.data.changeLifecycleTransition === last);
  if (
    execution.schemaVersion !== 3 ||
    execution.unknownKind ||
    !execution.workId ||
    !Number.isSafeInteger(execution.checkEpoch) ||
    execution.checkEpoch < 0 ||
    execution.checkEpoch > l.checkEpoch ||
    !execution.intentId ||
    !execution.packet?.packetDigest ||
    !Number.isSafeInteger(execution.attempt) ||
    execution.attempt < 1 ||
    !claim ||
    claim.runId !== state.runId ||
    claim.data.phase !== 'design' ||
    claim.data.workKind !== 'specification.plan' ||
    claim.data.workId !== execution.workId ||
    claim.data.checkEpoch !== execution.checkEpoch ||
    claim.data.attempt !== execution.attempt ||
    claim.data.intentId !== execution.intentId ||
    claim.data.packetDigest !== execution.packet.packetDigest
  ) {
    throw new Error(
      'migration_required: cannot verify the original Design claim. Preserve the original Run.',
    );
  }
  if (
    recovery.reason === 'validator-pending' &&
    execution.status === 'submitted' &&
    history.indexOf(claim) > repairIndex
  ) {
    return preserveDesignSubmission(state, history, claim);
  }
  if (
    recovery.reason !== 'checkpoint-superseded' ||
    !['claimed', 'context-delivered', 'not-executed', 'outcome', 'validated'].includes(
      execution.status,
    ) ||
    execution.pendingSubmission ||
    (['claimed', 'context-delivered'].includes(execution.status) && execution.hostInvocation) ||
    execution.workId === work.workId ||
    history.indexOf(claim) >= repairIndex
  ) {
    throw new Error(
      'migration_required: cannot retire Design execution (' +
        recovery.reason +
        ', status=' +
        execution.status +
        '). Preserve the original Run. Do not clear the execution or submit a replacement.',
    );
  }
  return {
    reason: 'checkpoint-superseded' as const,
    retiredWorkId: execution.workId,
    retiredCheckEpoch: execution.checkEpoch,
    attempt: execution.attempt,
    nextWorkId: work.workId,
    nextCheckEpoch: l.checkEpoch,
  };
}

// The published Design repair permits exactly the reviewed builtin transition.
// Recompute the source before comparing pins so a stale digest cannot hide an edit.
export function reviewedDesignContributors(
  source: RunState['lifecycleContributorSnapshot'],
  target: LifecycleContributorSnapshot,
): boolean {
  return (
    source?.digest === 'sha256:c72e503a6a22e65677beb4b2c351fc6b29766bb23156a4b7a6cd68d47328d899' &&
    target.digest === 'sha256:2d84e0a7de4817eff5dbb12d59c85c66a456e87c143ddb2817355fc3c95945ae' &&
    canonicalJson(lifecycleContributorSnapshot(source.contributors)) === canonicalJson(source) &&
    canonicalJson(lifecycleContributorSnapshot(target.contributors)) === canonicalJson(target)
  );
}

// Legacy Work still uses the original Verify and Archive contracts. Only the
// reviewed default lifecycle instructions may move to the new bundled text.
const LEGACY_HANDOFF_SKILLS =
  'sha256:fd7037ed9e5cf9ca652467843e8047a085d79f75bd391cff64fb98c3036389cb';
const GIT_HANDOFF_SKILLS =
  'sha256:0bd4a85b7b2ef900d881d46527978bedc7a5b2b6b6e85d00b744dcf8809fb919';
const previousInstructions = new Map([
  [
    'repoctopus-verify-change',
    'sha256:ca19195c8d9b32eee8d2ef15c4d37fbca588e5ff6d1a7b9d0c3b6df8db8f991e',
  ],
  [
    'repoctopus-archive-change',
    'sha256:b28acb2df6b221e86ad336b0be48fdc1d54c2680d34a67afebf674959c783b77',
  ],
]);

export function hasReviewedHandoffSource(source: string) {
  return (
    source === 'sha256:aa6a83f9c18d40a19ba0b06e213d8d5abad45f3ae86c2e0bd62202a76da5ec8e' ||
    source === LEGACY_HANDOFF_SKILLS
  );
}
export function reviewedHandoffSkills(source: string, target: string) {
  return hasReviewedHandoffSource(source) && target === GIT_HANDOFF_SKILLS;
}

// Older packages bound future Verify and Archive instructions at startup. Only
// replace those known bodies, retaining provider, resources and invocation policy.
export function upgradeBoundInstructions(
  source: string,
  snapshots: readonly SkillUsageSnapshot[],
  target: string,
  catalog: ReadonlyMap<string, { snapshot: SkillUsageSnapshot }>,
) {
  if (!reviewedHandoffSkills(source, target)) return;
  const updated: SkillUsageSnapshot[] = [];
  for (const original of snapshots) {
    const previous = previousInstructions.get(original.name);
    if (!previous) {
      updated.push(original);
      continue;
    }
    const current = catalog.get(original.name)?.snapshot;
    if (
      !current ||
      original.contentDigest !== previous ||
      !sameSkillUsageSnapshot({ ...original, contentDigest: current.contentDigest }, current)
    )
      return;
    updated.push(current);
  }
  return updated;
}

// Only the exact stored Design result may finish on its previous Action intent.
// No proposal, retry or other Work receives a compatibility exemption.
export function matchesPreservedDesign(
  state: RunState,
  history: readonly TrajectoryEvent[],
  intent: ActionIntent,
  outcome: ClaimedActionOutcome,
  targetDigest: string,
): boolean {
  const event = history.findLast((e) => e.type === 'composition.changed');
  const execution = state.workExecution;
  const work = state.changeLifecycle?.currentWork;
  const pending = execution?.pendingSubmission;
  if (
    !event ||
    event.runId !== state.runId ||
    event.data.upgrade !== UPGRADE ||
    event.compositionDigest !== targetDigest ||
    state.composition.compositionDigest !== targetDigest ||
    event.data.previousCompositionDigest !== intent.compositionDigest ||
    intent.runId !== state.runId ||
    intent.composition.compositionDigest !== intent.compositionDigest ||
    state.status !== 'running' ||
    state.changeLifecycle?.phase !== 'design' ||
    work?.kind !== 'specification.plan' ||
    work.workId !== intent.workId ||
    work.checkEpoch !== intent.checkEpoch ||
    work.inputDigest !== intent.inputDigest ||
    execution?.status !== 'submitted' ||
    execution.intentId !== intent.intentId ||
    execution.workId !== work.workId ||
    execution.attempt !== intent.attempt ||
    execution.checkEpoch !== work.checkEpoch ||
    !pending ||
    !event.data.preservedSubmission ||
    outcome.status !== pending.outcome.status ||
    outcome.outcomeId !== pending.payloadDigest ||
    outcome.summary !== pending.outcome.summary
  )
    return false;
  const claim = history.findLast((e) => e.type === 'work.claimed');
  if (!claim || history.indexOf(claim) >= history.indexOf(event)) return false;
  return (
    canonicalJson(preserveDesignSubmission(state, history, claim)) ===
    canonicalJson(event.data.preservedSubmission)
  );
}

export function assertSkillUpgrade(
  state: RunState,
  targetSkills: RunState['skillUsageSnapshots'],
  effective: string,
) {
  if (
    state.changeLifecycle?.skillCompositionDigest !==
      'sha256:fe4ed954250954a30a62b12de420ddf903a374a061fc8fbcc121d7df19534d84' ||
    effective !== GIT_HANDOFF_SKILLS ||
    !state.skillUsageSnapshots ||
    hash(state.skillUsageSnapshots) !==
      '0726eb68287210bde956afa234779df830a35e834a11343f2c4115035bfd0738' ||
    !targetSkills ||
    hash(targetSkills) !== '78a4bce36a38e7ba50ee015cfb8f12519dea1fe4d6b5de21827da1137b75126e'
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
  execution: ReturnType<typeof assertDesignRevision>,
  contributors: LifecycleContributorSnapshot,
  provider?: SpecificationProviderIdentity,
) {
  if (
    !previous.trigger ||
    !previous.changeLifecycle ||
    previous.trigger.identityDigest !== 'sha256:' + hash(previous.trigger.facts)
  )
    throw new Error('migration_required: missing trigger');
  const prior = previous.specificationUsageSnapshot;
  // A reopened Design has retired its prior approval. Preserve the old validation
  // as history and require fresh evidence from the new provider at the next gate.
  const replan = provider && prior && canonicalJson(prior.provider) !== canonicalJson(provider);
  if (
    replan &&
    (previous.changeLifecycle.phase !== 'design' ||
      previous.changeLifecycle.planningDigest ||
      prior.changeId !== previous.changeLifecycle.identity.changeId ||
      canonicalJson(previous.trigger.facts.specificationProvider) !==
        canonicalJson(prior.provider) ||
      prior.provider.id !== 'openspec' ||
      prior.provider.version !== '1.14.3' ||
      prior.provider.protocolVersion !== SPECIFICATION_API_VERSION ||
      provider.id !== 'openspec' ||
      provider.version !== '2.4.1' ||
      provider.protocolVersion !== SPECIFICATION_API_VERSION)
  )
    throw new Error('migration_required: unexpected specification binding for reopened Design');
  const facts = {
    ...previous.trigger.facts,
    projectConfigDigest,
    ...(replan ? { specificationProvider: provider } : {}),
  };
  const state: RunState = {
    ...previous,
    skillUsageSnapshots: skills,
    lifecycleContributorSnapshot: contributors,
    changeLifecycle: { ...previous.changeLifecycle, skillCompositionDigest },
    trigger: { ...previous.trigger, identityDigest: `sha256:${hash(facts)}`, facts },
    composition: target,
    updatedAt: timestamp,
    stateVersion: previous.stateVersion + 1,
  };
  if (replan) delete state.specificationUsageSnapshot;
  if (execution?.reason === 'checkpoint-superseded') delete state.workExecution;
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
      ...(execution?.reason === 'checkpoint-superseded' ? { executionRetirement: execution } : {}),
      ...(execution?.reason === 'validator-pending' ? { preservedSubmission: execution } : {}),
      previousLifecycleContributorDigest: previous.lifecycleContributorSnapshot?.digest,
      lifecycleContributorDigest: contributors.digest,
      ...(replan
        ? { previousSpecificationUsageSnapshot: prior, specificationProvider: provider }
        : {}),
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
