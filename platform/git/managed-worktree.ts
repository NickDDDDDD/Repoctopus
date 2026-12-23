import { createHash } from 'node:crypto';
import { lstat, realpath, readdir } from 'node:fs/promises';
import path from 'node:path';
import { capture } from '../process/capture.js';
import type { ManagedCheckout, WorktreeRecord } from '../../domains/runtime/worktree-cleanup.js';
import type { PublicationReceiptItem } from '../../domains/delivery/publication-receipt.js';
import { normalizeRemoteIdentity } from './remote-identity.js';

async function git(cwd: string, ...args: string[]) {
  if (
    ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY'].some(
      (k) => process.env[k],
    )
  )
    throw new Error('git-environment-override');
  const { stdout } = await capture('git', ['--no-optional-locks', ...args], {
    cwd,

    timeout: 30000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  return stdout.trimEnd();
}

export const samePath = (a: string, b: string) => path.relative(a, b) === '';
export function inside(parent: string, child: string) {
  const rel = path.relative(parent, child);
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}

export async function directoryId(root: string) {
  const stat = await lstat(root, { bigint: true });
  if (!stat.isDirectory() || stat.isSymbolicLink() || !samePath(await realpath(root), root))
    throw new Error('path-redirected');
  return [stat.dev, stat.ino, stat.birthtimeNs].join('/');
}

async function remoteUrl(root: string, remote: string) {
  const url = await git(root, 'remote', 'get-url', remote);
  return {
    hash: createHash('sha256')
      .update(
        url.includes(':') || path.isAbsolute(url) ? url : await realpath(path.resolve(root, url)),
      )
      .digest('hex'),
    identity: normalizeRemoteIdentity(url),
  };
}

// Manual worktrees share the same Git common directory as the primary.
export async function primaryForRun(root: string, records: WorktreeRecord[]) {
  const active = records.filter((r) => r.checkouts.some((c) => c.stage !== 'removed'));
  if (!active.length) return;
  const meta = await lstat(path.join(root, '.git')).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (!meta) return;
  const common = await realpath(
    await git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'),
  );
  return active.find((r) => samePath(path.join(r.primary, '.git'), common))?.primary;
}

export async function registered(primary: string) {
  const entries = await git(primary, 'worktree', 'list', '--porcelain', '-z');
  return entries
    .split('\0\0')
    .filter(Boolean)
    .map((entry) => {
      const [first, ...fields] = entry.split('\0');
      if (!first?.startsWith('worktree ')) throw new Error('invalid-git-registration');
      return {
        root: path.resolve(first.slice(9)),
        locked: fields.some((f) => /^locked( |$)/u.test(f)),
      };
    });
}

export async function checkPrimary(primary: string, id: string, branch: string, remote: string) {
  await directoryId(primary);
  if (
    !(await lstat(path.join(primary, '.git'))).isDirectory() ||
    !samePath((await registered(primary))[0]!.root, primary)
  )
    throw new Error('primary-checkout-required');
  if (await git(primary, 'status', '--porcelain'))
    throw new Error('commit-or-preserve-changes-first');
  if ((await git(primary, 'check-ref-format', '--branch', branch)) !== branch)
    throw new Error('Invalid worktree branch: ' + id);
  // Local refs cannot be both a branch and a namespace. Check both directions
  // before creating any checkout, without treating siblings as conflicts.
  const parents = [...branch.matchAll(/\//gu)].map((match) => branch.slice(0, match.index));
  const conflicts = await git(
    primary,
    'branch',
    '--list',
    '--format=%(refname:lstrip=2)',
    '--',
    ...parents,
    branch,
    branch + '/*',
  );
  if (conflicts)
    throw new Error(
      `branch-already-exists: ${id} requested ${branch}, conflicts with ${conflicts.split('\n')[0]}. Choose a new name with --branches-file.`,
    );
  await remoteUrl(primary, remote);
}

// Resolve once during preparation. Git receives an immutable start point even if
// another process moves the ref between preflight and worktree creation.
export async function resolveWorktreeBase(
  primary: string,
  id: string,
  remote: string,
  base: string,
  fetch: boolean,
) {
  if (!base || base.startsWith('-') || base.includes('\0') || base.startsWith('refs/'))
    throw new Error('Invalid base for ' + id);
  const commit = async (ref: string) => {
    const oid = await git(primary, 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}');
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(oid)) throw new Error('Invalid commit for ' + id);
    return { ref, oid };
  };
  if (base === 'HEAD') return commit('HEAD');
  const local = 'refs/heads/' + base;
  const tracked = 'refs/remotes/' + remote + '/' + base;
  try {
    await git(primary, 'check-ref-format', local);
    await git(primary, 'check-ref-format', tracked);
    if (fetch) {
      await git(
        primary,
        'fetch',
        '--no-tags',
        '--no-recurse-submodules',
        '--',
        remote,
        '+' + local + ':' + tracked,
      );
      return await commit(tracked);
    }
    return await commit(tracked).catch(() => commit(local));
  } catch (error) {
    throw new Error(
      'Cannot resolve worktree base ' +
        base +
        ' for ' +
        id +
        (fetch ? ' on ' + remote : '. Check the branch or use --fetch') +
        '. No fallback to HEAD.',
      { cause: error },
    );
  }
}

export async function createCheckout(
  primary: string,
  root: string,
  id: string,
  branch: string,
  remote: string,
  start: string,
): Promise<ManagedCheckout> {
  await git(primary, 'worktree', 'add', '-b', branch, root, start);
  const registration = path.basename(await git(root, 'rev-parse', '--absolute-git-dir'));
  return {
    primary,
    root,
    id,
    branch,
    registration,
    directoryId: await directoryId(root),
    commonDirectoryId: await directoryId(path.join(primary, '.git')),
    remoteHash: (await remoteUrl(primary, remote)).hash,
    stage: 'created',
  };
}

export async function removedOrThrow(checkout: ManagedCheckout) {
  if ((await directoryId(path.join(checkout.primary, '.git'))) !== checkout.commonDirectoryId)
    throw new Error('primary-checkout-replaced');
  const listed = (await registered(checkout.primary)).some((w) => samePath(w.root, checkout.root));
  const found = await lstat(checkout.root).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
    return undefined;
  });
  if (!found && !listed && checkout.stage === 'removing') return true;
  if (!found || !listed) throw new Error('registration-or-path-missing');
  return false;
}

