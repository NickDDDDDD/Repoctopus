import { it, expect } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { changeRunId } from '../domains/change-lifecycle/host-workflow.js';
import { locateChange } from '../platform/runtime/locate-change.js';
import { runPaths } from '../platform/runtime/paths.js';

it('locates only an unambiguous owned Change without completing a pending transition', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'locate-run-'));
  try {
    const add = async (changeId: string, status = 'running') => {
      const workspaceId = 'team',
        runId = changeRunId({ workspaceId, changeId });
      const paths = runPaths(root, runId);
      await mkdir(paths.root, { recursive: true });
      await writeFile(
        paths.run,
        JSON.stringify({
          runId,
          status,
          changeLifecycle: { identity: { runId, workspaceId, changeId }, phase: 'build' },
        }),
      );
      return paths;
    };
    expect(await locateChange(root, 'team')).toMatchObject({ kind: 'none' });
    const a = await add('alpha');
    await add('done', 'completed');
    expect(await locateChange(root, 'team')).toMatchObject({
      kind: 'resume',
      candidates: [{ changeId: 'alpha' }],
    });
    expect(await locateChange(root, 'team', 'done')).toMatchObject({ kind: 'done', argv: null });
    await add('beta');
    expect(await locateChange(root, 'team')).toMatchObject({ kind: 'ask', argv: null });
    expect(await locateChange(root, 'team', 'missing')).toMatchObject({ kind: 'none', argv: null });
    await writeFile(a.transitionJournal, 'uncommitted');
    expect(await locateChange(root, 'team', 'alpha')).toMatchObject({
      kind: 'resume',
      candidates: [{ pendingTransition: true }],
    });
    expect(await readFile(a.transitionJournal, 'utf8')).toBe('uncommitted');
    expect(await locateChange(root, 'other', 'alpha')).toMatchObject({ kind: 'none' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
