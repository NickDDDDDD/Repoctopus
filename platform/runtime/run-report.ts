import { randomUUID } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { formatIssueReport, type LocalSource } from '../../domains/trajectory/issue-report.js';
import { atomicWriteText } from '../filesystem/atomic-write.js';
import { readFileRaceSafe, RaceSafeReadError } from '../filesystem/race-safe-read.js';
import { execute } from '../process/execute.js';
import { PRODUCT_VERSION } from '../product/version.js';
import { runPaths } from './paths.js';

async function exists(file: string): Promise<boolean> {
  try {
    await lstat(file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

async function checkRunDirectory(workspace: string, root: string) {
  for (const directory of [path.join(workspace, '.repoctopus'), path.dirname(root), root]) {
    const stat = await lstat(directory);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      path.relative(directory, await realpath(directory))
    )
      throw new Error('Unsafe Run directory');
  }
}

async function readSource(file: string, verify: () => Promise<void>): Promise<LocalSource> {
  try {
    const { bytes } = await readFileRaceSafe(file, 16 * 1024 * 1024, { verify });
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { problem: '缺失' };
    if (error instanceof RaceSafeReadError && error.reason === 'too-large')
      return { problem: '超过读取上限' };
    return { problem: '读取失败或已变动' };
  }
}

async function assertIgnored(workspace: string, relative: string) {
  // A multi-repository workspace may itself be outside Git. Check every ancestor,
  // including linked worktrees (.git files). Never interpret a Git failure as ignored.
  if (process.env.GIT_DIR || process.env.GIT_WORK_TREE || process.env.GIT_INDEX_FILE)
    throw new Error('Ambiguous Git context');
  for (let dir = path.dirname(path.join(workspace, relative)); ; dir = path.dirname(dir)) {
    if (await exists(path.join(dir, '.git'))) {
      if (dir !== workspace && dir.startsWith(workspace + path.sep))
        throw new Error('Nested repository');
      break;
    }
    if (dir === path.dirname(dir)) return;
  }
  // check-ignore without --no-index also rejects an already tracked file.
  await execute('git', ['check-ignore', '--quiet', '--', relative], { cwd: workspace });
}

// FileRuntimeStore.load* performs journal recovery. A report must leave the scene intact.
export async function exportRunReport(directory: string, runId: string): Promise<string> {
  const relative = '.repoctopus/diagnostics/run-' + randomUUID() + '.md';
  let workspace: string;
  let report: string;
  try {
    workspace = await realpath(directory);
    const paths = runPaths(workspace, runId);
    const verify = () => checkRunDirectory(workspace, paths.root);
    await verify();
    const pending = await exists(paths.transitionJournal);
    const state = await readSource(paths.run, verify);
    const checkpoint = await readSource(paths.checkpoint, verify);
    const trajectory = await readSource(paths.trajectory, verify);
    await verify();
    report = formatIssueReport({
      runId,
      state,
      checkpoint,
      trajectory,
      pending: pending || (await exists(paths.transitionJournal)),
      cli: PRODUCT_VERSION,
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
    });
  } catch {
    throw new Error('Run unavailable. Check the Workspace, exact Run ID and local Run files.');
  }
  try {
    const verifyIgnored = () => assertIgnored(workspace, relative);
    await atomicWriteText(path.join(workspace, relative), report, {
      containedRoot: workspace,
      exclusive: true,
      beforeTemporaryOpen: verifyIgnored,
      beforeCommit: verifyIgnored,
    });
  } catch {
    throw new Error(
      'Report not saved. Check that .repoctopus/diagnostics is a safe local directory, writable and ignored by Git.',
    );
  }
  return relative;
}
