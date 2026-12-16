import { describe, expect, it, vi } from 'vitest';
import { githubApi, trackUpstream } from '../scripts/track-upstream-drift.js';

const base = 'a'.repeat(40);
const head = 'b'.repeat(40);
const pin = 'c'.repeat(40);
const manifest = ['comet', 'dsh', 'openspec'].map((id) => ({
  id,
  branch: 'master',
  repository: 'https://github.com/example/' + id + '.git',
  pinnedTag: 'v1',
  pinnedTagCommit: pin,
  auditedBranchCommit: base,
}));
const clean = manifest.map(({ id }) => ({ id, branchCommit: base, tagCommit: pin }));
const drift = clean.map((row) => ({ ...row, branchCommit: head }));

function fixture() {
  const issues: {
    number: number;
    body: string;
    state: string;
    user: { login: string };
    pull_request?: object;
  }[] = [];
  const writes = vi.fn();
  const api = vi.fn((route: string, data?: Record<string, string>) => {
    if (route === 'commits/main') return Promise.resolve({ sha: head });
    if (!data)
      return Promise.resolve(
        issues.slice(route.endsWith('page=1') ? 0 : 100, route.endsWith('page=1') ? 100 : 200),
      );
    writes(route, data);
    if (route === 'issues')
      issues.push({
        number: 101,
        body: data.body!,
        state: 'open',
        user: { login: 'github-actions[bot]' },
      });
    else Object.assign(issues.find((i) => route === 'issues/' + i.number)!, data);
    return Promise.resolve({});
  });
  return { issues, writes, api, run: (rows = drift) => trackUpstream(manifest, rows, head, api) };
}
describe('upstream tracking', () => {
  it('maintains one bot-owned issue across all comparisons, preserves notes and closes only on full alignment', async () => {
    const { run, issues, writes } = fixture();
    expect(await run(clean)).toBe('current');
    expect(writes).not.toHaveBeenCalled();
    expect(await run()).toBe('review');
    const issue = issues[0]!;
    for (const id of ['dsh', 'comet', 'openspec'])
      expect(issue.body).toContain('/' + id + '/compare/' + base + '...' + head);
    issue.body += '\nHuman notes';
    await run();
    expect(writes).toHaveBeenCalledTimes(1);
    await run([clean[0]!, clean[1]!, drift[2]!]);
    expect(issue.body).toContain('/openspec/compare/');
    expect(issue.body).not.toContain('/comet/compare/');
    expect(issue.body).toContain('Human notes');
    expect(issue.state).toBe('open');
    await run(clean);
    expect(issue.state).toBe('closed');
    await run(clean);
    expect(writes).toHaveBeenCalledTimes(3);
    await run();
    expect(issue.state).toBe('open');
    expect(issues).toHaveLength(1);
  });
  it('ignores human copies and PRs across pages', async () => {
    const { run, issues, writes } = fixture();
    await run();
    for (let i = 0; i < 100; i++)
      issues.unshift({
        ...issues[0]!,
        number: i,
        ...(i % 2 ? { pull_request: {} } : { user: { login: 'other' } }),
      });
    await run(clean);
    expect(writes).toHaveBeenLastCalledWith(
      'issues/101',
      expect.objectContaining({ state: 'closed' }),
    );
  });
  it('tracks moved tags and missing refs as errors even when a branch also changed', async () => {
    const { run, issues } = fixture();
    expect(
      await run([
        { ...drift[0]!, tagCommit: head },
        { id: 'dsh', tagCommit: '', branchCommit: '' },
        clean[2]!,
      ]),
    ).toBe('error');
    expect(issues[0]!.body).toContain(pin);
    expect(issues[0]!.body).toContain('缺失');
  });
  it('never closes on incomplete results, stale checkout or API failure', async () => {
    const { run, api, writes } = fixture();
    await run();
    await expect(run([])).rejects.toThrow();
    api.mockResolvedValueOnce({ sha: base });
    await expect(run(clean)).rejects.toThrow();
    api.mockRejectedValueOnce(new Error('offline'));
    await expect(run(clean)).rejects.toThrow('offline');
    expect(writes).toHaveBeenCalledTimes(1);
  });
  it('rejects a partial manifest and ambiguous bot-owned duplicates', async () => {
    const { api, run, issues, writes } = fixture();
    await run();
    await expect(
      trackUpstream(manifest.slice(0, 2), clean.slice(0, 2), head, api),
    ).rejects.toThrow();
    issues.push({ ...issues[0]!, number: 110 });
    await expect(run(clean)).rejects.toThrow('Multiple');
    expect(writes).toHaveBeenCalledTimes(1);
  });
  it('fails rather than reporting a successful review when write access is missing', async () => {
    const { api, run } = fixture();
    api
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({ sha: head })
      .mockRejectedValueOnce(new Error('403'));
    await expect(run()).rejects.toThrow('403');
  });
  it('uses the Actions token only on the repository API, with writes scoped to the issue', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json({ sha: head }))
      .mockResolvedValueOnce(Response.json({ number: 123 }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    vi.stubGlobal('fetch', request);
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
    vi.stubEnv('GH_TOKEN', 'test-token');
    try {
      expect(await trackUpstream(manifest, drift, head, githubApi)).toBe('review');
      expect(request).toHaveBeenNthCalledWith(
        3,
        'https://api.github.com/repos/owner/repo/issues',
        expect.objectContaining({
          method: 'POST',
          headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
        }),
      );
      await expect(githubApi('issues/123', { state: 'closed' })).rejects.toThrow('HTTP 403');
      expect(request).toHaveBeenLastCalledWith(
        'https://api.github.com/repos/owner/repo/issues/123',
        expect.objectContaining({ method: 'PATCH' }),
      );
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
