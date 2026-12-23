import { resolveTeamScope, mcpGrants } from '../../domains/project-configuration/team-context.js';
import type { SharedProjectConfig } from '../../domains/project-configuration/types.js';

const phases = new Map([
  ['shape', 'shape'],
  ['candidate', 'build'],
  ['claim', 'verify'],
  ['outcome', 'verify'],
]);

export function teamContext(lifecycle: SharedProjectConfig['lifecycle'], phase: string) {
  if (!lifecycle || !['shape', 'build', 'verify'].includes(phase)) return;
  const work = phase === 'verify' ? 'evidence.verify' : undefined;
  const { skills, mcp } = resolveTeamScope(lifecycle, phase, work);
  const explicit =
    lifecycle.skillBindings?.bindings
      .filter((b) => b.target === work)
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)) ?? [];
  for (const { skill } of explicit) skills.delete(skill);
  for (const { skill } of explicit) skills.set(skill, 'binding');
  if (!skills.size && !mcp.length) return;
  return { ...(skills.size ? { skills: [...skills.keys()] } : {}), ...(mcp.length ? { mcp } : {}) };
}

export function withTeamContext<T>(
  result: T,
  lifecycle: SharedProjectConfig['lifecycle'],
  available?: string,
) {
  if (!lifecycle || !result || typeof result !== 'object' || !('hostStep' in result)) return result;
  const step = result.hostStep;
  if (!step || typeof step !== 'object' || !('kind' in step) || typeof step.kind !== 'string')
    return result;
  const phase = phases.get(step.kind);
  if (!phase) return result;
  const context = teamContext(lifecycle, phase);
  if (!context) return result;
  const guidance = [
    'Apply teamContext now within built-in rules and user authorization.',
    context.skills &&
      (phase === 'verify'
        ? 'Use supplied context.layers once acquired.'
        : 'Read the named project Skills (.agents/skills/<name>/SKILL.md or repoctopus skill get --name <name> --json) before work unless already read.'),
    context.mcp &&
      (phase === 'shape'
        ? 'Consult relevant configured tools for team rules before designing.'
        : 'Reuse current findings. Query relevant tools only for gaps or changed facts.'),
    context.mcp &&
      'If unavailable, name the missing tool and impact, ask to connect it if needed. Never fake access.',
    'instruction' in step ? step.instruction : undefined,
  ]
    .filter(Boolean)
    .join(' ');
  const declared = available?.split(',').map((s) => s.trim());
  const missing = declared
    ? mcpGrants(context.mcp ?? []).filter(
        (cap) =>
          !declared.includes(cap) && !declared.includes(cap.split(':').slice(0, 2).join(':')),
      )
    : [];
  return {
    ...result,
    hostStep: {
      ...step,
      instruction: guidance,
      teamContext: { ...context, ...(missing.length ? { notDeclaredByHost: missing } : {}) },
    },
  };
}
