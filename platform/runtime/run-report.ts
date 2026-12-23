import { randomUUID } from 'node:crypto';
import { lstat, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { changeAttempt, changeRunId } from '../../domains/change-lifecycle/host-workflow.js';
import { CHANGE_RUN_STATUSES } from '../../domains/change-lifecycle/transition.js';
import type { RunState } from '../../domains/engine/types.js';
import { parseSharedProjectConfig } from '../../domains/project-configuration/config.js';
import type { Checkpoint } from '../../domains/trajectory/types.js';
import { allowed, DIAGNOSTIC_PHASES } from '../../domains/trajectory/diagnostic-facts.js';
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

export interface ReportCandidate {
  runId: string;
  changeId: string | null;
  phase: (typeof DIAGNOSTIC_PHASES)[number] | null;
  status: (typeof CHANGE_RUN_STATUSES)[number] | null;
  updatedAt: string | null;
  decision: boolean;
  incomplete: boolean;
}

const historical = new Set(['completed', 'failed', 'manually_ended', 'migration_required']);

function readRecord(source: LocalSource): Partial<RunState & Checkpoint> | undefined {
  if ('problem' in source) return;
  try {
    const record = JSON.parse(source.text) as Partial<RunState & Checkpoint> | null;
    return record?.schemaVersion === 1 ? record : undefined;
  } catch {
    return;
  }
}

// Only the local picker receives these labels. Never pass them to the Markdown renderer.
async function reportCandidate(
  workspace: string,
  workspaceId: string | undefined,
  runId: string,
): Promise<ReportCandidate | undefined> {
  const paths = runPaths(workspace, runId);
  const verify = () => checkRunDirectory(workspace, paths.root);
  await verify();
  const state = readRecord(await readSource(paths.run, verify));
  const snapshot = state ?? readRecord(await readSource(paths.checkpoint, verify));
  if (!snapshot || snapshot.runId !== runId) return;
  const lifecycle = snapshot.changeLifecycle;
  const identity = lifecycle?.identity;
  if (identity || runId.startsWith('change-')) {
    if (
      !identity ||
      identity.runId !== runId ||
      typeof identity.workspaceId !== 'string' ||
      typeof identity.changeId !== 'string' ||
      (workspaceId && identity.workspaceId !== workspaceId) ||
      !changeAttempt(changeRunId(identity), runId)
    )
      return;
  }
  const name = identity?.changeId;
  const time = state?.updatedAt ?? snapshot.createdAt;
  const status = allowed(state ? state.status : snapshot.runStatus, CHANGE_RUN_STATUSES);
  const incomplete = !state || !status || (await exists(paths.transitionJournal));
  return {
    runId,
    changeId: name && /^[\p{L}\p{N}_. -]{1,128}$/u.test(name) ? name : null,
    phase: allowed(lifecycle?.phase, DIAGNOSTIC_PHASES),
    status,
    decision:
      !incomplete &&
      !state.reconciliationRequired &&
      status === 'waiting' &&
      lifecycle?.waitCondition?.kind === 'human-decision',
    updatedAt:
      typeof time === 'string' && Number.isFinite(Date.parse(time))
        ? new Date(time).toISOString()
        : null,
    incomplete,
  };
}

// Continuation discovery intentionally hides terminal Runs. Diagnostics must retain them
// without ever returning a resume command or reading a private execution packet.
export async function discoverReportRuns(directory: string) {
  const workspace = await realpath(directory);
  const root = path.join(workspace, '.repoctopus', 'runs');
  const candidates: ReportCandidate[] = [];
  let skipped = 0;
  for (const dir of [path.dirname(root), root]) {
    if (!(await exists(dir))) return { candidates, skipped };
    const info = await lstat(dir);
    if (!info.isDirectory() || info.isSymbolicLink() || path.relative(dir, await realpath(dir)))
      throw new Error('Unsafe Run discovery directory');
  }
  // A broken private local.yaml must not disable the shared Workspace identity check.
  const sharedFile = path.join(workspace, 'repoctopus.yaml');
  const configured = await exists(sharedFile);
  let workspaceId: string | undefined;
  if (configured) {
    try {
      const { bytes } = await readFileRaceSafe(sharedFile, 4 * 1024 * 1024);
      workspaceId = parseSharedProjectConfig(parse(bytes.toString('utf8'))).workspace.id;
    } catch {
      // Keep manual diagnosis available when the shared configuration itself is damaged.
    }
  }
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const candidate = entry.isDirectory()
      ? await reportCandidate(workspace, workspaceId, entry.name).catch(() => undefined)
      : undefined;
    if (!candidate) skipped++;
    else candidates.push(candidate);
  }
  candidates.sort(
    (a, b) =>
      Number(historical.has(a.status ?? '')) - Number(historical.has(b.status ?? '')) ||
      (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') ||
      a.runId.localeCompare(b.runId),
  );
  const active = candidates.filter((c) => !historical.has(c.status ?? ''));
  const single =
    active.length === 1 &&
    !skipped &&
    (!configured || workspaceId) &&
    !candidates.some((c) => c.incomplete)
      ? active[0]
      : undefined;
  return { candidates, skipped, single };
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
