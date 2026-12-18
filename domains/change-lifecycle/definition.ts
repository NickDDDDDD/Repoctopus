import { createHash } from 'node:crypto';

import { canonicalJson } from '../workflow-contract/canonical.js';
import {
  TASK_PHASES as CHANGE_PHASES,
  assertChangeLifecycleSnapshot,
  type ChangeLifecycleDefinition,
  type ChangeLifecycleDefinitionSnapshot,
  type ChangeLifecyclePhaseDefinition,
  type ChangeLifecycleSnapshot,
  type ChangeRunIdentity,
} from './transition.js';
import { BUILTIN_METHOD_PROFILE_REGISTRY } from './method-profile.js';

const sideEffectClasses = new Set([
  'none',
  'specification-write',
  'repository-write',
  'process',
  'git-publish',
  'platform-mutation',
]);
const behaviorReferenceOnlySkills = new Set(['to-spec', 'to-tickets']);

function profileDigest(value: unknown): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(canonicalJson(value)).digest('hex')}`;
}

function validatorProfile(id: string) {
  const stable = { id, version: '1.0.0' } as const;
  return { ...stable, digest: profileDigest(stable) };
}

export const BUILTIN_CHANGE_LIFECYCLE_DEFINITION: ChangeLifecycleDefinition = {
  schemaVersion: 3,
  id: 'repoctopus-change',
  version: '5.0.0',
  phases: [
    { phase: 'shape', workKinds: [], requiredValidatorProfiles: [], extensionCheckpoints: [] },
    { phase: 'build', workKinds: [], requiredValidatorProfiles: [], extensionCheckpoints: [] },
    {
      phase: 'verify',
      workKinds: ['evidence.verify'],
      requiredValidatorProfiles: ['verify.evidence-gate'],
      extensionCheckpoints: ['verify.after-gate', 'verify.before-gate'],
    },
    { phase: 'archive', workKinds: [], requiredValidatorProfiles: [], extensionCheckpoints: [] },
  ],
  works: [
    {
      kind: 'evidence.verify',
      phase: 'verify',
      actionSkill: { name: 'repoctopus-verify-change' },
      augmentationSkills: [{ name: 'code-review' }],
      augmentationSlots: [
        {
          id: 'verify-review',
          defaultSkill: { name: 'code-review' },
          replaceable: true,
          contract: { modelInvocable: true, artifactProtocolOwner: false },
        },
      ],
      methodProfile: BUILTIN_METHOD_PROFILE_REGISTRY.snapshot('repoctopus.verify', '1.0.0'),
      capabilities: ['evidence.write', 'process.execute', 'repository.read'],
      sideEffectClass: 'process',
      writeScopes: [],
      outputContract: { artifactKinds: ['verification'], trackerPublish: false },
      validatorProfile: validatorProfile('verify.evidence-gate'),
      checkpoint: 'verify.before-gate',
    },
  ],
};
function assertNonEmpty(value: string, label: string): void {
  if (value.trim().length === 0) throw new Error(`${label} must not be empty`);
}

function assertUniqueNonEmpty(values: readonly string[], label: string): void {
  if (values.length === 0) throw new Error(`${label} must not be empty`);
  const unique = new Set<string>();
  for (const value of values) {
    assertNonEmpty(value, label);
    if (unique.has(value)) throw new Error(`${label} contains duplicate value: ${value}`);
    unique.add(value);
  }
}

export function assertChangeLifecycleDefinition(
  definition: ChangeLifecycleDefinition,
): asserts definition is ChangeLifecycleDefinition {
  if (definition.schemaVersion !== 3) throw new Error('Unsupported lifecycle definition schema');
  assertNonEmpty(definition.id, 'Lifecycle definition id');
  assertNonEmpty(definition.version, 'Lifecycle definition version');

  if (
    definition.phases.length !== CHANGE_PHASES.length ||
    definition.phases.some((phase, index) => phase.phase !== CHANGE_PHASES[index])
  ) {
    throw new Error(`Lifecycle phases must be exactly ${CHANGE_PHASES.join(' -> ')}`);
  }

  const checkpoints = new Set<string>();
  for (const phase of definition.phases) {
    if (phase.phase !== 'verify') {
      if (
        phase.workKinds.length ||
        phase.requiredValidatorProfiles.length ||
        phase.extensionCheckpoints.length
      )
        throw new Error('Only Verify accepts host work');
      continue;
    }
    assertUniqueNonEmpty(phase.workKinds, `${phase.phase} work kinds`);
    assertUniqueNonEmpty(
      phase.requiredValidatorProfiles,
      `${phase.phase} required validator profiles`,
    );
    assertUniqueNonEmpty(phase.extensionCheckpoints, `${phase.phase} extension checkpoints`);
    for (const checkpoint of phase.extensionCheckpoints) {
      if (checkpoints.has(checkpoint)) {
        throw new Error(`Extension checkpoint is declared more than once: ${checkpoint}`);
      }
      checkpoints.add(checkpoint);
    }
  }

  const declaredWorkKinds = new Set(definition.phases.flatMap((phase) => phase.workKinds));
  if (
    definition.works.length !== declaredWorkKinds.size ||
    new Set(definition.works.map((work) => work.kind)).size !== definition.works.length
  ) {
    throw new Error('Lifecycle definition requires exactly one binding for every Work kind');
  }
  for (const work of definition.works) {
    assertNonEmpty(work.kind, 'Lifecycle Work kind');
    const phase = definition.phases.find((candidate) => candidate.phase === work.phase);
    if (!phase?.workKinds.includes(work.kind)) {
      throw new Error(`Lifecycle Work ${work.kind} is outside its declared phase`);
    }
    if (!phase.requiredValidatorProfiles.includes(work.validatorProfile.id)) {
      throw new Error(`Lifecycle Work ${work.kind} validator is outside ${work.phase}`);
    }
    if (!phase.extensionCheckpoints.includes(work.checkpoint)) {
      throw new Error(`Lifecycle Work ${work.kind} checkpoint is outside ${work.phase}`);
    }
    if (!sideEffectClasses.has(work.sideEffectClass)) {
      throw new Error(`Lifecycle Work ${work.kind} uses an unknown side-effect class`);
    }
    assertUniqueNonEmpty(work.capabilities, `Lifecycle Work ${work.kind} capabilities`);
    const skillNames = [
      ...(work.actionSkill ? [work.actionSkill.name] : []),
      ...work.augmentationSkills.map((skill) => skill.name),
    ];
    if (new Set(skillNames).size !== skillNames.length) {
      throw new Error(`Lifecycle Work ${work.kind} repeats an executable Skill`);
    }
    for (const name of skillNames) assertNonEmpty(name, `Lifecycle Work ${work.kind} Skill`);
    for (const name of skillNames) {
      if (behaviorReferenceOnlySkills.has(name)) {
        throw new Error(
          `Lifecycle Work ${work.kind} cannot execute behavior-only reference: ${name}`,
        );
      }
    }
    const slots = work.augmentationSlots ?? [];
    if (slots.length > 0) {
      assertUniqueNonEmpty(
        slots.map((slot) => slot.id),
        `Lifecycle Work ${work.kind} augmentation slots`,
      );
    }
    for (const slot of slots) {
      const matches = work.augmentationSkills.filter(
        (skill) => skill.name === slot.defaultSkill.name,
      );
      if (matches.length !== 1) {
        throw new Error(
          `Lifecycle Work ${work.kind} augmentation slot ${slot.id} must own exactly one built-in augmentation`,
        );
      }
      if (slot.contract.modelInvocable !== true || slot.contract.artifactProtocolOwner !== false) {
        throw new Error(`Lifecycle Work ${work.kind} augmentation slot contract is unsupported`);
      }
    }
    assertNonEmpty(work.methodProfile.id, `Lifecycle Work ${work.kind} Method Profile`);
    assertNonEmpty(
      work.methodProfile.version,
      `Lifecycle Work ${work.kind} Method Profile version`,
    );
    let registeredMethodProfile;
    try {
      registeredMethodProfile = BUILTIN_METHOD_PROFILE_REGISTRY.snapshot(
        work.methodProfile.id,
        work.methodProfile.version,
      );
    } catch {
      throw new Error(`Lifecycle Work ${work.kind} Method Profile is not registered`);
    }
    if (canonicalJson(registeredMethodProfile) !== canonicalJson(work.methodProfile)) {
      throw new Error(`Lifecycle Work ${work.kind} Method Profile digest is invalid`);
    }
    if (
      profileDigest({ id: work.validatorProfile.id, version: work.validatorProfile.version }) !==
      work.validatorProfile.digest
    ) {
      throw new Error(`Lifecycle Work ${work.kind} validator profile digest is invalid`);
    }
    if (work.sideEffectClass === 'none' && work.writeScopes.length > 0) {
      throw new Error(`Lifecycle Work ${work.kind} with no side effects cannot write`);
    }
    for (const scope of work.writeScopes) {
      assertUniqueNonEmpty(scope.paths, `Lifecycle Work ${work.kind} write paths`);
      assertUniqueNonEmpty(scope.operations, `Lifecycle Work ${work.kind} write operations`);
    }
  }
  for (const kind of declaredWorkKinds) {
    if (!definition.works.some((work) => work.kind === kind)) {
      throw new Error(`Lifecycle Work has no immutable binding: ${kind}`);
    }
  }
}
function normalizePhase(phase: ChangeLifecyclePhaseDefinition): ChangeLifecyclePhaseDefinition {
  return {
    phase: phase.phase,
    workKinds: [...phase.workKinds].sort(),
    requiredValidatorProfiles: [...phase.requiredValidatorProfiles].sort(),
    extensionCheckpoints: [...phase.extensionCheckpoints].sort(),
  };
}

function normalizeWork(
  work: ChangeLifecycleDefinition['works'][number],
): ChangeLifecycleDefinition['works'][number] {
  return {
    kind: work.kind,
    phase: work.phase,
    ...(work.actionSkill ? { actionSkill: structuredClone(work.actionSkill) } : {}),
    augmentationSkills: structuredClone(work.augmentationSkills),
    ...(work.augmentationSlots?.length
      ? {
          augmentationSlots: [...work.augmentationSlots]
            .sort((left, right) => left.id.localeCompare(right.id))
            .map((slot) => structuredClone(slot)),
        }
      : {}),
    methodProfile: structuredClone(work.methodProfile),
    capabilities: [...work.capabilities].sort(),
    sideEffectClass: work.sideEffectClass,
    writeScopes: work.writeScopes.map((scope) => ({
      repositorySelector: scope.repositorySelector,
      paths: [...scope.paths].sort(),
      operations: [...scope.operations].sort(),
    })),
    outputContract: {
      ...(work.outputContract.providerId ? { providerId: work.outputContract.providerId } : {}),
      artifactKinds: [...work.outputContract.artifactKinds].sort(),
      trackerPublish: work.outputContract.trackerPublish,
    },
    validatorProfile: structuredClone(work.validatorProfile),
    checkpoint: work.checkpoint,
  };
}

export function normalizeChangeLifecycleDefinition(
  definition: ChangeLifecycleDefinition,
): ChangeLifecycleDefinition {
  assertChangeLifecycleDefinition(definition);
  return {
    schemaVersion: 3,
    id: definition.id,
    version: definition.version,
    phases: definition.phases.map(normalizePhase),
    works: definition.works
      .map(normalizeWork)
      .sort((left, right) => left.kind.localeCompare(right.kind)),
  };
}

export function digestChangeLifecycleDefinition(
  definition: ChangeLifecycleDefinition,
): `sha256:${string}` {
  const normalized = normalizeChangeLifecycleDefinition(definition);
  return `sha256:${createHash('sha256').update(canonicalJson(normalized)).digest('hex')}`;
}

export interface PreparedChangeLifecycleDefinition {
  definition: ChangeLifecycleDefinition;
  snapshot: ChangeLifecycleDefinitionSnapshot;
}

export function prepareChangeLifecycleDefinition(
  definition: ChangeLifecycleDefinition = BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
): PreparedChangeLifecycleDefinition {
  const normalized = normalizeChangeLifecycleDefinition(definition);
  return {
    definition: normalized,
    snapshot: {
      id: normalized.id,
      version: normalized.version,
      digest: digestChangeLifecycleDefinition(normalized),
    },
  };
}

function assertChangeRunIdentity(identity: ChangeRunIdentity): void {
  assertNonEmpty(identity.workspaceId, 'Change Run workspace id');
  assertNonEmpty(identity.changeId, 'Change Run change id');
  assertNonEmpty(identity.runId, 'Change Run id');
}

export function createChangeLifecycleSnapshot(options: {
  protocol?: 'tasks-v1';
  identity: ChangeRunIdentity;
  definition?: ChangeLifecycleDefinition;
}): ChangeLifecycleSnapshot {
  assertChangeRunIdentity(options.identity);
  const prepared = prepareChangeLifecycleDefinition(options.definition);
  const snapshot: ChangeLifecycleSnapshot = {
    schemaVersion: 2,
    identity: structuredClone(options.identity),
    definition: prepared.snapshot,
    revision: 0,
    checkEpoch: 0,
    protocol: 'tasks-v1',
    phase: 'shape',
    status: 'running',
    currentWork: null,
    waitCondition: null,
    blocker: null,
    tasks: [],
  };
  assertChangeLifecycleSnapshot(snapshot);
  return snapshot;
}
