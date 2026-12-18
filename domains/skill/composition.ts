import { createHash } from 'node:crypto';

import type { SkillSource } from '@deepseek-ai/dsh-skill';

import type { ChangeLifecycleDefinition } from '../change-lifecycle/transition.js';
import type { LifecycleScopes, TeamSkillBindingConfig } from '../project-configuration/types.js';
import { canonicalJson } from '../workflow-contract/canonical.js';
import type { SkillUsageSnapshot } from './types.js';

export interface SkillCompositionCatalogEntry {
  snapshot: SkillUsageSnapshot;
  source: SkillSource;
  artifactProtocolOwner: boolean;
  artifactKinds: readonly string[];
  requestedCapabilities: readonly string[];
}

export type EffectiveSkillLayerRole = 'action' | 'builtin-augmentation' | 'team-guidance';

export interface EffectiveSkillLayer {
  position: number;
  role: EffectiveSkillLayerRole;
  origin: 'builtin' | 'team';
  order: number;
  bindingId: string | null;
  skill: SkillUsageSnapshot;
}

export type EffectiveSkillLayerInput = Omit<EffectiveSkillLayer, 'position'>;

export interface EffectiveWorkSkillComposition {
  schemaVersion: 1;
  workKind: string;
  mcpCapabilities?: readonly string[];
  layers: readonly EffectiveSkillLayer[];
  digest: `sha256:${string}`;
}

export interface EffectiveSkillComposition {
  schemaVersion: 1;
  definition: { id: string; version: string };
  works: readonly EffectiveWorkSkillComposition[];
  digest: `sha256:${string}`;
}

