import { execFile } from 'node:child_process';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, it, expect } from 'vitest';
import { provePublishedArchive } from '../platform/specification/prove-published-archive.js';
import {
  createGitRepository,
  commitGitRepository,
  temporaryDirectory,
  removeTemporaryDirectory,
} from './helpers/fixtures.js';

const cleanup: string[] = [];
afterEach(async () => Promise.all(cleanup.splice(0).map(removeTemporaryDirectory)));
const run = promisify(execFile);
const change = 'review-a-change';
const active = 'openspec/changes/' + change;
const capability = 'openspec/specs/books';
async function close(cwd: string, day: string, text: string) {
  const dir = path.join(cwd, 'openspec/changes/archive');
  await mkdir(dir, { recursive: true });
  await rename(path.join(cwd, active), path.join(dir, day + '-' + change));
  await mkdir(path.join(cwd, capability), { recursive: true });
  await writeFile(path.join(cwd, capability, 'spec.md'), text);
}
describe('published OpenSpec archive proof', () => {
  it.each(['matching', 'extra code', 'wrong main spec', 'local only', 'wrong base'])(
    'verifies the entire commit and cleans up the isolated replay for %s',
    async (testCase) => {
      const root = await temporaryDirectory('archive-proof-');
      cleanup.push(root);
      const remote = path.join(root, 'remote.git');
      await run('git', ['init', '--bare', remote]);
      const workspace = await createGitRepository(root, 'workspace', remote);
      const git = async (...args: string[]) =>
        (await run('git', args, { cwd: workspace })).stdout.trim();
      await git('switch', '-c', 'feature');
      await writeFile(path.join(workspace, '.gitignore'), '.repoctopus/\n');
      await mkdir(path.join(workspace, active), { recursive: true });
      await writeFile(path.join(workspace, active, 'design.md'), 'approved\n');
      await commitGitRepository(workspace, 'approved');
      await git('push', 'origin', 'feature');
      const base = await git('rev-parse', testCase === 'wrong base' ? 'HEAD^' : 'HEAD');
      await close(
        workspace,
        '2026-12-16',
        testCase === 'wrong main spec' ? 'unexpected\n' : 'approved\n',
      );
      if (testCase === 'extra code')
        await writeFile(path.join(workspace, 'extra.ts'), 'export {};\n');
      await commitGitRepository(workspace, 'archive');
      if (testCase !== 'local only') await git('push', 'origin', 'feature');
      const head = await git('rev-parse', 'HEAD');
      const before = await git('worktree', 'list', '--porcelain');
      const proof = provePublishedArchive(
        workspace,
        change,
        base,
        head,
        'origin',
        'feature',
        (cwd) => close(cwd, '2026-12-17', 'approved\n'),
      );
      if (testCase === 'matching')
        await expect(proof).resolves.toMatchObject({ archiveId: '2026-12-16-' + change });
      else await expect(proof).rejects.toThrow(/published tree|outside this Change|one clean/i);
      expect(await git('worktree', 'list', '--porcelain')).toBe(before);
      expect(await git('status', '--porcelain')).toBe('');
      expect(await git('rev-parse', 'HEAD')).toBe(head);
    },
    30000,
  );
});
