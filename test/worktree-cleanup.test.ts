import { withManagedWorkspace } from '../app/cli/worktree.js';
import { parseArguments } from '../app/cli/arguments.js';
import { successEnvelope } from '../app/cli/envelope.js';
import type * as os from 'node:os';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, symlink, writeFile, readFile, rename, unlink, access } from 'node:fs/promises';
import {
  temporaryDirectory,
  createGitRepository,
  commitGitRepository,
  removeTemporaryDirectory,
} from './helpers/fixtures.js';
import { prepareWorktrees, inventory, retainedRun } from '../services/worktree-cleanup.js';
import {
  linkedRoot,
  managedRecords,
  saveRecord,
  exclusive,
} from '../platform/runtime/worktree-record.js';
import { normalizeRemoteIdentity } from '../platform/git/remote-identity.js';
import { createPublicationReceipt } from '../domains/delivery/publication-receipt.js';
import { runPaths } from '../platform/runtime/paths.js';
import type { WorktreeRecord } from '../domains/runtime/worktree-cleanup.js';

let parent: string, primary: string, remote: string;
vi.mock('node:os', async (actual) => ({
  ...(await actual<typeof os>()),
  homedir: () => parent,
}));
const git = async (cwd: string, ...args: string[]) =>
  (await promisify(execFile)('git', args, { cwd })).stdout.trim();
const branch = 'change/safe';
beforeEach(async () => {
  parent = await temporaryDirectory('managed-worktree-');
  remote = path.join(parent, 'origin.git');
  await git(parent, 'init', '--bare', remote);
  primary = await createGitRepository(parent, 'primary', '../origin.git');
  await writeFile(path.join(primary, '.gitignore'), '.repoctopus/\n.private\n');
  await writeFile(
    path.join(primary, 'repoctopus.yaml'),
    JSON.stringify({
      apiVersion: 'repoctopus/v1alpha1',
      kind: 'RepoctopusWorkspace',
      workspace: { id: 'single', repositoryId: 'app' },
      repositories: [{ id: 'app', path: '.' }],
      profiles: [],
    }),
  );
  await commitGitRepository(primary, 'workspace');
  await git(primary, 'push', 'origin', 'main');
});
afterEach(async () => {
  await removeTemporaryDirectory(parent);
});

it.each([false, true])(
  'pins the requested remote branch before creating a worktree (fetch %s)',
  async (fetch) => {
    const main = await git(primary, 'rev-parse', 'main');
    await git(primary, 'switch', '-c', 'unrelated');
    await git(primary, 'commit', '--allow-empty', '-m', 'unrelated work');
    if (fetch) await git(primary, 'update-ref', '-d', 'refs/remotes/origin/main');
    const result = await prepareWorktrees(primary, 'safe', branch, {}, { base: 'main', fetch });
    expect(result.checkouts[0]?.base).toEqual({ ref: 'refs/remotes/origin/main', oid: main });
    expect(await git(result.workspace, 'rev-parse', 'HEAD')).toBe(main);
    expect(await git(primary, 'branch', '--show-current')).toBe('unrelated');
  },
);

