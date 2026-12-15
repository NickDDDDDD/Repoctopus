import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { changeRunId } from '../../domains/change-lifecycle/host-workflow.js';
import { runPaths } from '../../platform/runtime/paths.js';
import type { ReportCandidate } from '../../platform/runtime/run-report.js';
import { temporaryDirectory, removeTemporaryDirectory } from '../helpers/fixtures.js';
import { runCli } from './cli.js';

const packageRoot = path.resolve(import.meta.dirname, '../..');
const cleanup: string[] = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map(removeTemporaryDirectory));
});

type Result =
  | { kind: 'report'; reportPath: string }
  | { kind: 'none' | 'choose'; candidates: ReportCandidate[]; skipped: number };

async function fixture() {
  const workspace = await temporaryDirectory('repoctopus picker ');
  cleanup.push(workspace);
  await writeFile(
    path.join(workspace, 'repoctopus.yaml'),
    JSON.stringify({
      apiVersion: 'repoctopus/v1alpha1',
      kind: 'RepoctopusWorkspace',
      workspace: { id: 'team', repositoryId: 'workspace' },
      repositories: [{ id: 'workspace', path: '.' }],
      profiles: [],
    }),
  );
  const add = async (
    changeId: string,
    status: string,
    phase: string,
    day = 1,
    workspaceId = 'team',
  ) => {
    const runId = changeRunId({ workspaceId, changeId });
    const files = runPaths(workspace, runId);
    await mkdir(files.root, { recursive: true });
    const updatedAt = new Date(Date.UTC(2026, 1, day)).toISOString();
    const changeLifecycle = {
      identity: { runId, workspaceId, changeId },
      phase,
      checkEpoch: 3,
      waitCondition:
        status === 'waiting' ? { kind: 'human-decision', reason: 'private note' } : null,
    };
    await writeFile(
      files.run,
      JSON.stringify({
        runId,
        schemaVersion: 1,
        stateVersion: 4,
        updatedAt,
        status,
        changeLifecycle,
        traceId: 'private-trace',
      }),
    );
    await writeFile(
      files.checkpoint,
      JSON.stringify({
        runId,
        schemaVersion: 1,
        stateVersion: 4,
        createdAt: updatedAt,
        runStatus: status,
        changeLifecycle,
      }),
    );
    return { runId, files };
  };
  const invoke = async (...args: string[]) => {
    const result = await runCli<Result>({
      packageRoot,
      cwd: workspace,
      args: ['run', 'diagnose', ...args],
    });
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/private note|private-trace|run resume|run next/);
    return result.result!;
  };
  const read = async (result: Result) => {
    if (result.kind !== 'report') throw new Error('Expected a report');
    return readFile(path.join(workspace, result.reportPath), 'utf8');
  };
  const noReport = async () =>
    expect(readdir(path.join(workspace, '.repoctopus/diagnostics'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  return { workspace, add, invoke, read, noReport };
}

it('handles an empty workspace without creating a Run or a report', async () => {
  const { workspace, invoke } = await fixture();
  expect(await invoke()).toEqual({ kind: 'none', skipped: 0, candidates: [] });
  expect(await readdir(workspace)).not.toContain('.repoctopus');
});

it('diagnoses one active Change even if a more recent historical Run exists, unless previewing', async () => {
  const { add, invoke, read, noReport } = await fixture();
  const active = await add('login-rework', 'blocked', 'verify');
  await add('later-failure', 'failed', 'build', 4);
  const preview = await invoke('--preview');
  expect(preview).toMatchObject({
    kind: 'choose',
    candidates: [{ runId: active.runId }, { status: 'failed' }],
  });
  await noReport();
  const report = await read(await invoke());
  expect(report).toContain('verify · blocked');
  expect(report).not.toMatch(/login-rework|later-failure|change-team/);
});

it('offers tasks with approval context and keeps selection bound to the original ID across reordering', async () => {
  const { add, invoke, read, noReport } = await fixture();
  await add('支付接口改造', 'running', 'build');
  const approval = await add('权限管理优化', 'waiting', 'design', 2);
  const result = await invoke();
  expect(result).toMatchObject({
    kind: 'choose',
    candidates: [
      {
        runId: approval.runId,
        changeId: '权限管理优化',
        phase: 'design',
        status: 'waiting',
        decision: true,
      },
      { changeId: '支付接口改造', phase: 'build', status: 'running', decision: false },
    ],
  });
  await noReport();
  if (result.kind !== 'choose') throw new Error('Expected a selection');
  await add('newer', 'running', 'open', 5);
  const selected = await read(await invoke('--run', result.candidates[0]!.runId));
  expect(selected).toContain('design · waiting');
  expect(selected).not.toMatch(/权限管理优化|支付接口改造|private note|newer/);
});

it('offers history newest first, even with a single failed Run, and never resumes it', async () => {
  const { add, invoke, read, noReport } = await fixture();
  const failed = await add('login-failed', 'failed', 'verify', 2);
  expect(await invoke()).toMatchObject({ kind: 'choose', candidates: [{ status: 'failed' }] });
  await add('completed', 'completed', 'archive', 3);
  await add('older', 'migration_required', 'design');
  expect(await invoke()).toMatchObject({
    kind: 'choose',
    candidates: [{ status: 'completed' }, { status: 'failed' }, { status: 'migration_required' }],
  });
  await noReport();
  expect(await read(await invoke('--run', failed.runId))).toContain('verify · failed');
});

it('keeps filtering by shared Workspace identity when personal configuration is damaged', async () => {
  const { workspace, add, invoke, noReport } = await fixture();
  await add('local-task', 'running', 'build');
  await add('unrelated', 'running', 'verify', 2, 'foreign');
  await writeFile(path.join(workspace, '.repoctopus/local.yaml'), '{');
  expect(await invoke()).toMatchObject({
    kind: 'choose',
    skipped: 1,
    candidates: [{ changeId: 'local-task' }],
  });
  await noReport();
});

it('skips foreign or linked Runs and avoids auto-selection when ownership or state is uncertain', async () => {
  const { workspace, add, invoke, noReport } = await fixture();
  const pending = await add('pending', 'waiting', 'design');
  await writeFile(pending.files.transitionJournal, 'uncommitted');
  await add('other', 'running', 'build', 1, 'foreign');
  await symlink(
    pending.files.root,
    path.join(workspace, '.repoctopus/runs/linked-run'),
    'junction',
  );
  const partial = await add('partial', 'running', 'verify', 3);
  await writeFile(partial.files.run, '{');
  const result = await invoke();
  expect(result).toMatchObject({
    kind: 'choose',
    skipped: 2,
    candidates: [
      { changeId: 'partial', incomplete: true },
      { changeId: 'pending', decision: false, incomplete: true },
    ],
  });
  expect(JSON.stringify(result)).not.toMatch(/foreign|linked-run|uncommitted/);
  expect(await readFile(pending.files.transitionJournal, 'utf8')).toBe('uncommitted');
  await noReport();
});
