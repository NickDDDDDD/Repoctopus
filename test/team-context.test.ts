import { it, expect } from 'vitest';
import { teamContext, withTeamContext } from '../app/cli/team-context.js';
import { parseSharedProjectConfig } from '../domains/project-configuration/config.js';

const lifecycle = {
  global: {
    skills: ['team-guide'],
    mcp: ['wiki', { server: 'docs', tools: ['search', 'read'], guidance: 'Search team rules.' }],
  },
  phases: {
    shape: {
      skills: ['team-guide', 'domain-guide'],
      mcp: [{ server: 'docs', tools: ['search'], guidance: 'Read contracts.' }],
    },
    build: { skills: ['coding'] },
  },
  works: { 'evidence.verify': { mcp: [{ server: 'docs', tools: ['read'] }] } },
};
it('deduplicates skills and replaces each complete grant and its guidance by stage', () => {
  expect(teamContext(lifecycle, 'shape')).toEqual({
    skills: ['team-guide', 'domain-guide'],
    mcp: [{ server: 'wiki' }, { server: 'docs', tools: ['search'], guidance: 'Read contracts.' }],
  });
  expect(teamContext(lifecycle, 'build')).toEqual({
    skills: ['team-guide', 'coding'],
    mcp: [{ server: 'wiki' }, lifecycle.global.mcp[1]],
  });
  expect(teamContext(lifecycle, 'verify')?.mcp).toEqual([
    { server: 'wiki' },
    { server: 'docs', tools: ['read'] },
  ]);
  expect(teamContext(lifecycle, 'archive')).toBeUndefined();
});
it.each(['shape', 'candidate', 'claim', 'outcome'])(
  'instructs %s without inferring tool access or changing argv',
  (kind) => {
    const original = {
      hostStep: { kind, argv: ['repoctopus', 'run', 'next'], instruction: 'Keep this.' },
    };
    expect(withTeamContext(original, undefined)).toBe(original);
    const out = withTeamContext(original, lifecycle, 'mcp:wiki');
    expect(out).toMatchObject({
      hostStep: {
        argv: original.hostStep.argv,
        teamContext: {
          notDeclaredByHost:
            kind === 'shape'
              ? ['mcp:docs:search']
              : kind === 'candidate'
                ? ['mcp:docs:read', 'mcp:docs:search']
                : ['mcp:docs:read'],
        },
      },
    });
    expect(out.hostStep.instruction).toContain('Keep this.');
    expect(out.hostStep.instruction).toContain('If unavailable');
    expect(withTeamContext(original, lifecycle, 'mcp:wiki,mcp:docs')).not.toHaveProperty(
      'hostStep.teamContext.notDeclaredByHost',
    );
  },
);
it.each(['decision', 'done', 'archive', 'reconcile'])(
  'does not recommend work during %s',
  (kind) => {
    const r = { hostStep: { kind } };
    expect(withTeamContext(r, lifecycle)).toBe(r);
  },
);
it.each(['', false, {}, '  '])('rejects invalid guidance %j', (guidance) => {
  const config = {
    apiVersion: 'repoctopus/v1alpha1',
    kind: 'RepoctopusWorkspace',
    workspace: { id: 'fixture', repositoryId: 'app' },
    repositories: [{ id: 'app', path: '.' }],
    lifecycle: { global: { mcp: [{ server: 'kb', tools: ['read'], guidance }] } },
  };
  expect(() => parseSharedProjectConfig(config)).toThrow(/guidance/);
});
