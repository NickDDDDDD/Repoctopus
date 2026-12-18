import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';

import type {
  ExecutionCheckoutFacts,
  ExpectedTaskProjection,
} from '../../services/execution-workspace.js';
import { execute } from '../process/execute.js';
import { readFileRaceSafe } from '../filesystem/race-safe-read.js';
import { worktreeSummary } from './probe.js';
import { normalizeRemoteIdentity } from './remote-identity.js';

const execFileAsync = promisify(execFile);
const objectId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;

function assertObjectId(value: string): void {
  if (!objectId.test(value)) throw new Error('Execution workspace requires an exact Git object ID');
}

async function readGitRecords(checkoutPath: string, args: readonly string[]): Promise<string[]> {
  const { stdout } = await execute(
    'git',
    ['--no-replace-objects', '--no-optional-locks', ...args],
    {
      cwd: checkoutPath,
    },
  );
  if (stdout === '') return [];
  if (!stdout.endsWith('\0')) throw new Error('Incomplete Git execution workspace observation');
  return stdout.slice(0, -1).split('\0');
}

export async function readTrackedExecutionInputs(
  checkoutPath: string,
  head: string,
): Promise<string[]> {
  assertObjectId(head);
  const [index, tree] = await Promise.all([
    readGitRecords(checkoutPath, ['ls-files', '--cached', '-z']),
    readGitRecords(checkoutPath, ['ls-tree', '--full-tree', '-r', '--name-only', '-z', head]),
  ]);
  if ((await git(checkoutPath, ['rev-parse', 'HEAD'])) !== head) {
    throw new Error('Execution checkout HEAD changed while reading its Git index and tree');
  }
  return [...new Set([...index, ...tree])].sort();
}

export async function executionCommitPaths(
  checkoutPath: string,
  previousHead: string,
  head: string,
): Promise<string[]> {
  assertObjectId(previousHead);
  assertObjectId(head);
  // Walk the whole range, including reverted paths. Show merge changes
  // against the first parent without limiting traversal to that parent.
  const paths = await readGitRecords(checkoutPath, [
    'log',
    '--format=',
    '--name-only',
    '--no-renames',
    '--diff-merges=first-parent',
    '--ignore-submodules=none',
    '-z',
    `${previousHead}..${head}`,
    '--',
  ]);
  if (paths.some((file) => !file || file.includes('�') || file.includes('\\'))) {
    throw new Error('Cannot safely read all committed Build paths');
  }
  return [...new Set(paths)].sort();
}

export async function observeExecutionCleanupCommit(
  checkoutPath: string,
  previous: string,
  head: string,
  expectedTasks?: () => Promise<ExpectedTaskProjection | undefined>,
): Promise<string[] | null> {
  assertObjectId(previous);
  assertObjectId(head);
  const commit = await git(checkoutPath, ['--no-replace-objects', 'cat-file', '-p', head]);
  const parents = commit
    ?.split('\n\n', 1)[0]
    ?.split('\n')
    .filter((line) => line.startsWith('parent '));
  if (parents?.length !== 1 || parents[0] !== `parent ${previous}`) return null;
  const liveHead = await git(checkoutPath, ['rev-parse', 'HEAD']);
  if (liveHead !== head) return null;
  const [changes, tracked] = await Promise.all([
    readGitRecords(checkoutPath, [
      'diff-tree',
      '--no-commit-id',
      '--no-renames',
      '--no-abbrev',
      '--ignore-submodules=none',
      '-r',
      '--raw',
      '-z',
      previous,
      head,
      '--',
    ]),
    readTrackedExecutionInputs(checkoutPath, head),
  ]);
  if (changes.length === 0 || changes.length % 2 !== 0) return null;
  const currentlyTracked = new Set(tracked);
  const deleted: string[] = [];
  for (let index = 0; index < changes.length; index += 2) {
    const metadata = changes[index]!;
    const relativePath = changes[index + 1]!;
    if (
      !/^:100(?:644|755) 000000 [a-f0-9]+ 0+ D$/u.test(metadata) ||
      !relativePath ||
      relativePath.includes('�') ||
      currentlyTracked.has(relativePath)
    ) {
      return null;
    }
    deleted.push(relativePath);
  }
  const clean = await isExecutionCheckoutClean(
    checkoutPath,
    expectedTasks ? { head, loadTasks: expectedTasks } : undefined,
  );
  return clean && (await git(checkoutPath, ['rev-parse', 'HEAD'])) === head ? deleted.sort() : null;
}

