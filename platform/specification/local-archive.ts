import { createHash } from 'node:crypto';
import { cp, lstat, mkdtemp, readFile, readdir, realpath, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  atomicWriteBytes,
  atomicWriteJson,
  prepareContainedFileCleanup,
} from '../filesystem/atomic-write.js';

type FileUpdate = { file: string; before: string | null; content: string | null };
type LocalResult = { archiveId: string; changedFiles: readonly string[] };
type Pending = { key: string; archiveId: string; updates: FileUpdate[] };
const hash = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
const absent = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT';

// Older archives and other active Changes are not inputs to the reviewed Change.
function includePath(
  file: string,
  changeId: string,
  capabilities: ReadonlySet<string>,
  archiveId?: string,
) {
  const [, folder, change, archived] = file.split('/');
  if (folder === 'specs' && change) return capabilities.has(change);
  if (folder !== 'changes' || !change) return true;
  if (change === 'archive') return !archived || archived === archiveId;
  return change === changeId;
}

async function scan(
  root: string,
  changeId: string,
  capabilities: ReadonlySet<string>,
  archiveId?: string,
  prefix = 'openspec',
  files = new Map<string, string>(),
) {
  const directory = path.join(root, prefix);
  if (!(await lstat(directory)).isDirectory())
    throw new Error('Expected a local specification directory');
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = prefix + '/' + entry.name;
    if (!includePath(file, changeId, capabilities, archiveId)) continue;
    if (entry.isDirectory()) await scan(root, changeId, capabilities, archiveId, file, files);
    else if (entry.isFile()) files.set(file, hash(await readFile(path.join(root, file))));
    else throw new Error('Unsupported link or special file in specification tree: ' + file);
  }
  return files;
}

// Only the local OpenSpec delta is recoverable here. No Git operation or publication is scheduled.
export async function applyLocalArchive(input: {
  workspace: string;
  runId: string;
  reviewId: string;
  changeId: string;
  sourceOid: string;
  capabilities: readonly string[];
  checkWorkspace: (pending: readonly string[]) => Promise<void>;
  stage: (directory: string) => Promise<LocalResult>;
}): Promise<LocalResult & { clearCheckpoint: () => Promise<void> }> {
  const { workspace, changeId } = input;
  const capabilities = new Set(input.capabilities);
  const key = hash(JSON.stringify([input.runId, input.reviewId, input.sourceOid, changeId]));
  const file = path.join(workspace, '.repoctopus', 'local-archives', key + '.json');
  const stored = await readFile(file, 'utf8').catch((e: unknown) => {
    if (absent(e)) return null;
    throw e;
  });
  let pending: Pending;
  if (stored === null) {
    await input.checkWorkspace([]);
    // OpenSpec resolves its cwd. Use the same root for containment checks on
    // Windows short paths and symlinked temporary directories.
    const stage = await mkdtemp(path.join(await realpath(tmpdir()), 'rp-local-spec-'));
    try {
      const before = await scan(workspace, changeId, capabilities);
      await cp(path.join(workspace, 'openspec'), path.join(stage, 'openspec'), {
        recursive: true,
        filter: (src) =>
          includePath(
            path.relative(workspace, src).split(path.sep).join('/'),
            changeId,
            capabilities,
          ),
      });
      const original = await scan(stage, changeId, capabilities);
      if (
        before.size !== original.size ||
        [...before].some(([name, d]) => original.get(name) !== d)
      )
        throw new Error('OpenSpec changed while preparing Archive');
      const result = await input.stage(stage);
      const after = await scan(stage, changeId, capabilities, result.archiveId);
      const updates: FileUpdate[] = [];
      for (const name of result.changedFiles) {
        const content = after.has(name)
          ? (await readFile(path.join(stage, name))).toString('base64')
          : null;
        updates.push({ file: name, before: before.get(name) ?? null, content });
      }
      pending = { key, archiveId: result.archiveId, updates };
    } finally {
      await rm(stage, { recursive: true, force: true, maxRetries: 5 });
    }
  } else pending = JSON.parse(stored) as Pending;
  const { archiveId, updates } = pending;
  const active = 'openspec/changes/' + changeId + '/';
  const archived = 'openspec/changes/archive/' + archiveId + '/';
  const validPart = (s: string) => /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(s);
  if (
    pending.key !== key ||
    !validPart(changeId) ||
    !validPart(archiveId) ||
    !archiveId.endsWith('-' + changeId) ||
    !updates.length ||
    !updates.some((u) => u.file.startsWith(archived)) ||
    updates.some(
      (u) =>
        u.file.split('/').some((p) => !p || p === '.' || p === '..' || /[\\:\0]/u.test(p)) ||
        !(
          (u.file.startsWith(active) && u.content === null) ||
          (u.file.startsWith(archived) && u.before === null && u.content !== null) ||
          input.capabilities.some(
            (c) => validPart(c) && u.file === 'openspec/specs/' + c + '/spec.md',
          )
        ),
    )
  )
    throw new Error('Invalid local Archive path or checkpoint');
  const changedFiles = updates.map((u) => u.file);
  if (stored !== null) await input.checkWorkspace(changedFiles);
  const current = await scan(workspace, changeId, capabilities, archiveId);
  if (stored === null && [...current.keys()].some((p) => p.startsWith(archived)))
    throw new Error('Local Archive destination already exists: ' + archiveId);
  const desired = (u: FileUpdate) =>
    u.content === null ? null : hash(Buffer.from(u.content, 'base64'));
  for (const u of updates) {
    const observed = current.get(u.file) ?? null;
    if (observed !== u.before && observed !== desired(u))
      throw new Error('Local Archive conflict: ' + u.file);
  }
  if (stored === null)
    await atomicWriteJson(file, pending, { containedRoot: workspace, exclusive: true });
  const clearCheckpoint = await prepareContainedFileCleanup(file, workspace);
  // Copy the validated result first. Remove active files only when all destinations exist.
  const directories = new Set<string>();
  for (const u of [...updates].sort(
    (a, b) => Number(a.content === null) - Number(b.content === null),
  )) {
    const target = path.join(workspace, u.file);
    if (u.content === null) {
      for (
        let dir = path.dirname(target);
        dir !== path.join(workspace, 'openspec') &&
        dir !== path.join(workspace, 'openspec', 'changes') &&
        dir !== path.join(workspace, 'openspec', 'specs');
        dir = path.dirname(dir)
      )
        directories.add(dir);
    }
    if ((current.get(u.file) ?? null) === desired(u)) continue;
    const guard = async () => {
      const old = await readFile(target).catch((e: unknown) => {
        if (absent(e)) return null;
        throw e;
      });
      if ((old === null ? null : hash(old)) !== u.before)
        throw new Error('Local Archive input changed: ' + u.file);
    };
    if (u.content === null) {
      const remove = await prepareContainedFileCleanup(target, workspace);
      await guard();
      await remove();
    } else
      await atomicWriteBytes(target, Buffer.from(u.content, 'base64'), {
        containedRoot: workspace,
        exclusive: u.before === null,
        beforeCommit: guard,
      });
  }
  for (const dir of [...directories].sort((a, b) => b.length - a.length))
    await rmdir(dir).catch((e: unknown) => {
      if (!absent(e)) throw e;
    });
  const final = await scan(workspace, changeId, capabilities, archiveId);
  if (
    updates.some((u) => (final.get(u.file) ?? null) !== desired(u)) ||
    [...final.keys()].some((p) => p.startsWith(active))
  )
    throw new Error('Local Archive projection incomplete');
  return { archiveId, changedFiles, clearCheckpoint };
}
