import { Service, type Context } from '@deepseek-ai/cordis';
import { isModelInvocable, type SkillDefinition } from '@deepseek-ai/dsh-skill';

import type { ChangeLifecycleDefinition } from '../domains/change-lifecycle/transition.js';
import type {
  LifecycleScopes,
  TeamSkillBindingConfig,
} from '../domains/project-configuration/types.js';
import {
  compileEffectiveSkillComposition,
  createEffectiveWorkSkillComposition,
  type EffectiveSkillComposition,
  type EffectiveWorkSkillComposition,
  type SkillCompositionCatalogEntry,
} from '../domains/skill/composition.js';
import type { SkillUsageSnapshot } from '../domains/skill/types.js';
import { snapshotSkillDefinition } from '../platform/skill/snapshot.js';

interface Config {
  workspaceRoot?: string;
  bindings?: readonly TeamSkillBindingConfig[];
  scopes?: LifecycleScopes;
}

export function skillProtocolMetadata(definition: SkillDefinition): {
  artifactProtocolOwner: boolean;
  artifactKinds: string[];
  requestedCapabilities: string[];
} {
  const metadata = definition.metadata?.repoctopus;
  if (!metadata || typeof metadata !== 'object') {
    return { artifactProtocolOwner: false, artifactKinds: [], requestedCapabilities: [] };
  }
  const record = metadata as Record<string, unknown>;
  return {
    artifactProtocolOwner: record.artifactProtocolOwner === true,
    artifactKinds: Array.isArray(record.artifactKinds)
      ? record.artifactKinds.filter((kind): kind is string => typeof kind === 'string')
      : [],
    requestedCapabilities: Array.isArray(record.capabilities)
      ? record.capabilities.filter(
          (capability): capability is string => typeof capability === 'string',
        )
      : [],
  };
}

/**
 * Compiles project configuration and provider-resolved Skill bodies into the
 * immutable composition that Runtime binds to every lifecycle Work.
 */
export class TeamSkillComposition extends Service {
  static inject = ['skills'];

  private readonly workspaceRoot: string;
  private readonly scopes: LifecycleScopes;
  private readonly bindings: readonly TeamSkillBindingConfig[];

  constructor(context: Context, config: Config = {}) {
    super(context, 'teamSkillComposition');
    this.scopes = structuredClone(config.scopes ?? {});
    this.workspaceRoot = config.workspaceRoot ?? process.cwd();
    this.bindings = Object.freeze(structuredClone(config.bindings ?? []));
  }

  async compile(
    definition: ChangeLifecycleDefinition,
    signal?: AbortSignal,
  ): Promise<EffectiveSkillComposition> {
    return (await this.resolveComposition(definition, signal)).effectiveComposition;
  }

  async resolveComposition(
    definition: ChangeLifecycleDefinition,
    signal?: AbortSignal,
    additionalNames: readonly string[] = [],
  ): Promise<{
    effectiveComposition: EffectiveSkillComposition;
    catalog: ReadonlyMap<string, SkillCompositionCatalogEntry>;
  }> {
    const names = new Set(additionalNames);
    for (const work of definition.works) {
      if (work.actionSkill) names.add(work.actionSkill.name);
      for (const skill of work.augmentationSkills) names.add(skill.name);
    }
    for (const binding of this.bindings) names.add(binding.skill);

    for (const scope of [
      this.scopes.global,
      ...Object.values(this.scopes.phases ?? {}),
      ...Object.values(this.scopes.works ?? {}),
    ]) {
      for (const skill of scope?.skills ?? []) names.add(skill);
    }
    const catalog = await Promise.all(
      [...names].sort().map((name) => this.resolveCatalogEntry(name, signal)),
    );
    return {
      effectiveComposition: compileEffectiveSkillComposition({
        definition,
        bindings: this.bindings,
        scopes: this.scopes,
        catalog,
      }),
      catalog: new Map(catalog.map((entry) => [entry.snapshot.name, entry])),
    };
  }

  async resolveWork(
    definition: ChangeLifecycleDefinition,
    kind: string,
    signal?: AbortSignal,
    dynamicBuiltinNames: readonly string[] = [],
  ): Promise<{
    effectiveComposition: EffectiveSkillComposition;
    skillComposition: EffectiveWorkSkillComposition;
    actionSkill: SkillUsageSnapshot;
    augmentationSkills: SkillUsageSnapshot[];
  }> {
    const effectiveComposition = await this.compile(definition, signal);
    const compiled = effectiveComposition.works.find((work) => work.workKind === kind);
    if (!compiled) throw new Error(`Skill composition has no lifecycle Work: ${kind}`);

    const dynamic = await Promise.all(
      dynamicBuiltinNames.map((name) => this.resolveCatalogEntry(name, signal)),
    );
    const skillComposition = this.withBuiltinAugmentations(compiled, dynamic);
    const action = skillComposition.layers.filter((layer) => layer.role === 'action');
    if (action.length !== 1) {
      throw new Error(`Lifecycle Work must resolve exactly one Action Skill: ${kind}`);
    }
    return {
      effectiveComposition,
      skillComposition,
      actionSkill: structuredClone(action[0]!.skill),
      augmentationSkills: skillComposition.layers
        .filter((layer) => layer.role !== 'action')
        .map((layer) => structuredClone(layer.skill)),
    };
  }

  withBuiltinAugmentations(
    compiled: EffectiveWorkSkillComposition,
    dynamicEntries: readonly SkillCompositionCatalogEntry[],
  ): EffectiveWorkSkillComposition {
    const dynamic = dynamicEntries.map((entry, index) => {
      if (entry.source === 'user-agents' || entry.source === 'user-dsh') {
        throw new Error(
          `Lifecycle augmentation Skill ${entry.snapshot.name} resolves from a user source`,
        );
      }
      return {
        role: 'builtin-augmentation' as const,
        origin: 'builtin' as const,
        order: compiled.layers.length + index,
        bindingId: null,
        slotId: null,
        replacedSkillName: null,
        skill: entry.snapshot,
      };
    });
    const firstGuidance = compiled.layers.findIndex((layer) => layer.role === 'team-guidance');
    const insertion = firstGuidance < 0 ? compiled.layers.length : firstGuidance;
    return createEffectiveWorkSkillComposition({
      workKind: compiled.workKind,
      ...(compiled.mcpCapabilities ? { mcpCapabilities: compiled.mcpCapabilities } : {}),
      layers: [
        ...compiled.layers.slice(0, insertion),
        ...dynamic,
        ...compiled.layers
          .slice(insertion)
          .filter(
            (layer) =>
              !layer.bindingId?.startsWith('scope:') ||
              !dynamic.some((entry) => entry.skill.name === layer.skill.name),
          ),
      ].map((layer, index) => ({ ...layer, order: index })),
    });
  }

  private async resolveCatalogEntry(
    name: string,
    signal?: AbortSignal,
  ): Promise<SkillCompositionCatalogEntry> {
    const definition = await this.ctx.skills.get(name, {
      cwd: this.workspaceRoot,
      ...(signal ? { signal } : {}),
    });
    if (!definition || !isModelInvocable(definition)) {
      throw new Error(`Lifecycle executable Skill is unavailable: ${name}`);
    }
    return {
      snapshot: await snapshotSkillDefinition(definition),
      source: definition.source,
      ...skillProtocolMetadata(definition),
    };
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    teamSkillComposition: TeamSkillComposition;
  }
}