async function hiddenPaths(checkoutPath: string, paths?: readonly string[]) {
  // git status alone hides skip-worktree and assume-unchanged entries.
  const specs = paths?.map((p) => ':(literal)' + p.replace(/\/\*\*$/u, '')) ?? [];
  // Large scopes fall back to the full index rather than exceeding argv limits.
  const index = await readGitRecords(checkoutPath, [
    'ls-files',
    '-v',
    '-z',
    ...(specs.length && specs.join(' ').length < 16000 ? ['--', ...specs] : []),
  ]);
  return index.filter((entry) => /^[Sa-z] /u.test(entry)).map((entry) => entry.slice(2));
}

export async function hasVisibleIndex(checkoutPath: string) {
  return (await hiddenPaths(checkoutPath)).length === 0;
}

export async function pendingTaskPaths(
  checkoutPath: string,
  dirty = true,
  paths?: readonly string[],
) {
  if (!dirty) return hiddenPaths(checkoutPath, paths);
  const [records, hidden] = await Promise.all([
    readGitRecords(checkoutPath, [
      'status',
      '--porcelain=v1',
      '--no-renames',
      '--untracked-files=all',
      '--ignore-submodules=none',
      '-z',
    ]),
    hiddenPaths(checkoutPath, paths),
  ]);
  if (
    records.some(
      (row) =>
        row.length < 4 ||
        row.includes('�') ||
        row.includes('\\') ||
        row[2] !== ' ' ||
        /^(?:DD|AU|UD|UA|DU|AA|UU)/u.test(row),
    )
  )
    throw new Error('Resolve conflicts or invalid index entries before continuing');
  return [...hidden, ...records.map((row) => row.slice(3))];
}

export async function isExecutionCheckoutClean(
  checkoutPath: string,
  projection?: { head: string; loadTasks: () => Promise<ExpectedTaskProjection | undefined> },
): Promise<boolean> {
  const readStatus = () =>
    readGitRecords(checkoutPath, [
      'status',
      '--porcelain=v1',
      '--untracked-files=all',
      '--ignore-submodules=none',
      '-z',
    ]);
  const [status, visible] = await Promise.all([readStatus(), hasVisibleIndex(checkoutPath)]);
  if (!visible) return false;
  if (status.length === 0) return true;
  if (!projection || status.length !== 1 || !status[0]?.startsWith(' M ')) return false;
  const expectedTasks = await projection.loadTasks();
  if (!expectedTasks || status[0] !== ` M ${expectedTasks.path}`) return false;
  const [{ stdout }, contents] = await Promise.all([
    execute(
      'git',
      ['--no-replace-objects', 'cat-file', 'blob', `${projection.head}:${expectedTasks.path}`],
      {
        cwd: checkoutPath,
      },
    ),
    readFileRaceSafe(path.join(checkoutPath, expectedTasks.path), 4 * 1024 * 1024, {
      bigint: true,
    }),
  ]);
  const digest = `sha256:${createHash('sha256').update(contents.bytes).digest('hex')}`;
  if (digest !== expectedTasks.rawDigest || !expectedTasks.matchesCommittedDocument(stdout))
    return false;
  return (await readStatus()).join('\0') === status[0] && (await hasVisibleIndex(checkoutPath));
}

async function git(
  checkoutPath: string,
  args: readonly string[],
  optional = false,
): Promise<string | null> {
  const result = await execute('git', [...args], { cwd: checkoutPath, allowFailure: optional });
  const value = result.stdout.trim();
  return value || null;
}

