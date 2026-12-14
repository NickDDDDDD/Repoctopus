import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { expect, it } from 'vitest';

import { PlanningWorkspaceError } from '../domains/project/types.js';
import {
  inspectCurrentPublishedChangeBranch,
  inspectRemoteTargetBranch,
} from '../platform/git/change-branch.js';
import {
  commitGitRepository,
  createGitRepository,
  removeTemporaryDirectory,
  temporaryDirectory,
} from './helpers/fixtures.js';

const exec = promisify(execFile);

it('distinguishes actionable workspace repairs from a failed remote observation', async () => {
  const root = await temporaryDirectory('planning-workspace-');
  try {
    const remote = path.join(root, 'remote.git');
    await exec('git', ['init', '--bare', '--initial-branch=main', remote]);
    const cwd = await createGitRepository(root, 'workspace', remote);
    const git = (...args: string[]) => exec('git', args, { cwd });
    const observe = () =>
      inspectCurrentPublishedChangeBranch({
        repositoryPath: cwd,
        repositoryId: 'workspace',
        remote: 'origin',
        targetBranch: 'main',
      });
    await git('push', '-u', 'origin', 'main');
    await expect(observe()).rejects.toMatchObject({ reasonCode: 'workspace-branch-mismatch' });
    await git('switch', '-c', 'change/planning');
    await expect(observe()).rejects.toMatchObject({ reasonCode: 'workspace-unpublished' });
    await git('push', '-u', 'origin', 'HEAD');
    await writeFile(path.join(cwd, 'proposal.md'), 'proposed change');
    await expect(observe()).rejects.toMatchObject({ reasonCode: 'workspace-dirty' });
    await commitGitRepository(cwd, 'record reviewed proposal');
    await expect(observe()).rejects.toMatchObject({ reasonCode: 'workspace-unpublished' });
    await git('push');
    await expect(observe()).resolves.toMatchObject({ sourceBranch: 'change/planning' });
    await git('remote', 'set-url', 'origin', path.join(root, 'unavailable.git'));
    await expect(observe()).rejects.not.toBeInstanceOf(PlanningWorkspaceError);
  } finally {
    await removeTemporaryDirectory(root);
  }
});

it('retrieves an advanced target commit without moving the Change checkout or tracking branch', async () => {
  const root = await temporaryDirectory('archive-target-');
  try {
    const remote = path.join(root, 'remote.git');
    await exec('git', ['init', '--bare', '--initial-branch=main', remote]);
    const cwd = await createGitRepository(root, 'workspace', remote);
    const git = (...args: string[]) =>
      exec('git', args, { cwd }).then(({ stdout }) => stdout.trim());
    await git('push', '-u', 'origin', 'main');
    const checkoutHead = await git('rev-parse', 'HEAD');
    const trackingHead = await git('rev-parse', 'origin/main');
    await git('switch', '-c', 'TempBranch_scope');
    const peer = path.join(root, 'peer');
    await exec('git', ['clone', remote, peer]);
    await writeFile(path.join(peer, 'target-only.ts'), 'export const target = true;');
    await exec('git', ['add', '--', 'target-only.ts'], { cwd: peer });
    await exec(
      'git',
      [
        '-c',
        'user.name=Target fixture',
        '-c',
        'user.email=target@example.invalid',
        'commit',
        '-m',
        'advance target from a different checkout',
      ],
      { cwd: peer },
    );
    await exec('git', ['push'], { cwd: peer });
    const head = (await exec('git', ['rev-parse', 'HEAD'], { cwd: peer })).stdout.trim();
    await expect(git('cat-file', '-e', head)).rejects.toThrow();

    expect(
      await inspectRemoteTargetBranch({
        repositoryPath: cwd,
        repositoryId: 'workspace',
        remote: 'origin',
        targetBranch: 'main',
        fetchMissingTarget: true,
      }),
    ).toMatchObject({ remoteOid: head });

    await expect(git('cat-file', '-e', head)).resolves.toBe('');
    expect(await git('branch', '--show-current')).toBe('TempBranch_scope');
    expect(await git('rev-parse', 'HEAD')).toBe(checkoutHead);
    expect(await git('rev-parse', 'origin/main')).toBe(trackingHead);
  } finally {
    await removeTemporaryDirectory(root);
  }
});