it('preflights distinct repository branches and persists checkout identities', async () => {
  const api = await createGitRepository(parent, 'api', '../origin.git');
  const config = path.join(primary, 'repoctopus.yaml');
  const data = JSON.parse(await readFile(config, 'utf8')) as {
    repositories: { id: string; path: string }[];
  };
  data.repositories.push({ id: 'api', path: '../api' });
  await writeFile(config, JSON.stringify(data));
  await commitGitRepository(primary, 'add sibling');
  await expect(
    prepareWorktrees(primary, 'multi', 'plan/demo', { unknown: 'feat/demo' }),
  ).rejects.toThrow(/Invalid worktree/);
  await expect(prepareWorktrees(primary, 'multi', 'plan/demo', { api: 'main' })).rejects.toThrow(
    'branch-already-exists',
  );
  await git(api, 'branch', 'release/2026/stable');
  for (const name of ['main/BE-175', 'release', 'release/2026/stable/fix']) {
    await expect(prepareWorktrees(primary, 'multi', 'plan/demo', { api: name })).rejects.toThrow(
      'branch-already-exists: api',
    );
    expect(await git(primary, 'branch', '--list', 'plan/demo')).toBe('');
    expect(await managedRecords()).toHaveLength(0);
  }
  await expect(
    prepareWorktrees(
      primary,
      'multi',
      'plan/demo',
      {},
      { base: 'main', bases: { api: 'missing' } },
    ),
  ).rejects.toThrow(/missing for api/);
  expect(await git(primary, 'branch', '--list', 'plan/demo')).toBe('');
  await git(api, 'branch', 'api-base');
  const bases = path.join(parent, 'base branches.json');
  await writeFile(bases, JSON.stringify({ api: 'api-base' }));
  await git(api, 'branch', 'feature/BE-1750');
  const file = path.join(parent, 'branches.json');
  await writeFile(file, JSON.stringify({ api: 'feature/BE-175' }));
  const args = parseArguments([
    'worktree',
    'prepare',
    '--base',
    'HEAD',
    '--bases-file',
    bases,

    '--workspace',
    primary,
    '--change',
    'multi',
    '--branch',
    'plan/demo',
    '--branches-file',
    file,
  ]);
  const prepared = await withManagedWorkspace(args, () => {
    throw new Error('Unexpected dispatch');
  });
  expect(prepared.result).toMatchObject({
    checkouts: [
      { id: 'app', base: { ref: 'HEAD' } },
      { id: 'api', base: { ref: 'refs/heads/api-base' } },
    ],
  });
  const [record] = await managedRecords();
  expect(record?.branch).toBe('plan/demo');
  for (const checkout of record!.checkouts) {
    const expected = checkout.id === 'api' ? 'feature/BE-175' : 'plan/demo';
    expect(checkout.branch).toBe(expected);
    expect(await git(checkout.root, 'branch', '--show-current')).toBe(expected);
  }
  expect(record?.checkouts).toHaveLength(2);
  expect(await git(api, 'branch', '--show-current')).toBe('main');
}, 60000);

async function setup() {
  const { runId, workspace } = await prepareWorktrees(primary, 'safe', branch);
  const r = (await managedRecords())[0]!;
  await symlink(remote, path.join(path.dirname(workspace), 'origin.git'), 'junction');
  const paths = runPaths(workspace, runId);
  const head = await git(workspace, 'rev-parse', 'HEAD');
  await git(primary, 'push', 'origin', branch);
  const hash = ('sha256:' + '1'.repeat(64)) as `sha256:${string}`;
  const shared = {
    repositoryId: 'app',
    remoteIdentity: normalizeRemoteIdentity('../origin.git'),
    remote: 'origin',
    sourceBranch: branch,
    targetBranch: 'main',
    publishedOid: head,
    mergeRequest: null,
    provenance: 'runtime-created' as const,
    verifiedAt: new Date().toISOString(),
  };
  const publicationReceipt = createPublicationReceipt({
    apiVersion: 'repoctopus.delivery/v1alpha1',
    kind: 'PublicationReceipt',
    schemaVersion: 2,
    changeId: 'safe',
    runId,
    deliverySnapshotDigest: hash,
    verificationInputDigest: hash,
    evidenceBundleIds: ['verified'],
    specificationClosure: { closureId: hash, planDigest: hash },
    items: [
      { ...shared, publicationId: 'app', deliveryId: 'app', role: 'business' },
      { ...shared, publicationId: 'spec', role: 'specification' },
    ],
  });
  const state = {
    runId,
    status: 'completed',
    reconciliationRequired: false,
    pendingActionId: null,
    changeLifecycle: {
      identity: { runId, workspaceId: 'single', changeId: 'safe' },
      workspaceIntent: { isolation: 'worktree' },
      publicationReceipt,
      buildProtocol: {
        binding: {
          repositories: [
            {
              repositoryId: 'app',
              branchRef: branch,
              isolation: 'worktree',
              worktreeId: r.checkouts[0]!.registration,
            },
          ],
        },
      },
    },
  };
  await mkdir(paths.root, { recursive: true });
  await writeFile(paths.run, JSON.stringify(state));
  await writeFile(paths.trajectory, 'retained');
  await writeFile(paths.checkpoint, JSON.stringify({ ...state, runStatus: state.status }));
  await writeFile(paths.workflow, '{}');
  await writeFile(paths.projectSnapshot, JSON.stringify({ repositories: [{ path: workspace }] }));
  return { r, paths, workspace, state };
}

