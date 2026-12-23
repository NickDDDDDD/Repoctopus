import { validateManagedLayout } from '../domains/project-configuration/worktree-layout.js';
import { OpenSpecProcess } from '../platform/specification/openspec-process.js';
import { mkdtemp, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { changeRunId } from '../domains/change-lifecycle/host-workflow.js';
import {
  delivered,
  publicationFor,
  type WorktreeRecord,
  type ManagedCheckout,
} from '../domains/runtime/worktree-cleanup.js';
import {
  checkLocal,
  checkPrimary,
  resolveWorktreeBase,
  checkPublication,
  createCheckout,
  directoryId,
  inside,
  registered,
  removedOrThrow,
  removeCheckout,
  samePath,
} from '../platform/git/managed-worktree.js';
import { loadProjectConfig } from '../platform/project-configuration/file-config.js';
import {
  dataRoot,
  exclusive,
  inUse,
  linkedRoot,
  managedRecords,
  preserve,
  runtimeDigest,
  saveRecord,
  specData,
  stateAt,
} from '../platform/runtime/worktree-record.js';
import { runPaths } from '../platform/runtime/paths.js';

export async function prepareWorktrees(
  primary: string,
  changeId: string,
  branch: string,
  branches: Readonly<Record<string, string>> = {},
  options: { base?: string; bases?: Readonly<Record<string, string>>; fetch?: boolean } = {
    base: 'HEAD',
  },
) {
  primary = await realpath(primary);
  const config = await loadProjectConfig(primary);
  validateManagedLayout(config);
  const { shared, repositories } = config;
  const workspaceId = shared.workspace.id,
    workspaceRepositoryId = shared.workspace.repositoryId;
  const remote = shared.delivery?.publication.remote ?? 'origin';
  const runId = changeRunId({ workspaceId, changeId });
  if (
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(changeId) ||
    branch.startsWith('-') ||
    remote.startsWith('-')
  )
    throw new Error('Invalid change, branch or remote');
  return exclusive(primary, async () => {
    if (
      (await managedRecords()).some((r) => samePath(r.primary, primary) && r.runId === runId) ||
      (await exists(runPaths(primary, runId).root))
    )
      throw new Error('Run or preparation already exists. Reuse the original checkout.');
    const roots = new Map<string, string>();
    for (const repo of repositories) {
      const from = await realpath(repo.resolvedPath);
      if (
        !samePath(path.dirname(from), path.dirname(primary)) ||
        (repo.id === workspaceRepositoryId && !samePath(primary, from))
      )
        throw new Error('Managed worktrees require sibling repositories and relative paths');
      if (!roots.has(from) || repo.id === workspaceRepositoryId) roots.set(from, repo.id);
    }
    const selected = new Map(Object.entries(branches));
    for (const [id, name] of selected) {
      if (![...roots.values()].includes(id) || !name || name.startsWith('-') || name.includes('\0'))
        throw new Error('Invalid worktree repository or branch: ' + id);
    }
    const branchFor = (id: string) => selected.get(id) ?? branch;
    // Preflight every checkout before creating the first worktree.
    for (const [from, id] of roots) await checkPrimary(from, id, branchFor(id), remote);
    const bases = new Map(Object.entries(options.bases ?? {}));
    for (const id of bases.keys())
      if (![...roots.values()].includes(id)) throw new Error('Unknown base repository: ' + id);
    const resolved = new Map<string, { ref: string; oid: string }>();
    for (const [from, id] of roots) {
      const base = bases.get(id) ?? options.base;
      if (!base)
        throw new Error('Specify --target <branch>, --base HEAD or a --bases-file entry for ' + id);
      resolved.set(id, await resolveWorktreeBase(from, id, remote, base, !!options.fetch));
    }
    const parent = await mkdtemp(path.join(path.dirname(primary), 'repoctopus-'));
    const record: WorktreeRecord = {
      version: 1,
      primary,
      workspaceId,
      workspaceRepositoryId,
      runId,
      changeId,
      remote,
      branch: branchFor(workspaceRepositoryId),
      checkouts: [],
    };
    for (const [from, id] of roots) {
      record.checkouts.push(
        await createCheckout(
          from,
          path.join(parent, path.basename(from)),
          id,
          branchFor(id),
          remote,
          resolved.get(id)!.oid,
        ),
      );
    }
    const ws = linkedRoot(record);
    const config = await loadProjectConfig(ws);
    if (
      config.shared.workspace.id !== workspaceId ||
      config.repositories.some(
        (repo) => !record.checkouts.some((c) => samePath(c.root, repo.resolvedPath)),
      )
    )
      throw new Error('Linked workspace paths differ. Preserve checkouts.');
    const store = config.shared.specificationProvider?.store;
    if (await exists(path.join(ws, '.openspec-store'))) {
      const root = record.checkouts.find(
        (c) => c.id === (store?.repositoryId ?? workspaceRepositoryId),
      )!.root;
      const provider = new OpenSpecProcess(undefined, undefined, undefined, {
        XDG_DATA_HOME: specData(record),
      });
      const registration = await provider.execute(
        ['store', 'register', root, '--id', store?.id ?? workspaceId, '--yes', '--json'],
        { cwd: root },
      );
      if (registration.exitCode !== 0)
        throw new Error('Failed to register isolated OpenSpec checkout. Retain for inspection.');
    }
    await saveRecord(record);
    return {
      runId,
      workspace: ws,
      branch: record.branch,
      checkouts: record.checkouts.map(({ id, root, branch }) => ({
        id,
        root,
        branch,
        base: resolved.get(id),
      })),
    };
  });
}

async function exists(file: string) {
  return stat(file).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    },
  );
}
async function assertIdle(r: WorktreeRecord, c: ManagedCheckout) {
  // A manually created Workspace may use a managed checkout as a business repo.
  const workspaces = await registered(r.primary);
  if (
    await inUse(
      r,
      c.root,
      workspaces.map((w) => w.root),
    )
  )
    throw new Error('other-run');
}