function digest(value: unknown): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(canonicalJson(value)).digest('hex')}`;
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function assertTeamSkill(
  entry: SkillCompositionCatalogEntry,
  binding: TeamSkillBindingConfig,
): void {
  if (entry.source === 'user-agents' || entry.source === 'user-dsh') {
    throw new Error(`Team Skill ${binding.skill} resolves only from a user source`);
  }
  if (!entry.snapshot.invocation.modelInvocable) {
    throw new Error(`Team Skill ${binding.skill} must be model-invocable`);
  }
  if (entry.artifactProtocolOwner) {
    throw new Error(`Team Skill ${binding.skill} may not own the artifact protocol`);
  }
  const unsafe = entry.requestedCapabilities.filter(
    (capability) => !['repository.read', 'specification.read'].includes(capability),
  );
  if (unsafe.length > 0) {
    throw new Error(
      `Team Skill ${binding.skill} requests capabilities outside the read-only method contract`,
    );
  }
}

function assertCoreSkill(entry: SkillCompositionCatalogEntry, role: 'action' | 'augmentation') {
  if (entry.source === 'user-agents' || entry.source === 'user-dsh') {
    throw new Error(`Lifecycle ${role} Skill ${entry.snapshot.name} resolves from a user source`);
  }
  if (role === 'action' && entry.source !== 'bundled' && entry.source !== 'runtime') {
    throw new Error(
      `Lifecycle Action Skill ${entry.snapshot.name} may not be replaced by a Provider`,
    );
  }
}

function stableLayer(layer: EffectiveSkillLayer) {
  return {
    position: layer.position,
    role: layer.role,
    origin: layer.origin,
    order: layer.order,
    bindingId: layer.bindingId,
    skill: layer.skill,
  };
}

export function createEffectiveWorkSkillComposition(input: {
  workKind: string;
  mcpCapabilities?: readonly string[];
  layers: readonly EffectiveSkillLayerInput[];
}): EffectiveWorkSkillComposition {
  const stable = {
    schemaVersion: 1 as const,
    workKind: input.workKind,
    ...(input.mcpCapabilities?.length ? { mcpCapabilities: [...input.mcpCapabilities] } : {}),
    layers: input.layers.map((layer, position) =>
      structuredClone(stableLayer({ ...layer, position })),
    ),
  };
  return deepFreeze({ ...stable, digest: digest(stable) });
}

function resolveWorkScope(
  { kind, phase }: ChangeLifecycleDefinition['works'][number],
  scopes: LifecycleScopes = {},
) {
  const guidance = new Map<string, TeamSkillBindingConfig>();
  const servers = new Map<string, string[]>();
  const levels = [
    ['global', scopes.global],
    [`phase:${phase}`, scopes.phases?.[phase]],
    [`work:${kind}`, scopes.works?.[kind]],
  ] as const;
  for (const [source, scope] of levels) {
    for (const skill of scope?.skills ?? []) {
      if (!guidance.has(skill)) {
        guidance.set(skill, {
          id: `scope:${source}:${skill}`,
          target: kind,
          role: 'guidance',
          skill,
          order: guidance.size,
        });
      }
    }
    for (const entry of scope?.mcp ?? []) {
      // Replace the entire server grant, so a narrower scope can restrict tools.
      if (typeof entry === 'string') servers.set(entry, [`mcp:${entry}`]);
      else
        servers.set(
          entry.server,
          entry.tools.map((tool) => `mcp:${entry.server}:${tool}`),
        );
    }
  }
  return {
    guidance: [...guidance.values()],
    mcpCapabilities: [...servers.values()].flat().sort(),
  };
}

export function compileEffectiveSkillComposition(input: {
  definition: ChangeLifecycleDefinition;
  bindings: readonly TeamSkillBindingConfig[];
  catalog: readonly SkillCompositionCatalogEntry[];
  scopes?: LifecycleScopes;
}): EffectiveSkillComposition {
  const bindingIds = input.bindings.map((binding) => binding.id);
  if (new Set(bindingIds).size !== bindingIds.length) {
    throw new Error('Team Skill composition contains duplicate binding ids');
  }
  const catalogByName = new Map<string, SkillCompositionCatalogEntry>();
  for (const entry of input.catalog) {
    if (catalogByName.has(entry.snapshot.name)) {
      throw new Error(`Skill catalog resolves ${entry.snapshot.name} more than once`);
    }
    catalogByName.set(entry.snapshot.name, entry);
  }
  const worksByKind = new Map(input.definition.works.map((work) => [work.kind, work] as const));
  for (const binding of input.bindings) {
    if (binding.role !== 'guidance')
      throw new Error('Use guidance without a slot. Built-in Skills cannot be replaced.');
    if (!worksByKind.has(binding.target)) {
      throw new Error(`Team Skill binding ${binding.id} targets an unknown lifecycle Work`);
    }
    const entry = catalogByName.get(binding.skill);
    if (!entry) throw new Error(`Team Skill ${binding.skill} is unavailable`);
    assertTeamSkill(entry, binding);
  }

  const works = input.definition.works
    .map((work): EffectiveWorkSkillComposition => {
      const scoped = resolveWorkScope(work, input.scopes);
      const action = work.actionSkill ? catalogByName.get(work.actionSkill.name) : undefined;
      if (work.actionSkill && !action) {
        throw new Error(`Lifecycle Action Skill is unavailable: ${work.actionSkill.name}`);
      }
      if (action) assertCoreSkill(action, 'action');
      const layers: EffectiveSkillLayerInput[] = [];
      if (action) {
        layers.push({
          role: 'action',
          origin: 'builtin',
          order: 0,
          bindingId: null,
          skill: structuredClone(action.snapshot),
        });
      }
      work.augmentationSkills.forEach((reference, index) => {
        const builtin = catalogByName.get(reference.name);
        if (!builtin)
          throw new Error('Lifecycle augmentation Skill is unavailable: ' + reference.name);
        assertCoreSkill(builtin, 'augmentation');
        layers.push({
          role: 'builtin-augmentation',
          origin: 'builtin',
          order: index + 1,
          bindingId: null,
          skill: structuredClone(builtin.snapshot),
        });
      });
      const explicit = input.bindings
        .filter(
          (binding) =>
            binding.target === work.kind &&
            !layers.some((layer) => layer.skill.name === binding.skill),
        )
        .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
      const reserved = new Set([
        ...layers.map((layer) => layer.skill.name),
        ...explicit.map((binding) => binding.skill),
      ]);
      const inherited = scoped.guidance.filter((binding) => !reserved.has(binding.skill));
      for (const binding of [...inherited, ...explicit]) {
        const entry = catalogByName.get(binding.skill);
        if (!entry) throw new Error(`Team Skill ${binding.skill} is unavailable`);
        assertTeamSkill(entry, binding);
        if (
          entry.artifactKinds.some((kind) =>
            work.outputContract.artifactKinds.includes(kind as never),
          )
        ) {
          throw new Error(`Team Skill ${binding.skill} conflicts with the artifact protocol`);
        }
        layers.push({
          role: 'team-guidance',
          origin: 'team',
          order: binding.order,
          bindingId: binding.id,
          skill: structuredClone(entry.snapshot),
        });
      }
      return createEffectiveWorkSkillComposition({
        workKind: work.kind,
        layers,
        mcpCapabilities: scoped.mcpCapabilities,
      });
    })
    .sort((left, right) => left.workKind.localeCompare(right.workKind));
  const stable = {
    schemaVersion: 1 as const,
    definition: { id: input.definition.id, version: input.definition.version },
    works,
  };
  return deepFreeze({ ...stable, digest: digest(stable) });
}