async function apply(r: WorktreeRecord) {
  const result = await inventory(r.primary, r.runId, undefined, true);
  if (!('results' in result)) throw Error('expected an explicit action');
  return result.results[0]!;
}
it('reclaims a shared business and specification checkout once, preserving the Run and both refs', async () => {
  const { r, workspace, state } = await setup();
  expect(await inventory(primary, r.runId)).toMatchObject({
    managed: [{ results: [{ status: 'eligible' }] }],
  });
  await access(workspace);
  expect(await apply(r)).toMatchObject({ status: 'removed' });
  await expect(access(workspace)).rejects.toMatchObject({ code: 'ENOENT' });
  const saved = await retainedRun((await managedRecords())[0]!);
  expect(saved?.state).toEqual(state);
  expect(await readFile(runPaths(saved!.archive, r.runId).trajectory, 'utf8')).toBe('retained');
  expect(await git(primary, 'branch', '--show-current')).toBe('main');
  expect(await git(primary, 'rev-parse', branch)).toBe(await git(remote, 'rev-parse', branch));
  expect(await apply(r)).toMatchObject({ reason: 'already-removed' });
  await writeFile(runPaths(saved!.archive, r.runId).trajectory, 'tampered');
  await expect(retainedRun((await managedRecords())[0]!)).rejects.toThrow('integrity');
}, 60000);
it('never adopts a user checkout or accepts a path or unscoped apply', async () => {
  const user = path.join(parent, 'user');
  await git(primary, 'worktree', 'add', '-b', branch, user);
  await expect(prepareWorktrees(primary, 'safe', branch)).rejects.toThrow('branch-already-exists');
  expect(await inventory(primary)).toMatchObject({
    unmanaged: [{ root: user, reason: 'no-creation-proof' }],
  });
  await expect(inventory(primary, undefined, undefined, true)).rejects.toThrow('Select --run');
  await expect(inventory(primary, user, undefined, true)).rejects.toThrow('creation record');
  expect(await managedRecords()).toEqual([]);
  await access(user);
});
it('rechecks after preview, retains private files, locks, local commits and ambiguous publication', async () => {
  const { r, workspace, paths, state } = await setup();
  await expect(prepareWorktrees(primary, 'safe', branch)).rejects.toThrow('already exists');
  await expect(inventory(primary, r.runId, workspace, true)).rejects.toThrow('Unknown repository');
  await inventory(primary, r.runId);
  const file = path.join(workspace, '.private');
  await writeFile(file, 'keep');
  expect((await apply(r)).reason).toBe('ignored-files');
  await unlink(file);
  await git(primary, 'worktree', 'lock', workspace);
  expect((await apply(r)).reason).toBe('locked-or-unregistered');
  await git(primary, 'worktree', 'unlock', workspace);
  await writeFile(paths.transitionJournal, 'pending');
  expect((await apply(r)).reason).toBe('active-transaction-or-lease');
  await unlink(paths.transitionJournal);
  await writeFile(paths.run, JSON.stringify({ ...state, status: 'running' }));
  expect((await apply(r)).reason).toBe('delivery-not-confirmed');
  await writeFile(paths.run, JSON.stringify(state));
  await writeFile(path.join(workspace, 'README.md'), 'changed');
  expect((await apply(r)).reason).toBe('local-changes');
  await git(workspace, 'update-index', '--assume-unchanged', 'README.md');
  expect((await apply(r)).reason).toBe('hidden-index-changes');
  await git(workspace, 'update-index', '--no-assume-unchanged', 'README.md');
  await commitGitRepository(workspace, 'keep local');
  expect((await apply(r)).reason).toBe('unpublished-head');
  await git(primary, 'push', 'origin', branch);
  expect((await apply(r)).reason).toBe('publication-mismatch');
  await access(workspace);
}, 60000);
it('keeps substituted paths and Git registrations', async () => {
  const { r, workspace } = await setup();
  await rename(workspace, workspace + '-original');
  await mkdir(workspace);
  await writeFile(path.join(workspace, 'private'), 'keep');
  expect((await apply(r)).status).not.toBe('removed');
  await access(path.join(workspace, 'private'));
}, 30000);
it('retains other Run references and never deletes an unverifiable Workspace', async () => {
  const { r, workspace } = await setup();
  const other = runPaths(workspace, 'another-run');
  await mkdir(other.root, { recursive: true });
  expect((await apply(r)).reason).toBe('other-run');
  await access(workspace);
}, 30000);
it('reconciles an interrupted removal by registration and path, never a reused folder', async () => {
  const { r } = await setup();
  await apply(r);
  const active = (await managedRecords())[0]!;
  active.checkouts[0]!.stage = 'removing';
  await saveRecord(active);
  expect((await apply(r)).reason).toBe('removal-recovered');
  const reused = linkedRoot(r);
  await mkdir(reused);
  expect((await apply(r)).reason).toBe('already-removed');
  await access(reused);
}, 30000);
it('serializes an active workspace lease and removal', async () => {
  const { r, workspace } = await setup();
  let cleanup: ReturnType<typeof apply> | undefined;
  await exclusive(primary, async () => {
    cleanup = apply(r);
    await writeFile(path.join(workspace, 'late'), 'keep');
  });
  expect((await cleanup!).reason).toBe('local-changes');
}, 30000);

