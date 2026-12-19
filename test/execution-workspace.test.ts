import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';

import {
  executionCommitPaths,
  pendingTaskPaths,
  inspectExecutionCheckout,
} from '../platform/git/execution-workspace.js';
import { temporaryDirectory, removeTemporaryDirectory } from './helpers/fixtures.js';

import { describe, expect, it } from 'vitest';

import { createExecutionWorkspaceIntent } from '../domains/change-lifecycle/build-protocol.js';
import type { ProjectSnapshot } from '../domains/project/types.js';
import {
  bindExecutionWorkspace,
  type ExecutionCheckoutFacts,
} from '../services/execution-workspace.js';
import { hostAbsolutePath } from './helpers/host-path.js';

const workspaceCheckout = hostAbsolutePath('workspace');

function project(path = workspaceCheckout): ProjectSnapshot {
  return {
    schemaVersion: 1,
    projectId: 'team',
    root: path,
    capturedAt: '2026-10-28T00:00:00.000Z',
    repositories: [
      {
        id: 'workspace',
        name: 'workspace',
        path,
        remoteIdentity: 'github.com/team/workspace',
        branch: 'main',
        head: '0'.repeat(40),
        worktree: { dirty: false, digest: 'clean', staged: 0, unstaged: 0, untracked: 0 },
      },
    ],
    diagnostics: [],
    digest: 'project-digest',
  };
}

function facts(overrides: Partial<ExecutionCheckoutFacts> = {}): ExecutionCheckoutFacts {
  const checkoutPath = overrides.checkoutPath ?? workspaceCheckout;
  return {
    checkoutPath,
    branch: 'main',
    head: '1'.repeat(40),
    remoteIdentity: 'github.com/team/workspace',
    gitDirectory: path.join(checkoutPath, '.git'),
    commonDirectory: path.join(checkoutPath, '.git'),
    worktreeId: null,
    ...overrides,
  };
}

it('reads only relevant hidden entries and refuses a detached checkout', async () => {
  const root = await temporaryDirectory('repoctopus-index-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  try {
    git('init', '-b', 'feature/test');
    for (const name of ['draft.txt', 'a[1].ts']) await writeFile(path.join(root, name), 'sample');
    git('add', '.');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=a@example.org',
      'commit',
      '--no-gpg-sign',
      '-m',
      'initial',
    );
    git('update-index', '--assume-unchanged', 'draft.txt', 'a[1].ts');
    expect(await pendingTaskPaths(root, false, ['a[1].ts'])).toEqual(['a[1].ts']);
    expect((await inspectExecutionCheckout(root)).branch).toBe('feature/test');
    git('switch', '--detach');
    await expect(inspectExecutionCheckout(root)).rejects.toThrow(/branch/);
  } finally {
    await removeTemporaryDirectory(root);
  }
});

