import { teamContext } from './team-context.js';
import type { SharedProjectConfig } from '../../domains/project-configuration/types.js';
import type { Context } from '@deepseek-ai/cordis';
import { assertAugmentationSkillProtocol } from '../../domains/change-lifecycle/work-context.js';
export async function previewWorkSkills(
  ctx: Context,
  lifecycle?: SharedProjectConfig['lifecycle'],
) {
  const { definition } = ctx.lifecycleDefinitions.current();
  const compiler = ctx.teamSkillComposition;
  const { effectiveComposition, catalog } = await compiler.resolveComposition(definition);
  const base = new Map(effectiveComposition.works.map((work) => [work.workKind, work]));
  const stages = ['shape', 'build', 'verify'].flatMap((phase) => {
    const context = teamContext(lifecycle, phase);
    return context ? [{ phase, ...context }] : [];
  });
  return {
    ...(stages.length ? { stages } : {}),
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

        layers: compiled.layers.map(({ position, role, skill, bindingId }) => {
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
          };
        }),
      };
    }),
  };
}

export type WorkSkillPreview = Awaited<ReturnType<typeof previewWorkSkills>>;

export function renderWorkSkillPreview(preview: WorkSkillPreview): string[] {
  const stages = (preview.stages ?? []).flatMap((s) => [
    s.phase + ' (team)',
    ...(s.skills ?? []).map((name) => '  Skill: ' + name),
    ...(s.mcp ?? []).map(
      (m) =>
        '  MCP: ' +
        m.server +
        ' ' +
        (m.tools?.join(', ') ?? '*') +
        (m.guidance ? ' — ' + m.guidance : ''),
    ),
  ]);
  return stages.concat(
    preview.works.flatMap(({ kind, phase, layers, mcpCapabilities }) => [
      `${kind} (${phase})`,
      ...(mcpCapabilities?.length ? [`  MCP: ${mcpCapabilities.join(', ')}`] : []),
      ...layers.map(
        ({ position, name, role, provider, source, bindingId }) =>
          `  ${position + 1}. ${name} [${role}] ${provider}/${source}` +
          (bindingId ? ` binding=${bindingId}` : ''),
      ),
    ]),
  );
}
