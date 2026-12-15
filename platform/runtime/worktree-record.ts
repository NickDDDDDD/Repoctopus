import type { Checkpoint } from '../../domains/trajectory/types.js';
import type { ProjectSnapshot } from '../../domains/project/types.js';
import { createHash, randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, readFile, readdir, rename, writeFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { RunState } from '../../domains/engine/types.js';
import type { WorktreeRecord } from '../../domains/runtime/worktree-cleanup.js';
import { runPaths } from './paths.js';
import { withRecoverableFileLock } from './recoverable-file-lock.js';

const home = () => path.join(homedir(), '.repoctopus', 'managed-worktrees');
const digest = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const key = (r: Pick<WorktreeRecord, 'primary' | 'runId'>) =>
  digest(JSON.stringify([r.primary, r.runId]));
const file = (r: WorktreeRecord) => path.join(home(), key(r) + '.json');
export const linkedRoot = (record: WorktreeRecord) =>
  record.checkouts.find((c) => c.id === record.workspaceRepositoryId)!.root;
export const specData = (r: WorktreeRecord) => path.join(home(), key(r), 'openspec-data');
export const dataRoot = (r: WorktreeRecord) => path.join(home(), key(r), r.snapshot!);

export async function listNames(dir: string) {
  try {
    return await readdir(dir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}
export async function managedRecords(strict = true) {
  const names = (await listNames(home())).filter((name) => /^[0-9a-f]{64}\.json$/u.test(name));
  const records: WorktreeRecord[] = [];
  for (const name of names) {
    try {
      const location = path.join(home(), name);
      const r = JSON.parse(await readFile(location, 'utf8')) as WorktreeRecord;
      if (
        r.version !== 1 ||
        !(await lstat(location)).isFile() ||
        !path.isAbsolute(r.primary) ||
        !r.checkouts.some((c) => c.id === r.workspaceRepositoryId && c.primary === r.primary) ||
        r.checkouts.some(
          (c) =>
            !path.isAbsolute(c.root) ||
            !path.isAbsolute(c.primary) ||
            !c.commonDirectoryId ||
            !['created', 'removing', 'removed'].includes(c.stage),
        ) ||
        file(r) !== location ||
        (r.snapshot && !/^[a-f0-9]{64}$/u.test(r.snapshot))
      )
        throw new Error('invalid-owner-record');
      records.push(r);
    } catch (error) {
      // An unreadable record forbids deletion. It must not break unrelated projects.
      if (strict) throw error;
    }
  }
  return records;
}
export async function managedOwner(workspace: string) {
  return (await managedRecords(false)).find((r) =>
    r.checkouts.some(
      (c) =>
        c.id === r.workspaceRepositoryId &&
        c.stage !== 'removed' &&
        !path.relative(c.root, workspace),
    ),
  );
}

export function exclusive<T>(primary: string, action: () => Promise<T>) {
  return withRecoverableFileLock(path.join(home(), digest(primary) + '.lock'), action);
}
export async function saveRecord(r: WorktreeRecord) {
  const temp = file(r) + '.' + randomUUID();
  await writeFile(temp, JSON.stringify(r), { flag: 'wx', mode: 0o600 });
  await rename(temp, file(r));
}
export async function stateAt(workspace: string, runId: string): Promise<RunState> {
  return JSON.parse(await readFile(runPaths(workspace, runId).run, 'utf8')) as RunState;
}

const runtimeFolders = new Set([
  'runs',
  'deliveries',
  'delivery',
  'evidence',
  'runtime',
  'actions',
  'decisions',
  'telemetry',
  'specification-task-receipts',
  'specification-approvals',
  'specification',
  'skill-projections',
  'archive-checkouts',
]);

// Hash the entire retained tree, including the names and content of every file.
// No symlinks, special files, private config, or unknown top-level folders.
export async function runtimeDigest(workspace: string, runId: string) {
  const hash = createHash('sha256');
  const root = path.join(workspace, '.repoctopus');
  async function visit(dir: string, relative: string) {
    const info = await lstat(dir);
    if (info.isSymbolicLink()) throw new Error('runtime-link');
    if (info.isFile()) {
      if (/(\.lock|transition\.json)$/u.test(relative) || relative.startsWith('runtime/leases/'))
        throw new Error('active-transaction-or-lease');
      hash.update(JSON.stringify([relative, digest(await readFile(dir))]));
      return;
    }
    if (!info.isDirectory()) throw new Error('unknown-runtime-entry');
    hash.update(JSON.stringify([relative]));
    const names = (await readdir(dir)).sort();
    for (const name of names) {
      if (!relative && !runtimeFolders.has(name)) throw new Error('unrecognized-runtime-data');
      if (relative === 'runs' && name !== runId) throw new Error('other-run');
      if (relative === 'archive-checkouts') throw new Error('nested-checkout');
      await visit(path.join(dir, name), relative ? relative + '/' + name : name);
    }
  }
  const files = runPaths(workspace, runId);
  for (const required of [
    files.run,
    files.trajectory,
    files.checkpoint,
    files.projectSnapshot,
    files.workflow,
  ]) {
    const info = await lstat(required).catch(() => undefined);
    if (!info?.isFile() || !info.size) throw new Error('incomplete-run-data');
  }
  const checkpoint = JSON.parse(await readFile(files.checkpoint, 'utf8')) as Checkpoint;
  const state = await stateAt(workspace, runId);
  if (
    checkpoint.runId !== runId ||
    checkpoint.runStatus !== 'completed' ||
    checkpoint.stateVersion !== state.stateVersion ||
    checkpoint.changeLifecycle?.publicationReceipt?.digest !==
      state.changeLifecycle?.publicationReceipt?.digest
  )
    throw new Error('inconsistent-run-checkpoint');
  await visit(root, '');
  return hash.digest('hex');
}

export async function preserve(r: WorktreeRecord, expected: string) {
  const source = linkedRoot(r);
  const parent = path.join(home(), key(r));
  const dest = path.join(parent, expected);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if (path.relative(parent, await realpath(parent))) throw new Error('snapshot-redirected');
  if (!(await listNames(parent)).includes(expected)) {
    const temp = path.join(parent, randomUUID());
    await cp(path.join(source, '.repoctopus'), path.join(temp, '.repoctopus'), {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    if ((await runtimeDigest(temp, r.runId)) !== expected) throw new Error('snapshot-mismatch');
    await rename(temp, dest);
  }
  if (path.relative(dest, await realpath(dest))) throw new Error('snapshot-redirected');
  if ((await runtimeDigest(dest, r.runId)) !== expected) throw new Error('snapshot-mismatch');
  r.snapshot = expected;
}

// Other Runs can use different Workspaces. Consult both managed checkouts and
// their primary snapshots. Never infer exclusive ownership from a Git branch.
export async function inUse(r: WorktreeRecord, root: string, registeredRoots: string[]) {
  const workspaces = new Set([r.primary, linkedRoot(r), ...registeredRoots]);
  for (const other of await managedRecords()) {
    workspaces.add(other.primary);
    if (
      other.checkouts.some((c) => c.stage !== 'removed' && !path.relative(c.root, root)) &&
      key(other) !== key(r)
    )
      return true;
    if (other.checkouts.some((c) => c.id === other.workspaceRepositoryId && c.stage !== 'removed'))
      workspaces.add(linkedRoot(other));
  }
  for (const ws of workspaces) {
    for (const id of await listNames(path.join(ws, '.repoctopus', 'runs'))) {
      if (!path.relative(ws, linkedRoot(r))) {
        if (id === r.runId) continue;
        return true;
      }
      const paths = runPaths(ws, id);
      const state = await stateAt(ws, id);
      if (state.status === 'completed' || state.status === 'failed') continue;
      const snapshot = JSON.parse(await readFile(paths.projectSnapshot, 'utf8')) as ProjectSnapshot;
      for (const repo of snapshot.repositories) {
        const location = await realpath(repo.path).catch(() => path.resolve(repo.path));
        const rel = path.relative(root, location);
        if (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)) return true;
      }
    }
  }
  return false;
}