async function inspect(r: WorktreeRecord, c: ManagedCheckout) {
  const ws = linkedRoot(r);
  const owner = r.checkouts.find((o) => o.root === ws)!;
  const source = owner.stage === 'removed' ? dataRoot(r) : ws;
  await assertIdle(r, c);
  if (c.id === r.workspaceRepositoryId) await assertRetentionTarget(r);
  if (
    r.checkouts.some(
      (other) => other !== c && (inside(c.root, other.root) || inside(other.root, c.root)),
    )
  )
    throw new Error('nested-checkout');
  const items = publicationFor(r, c, await stateAt(source, r.runId));
  const head = await checkLocal(c, r);
  const snapshot = await runtimeDigest(source, r.runId);
  if (owner.stage === 'removed' && snapshot !== r.snapshot) throw new Error('snapshot-mismatch');
  await checkPublication(c, r, items, head);
  return { head, snapshot };
}

export async function cleanup(r: WorktreeRecord, apply: boolean, repositoryId?: string) {
  const selected = r.checkouts.filter((c) => !repositoryId || c.id === repositoryId);
  if (!selected.length) throw new Error('Unknown repository selection');
  selected.sort(
    (a, b) => Number(a.id === r.workspaceRepositoryId) - Number(b.id === r.workspaceRepositoryId),
  );
  const results = [];
  for (const c of selected) {
    let reason = 'already-removed',
      status = 'removed';
    if (c.stage !== 'removed') {
      try {
        if (await removedOrThrow(c)) {
          if (
            c.id === r.workspaceRepositoryId &&
            (!r.snapshot || (await runtimeDigest(dataRoot(r), r.runId)) !== r.snapshot)
          )
            throw new Error('snapshot-mismatch');
          reason = 'removal-recovered';
        } else {
          const { head, snapshot } = await inspect(r, c);
          if (!apply) {
            results.push({ id: c.id, root: c.root, status: 'eligible', reason: 'verified' });
            continue;
          }
          if (c.id === r.workspaceRepositoryId) await preserve(r, snapshot);
          c.stage = 'removing';
          await saveRecord(r);
          const latest = await inspect(r, c);
          if (latest.head !== head || latest.snapshot !== snapshot)
            throw new Error('checkout-changed');
          await assertIdle(r, c);
          if (
            c.id === r.workspaceRepositoryId &&
            (await runtimeDigest(dataRoot(r), r.runId)) !== snapshot
          )
            throw new Error('snapshot-mismatch');
          // The network check may have taken time. Re-read local facts last.
          if (
            (await checkLocal(c, r)) !== head ||
            (c.id === r.workspaceRepositoryId &&
              (await runtimeDigest(c.root, r.runId)) !== snapshot)
          )
            throw new Error('checkout-changed');
          if (c.id === r.workspaceRepositoryId) await assertRetentionTarget(r);
          await removeCheckout(c);
          reason = 'removed';
        }
        if (apply) c.stage = 'removed';
      } catch (e) {
        reason =
          e instanceof Error && /^[a-z-]+$/u.test(e.message)
            ? e.message
            : 'verification-or-removal-failed';
        status = reason === 'verification-or-removal-failed' ? 'failed' : 'retained';
      }
      if (apply) {
        c.reason = reason;
        await saveRecord(r);
      }
    }
    results.push({
      id: c.id,
      root: c.root,
      status,
      reason,
      ...(status === 'removed'
        ? {}
        : { next: 'Resolve the reason, then retry from the primary Workspace.' }),
    });
  }
  return { runId: r.runId, primary: r.primary, results };
}

