import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { expect, it } from 'vitest';

import { PlanningWorkspaceError } from '../domains/project/types.js';
import { inspectCurrentPublishedChangeBranch } from '../platform/git/change-branch.js';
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
