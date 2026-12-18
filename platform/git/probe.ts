import { createHash } from 'node:crypto';
import { lstat, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import { createProjectSnapshot } from '../../domains/project/snapshot.js';
import type { ProjectSnapshot, RepositorySnapshot } from '../../domains/project/types.js';
import { execute } from '../process/execute.js';
import { normalizeRemoteIdentity } from './remote-identity.js';

export { normalizeRemoteIdentity } from './remote-identity.js';

function contained(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative !== '' &&
    !relative.startsWith(`..${path.sep}`) &&
    relative !== '..' &&
    !path.isAbsolute(relative)
  );
}

function repositoryId(remoteIdentity: string | null, resolvedPath: string): string {
  return createHash('sha256')
    .update(remoteIdentity ?? resolvedPath.toLowerCase())
    .digest('hex')
    .slice(0, 20);
}

export function worktreeSummary(status: string): RepositorySnapshot['worktree'] {
  let staged = 0;
  let unstaged = 0;
  let untracked = 0;
  const records = status.split('\0').filter(Boolean);
  for (const record of records) {
    if (record.startsWith('? ')) {
      untracked += 1;
      continue;
    }
    if (!record.startsWith('1 ') && !record.startsWith('2 ') && !record.startsWith('u ')) continue;
    const fields = record.split(' ');
    const xy = fields[1] ?? '..';
    if (xy[0] && xy[0] !== '.') staged += 1;
    if (xy[1] && xy[1] !== '.') unstaged += 1;
  }
  return {
    dirty: staged + unstaged + untracked > 0,
    digest: createHash('sha256').update(status).digest('hex'),
    staged,
    unstaged,
    untracked,
  };
}

async function optionalGit(cwd: string, args: string[]): Promise<string | null> {
  const result = await execute('git', args, { cwd, allowFailure: true });
  const value = result.stdout.trim();
  return value.length > 0 ? value : null;
}

export async function inspectRepository(candidate: string): Promise<RepositorySnapshot | null> {
  // A single rev-parse gives the worktree boundary and exact HEAD. Do not
  // consume a partial stdout as a revision on unborn or non-repository paths.
  const raw = await optionalGit(candidate, [
    'rev-parse',
    '--is-inside-work-tree',
    '--show-toplevel',
    '--verify',
    'HEAD',
  ]);
  const lines = raw?.split(/\r?\n/u);
  if (lines?.shift() !== 'true') return null;
  const head =
    lines.length >= 2 && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(lines.at(-1)!)
      ? lines.pop()
      : undefined;
  const topLevel = lines.join('\n');
  if (!topLevel) return null;
  const [resolvedCandidate, resolvedTopLevel] = await Promise.all([
    realpath(candidate),
    realpath(topLevel),
  ]);
  if (resolvedCandidate.toLowerCase() !== resolvedTopLevel.toLowerCase()) return null;
  if (!head) throw new Error(`Git repository has no HEAD commit: ${candidate}`);
  const [remote, statusResult] = await Promise.all([
    optionalGit(candidate, ['remote', 'get-url', 'origin']),
    execute('git', ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'], {
      cwd: candidate,
    }),
  ]);
  // Only read the leading headers. A filename may contain a header-like string.
  const records = statusResult.stdout.split('\0');
  let branch: string | null = null;
  while (records[0]?.startsWith('# ')) {
    const header = records.shift()!;
    if (header.startsWith('# branch.head ')) branch = header.slice('# branch.head '.length);
  }
  if (branch === '(detached)') branch = null;
  const remoteIdentity = remote ? normalizeRemoteIdentity(remote) : null;
  return {
    id: repositoryId(remoteIdentity, resolvedCandidate),
    name: path.basename(resolvedCandidate),
    path: resolvedCandidate,
    remoteIdentity,
    branch,
    head,
    worktree: worktreeSummary(records.join('\0')),
  };
}

export async function repositoryCheckoutIdentity(repositoryRoot: string): Promise<string> {
  const gitDir = await optionalGit(repositoryRoot, ['rev-parse', '--absolute-git-dir']);
  if (!gitDir) throw new Error(`Cannot identify Git checkout: ${repositoryRoot}`);
  const metadata = await Promise.all([
    lstat(path.join(repositoryRoot, '.git'), { bigint: true }),
    stat(gitDir, { bigint: true }),
  ]);
  // For a linked checkout, the .git file and its worktree-specific target both matter.
  return createHash('sha256')
    .update(metadata.map(({ dev, ino, birthtimeNs }) => `${dev}:${ino}:${birthtimeNs}`).join('/'))
    .digest('hex');
}

