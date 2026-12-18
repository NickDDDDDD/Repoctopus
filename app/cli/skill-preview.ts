import type { Context } from '@deepseek-ai/cordis';
import { assertAugmentationSkillProtocol } from '../../domains/change-lifecycle/work-context.js';
export async function previewWorkSkills(ctx: Context) {
  const { definition } = ctx.lifecycleDefinitions.current();
  const compiler = ctx.teamSkillComposition;
  const { effectiveComposition, catalog } = await compiler.resolveComposition(definition);
  const base = new Map(effectiveComposition.works.map((work) => [work.workKind, work]));
  return {
    definition: effectiveComposition.definition,
    works: definition.works.map(({ kind, phase, outputContract }) => {
      const compiled = base.get(kind)!;
      const planningArtifacts = outputContract.artifactKinds;
      return {
        kind,
        phase,
        ...(base.get(kind)?.mcpCapabilities
          ? { mcpCapabilities: base.get(kind)!.mcpCapabilities }
          : {}),

        layers: compiled.layers.map(
          ({ position, role, skill, bindingId, slotId, replacedSkillName }) => {
            const entry = catalog.get(skill.name)!;
            if (role !== 'action')
              assertAugmentationSkillProtocol(skill.name, entry, planningArtifacts);
            return {
              position,
              role,
              name: skill.name,
              provider: skill.provider,
              source: entry.source,
              bindingId,
              slotId,
              replacedSkillName,
            };
          },
        ),
      };
    }),
  };
}

export type WorkSkillPreview = Awaited<ReturnType<typeof previewWorkSkills>>;

export function renderWorkSkillPreview(preview: WorkSkillPreview): string[] {
  return preview.works.flatMap(({ kind, phase, layers, mcpCapabilities }) => [
    `${kind} (${phase})`,
    ...(mcpCapabilities?.length ? [`  MCP: ${mcpCapabilities.join(', ')}`] : []),
    ...layers.map(
      ({ position, name, role, provider, source, bindingId, slotId }) =>
        `  ${position + 1}. ${name} [${role}] ${provider}/${source}` +
        (bindingId ? ` binding=${bindingId}` : '') +
        (slotId ? ` slot=${slotId}` : ''),
    ),
  ]);
}
