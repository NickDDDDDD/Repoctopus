import * as runner from '../platform/process/execute.js';
import { inspectExecutionCheckout } from '../platform/git/execution-workspace.js';
import { execFile } from 'node:child_process';
import { mkdir, open, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  inspectRepository,
  probeProject,
  normalizeRemoteIdentity,
  repositoryCheckoutIdentity,
  snapshotWorkspaceRepositories,
} from '../platform/git/probe.js';
import {
  createGitRepository,
  removeTemporaryDirectory,
  temporaryDirectory,
} from './helpers/fixtures.js';

const cleanup: string[] = [];
const execFileAsync = promisify(execFile);
afterEach(async () => Promise.all(cleanup.splice(0).map(removeTemporaryDirectory)));

describe('multi-repository project probe', () => {
  it('batches Git identity reads and re-observes commits, dirty state and linked ownership', async () => {
    const root = await temporaryDirectory('rp-probe-batch-');
    cleanup.push(root);
    const repo = await createGitRepository(root, 'project with spaces');
    const git = (...args: string[]) => execFileAsync('git', args, { cwd: repo });
    const spy = vi.spyOn(runner, 'execute');
    try {
      const snapshot = await inspectRepository(repo);
      expect(spy.mock.calls.length).toBeLessThanOrEqual(4);
      spy.mockClear();
      expect(await inspectExecutionCheckout(repo)).toMatchObject({
        head: snapshot!.head,
        branch: 'main',
        worktreeId: null,
      });
      expect(spy.mock.calls.length).toBeLessThanOrEqual(3);
      await writeFile(path.join(repo, 'new.txt'), 'added');
      expect((await inspectRepository(repo))!.worktree.dirty).toBe(true);
      await git('add', 'new.txt');
      await git('commit', '-m', 'new revision');
      const linked = path.join(root, 'linked path');
      await git('worktree', 'add', '-b', 'linked-branch', linked);
      const checkout = await inspectExecutionCheckout(linked);
      expect(checkout.branch).toBe('linked-branch');
      expect(checkout.worktreeId).toBeTruthy();
      expect(checkout.head).not.toBe(snapshot!.head);
      expect((await inspectRepository(repo))!.head).toBe(checkout.head);
      await git('checkout', '--detach');
      expect((await inspectRepository(repo))!.branch).toBeNull();
      await expect(inspectExecutionCheckout(repo)).rejects.toThrow();
    } finally {
      spy.mockRestore();
    }
  });
  it('rejects an unborn repository and never treats a nested directory as its root', async () => {
    const root = await temporaryDirectory('rp-probe-unborn-');
    cleanup.push(root);
    await execFileAsync('git', ['init', '--initial-branch=main'], { cwd: root });
    const nested = path.join(root, 'nested');
    await mkdir(nested);
    expect(await inspectRepository(nested)).toBeNull();
    await expect(inspectRepository(root)).rejects.toThrow(/no HEAD commit/);
    await expect(inspectExecutionCheckout(root)).rejects.toThrow();
  });
  it('discovers only direct sibling repositories without writing to them', async () => {
    const root = await temporaryDirectory('repoctopus-probe-');
    cleanup.push(root);
    await createGitRepository(root, 'repoctopus-workspace');
    const first = await createGitRepository(
      root,
      'front',
      'https://token@example.com/team/front.git',
    );
    await createGitRepository(root, 'backend', 'git@example.com:team/backend.git');
    const nestedParent = path.join(root, 'nested');
    await mkdir(nestedParent);
    await createGitRepository(nestedParent, 'ignored');
    const before = await readFile(path.join(first, 'README.md'), 'utf8');
    const beforeStatus = (
      await execFileAsync('git', ['status', '--porcelain=v2', '-z'], { cwd: first })
    ).stdout;
    const beforeIndex = await readFile(path.join(first, '.git', 'index'));
    const beforeHead = (await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: first })).stdout;
    const beforeBranch = (
      await execFileAsync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: first })
    ).stdout;

    const snapshot = await probeProject({
      root,
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });
    const later = await probeProject({
      root,
      now: () => new Date('2027-01-01T00:00:00.000Z'),
    });

    expect(snapshot.repositories.map((repository) => repository.name).sort()).toEqual([
      'backend',
      'front',
      'repoctopus-workspace',
    ]);
    expect(
      snapshot.repositories.find((repository) => repository.name === 'front')?.remoteIdentity,
    ).toBe('example.com/team/front');
    expect(snapshot.digest).toBe(later.digest);
    expect(await readFile(path.join(first, 'README.md'), 'utf8')).toBe(before);
    expect(await readFile(path.join(first, '.git', 'index'))).toEqual(beforeIndex);
    expect(
      (await execFileAsync('git', ['status', '--porcelain=v2', '-z'], { cwd: first })).stdout,
    ).toBe(beforeStatus);
    expect((await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: first })).stdout).toBe(
      beforeHead,
    );
    expect(
      (await execFileAsync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: first })).stdout,
    ).toBe(beforeBranch);
  });

  it('detects worktree changes and strips remote credentials', async () => {
    const root = await temporaryDirectory('repoctopus-probe-dirty-');
    cleanup.push(root);
    const repository = await createGitRepository(root, 'front');
    const clean = await probeProject({ root });
    await writeFile(path.join(repository, 'staged.txt'), 'staged');
    await execFileAsync('git', ['add', 'staged.txt'], { cwd: repository });
    await writeFile(path.join(repository, 'README.md'), '# changed\n');
    await writeFile(path.join(repository, 'new.txt'), 'untracked');
    const dirty = await probeProject({ root });
    expect(clean.digest).not.toBe(dirty.digest);
    expect(dirty.repositories[0]?.worktree.staged).toBe(1);
    expect(dirty.repositories[0]?.worktree.unstaged).toBe(1);
    expect(dirty.repositories[0]?.worktree.untracked).toBe(1);
    expect(normalizeRemoteIdentity('https://alice:secret@example.com/team/repo.git?token=x')).toBe(
      'example.com/team/repo',
    );
  });

  it('supports detached HEAD and spaces while ignoring non-Git and escaping junctions', async () => {
    const root = await temporaryDirectory('repoctopus probe edges ');
    const outside = await temporaryDirectory('repoctopus-outside-');
    cleanup.push(root, outside);
    const repository = await createGitRepository(root, 'front app');
    await execFileAsync('git', ['checkout', '--detach'], { cwd: repository });
    await mkdir(path.join(root, 'notes'));
    await createGitRepository(outside, 'outside-repo');
    await symlink(path.join(outside, 'outside-repo'), path.join(root, 'escaped'), 'junction');
    const snapshot = await probeProject({ root });
    expect(snapshot.repositories).toHaveLength(1);
    expect(snapshot.repositories[0]).toMatchObject({ name: 'front app', branch: null });
    expect(snapshot.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'path-outside-root' })]),
    );
  });

  it('rejects duplicate remote identities', async () => {
    const root = await temporaryDirectory('repoctopus-duplicate-');
    cleanup.push(root);
    await createGitRepository(root, 'front-a', 'https://example.com/team/front.git');
    await createGitRepository(root, 'front-b', 'git@example.com:team/front.git');
    await expect(probeProject({ root })).rejects.toThrow(/duplicate repository identity/i);
  });

  it('can omit every ambiguous identity while retaining unrelated repositories', async () => {
    const root = await temporaryDirectory('repoctopus-duplicate-diagnostic-');
    cleanup.push(root);
    const first = await createGitRepository(root, 'first', 'https://github.com/example/shared.git');
    const second = await createGitRepository(root, 'second', 'git@github.com:example/shared.git');
    await createGitRepository(root, 'unique', 'https://github.com/example/unique.git');

    const snapshot = await probeProject({ root, duplicateIdentity: 'omit-ambiguous' });

    expect(snapshot.repositories).toHaveLength(1);
    expect(snapshot.repositories[0]?.name).toBe('unique');
    expect(snapshot.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'duplicate-repository-identity', path: first }),
        expect.objectContaining({ code: 'duplicate-repository-identity', path: second }),
      ]),
    );
  });

  it('identifies an in-place edit to a linked checkout pointer', async () => {
    const root = await temporaryDirectory('repoctopus checkout identity ');
    cleanup.push(root);
    const repository = await createGitRepository(root, 'parent');
    const first = path.join(root, 'first');
    const second = path.join(root, 'second');
    for (const [branch, checkout] of [
      ['first', first],
      ['second', second],
    ] as const) {
      await execFileAsync('git', ['worktree', 'add', '-b', branch, checkout], { cwd: repository });
    }
    const firstMarker = path.join(first, '.git');
    const original = await readFile(firstMarker, 'utf8');
    const identity = await repositoryCheckoutIdentity(first);
    await execFileAsync('git', ['commit', '--allow-empty', '-m', 'same checkout'], { cwd: first });
    expect(await repositoryCheckoutIdentity(first)).toBe(identity);

    async function rewriteMarker(contents: string) {
      const marker = await open(firstMarker, 'r+');
      try {
        await marker.truncate(0);
        await marker.writeFile(contents);
      } finally {
        await marker.close();
      }
    }
    await rewriteMarker(await readFile(path.join(second, '.git'), 'utf8'));
    try {
      expect(await repositoryCheckoutIdentity(first)).not.toBe(identity);
    } finally {
      await rewriteMarker(original);
    }
    expect(await repositoryCheckoutIdentity(first)).toBe(identity);
  });

  it('snapshots only registered repositories with stable Workspace ids', async () => {
    const root = await temporaryDirectory('repoctopus-workspace-snapshot-');
    cleanup.push(root);
    const workspace = await createGitRepository(root, 'workspace');
    const app = await createGitRepository(root, 'app');
    await createGitRepository(root, 'unregistered');

    const snapshot = await snapshotWorkspaceRepositories({
      workspaceId: 'team-workspace',
      workspaceRoot: workspace,
      workspaceRepositoryId: 'workflow',
      repositories: [
        { id: 'workflow', path: workspace },
        { id: 'application', path: app },
      ],
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });

    expect(snapshot.projectId).toBe('team-workspace');
    expect(snapshot.root).toBe(workspace);
    expect(snapshot.repositories.map((repository) => repository.id)).toEqual([
      'application',
      'workflow',
    ]);
  });

  it('fails closed when the Workspace Repository does not resolve to the Workspace root', async () => {
    const root = await temporaryDirectory('repoctopus-workspace-mismatch-');
    cleanup.push(root);
    const workspace = await createGitRepository(root, 'workspace');
    const other = await createGitRepository(root, 'other');

    await expect(
      snapshotWorkspaceRepositories({
        workspaceId: 'team-workspace',
        workspaceRoot: workspace,
        workspaceRepositoryId: 'workflow',
        repositories: [{ id: 'workflow', path: other }],
      }),
    ).rejects.toThrow(/must resolve to the Workspace root/i);
  });
});