it('requires complete Run files, an idle lease directory and a matching common Git directory', async () => {
  const { r, paths, workspace } = await setup();
  await unlink(paths.trajectory);
  expect((await apply(r)).reason).toBe('incomplete-run-data');
  await writeFile(paths.trajectory, 'retained');
  const dir = path.join(workspace, '.repoctopus', 'runtime', 'leases');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'active.json'), '{}');
  expect((await apply(r)).reason).toBe('active-transaction-or-lease');
  await unlink(path.join(dir, 'active.json'));
  r.checkouts[0]!.commonDirectoryId = 'replaced';
  await saveRecord(r);
  expect((await apply(r)).reason).toBe('primary-checkout-replaced');
  await access(workspace);
}, 30000);
it('protects a checkout referenced by an active primary Run', async () => {
  const { r, workspace } = await setup();
  const other = runPaths(primary, 'another-run');
  await mkdir(other.root, { recursive: true });
  await writeFile(other.run, JSON.stringify({ status: 'running' }));
  await writeFile(other.projectSnapshot, JSON.stringify({ repositories: [{ path: workspace }] }));
  expect((await apply(r)).reason).toBe('other-run');
  await access(workspace);
}, 30000);

it('retains the Workspace on receipt drift, checkpoint mismatch, or a changed remote', async () => {
  const { r, workspace, paths, state } = await setup();
  const original = await readFile(paths.checkpoint);
  await writeFile(paths.checkpoint, '{}');
  expect((await apply(r)).reason).toBe('inconsistent-run-checkpoint');
  await writeFile(paths.checkpoint, original);
  await writeFile(
    paths.run,
    JSON.stringify({
      ...state,
      changeLifecycle: { ...state.changeLifecycle, publicationReceipt: null },
    }),
  );
  expect((await apply(r)).reason).toBe('delivery-not-confirmed');
  await writeFile(paths.run, JSON.stringify(state));
  await git(primary, 'remote', 'set-url', 'origin', 'https://changed.invalid/repo.git');
  expect((await apply(r)).reason).toBe('remote-changed');
  await access(workspace);
}, 30000);
it('rejects an invalid retained snapshot before Git removal', async () => {
  const { r, workspace } = await setup();
  const { runtimeDigest, dataRoot } = await import('../platform/runtime/worktree-record.js');
  r.snapshot = await runtimeDigest(workspace, r.runId);
  const archive = runPaths(dataRoot(r), r.runId);
  await mkdir(archive.root, { recursive: true });
  await writeFile(archive.run, '{}');
  expect((await apply(r)).reason).toBe('incomplete-run-data');
  await access(workspace);
  expect(await readFile(archive.run, 'utf8')).toBe('{}');
}, 30000);