async function checkIdentity(c: ManagedCheckout, branch: string) {
  if (
    (await directoryId(c.root)) !== c.directoryId ||
    !(await lstat(path.join(c.root, '.git'))).isFile()
  )
    throw new Error('worktree-replaced');
  const entries = await registered(c.primary);
  if (
    !samePath(entries[0]!.root, c.primary) ||
    inside(c.root, c.primary) ||
    (await directoryId(path.join(c.primary, '.git'))) !== c.commonDirectoryId
  )
    throw new Error('primary-checkout-protected');
  const entry = entries.find((w) => samePath(w.root, c.root));
  if (!entry || entry.locked) throw new Error('locked-or-unregistered');
  if (
    entries.some(
      (w) => !samePath(w.root, c.root) && (inside(w.root, c.root) || inside(c.root, w.root)),
    )
  )
    throw new Error('nested-checkout');
  const gitdir = path.join(c.primary, '.git', 'worktrees', c.registration);
  if (
    !samePath(await git(c.root, 'rev-parse', '--absolute-git-dir'), gitdir) ||
    !samePath(await realpath(gitdir), gitdir) ||
    (await git(c.root, 'symbolic-ref', 'HEAD')) !== 'refs/heads/' + branch
  )
    throw new Error('worktree-binding-changed');
}

export async function checkLocal(c: ManagedCheckout, owner: WorktreeRecord) {
  if (inside(c.root, await realpath(process.cwd()))) throw new Error('current-directory');
  await checkIdentity(c, c.branch ?? owner.branch);
  const status = await git(
    c.root,
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all',
    '--ignored',
    '--ignore-submodules=none',
  );
  for (const row of status.split('\0').filter(Boolean)) {
    if (c.id === owner.workspaceRepositoryId && row.startsWith('!! .repoctopus/')) continue;
    throw new Error(row.startsWith('!!') ? 'ignored-files' : 'local-changes');
  }
  if ((await git(c.root, 'ls-files', '-v', '-z')).split('\0').some((f) => /^[a-zS] /u.test(f)))
    throw new Error('hidden-index-changes');
  if (
    (await git(c.root, 'ls-files', '--stage', '-z'))
      .split('\0')
      .some((f) => f.startsWith('160000 '))
  )
    throw new Error('nested-checkout');
  const common = path.join(c.primary, '.git');
  const branchLock = path.join(common, 'refs', 'heads', (c.branch ?? owner.branch) + '.lock');
  const locked = await lstat(branchLock).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (locked || (await readdir(common)).some((f) => f.endsWith('.lock')))
    throw new Error('git-operation-in-progress');
  const metadata = await readdir(path.join(common, 'worktrees', c.registration));
  if (
    metadata.some(
      (f) =>
        f.endsWith('.lock') ||
        /^(MERGE_HEAD|REBASE_HEAD|CHERRY_PICK_HEAD|REVERT_HEAD|rebase-apply|rebase-merge|sequencer|BISECT_START)$/u.test(
          f,
        ),
    )
  )
    throw new Error('git-operation-in-progress');
  return git(c.root, 'rev-parse', 'HEAD');
}

export async function checkPublication(
  c: ManagedCheckout,
  owner: WorktreeRecord,
  items: PublicationReceiptItem[],
  head: string,
) {
  const remote = await remoteUrl(c.root, owner.remote);
  if ((await remoteUrl(c.primary, owner.remote)).hash !== c.remoteHash)
    throw new Error('remote-changed');
  if (remote.hash !== c.remoteHash || items.some((i) => i.remoteIdentity !== remote.identity))
    throw new Error('remote-changed');
  const branches = [
    ...new Set([c.branch ?? owner.branch, ...items.map((item) => item.sourceBranch)]),
  ];
  const refs = new Map(
    (
      await git(
        c.primary,
        'ls-remote',
        '--heads',
        owner.remote,
        ...branches.map((b) => 'refs/heads/' + b),
      )
    )
      .split('\n')
      .map((line) => {
        const [oid, ref] = line.split('\t');
        return [ref, oid] as const;
      }),
  );
  if (refs.get('refs/heads/' + (c.branch ?? owner.branch)) !== head)
    throw new Error('unpublished-head');
  for (const item of items) {
    if (
      refs.get('refs/heads/' + item.sourceBranch) !== item.publishedOid ||
      (item.role === 'business' && item.publishedOid !== head)
    )
      throw new Error('publication-mismatch');
  }
}

export async function removeCheckout(c: ManagedCheckout) {
  await git(c.primary, 'worktree', 'remove', '--', c.root);
  if (!(await removedOrThrow(c))) throw new Error('removal-incomplete');
}