export async function snapshotWorkspaceRepositories(options: {
  workspaceId: string;
  workspaceRoot: string;
  workspaceRepositoryId: string;
  repositories: ReadonlyArray<{ id: string; path: string }>;
  inspect?: (root: string) => Promise<RepositorySnapshot | null>;
  now?: () => Date;
}): Promise<ProjectSnapshot> {
  const workspaceRoot = await realpath(options.workspaceRoot);
  const repositories: RepositorySnapshot[] = [];
  const ordered = [...options.repositories].sort((left, right) => left.id.localeCompare(right.id));
  const inspectConfigured = async (configured: (typeof ordered)[number]) => {
    let resolved: string;
    try {
      resolved = await realpath(configured.path);
    } catch (error) {
      throw new Error(
        `Configured repository is unreadable: ${configured.id}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    const repository = await (options.inspect ?? inspectRepository)(resolved);
    if (!repository) {
      throw new Error(
        `Configured repository is not a Git repository root: ${configured.id}: ${resolved}`,
      );
    }
    return { ...repository, id: configured.id };
  };
  // Bound process fan-out on workspaces with many repositories.
  const batchSize = 3;
  for (let offset = 0; offset < ordered.length; offset += batchSize) {
    repositories.push(
      ...(await Promise.all(ordered.slice(offset, offset + batchSize).map(inspectConfigured))),
    );
  }
  const workspaceRepository = repositories.find(
    (repository) => repository.id === options.workspaceRepositoryId,
  );
  if (!workspaceRepository) {
    throw new Error(`Workspace Repository is not registered: ${options.workspaceRepositoryId}`);
  }
  if (workspaceRepository.path.toLowerCase() !== workspaceRoot.toLowerCase()) {
    throw new Error(
      `Workspace Repository must resolve to the Workspace root: ${workspaceRepository.path}`,
    );
  }
  const identities = new Map<string, string>();
  for (const repository of repositories) {
    const identity = repository.remoteIdentity ?? repository.path.toLowerCase();
    const existing = identities.get(identity);
    if (existing) {
      throw new Error(
        `Configured repositories share one Git identity: ${existing}, ${repository.id}: ${identity}`,
      );
    }
    identities.set(identity, repository.id);
  }
  return createProjectSnapshot({
    schemaVersion: 1,
    projectId: options.workspaceId,
    root: workspaceRoot,
    capturedAt: (options.now ?? (() => new Date()))().toISOString(),
    repositories,
    diagnostics: [],
  });
}

export async function scanRepositoryCheckouts(root: string): Promise<{
  root: string;
  repositories: RepositorySnapshot[];
  groups: RepositorySnapshot[][];
  diagnostics: ProjectSnapshot['diagnostics'];
}> {
  const resolvedRoot = await realpath(root);
  const entries = await readdir(resolvedRoot, { withFileTypes: true });
  const repositories: RepositorySnapshot[] = [];
  const diagnostics: ProjectSnapshot['diagnostics'] = [];
  const scannedPaths = new Set<string>();

  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const candidate = path.join(resolvedRoot, entry.name);
    let resolved: string;
    try {
      resolved = await realpath(candidate);
      const candidateStat = await stat(resolved);
      if (!candidateStat.isDirectory()) continue;
    } catch (error) {
      diagnostics.push({
        code: 'path-unreadable',
        path: candidate,
        message: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    if (!contained(resolvedRoot, resolved)) {
      diagnostics.push({
        code: 'path-outside-root',
        path: candidate,
        message: `Resolved path is outside project root: ${resolved}`,
      });
      continue;
    }
    if (scannedPaths.has(resolved)) continue;
    scannedPaths.add(resolved);
    const repository = await inspectRepository(resolved);
    if (repository) repositories.push(repository);
  }

  // Detection is presented to people and hashed into an approval draft. Keep its
  // order tied to the visible scan path instead of an opaque identity hash.
  repositories.sort((left, right) => left.path.localeCompare(right.path));
  const groups = new Map<string, RepositorySnapshot[]>();
  for (const repository of repositories) {
    const group = groups.get(repository.id);
    if (group) group.push(repository);
    else groups.set(repository.id, [repository]);
  }
  return { root: resolvedRoot, repositories, groups: [...groups.values()], diagnostics };
}

export async function probeProject(options: {
  root: string;
  duplicateIdentity?: 'error' | 'omit-ambiguous';
  now?: () => Date;
}): Promise<ProjectSnapshot> {
  const {
    root: resolvedRoot,
    repositories,
    groups,
    diagnostics,
  } = await scanRepositoryCheckouts(options.root);
  const ambiguousIds = new Set(
    groups.filter((group) => group.length > 1).map((group) => group[0]!.id),
  );
  const duplicate = repositories.find((repository) => ambiguousIds.has(repository.id));
  if (duplicate && options.duplicateIdentity !== 'omit-ambiguous') {
    throw new Error(`Duplicate repository identity: ${duplicate.remoteIdentity ?? duplicate.path}`);
  }
  if (duplicate) {
    for (const repository of repositories.filter((item) => ambiguousIds.has(item.id))) {
      diagnostics.push({
        code: 'duplicate-repository-identity',
        path: repository.path,
        message: `Omitted ambiguous repository identity: ${repository.remoteIdentity ?? repository.id}`,
      });
    }
  }
  const unambiguousRepositories = repositories.filter(
    (repository) => !ambiguousIds.has(repository.id),
  );

  const projectId = createHash('sha256')
    .update(resolvedRoot.toLowerCase())
    .digest('hex')
    .slice(0, 20);
  return createProjectSnapshot({
    schemaVersion: 1,
    projectId,
    root: resolvedRoot,
    capturedAt: (options.now ?? (() => new Date()))().toISOString(),
    repositories: unambiguousRepositories,
    diagnostics,
  });
}