it('protects active Runs in a manually created sibling and common Git ref locks', async () => {
  const { r, workspace } = await setup();
  const sibling = path.join(parent, 'manual');
  await git(primary, 'worktree', 'add', '--detach', sibling);
  const paths = runPaths(sibling, 'manual-run');
  await mkdir(paths.root, { recursive: true });
  await writeFile(paths.run, JSON.stringify({ status: 'running' }));
  await writeFile(paths.projectSnapshot, JSON.stringify({ repositories: [{ path: workspace }] }));
  expect((await apply(r)).reason).toBe('other-run');
  await writeFile(paths.run, JSON.stringify({ status: 'completed' }));
  const lock = path.join(primary, '.git', 'refs', 'heads', branch + '.lock');
  await writeFile(lock, 'in use');
  expect((await apply(r)).reason).toBe('git-operation-in-progress');
  await access(workspace);
  await unlink(lock);
  expect((await apply(r)).status).toBe('removed');
  await access(sibling);
}, 60000);

it('serializes primary and manual Run commands with cleanup for the same Git workspace', async () => {
  await setup();
  const sibling = path.join(parent, 'manual');
  await git(primary, 'worktree', 'add', '--detach', sibling);
  const attempts: Promise<unknown>[] = [];
  const seen: string[] = [];
  await exclusive(primary, async () => {
    for (const root of [primary, sibling]) {
      for (const command of ['start', 'resume', 'work-claim']) {
        const args = parseArguments(['run', command, '--workspace', root]);
        attempts.push(
          withManagedWorkspace(args, () => {
            seen.push(root + command);
            return Promise.resolve(successEnvelope({ command, result: {} }));
          }),
        );
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(seen).toEqual([]);
  });
  await Promise.all(attempts);
  expect(seen).toHaveLength(6);
}, 30000);

it('keeps a readable original when the primary has a same-name Run or a different identity', async () => {
  const { r, workspace } = await setup();
  const args = parseArguments(['run', 'start', '--change', r.changeId, '--workspace', primary]);
  await expect(
    withManagedWorkspace(args, () =>
      Promise.resolve(successEnvelope({ command: 'start', result: {} })),
    ),
  ).rejects.toThrow('managed Run');
  const config = path.join(primary, 'repoctopus.yaml');
  const old = await readFile(config, 'utf8');
  await writeFile(config, old.replace('single', 'other'));
  expect((await apply(r)).reason).toBe('primary-workspace-changed');
  await writeFile(config, old);
  const other = runPaths(primary, r.runId);
  await mkdir(other.root, { recursive: true });
  await writeFile(other.run, JSON.stringify({ status: 'completed' }));
  expect((await apply(r)).reason).toBe('ambiguous-run');
  await access(workspace);
}, 30000);