export async function inventory(primary: string, runId?: string, repo?: string, apply = false) {
  primary = await realpath(primary);
  const find = async () =>
    (await managedRecords()).filter(
      (r) => samePath(primary, r.primary) && (!runId || r.runId === runId),
    );
  if (apply) {
    if (!runId) throw new Error('Select --run from the primary Workspace before using --apply');
    return exclusive(primary, async () => {
      const records = await find();
      if (records.length !== 1) throw new Error('No unique creation record');
      return cleanup(records[0]!, true, repo);
    });
  }
  const records = await find();
  const managed = await Promise.all(records.map((r) => cleanup(r, false, repo)));
  const unmanaged = (await registered(primary))
    .filter(
      (w) =>
        !samePath(primary, w.root) &&
        !records.some((r) =>
          r.checkouts.some((c) => c.stage !== 'removed' && samePath(w.root, c.root)),
        ),
    )
    .map((w) => ({ root: w.root, status: 'retained', reason: 'no-creation-proof' }));
  return { managed, unmanaged };
}

async function assertRetentionTarget(r: WorktreeRecord) {
  if (await exists(runPaths(r.primary, r.runId).root)) throw new Error('ambiguous-run');
  const owner = r.checkouts.find((c) => c.id === r.workspaceRepositoryId)!;
  if (
    (await directoryId(path.join(r.primary, '.git'))) !== owner.commonDirectoryId ||
    (await loadProjectConfig(r.primary)).shared.workspace.id !== r.workspaceId
  )
    throw new Error('primary-workspace-changed');
}

export async function retainedRun(r: WorktreeRecord) {
  if (
    !r.snapshot ||
    !r.checkouts.some((c) => c.id === r.workspaceRepositoryId && c.stage === 'removed')
  )
    return;
  await assertRetentionTarget(r);
  const archive = dataRoot(r);
  if ((await runtimeDigest(archive, r.runId)) !== r.snapshot)
    throw new Error('Retained Run integrity check failed');
  const state = await stateAt(archive, r.runId);
  delivered(r, state);
  return { state, archive, hostStep: { kind: 'done' }, continuation: { continuation: 'done' } };
}
