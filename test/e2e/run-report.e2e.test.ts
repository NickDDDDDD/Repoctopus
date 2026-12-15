import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { exportRunReport } from '../../platform/runtime/run-report.js';
import {
  temporaryDirectory,
  removeTemporaryDirectory,
  createGitRepository,
} from '../helpers/fixtures.js';
import { runCli } from './cli.js';

const packageRoot = path.resolve(import.meta.dirname, '../..');
const runId = 'private-run-001';
const secret =
  '[private-user](https://private.invalid/token)\n# Injected heading\nBearer supersecret';
const cleanup: string[] = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map(removeTemporaryDirectory));
});

function event(sequence: number, type: string, data: object) {
  return JSON.stringify({
    schemaVersion: 1,
    runId,
    eventId: 'private-event-' + sequence,
    stateVersion: sequence,
    sequence,
    timestamp: new Date(sequence * 1000).toISOString(),
    type,
    data,
  });
}

async function fixture() {
  const root = await temporaryDirectory('repoctopus report ');
  cleanup.push(root);
  const workspace = await createGitRepository(root, 'private-repository');
  const run = path.join(workspace, '.repoctopus/runs', runId);
  await mkdir(run, { recursive: true });
  const base = { schemaVersion: 1, runId, stateVersion: 3 };
  const workId = 'private-work';
  await writeFile(path.join(workspace, '.gitignore'), '.repoctopus/\n');
  await writeFile(
    path.join(run, 'run.json'),
    JSON.stringify({
      ...base,
      status: 'blocked',
      workExecution: { workId, attempt: 2, status: 'submitted', claimToken: secret },
      acceptedEvidenceBundleIds: [secret],
      changeLifecycle: {
        phase: 'build',
        checkEpoch: 8,
        currentWork: { workId, kind: 'build.execute' },
        waitCondition: { kind: 'human-decision', reason: secret },
        blocker: { code: 'retry-exhausted', message: secret },
        buildProtocol: {
          status: 'active',
          strategy: { executionMode: 'autonomous', isolationIntent: 'worktree', tddMode: 'tdd' },
          plan: { packages: [secret, secret] },
          packageCompletions: [secret],
          invalidations: [],
          verifyRepair: {
            scope: { failedNodeIds: [secret], affectedPackageIds: [secret] },
            retained: [secret],
          },
        },
      },
    }),
  );
  const snapshot = JSON.parse(await readFile(path.join(run, 'run.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  await writeFile(
    path.join(run, 'checkpoint.json'),
    JSON.stringify({
      ...base,
      trajectoryOffset: 3,
      runStatus: snapshot.status,
      changeLifecycle: snapshot.changeLifecycle,
      workExecution: snapshot.workExecution,
      acceptedEvidenceBundleIds: snapshot.acceptedEvidenceBundleIds,
      skillUsageSnapshots: [],
    }),
  );
  const start = event(1, 'run.started', { runtimeVersion: '1.1.0', message: secret });
  const reject = event(2, 'work.outcome-rejected', { workId, reasonCode: secret });
  const repair = event(3, 'change.lifecycle.transitioned', {
    changeLifecycleTransition: {
      transitionId: 'verify.failed',
      from: { phase: 'verify', checkEpoch: 7 },
      to: { phase: 'build', status: 'running' },
      recovery: { reasonCode: 'implementation-failed', action: 'revise-implementation' },
    },
    verifyRepair: { attemptId: 'private-attempt', bundleId: 'private-bundle' },
    executionRetirement: { retiredWorkId: workId },
  });
  await writeFile(path.join(run, 'trajectory.jsonl'), [start, reject, repair, ''].join('\n'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: workspace, encoding: 'utf8' });
  const invoke = (...args: string[]) =>
    runCli<{ reportPath: string }>({
      packageRoot,
      cwd: workspace,
      args: ['run', 'diagnose', '--workspace', '.', ...args],
    });
  return { root, workspace, run, invoke, git };
}

it('exports a single offline Issue report without recovery, private strings, Git changes or overwrites', async () => {
  const { workspace, run, invoke, git } = await fixture();
  await writeFile(path.join(run, 'transition.json'), secret);
  const before = git('status', '--porcelain', '-uall');
  const snapshot = async () =>
    Promise.all((await readdir(run)).map((file) => readFile(path.join(run, file), 'utf8')));
  const original = await snapshot();
  const first = await invoke('--run', runId);
  expect(first.runId).toBeNull();
  expect(first.nextActions.join(' ')).toMatch(/review/i);
  const relative = first.result!.reportPath;
  expect(relative).toMatch(/^\.repoctopus\/diagnostics\/run-[a-f0-9-]+\.md$/);
  expect(git('check-ignore', '--', relative).trim()).toBe(relative);
  const report = await readFile(path.join(workspace, relative), 'utf8');
  for (const text of [
    '复现步骤',
    '预期表现',
    '实际表现',
    '启动时 Runtime：1.1.0',
    'build · blocked',
    'Work-1 · build.execute',
    'Work-1 · 第 2 次',
    'retry-exhausted',
    'human-decision · 未知',
    'autonomous · tdd · worktree',
    '工作包完成记录 1 / 2',
    '保留完成记录 1',
    '检查点序号 3',
    '未完成的状态转换',
    'verify.failed',
    'Attempt-1',
    'Gate-1',
  ])
    expect(report).toContain(text);
  expect(report).toMatch(/首个已知异常：.*work-rejected/);
  expect(JSON.stringify(first) + report).not.toMatch(
    /private|supersecret|Bearer|Injected|https?:|claimToken|[A-Z]:\\/i,
  );
  const second = await invoke('--run', runId);
  expect(second.result!.reportPath).not.toBe(relative);
  expect(await readFile(path.join(workspace, relative), 'utf8')).toBe(report);
  expect(await snapshot()).toEqual(original);
  expect(git('status', '--porcelain', '-uall')).toBe(before);
  expect(await readdir(path.join(workspace, '.repoctopus/diagnostics'))).toHaveLength(2);
});

it('marks partial coverage and ignores foreign, damaged and repeated events', async () => {
  const { workspace, run } = await fixture();
  const other = event(1, 'run.started', { runtimeVersion: '9.9.9' }).replace(
    runId,
    'private-other',
  );
  const repeated = event(2, 'work.outcome-rejected', {});
  await writeFile(
    path.join(run, 'trajectory.jsonl'),
    [
      other,
      'bad',
      repeated,
      repeated,
      ...Array.from({ length: 10 }, (_, i) => event(i + 3, 'wait.started', { reason: secret })),
    ].join('\n'),
  );
  const output = await exportRunReport(workspace, runId);
  const report = await readFile(path.join(workspace, output), 'utf8');
  for (const text of [
    '未确认轨迹起点',
    '序号不连续',
    '已跳过 3 条',
    '已截断',
    '检查点与状态或轨迹不一致',
  ])
    expect(report).toContain(text);
  expect(report).not.toMatch(/9\.9\.9|private|supersecret/);
  await writeFile(path.join(run, 'run.json'), '{');
  expect(
    await readFile(path.join(workspace, await exportRunReport(workspace, runId)), 'utf8'),
  ).toContain('Run损坏');
});

it('rejects missing, ambiguous and unsafe targets, identity mismatch and lost Git protection', async () => {
  const { workspace, run, invoke } = await fixture();
  await expect(invoke('--run')).rejects.toThrow(/--run/);
  await expect(invoke('--run=')).rejects.toThrow(/--run/);
  await expect(invoke('--preview=invalid')).rejects.toThrow(/--preview/);
  await expect(invoke('--preview', '--run', runId)).rejects.toThrow(/--preview/);
  for (const id of ['missing-run', '../private-run', 'bad'])
    await expect(exportRunReport(workspace, id)).rejects.toThrow(/Run unavailable/);
  await writeFile(path.join(workspace, '.gitignore'), '.repoctopus/runs/\n');
  await expect(invoke('--run', runId)).rejects.toThrow(/ignored by Git/);
  await writeFile(path.join(run, 'run.json'), JSON.stringify({ runId: 'foreign' }));
  await expect(exportRunReport(workspace, runId)).rejects.toThrow(/Run unavailable/);
  expect(await readdir(path.join(workspace, '.repoctopus/diagnostics'))).toEqual([]);
});

it('refuses linked output and input directories', async () => {
  const { root, workspace, run } = await fixture();
  const outside = path.join(root, 'outside');
  await mkdir(outside);
  await symlink(outside, path.join(workspace, '.repoctopus/diagnostics'), 'junction');
  await expect(exportRunReport(workspace, runId)).rejects.toThrow(/not saved/);
  expect(await readdir(outside)).toEqual([]);
  await symlink(run, path.join(workspace, '.repoctopus/runs/linked-run'), 'junction');
  await expect(exportRunReport(workspace, 'linked-run')).rejects.toThrow(/Run unavailable/);
});

it('does not rely on an outer ignore rule when the destination is a nested repository', async () => {
  const { workspace } = await fixture();
  const destination = path.join(workspace, '.repoctopus/diagnostics');
  await mkdir(destination);
  execFileSync('git', ['init', '--quiet'], { cwd: destination });
  await expect(exportRunReport(workspace, runId)).rejects.toThrow(/not saved/);
  expect(await readdir(destination)).toEqual(['.git']);
});

it('rejects repeated and empty event IDs before projecting failures', async () => {
  const { workspace, run } = await fixture();
  const lines = [
    event(1, 'run.started', {}),
    event(2, 'work.outcome-rejected', {}).replace('private-event-2', 'private-event-1'),
    event(3, 'work.outcome-rejected', {}).replace('private-event-3', ''),
  ];
  await writeFile(path.join(run, 'trajectory.jsonl'), lines.join('\n') + '\n');
  const report = await readFile(
    path.join(workspace, await exportRunReport(workspace, runId)),
    'utf8',
  );
  expect(report).toContain('有效轨迹：1 条');
  expect(report).toContain('已跳过 2 条');
  expect(report).toContain('首个已知异常：未观测到');
  expect(report).not.toContain('work-rejected');
});

it('compares lifecycle and status even at identical versions and offsets', async () => {
  const { workspace, run } = await fixture();
  const file = path.join(run, 'checkpoint.json');
  const saved = await readFile(file, 'utf8');
  const report = async () =>
    readFile(path.join(workspace, await exportRunReport(workspace, runId)), 'utf8');
  expect(await report()).toContain('数据缺口：未发现');
  for (const [key, value] of [
    ['phase', 'archive'],
    ['runStatus', 'completed'],
  ] as const) {
    const checkpoint = JSON.parse(saved) as {
      runStatus: string;
      changeLifecycle: { phase: string };
    };
    if (key === 'phase') checkpoint.changeLifecycle.phase = value;
    else checkpoint.runStatus = value;
    await writeFile(file, JSON.stringify(checkpoint));
    expect(await report()).toContain('检查点与状态或轨迹不一致');
  }
});