it('checks net paths for Runtime outputs without counting reverted intermediate files', async () => {
  const root = await temporaryDirectory('repoctopus-git-scope-');
  const git = (...argv: string[]) =>
    execFileSync('git', argv, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
  const commit = (message: string) =>
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=scope@example.invalid',
      'commit',
      '--no-gpg-sign',
      '-m',
      message,
    );
  try {
    git('init', '-b', 'main');
    await writeFile(path.join(root, 'README.md'), 'initial\n');
    git('add', 'README.md');
    commit('base');
    const base = git('rev-parse', 'HEAD');
    await writeFile(path.join(root, 'unrelated.txt'), 'external\n');
    git('add', 'unrelated.txt');
    commit('external');
    const external = git('rev-parse', 'HEAD');
    git('rm', 'unrelated.txt');
    await writeFile(path.join(root, 'README.md'), 'implemented\n');
    git('add', 'README.md');
    commit('implementation');
    const implementation = git('rev-parse', 'HEAD');

    expect(git('diff', '--name-only', base, implementation)).toBe('README.md');
    await expect(executionCommitPaths(root, base, implementation)).resolves.toEqual(['README.md']);
    await expect(executionCommitPaths(root, external, external)).resolves.toEqual([]);
    // A merge can introduce a new path that was not in either parent's commits.
    git('switch', '-c', 'peer');
    await writeFile(path.join(root, 'peer.txt'), 'peer');
    git('add', 'peer.txt');
    commit('peer');
    git('switch', 'main');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=scope@example.invalid',
      'merge',
      '--no-ff',
      '--no-commit',
      'peer',
    );
    await writeFile(path.join(root, 'merge-only.txt'), 'only in merge');
    git('add', 'merge-only.txt');
    commit('merge');
    expect(await executionCommitPaths(root, implementation, git('rev-parse', 'HEAD'))).toEqual([
      'merge-only.txt',
      'peer.txt',
    ]);
    // Replaying a feature commit onto a peer branch rewrites the old approval HEAD.
    git('switch', '-c', 'rebased', base);
    await writeFile(path.join(root, 'peer.txt'), 'upstream\n');
    git('add', 'peer.txt');
    commit('peer baseline');
    const onto = git('rev-parse', 'HEAD');
    git('switch', '-c', 'feature', implementation);
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=scope@example.invalid',
      'rebase',
      '--onto',
      onto,
      base,
    );
    const rewritten = git('rev-parse', 'HEAD');
    expect(git('merge-base', implementation, rewritten)).toBe(base);
    expect(await executionCommitPaths(root, implementation, rewritten)).toEqual(['peer.txt']);
  } finally {
    await removeTemporaryDirectory(root);
  }
});