export async function observeExecutionRepository(root: string, registeredOrigin?: string | null) {
  const status = await execute(
    'git',
    [
      'status',
      '--porcelain=v2',
      '--branch',
      '--no-ahead-behind',
      '--untracked-files=all',
      '--ignore-submodules=none',
      '-z',
    ],
    { cwd: root },
  );
  const header = /^# branch\.oid ([^\0]+)\0# branch\.head ([^\0]+)\0(?:# branch\.[^\0]+\0)*/u.exec(
    status.stdout,
  );
  if (!header?.[2] || header[2] === '(detached)')
    throw new Error('Archive requires a checked-out branch');
  const checkout = await inspectExecutionCheckout(root, header[2], registeredOrigin);
  if (checkout.head !== header[1])
    throw new Error('Archive checkout HEAD changed during observation');
  return {
    checkout,
    repository: {
      id: root,
      path: root,
      name: path.basename(root),
      remoteIdentity: checkout.remoteIdentity,
      branch: checkout.branch,
      head: checkout.head,
      worktree: worktreeSummary(status.stdout.slice(header[0].length)),
    },
  };
}

// Isolation selection only needs ownership. Binding later reads the live HEAD,
// branch and remote identity once, including any changes since selection.
export async function isLinkedCheckout(checkoutPath: string): Promise<boolean> {
  const identity = await git(checkoutPath, [
    'rev-parse',
    '--path-format=absolute',
    '--git-dir',
    '--git-common-dir',
  ]);
  const [directory, common, ...extra] = identity?.split(/\r?\n/u) ?? [];
  if (!directory || !common || extra.length)
    throw new Error('Cannot resolve Git checkout ownership');
  return path.resolve(directory).toLowerCase() !== path.resolve(common).toLowerCase();
}

export async function inspectExecutionCheckout(
  checkoutPath: string,
  observedBranch?: string,
  registeredOrigin?: string | null,
): Promise<ExecutionCheckoutFacts> {
  const resolved = await realpath(checkoutPath);
  const [identity, remote] = await Promise.all([
    git(resolved, [
      'rev-parse',
      '--path-format=absolute',
      '--show-toplevel',
      '--git-dir',
      '--git-common-dir',
      'HEAD',
      ...(observedBranch ? [] : ['--symbolic-full-name', 'HEAD']),
    ]),
    registeredOrigin === undefined ? git(resolved, ['remote', 'get-url', 'origin'], true) : null,
  ]);
  const [topLevel, gitDirectory, commonDirectory, head, ...extra] = identity?.split(/\r?\n/u) ?? [];
  const ref = observedBranch ? undefined : extra.shift();
  const branch = observedBranch ?? (ref?.startsWith('refs/heads/') ? ref.slice(11) : undefined);
  if (!topLevel || path.resolve(topLevel).toLowerCase() !== resolved.toLowerCase()) {
    throw new Error(`Execution checkout is not a Git repository root: ${checkoutPath}`);
  }
  if (
    !branch ||
    !head ||
    !gitDirectory ||
    !commonDirectory ||
    extra.length ||
    !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(head)
  ) {
    throw new Error(
      `Execution checkout requires branch, HEAD, and Git ownership facts: ${checkoutPath}`,
    );
  }
  const normalizedGitDirectory = path.resolve(gitDirectory);
  const normalizedCommonDirectory = path.resolve(commonDirectory);
  const linked = normalizedGitDirectory.toLowerCase() !== normalizedCommonDirectory.toLowerCase();
  return {
    checkoutPath: resolved,
    branch,
    head,
    remoteIdentity:
      registeredOrigin !== undefined
        ? registeredOrigin
        : remote
          ? normalizeRemoteIdentity(remote)
          : null,
    gitDirectory: normalizedGitDirectory,
    commonDirectory: normalizedCommonDirectory,
    worktreeId: linked ? path.basename(normalizedGitDirectory) : null,
  };
}

export async function isExecutionRevisionAncestor(
  checkoutPath: string,
  ancestor: string,
  descendant: string,
): Promise<boolean> {
  try {
    await execFileAsync(
      'git',
      ['--no-replace-objects', 'merge-base', '--is-ancestor', ancestor, descendant],
      {
        cwd: checkoutPath,
        windowsHide: true,
      },
    );
    return true;
  } catch (error) {
    const exitCode =
      error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'number'
        ? (error as { code: number }).code
        : null;
    if (exitCode === 1) return false;
    throw new Error(`Cannot establish Git ancestry for execution checkout: ${checkoutPath}`, {
      cause: error,
    });
  }
}
