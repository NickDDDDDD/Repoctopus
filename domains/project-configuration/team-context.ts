import type { LifecycleScopes, McpBinding } from './types.js';

type Server = Exclude<McpBinding, string> | { server: string; tools?: never; guidance?: never };

// A more specific declaration replaces the complete grant, including its guidance.
export function resolveTeamScope(scopes: LifecycleScopes, phase: string, work?: string) {
  const skills = new Map<string, string>();
  const servers = new Map<string, Server>();
  for (const [source, scope] of [
    ['global', scopes.global],
    ['phase:' + phase, scopes.phases?.[phase]],
    ['work:' + work, work ? scopes.works?.[work] : undefined],
  ] as const) {
    for (const name of scope?.skills ?? []) if (!skills.has(name)) skills.set(name, source);
    for (const binding of scope?.mcp ?? []) {
      const server = typeof binding === 'string' ? { server: binding } : binding;
      servers.set(server.server, server);
    }
  }
  return { skills, mcp: [...servers.values()] };
}
export function mcpGrants(servers: Server[]) {
  return servers
    .flatMap(({ server, tools }) =>
      tools ? tools.map((tool) => 'mcp:' + server + ':' + tool) : ['mcp:' + server],
    )
    .sort();
}