describe('Execution Workspace binding', () => {
  it.each([
    {
      isolation: 'current' as const,
      path: workspaceCheckout,
      fact: facts(),
    },
    {
      isolation: 'branch' as const,
      path: hostAbsolutePath('workspace-branch'),
      fact: facts({ checkoutPath: hostAbsolutePath('workspace-branch'), branch: 'feature' }),
    },
    {
      isolation: 'worktree' as const,
      path: hostAbsolutePath('workspace-worktree'),
      fact: facts({
        checkoutPath: hostAbsolutePath('workspace-worktree'),
        branch: 'feature',
        worktreeId: 'wt-1',
      }),
    },
  ])('validates $isolation checkout facts without creating a checkout', async (example) => {
    const intent = createExecutionWorkspaceIntent({
      workspaceId: 'team',
      changeId: 'change',
      isolation: example.isolation,
    });
    let inspected = '';
    const binding = await bindExecutionWorkspace(
      {
        intent,
        project: project(),
        checkouts: [{ repositoryId: 'workspace', checkoutPath: example.path }],
      },
      (checkoutPath) => {
        inspected = checkoutPath;
        return Promise.resolve(example.fact);
      },
    );

    expect(inspected).toBe(example.path);
    expect(binding.isolation).toBe(example.isolation);
    expect(binding.repositories[0]).toMatchObject({ repositoryId: 'workspace' });
  });

  it('fails closed on topology, identity, branch, and worktree drift', async () => {
    const worktree = createExecutionWorkspaceIntent({
      workspaceId: 'team',
      changeId: 'change',
      isolation: 'worktree',
    });
    await expect(
      bindExecutionWorkspace({ intent: worktree, project: project(), checkouts: [] }, () =>
        Promise.resolve(facts()),
      ),
    ).rejects.toThrow(/topology/u);
    await expect(
      bindExecutionWorkspace(
        {
          intent: worktree,
          project: project(),
          checkouts: [
            { repositoryId: 'workspace', checkoutPath: hostAbsolutePath('workspace-worktree') },
          ],
        },
        () =>
          Promise.resolve(
            facts({
              checkoutPath: hostAbsolutePath('workspace-worktree'),
              remoteIdentity: 'other',
            }),
          ),
      ),
    ).rejects.toThrow(/identity drifted/u);
    await expect(
      bindExecutionWorkspace(
        {
          intent: worktree,
          project: project(),
          checkouts: [
            { repositoryId: 'workspace', checkoutPath: hostAbsolutePath('workspace-worktree') },
          ],
        },
        () => Promise.resolve(facts({ checkoutPath: hostAbsolutePath('workspace-worktree') })),
      ),
    ).rejects.toThrow(/ownership facts/u);
  });

  it('classifies a linked checkout selected as current as an intent revision', async () => {
    const intent = createExecutionWorkspaceIntent({
      workspaceId: 'team',
      changeId: 'change',
      isolation: 'current',
    });

    await expect(
      bindExecutionWorkspace(
        {
          intent,
          project: project(),
          checkouts: [{ repositoryId: 'workspace', checkoutPath: workspaceCheckout }],
        },
        () => Promise.resolve(facts({ worktreeId: 'linked-worktree' })),
      ),
    ).rejects.toMatchObject({
      name: 'ExecutionWorkspaceBindingError',
      code: 'current-linked-worktree',
      recovery: 'intent-revision',
    });
  });

  it('classifies retryable binding facts separately from terminal identity drift', async () => {
    const current = createExecutionWorkspaceIntent({
      workspaceId: 'team',
      changeId: 'change',
      isolation: 'current',
    });
    const worktree = createExecutionWorkspaceIntent({
      workspaceId: 'team',
      changeId: 'change',
      isolation: 'worktree',
    });

    await expect(
      bindExecutionWorkspace(
        {
          intent: current,
          project: project(),
          checkouts: [{ repositoryId: 'workspace', checkoutPath: hostAbsolutePath('other') }],
        },
        () => Promise.resolve(facts({ checkoutPath: hostAbsolutePath('other') })),
      ),
    ).rejects.toMatchObject({
      code: 'current-checkout-mismatch',
      recovery: 'binding-retry',
    });
    await expect(
      bindExecutionWorkspace(
        {
          intent: worktree,
          project: project(),
          checkouts: [{ repositoryId: 'workspace', checkoutPath: hostAbsolutePath('worktree') }],
        },
        () => Promise.resolve(facts({ checkoutPath: hostAbsolutePath('worktree') })),
      ),
    ).rejects.toMatchObject({
      code: 'worktree-ownership-missing',
      recovery: 'binding-retry',
    });
    await expect(
      bindExecutionWorkspace({ intent: worktree, project: project(), checkouts: [] }, () =>
        Promise.resolve(facts()),
      ),
    ).rejects.toMatchObject({ code: 'repository-topology-drift', recovery: 'halt' });
    await expect(
      bindExecutionWorkspace(
        {
          intent: worktree,
          project: project(),
          checkouts: [{ repositoryId: 'workspace', checkoutPath: hostAbsolutePath('worktree') }],
        },
        () =>
          Promise.resolve(
            facts({
              checkoutPath: hostAbsolutePath('worktree'),
              remoteIdentity: 'github.com/other/workspace',
              worktreeId: 'wt-1',
            }),
          ),
      ),
    ).rejects.toMatchObject({ code: 'remote-identity-drift', recovery: 'halt' });
  });

  it('keeps delivery targets out of the portable isolation intent', () => {
    const intent = createExecutionWorkspaceIntent({
      workspaceId: 'team',
      changeId: 'change',
      isolation: 'branch',
    });

    expect(intent).toMatchObject({ schemaVersion: 2, isolation: 'branch' });
    expect(intent).not.toHaveProperty('targetBranch');
  });

  it('binds independent branches for every repository in branch isolation', async () => {
    const branches = new Map([
      ['workspace', 'codex/add-compact-task-status'],
      ['backend', 'main'],
      ['web-design', 'codex/compact-status-badge'],
      ['web-front', 'main'],
      ['web-plugin', 'main'],
    ]);
    const repositories = [...branches].map(([id, branch], index) => ({
      ...project().repositories[0]!,
      id,
      name: id,
      path: hostAbsolutePath('acceptance', id),
      remoteIdentity: `github.com/team/${id}`,
      branch,
      head: String(index).repeat(40),
    }));
    const multiRepositoryProject: ProjectSnapshot = {
      ...project(hostAbsolutePath('acceptance', 'workspace')),
      repositories,
    };
    const intent = createExecutionWorkspaceIntent({
      workspaceId: 'team',
      changeId: 'add-compact-task-status',
      isolation: 'branch',
    });
    const checkouts = repositories.map((repository) => ({
      repositoryId: repository.id,
      checkoutPath: repository.path,
    }));

    const binding = await bindExecutionWorkspace(
      { intent, project: multiRepositoryProject, checkouts },
      (checkoutPath) => {
        const repository = repositories.find((candidate) => candidate.path === checkoutPath)!;
        return Promise.resolve(
          facts({
            checkoutPath,
            branch: branches.get(repository.id)!,
            head: repository.head,
            remoteIdentity: repository.remoteIdentity,
            gitDirectory: path.join(checkoutPath, '.git'),
            commonDirectory: path.join(checkoutPath, '.git'),
          }),
        );
      },
    );

    expect(
      Object.fromEntries(
        binding.repositories.map((repository) => [repository.repositoryId, repository.branch]),
      ),
    ).toEqual(Object.fromEntries(branches));
  });

  it('rejects a detached checkout without attached branch facts', async () => {
    const intent = createExecutionWorkspaceIntent({
      workspaceId: 'team',
      changeId: 'change',
      isolation: 'branch',
    });

    await expect(
      bindExecutionWorkspace(
        {
          intent,
          project: project(),
          checkouts: [{ repositoryId: 'workspace', checkoutPath: hostAbsolutePath('branch') }],
        },
        () => Promise.resolve(facts({ checkoutPath: hostAbsolutePath('branch'), branch: '' })),
      ),
    ).rejects.toThrow(/branch/iu);
  });

  it('freezes the complete multi-repository topology across restart inspection', async () => {
    const multiRepositoryProject: ProjectSnapshot = {
      ...project(),
      repositories: [
        project().repositories[0]!,
        {
          ...project().repositories[0]!,
          id: 'worker',
          name: 'worker',
          path: hostAbsolutePath('worker'),
          remoteIdentity: 'github.com/team/worker',
        },
      ],
    };
    const intent = createExecutionWorkspaceIntent({
      workspaceId: 'team',
      changeId: 'multi-repository-change',
      isolation: 'current',
    });
    const checkouts = [
      { repositoryId: 'workspace', checkoutPath: workspaceCheckout },
      { repositoryId: 'worker', checkoutPath: hostAbsolutePath('worker') },
    ];
    const inspect = (checkoutPath: string) =>
      Promise.resolve(
        checkoutPath.endsWith('worker')
          ? facts({
              checkoutPath,
              remoteIdentity: 'github.com/team/worker',
              gitDirectory: path.join(hostAbsolutePath('worker'), '.git'),
              commonDirectory: path.join(hostAbsolutePath('worker'), '.git'),
            })
          : facts({ checkoutPath }),
      );

    const first = await bindExecutionWorkspace(
      { intent, project: multiRepositoryProject, checkouts },
      inspect,
    );
    const afterRestart = await bindExecutionWorkspace(
      { intent, project: multiRepositoryProject, checkouts: [...checkouts].reverse() },
      inspect,
    );
    expect(afterRestart.semanticDigest).toBe(first.semanticDigest);
    expect(afterRestart.localDigest).toBe(first.localDigest);

    await expect(
      bindExecutionWorkspace(
        { intent, project: multiRepositoryProject, checkouts: checkouts.slice(0, 1) },
        inspect,
      ),
    ).rejects.toThrow(/topology/u);
    await expect(
      bindExecutionWorkspace(
        { intent, project: multiRepositoryProject, checkouts },
        (checkoutPath) => inspect(checkoutPath).then((entry) => ({ ...entry, worktreeId: 'wt' })),
      ),
    ).rejects.toThrow(/current isolation/iu);
  });
});
