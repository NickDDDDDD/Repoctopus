import { authorizedArchiveWork } from '../services/authorized-archive.js';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { parseArguments } from '../app/cli/arguments.js';
import { hostStep } from '../app/cli/host-step.js';
import { advanceTasks } from '../app/cli/task-advance.js';
import { readJsonFile, taskInput } from '../app/cli/task-input.js';
import { taskOutcome, taskResultStep } from '../app/cli/task-handoff.js';
import {
  candidateFromReport,
  assertCandidateChecks,
} from '../domains/change-lifecycle/task-acceptance.js';
import { outcomeStep } from '../app/cli/task-templates.js';
import { parseSpecificationTasks } from '../domains/specification/tasks.js';
import { assertVerificationReview } from '../domains/change-lifecycle/verification-review.js';
import { classifyWorkContinuation } from '../domains/change-lifecycle/continuation.js';
import type { RunStatusView } from '../domains/runtime/types.js';
import type { ExternalWorkClaimResult } from '../services/managed-work-executor.js';
import { removeTemporaryDirectory, temporaryDirectory } from './helpers/fixtures.js';

const executeCommand = vi.hoisted(() =>
  vi.fn<(command: string, input: unknown) => Promise<unknown>>(),
);
vi.mock('../app/boot/bootstrap.js', () => ({
  bootProjectComposition: () => ({
    context: { commandRouter: { execute: executeCommand } },
    close: async () => {},
  }),
}));
vi.mock('../app/cli/worktree.js', () => ({
  withManagedWorkspace: (_parsed: unknown, dispatch: () => Promise<unknown>) => dispatch(),
}));

const { tasks } = parseSpecificationTasks(
  'repair',
  '- [ ] 1.1 检查路径\n  **Acceptance:** 中文路径可用; 保留空格\n',
);
const acceptanceIds = tasks[0]!.acceptanceCriteria.map((c) => c.acceptanceId);
const candidate = {
  implementationRunnerId: 'builder',
  taskIds: ['1.1'],
  commits: [{ repositoryId: 'web', head: 'a'.repeat(40) }],
  checks: [{ name: '路径 测试', result: 'passed', note: '路径完整', acceptanceIds }],
};
const inputDigest = 'sha256:' + '1'.repeat(64);
function view(phase: string, status?: string, outcome = 'succeeded') {
  const kind = phase === 'verify' ? 'evidence.verify' : 'specification.close';
  const currentWork =
    phase === 'verify' || (phase === 'archive' && status)
      ? { kind, workId: kind, checkEpoch: 3, capabilities: ['repository.read'] }
      : null;
  const execution = status && {
    schemaVersion: 3,
    status,
    executionChainId: 'execution-chain:' + inputDigest,
    retryPolicy: 'idempotent',
    workId: kind,
    checkEpoch: 3,
    attempt: 1,
    hostInvocation: { invocationId: 'invocation' },
    ...(['validated', 'outcome'].includes(status)
      ? {
          receiptId: 'receipt',
          actionOutcome: { status: outcome },
          hostOutcome: { status: outcome, invocationId: 'invocation' },
        }
      : {}),
  };
  const lifecycle = {
    phase,
    currentWork,
    protocol: 'tasks-v1',
    status: 'running',
    identity: { changeId: 'repair', runId: 'r' },
    revision: 2,
    checkEpoch: 3,
    tasks,
    scope: {
      requireIndependentReview: true,
      binding: { repositories: [{ repositoryId: 'web', branch: 'fix' }] },
      writeScopes: [],
    },
    evidence: { latestAttemptId: 'evidence-1' },
    nextActions: phase === 'archive' && !currentWork ? [{ id: 'archive.prepare' }] : [],
  };
  return {
    state: {
      runId: 'r',
      workExecution: execution,
      trigger: { facts: { plannedIsolation: 'branch', repositoryIds: ['web'] } },
    },
    changeLifecycle: lifecycle,
    continuation: classifyWorkContinuation({
      runStatus: 'running',
      lifecycle,
      execution,
    } as unknown as Parameters<typeof classifyWorkContinuation>[0]),
  } as unknown as RunStatusView;
}

it('drives the CLI with a real argument file, collects missing options, and never publishes automatically', async () => {
  const root = await temporaryDirectory('rp-cli-');
  const argv = process.argv;
  const exitCode = process.exitCode;
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    process.argv = [process.execPath, 'repoctopus', '--help'];
    const { main } = await import('../app/cli/main.js');
    expect(await main(['run', 'work-outcome', '--json'])).toBe(1);
    expect(stderr.mock.calls.at(-1)?.[0]).toMatch(
      /--run.*--status.*--submission-id.*--invocation-id.*--host-id.*--packet-digest.*--summary/,
    );
    expect(await main(['spec', 'create', '--change', 'repair', '--mode', 'hotfix', '--json'])).toBe(
      1,
    );
    expect(executeCommand).not.toHaveBeenCalled();
    expect(
      await main([
        'spec',
        'create',
        '--change',
        'repair',
        '--mode',
        'hotfix',
        '--no-spec-change',
        '--json',
      ]),
    ).toBe(1);
    expect(
      await main([
        'run',
        'start',
        '--change',
        'repair',
        '--target',
        'main',
        '--mode',
        'hotfix',
        '--json',
      ]),
    ).toBe(1);
    expect(executeCommand).not.toHaveBeenCalled();
    executeCommand.mockResolvedValueOnce({ schemaName: 'spec-driven' });
    expect(await main(['spec', 'create', '--change', 'repair', '--json'])).toBe(0);
    expect(executeCommand).toHaveBeenCalledWith('specification.create', { changeId: 'repair' });
    const waiting = view('shape');
    waiting.changeLifecycle!.status = 'waiting';
    waiting.changeLifecycle!.waitCondition = { kind: 'human-decision' } as NonNullable<
      typeof waiting.changeLifecycle
    >['waitCondition'];
    const pending = {
      status: 'pending',
      currentRequest: true,
      requiresSubmission: true,
      presentation: { messageMarkdown: 'Review the plan' },
      responseTemplate: { decision: null },
    };
    executeCommand.mockClear().mockResolvedValueOnce(waiting).mockResolvedValueOnce(pending);
    expect(await main(['run', 'next', '--run', 'r', '--auto', '--json'])).toBe(0);
    expect(executeCommand.mock.calls.map(([command]) => command)).toEqual([
      'run.status',
      'run.decision',
    ]);
    expect(JSON.parse(String(stdout.mock.calls.at(-1)?.[0]))).toMatchObject({
      result: {
        decision: pending,
        hostStep: {
          kind: 'decision',
          argv: null,
          requiredInputs: ['human-decision'],
          instruction: expect.stringContaining('response.json') as unknown,
        },
      },
    });
    executeCommand
      .mockClear()
      .mockResolvedValueOnce(waiting)
      .mockResolvedValueOnce({
        status: 'accepted',
        currentRequest: true,
        requiresSubmission: false,
      })
      .mockResolvedValueOnce({ value: view('build'), diagnostics: [] });
    expect(await main(['run', 'next', '--run', 'r', '--auto', '--json'])).toBe(0);
    expect(executeCommand.mock.calls.map(([command]) => command)).toEqual([
      'run.status',
      'run.decision',
      'run.next',
    ]);
    expect(JSON.parse(String(stdout.mock.calls.at(-1)?.[0]))).toMatchObject({
      result: { hostStep: { kind: 'candidate' } },
    });
    const file = path.join(root, '本次 验收.json');
    const args = path.join(root, '命令 参数.json');
    const review = {
      schemaVersion: 1,
      kind: 'verification-review',
      inputDigest,
      entries: acceptanceIds.map((acceptanceId) => ({
        acceptanceId,
        status: 'passed',
        evidenceRef: '路径 测试',
      })),
    };
    await writeFile(file, '\uFEFF' + JSON.stringify(review));
    await writeFile(
      args,
      '\uFEFF' +
        JSON.stringify([
          'run',
          'work-outcome',
          '--run',
          'r',
          '--status',
          'succeeded',
          '--submission-id',
          's1',
          '--invocation-id',
          'invocation',
          '--host-id',
          'host',
          '--packet-digest',
          inputDigest,
          '--summary',
          '检查 完成',
          '--consumed-layers',
          inputDigest,
          '--result-file',
          file,
          '--auto',
          '--json',
        ]),
    );
    executeCommand
      .mockClear()
      .mockResolvedValueOnce({ executionAcquired: true, acceptance: { accepted: true } })
      .mockResolvedValueOnce(view('verify', 'outcome'))
      .mockResolvedValueOnce({ value: view('archive'), diagnostics: [] });
    expect(await main(['--args-file', args])).toBe(0);
    expect(executeCommand.mock.calls.map(([command]) => command)).toEqual([
      'run.work.outcome',
      'run.status',
      'run.next',
    ]);
    expect(executeCommand.mock.calls[0]?.[1]).toMatchObject({
      summary: '检查 完成',
      result: review,
    });
    expect(JSON.parse(String(stdout.mock.calls.at(-1)?.[0]))).toMatchObject({
      ok: true,
      result: { hostStep: { kind: 'archive-prepare' } },
    });
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
    process.argv = argv;
    process.exitCode = exitCode;
    await removeTemporaryDirectory(root);
  }
});

it('preserves UTF-8 BOM, Chinese, spaces and current Run identity in argv and JSON', async () => {
  const root = await temporaryDirectory('rp-task-input-');
  try {
    const file = path.join(root, '候选 结果.json');
    const argv = ['run', 'next', '--auto', '--candidate-file', file, '--run', 'r', '--json'];
    const args = path.join(root, '参数 文件.json');
    const payload = { runId: 'r', expectedRevision: 2, candidate };
    await writeFile(args, '\uFEFF' + JSON.stringify(argv));
    await writeFile(file, '\uFEFF' + JSON.stringify(payload));
    const parsed = parseArguments((await readJsonFile(args)) as string[]);
    expect(parsed.flags.get('auto')).toBe(true);
    const input = await readJsonFile(String(parsed.flags.get('candidate-file')));
    expect(taskInput(view('build'), 'candidate', input)).toEqual(payload);
    expect(() => taskInput(view('build'), 'candidate', { ...payload, runId: 'other' })).toThrow(
      /runId/,
    );
    await writeFile(file, Buffer.from([34, 255, 34]));
    await expect(readJsonFile(file)).rejects.toThrow();
  } finally {
    await removeTemporaryDirectory(root);
  }
});

it('lists missing fields together and uses one Shape and never implies passing checks', () => {
  expect(hostStep(view('shape'))).toMatchObject({
    schema: 'spec-driven',
    createSpecArgv: ['repoctopus', 'spec', 'create', '--change', 'repair', '--json'],
    resultTemplate: { isolation: 'branch', writeScopes: [] },
  });
  expect(() => taskInput(view('shape'), 'shape', {})).toThrow(/writeScopes.*constraints/);
  expect(hostStep(view('shape'))).not.toHaveProperty('resultTemplate.specBehaviorChanged');
  expect(hostStep(view('shape'), true)).toMatchObject({
    inputSchema: { required: ['writeScopes', 'constraints'] },
  });
  expect(hostStep(view('build'), true)).toMatchObject({
    inputSchema: {
      properties: {
        expectedRevision: { const: 2 },
        checks: { items: { required: ['name', 'result', 'note'] } },
      },
    },
  });
  expect(hostStep(view('archive'), true)).toMatchObject({
    inputSchema: { properties: { schemaVersion: { const: 3 } } },
  });
  expect(() => taskInput(view('build'), 'candidate', {})).toThrow(
    /runId.*expectedRevision.*implementationRunnerId/,
  );
  expect(() => taskInput(view('build'), 'candidate', { candidate: {} })).toThrow(
    /expectedRevision.*implementationRunnerId.*taskIds.*commits/,
  );
  expect(hostStep(view('build'))).toMatchObject({
    currentTask: { taskId: tasks[0]!.taskId, title: tasks[0]!.title },
    resultTemplate: {
      expectedRevision: 2,
      implementationRunnerId: '<actual-builder-id>',
      summary: '<actual-implementation-summary>',
      checks: [],
    },
  });
});

it('binds the submit command and review to the acquired packet and actual candidate checks', () => {
  const claim = {
    executionAcquired: true,
    invocation: { invocationId: 'i', host: { id: 'host' } },
    packet: {
      claim: { runId: 'r' },
      identity: { packetDigest: inputDigest },
      work: { kind: 'evidence.verify', inputDigest },
      hostRequirement: { capabilities: [] },
      context: {
        layers: [{ kind: 'change-inputs', content: JSON.stringify({ tasks, candidate }) }],
      },
    },
  } as unknown as ExternalWorkClaimResult;
  const step = outcomeStep(claim)!;
  expect(step.argv).toEqual(
    expect.arrayContaining(['work-outcome', 'i', 'host', inputDigest, '--auto', '--result-file']),
  );
  if (!('resultTemplate' in step)) throw new Error('Missing review template');
  const review = step.resultTemplate;
  expect(() =>
    assertVerificationReview(review, inputDigest, acceptanceIds, candidate.checks),
  ).toThrow(/passed/);
  review.entries.forEach((entry) => {
    entry.status = 'passed';
    Object.assign(entry, { reason: 'checked both paths' });
  });
  assertVerificationReview(review, inputDigest, acceptanceIds, candidate.checks);
  expect(
    outcomeStep({ ...claim, executionAcquired: false } as ExternalWorkClaimResult),
  ).toBeUndefined();
});

it('resumes a timed-out submission, settles once, and stops before preparing Archive', async () => {
  const execute = vi
    .fn()
    .mockResolvedValueOnce({ value: view('verify', 'outcome'), diagnostics: [] })
    .mockResolvedValueOnce({ value: view('archive'), diagnostics: [] });
  const settled = await advanceTasks(
    { execute },
    { value: view('verify', 'submitted'), diagnostics: [] },
  );
  expect(execute.mock.calls).toEqual([
    ['run.next', { runId: 'r' }],
    ['run.next', { runId: 'r' }],
  ]);
  expect(hostStep(settled.value)).toMatchObject({
    kind: 'archive-prepare',
    argv: [
      'repoctopus',
      'run',
      'archive-prepare',
      '--run',
      'r',
      '--evidence-attempt',
      'evidence-1',
      '--intent',
      'intent.json',
      '--json',
    ],
  });
  await advanceTasks({ execute }, settled);
  expect(execute).toHaveBeenCalledTimes(2);
});

it('does not loop on an unchanged checkpoint or reclaim a failed Verify', async () => {
  const failed = view('verify', 'outcome', 'failed');
  const execute = vi.fn().mockResolvedValue({ value: failed, diagnostics: [] });
  expect(hostStep(failed)?.kind).toBe('advance');
  await advanceTasks({ execute }, { value: failed, diagnostics: [] });
  expect(execute).toHaveBeenCalledTimes(1);
});

it('stops before new claims, unknown outcomes, approvals, legacy transitions and publishing', async () => {
  const execute = vi.fn();
  const legacy = view('verify', 'validated');
  delete legacy.changeLifecycle!.protocol;
  for (const value of [
    legacy,
    view('shape'),
    view('verify'),
    view('verify', 'invoking'),
    view('verify', 'unknown'),
    view('archive', 'outcome'),
  ])
    await advanceTasks({ execute }, { value, diagnostics: [] });
  expect(execute).not.toHaveBeenCalled();
  expect(hostStep(view('verify'))).toMatchObject({
    kind: 'claim',
    attempt: 1,
    requireIndependentReview: true,
  });
  expect(hostStep(view('archive', 'outcome'))?.kind).toBe('archive-publish');
});

it('derives identities only from an explicit, complete coverage decision', () => {
  const report = {
    implementationRunnerId: 'builder',
    checks: [{ name: '路径 测试', result: 'passed' as const, note: '路径完整', covers: [1, 2] }],
  };
  const compact = { ...report, runId: 'r', expectedRevision: 2 };
  expect(taskInput(view('build'), 'candidate', compact)).toEqual(compact);
  expect(() => taskInput(view('build'), 'candidate', { ...compact, candidate })).toThrow();
  expect(() =>
    taskInput(view('build'), 'candidate', { ...compact, implementationRunnerId: undefined }),
  ).toThrow();
  expect(candidateFromReport(tasks, report, candidate.commits)).toEqual(candidate);
  const check = report.checks[0]!;
  const make = (covers: number[]) =>
    candidateFromReport(tasks, { checks: [{ ...check, covers }] }, candidate.commits);
  for (const covers of [[], [0], [1, 3], [1, 1]])
    expect(() => assertCandidateChecks(tasks, make(covers))).toThrow();
  const single = parseSpecificationTasks('one', '- [ ] 1.1 Test a single output.').tasks;
  for (const result of ['passed', 'failed', 'unknown'] as const) {
    const resolved = candidateFromReport(
      single,
      { checks: [{ name: 'check', note: 'observed', result }] },
      candidate.commits,
    );
    assertCandidateChecks(single, resolved);
  }
});

it('binds compact reports to the actual runner, active task, skills and review evidence', async () => {
  const executor = {
    actorId: 'user',
    source: 'cli' as const,
    runnerId: 'reviewer',
    authenticated: true,
  };
  const invocation = {
    invocationId: 'invocation',
    host: { id: 'external:cli:reviewer' },
    packet: { packetDigest: inputDigest },
  };
  const packet = {
    claim: { runId: 'r' },
    work: { kind: 'evidence.verify', inputDigest },
    hostRequirement: { capabilities: [] },
    context: {
      layers: [
        { kind: 'change-inputs', content: JSON.stringify({ tasks, candidate }) },
        { kind: 'action-skill', digest: inputDigest },
      ],
    },
  };
  const claim = {
    packet,
    invocation,
    executionAcquired: true,
  } as unknown as ExternalWorkClaimResult;
  const step = taskResultStep(claim, 'reviewer')!;
  expect(step.argv).not.toContain('--packet-digest');
  expect(step.resultTemplate.skillsRead).toBe(false);
  expect(step).not.toHaveProperty('inputSchema');
  expect(taskResultStep(claim, 'reviewer', true)!.inputSchema).toMatchObject({
    properties: { action: { const: 'invocation' } },
    then: { required: ['entries'], properties: { entries: { minItems: 2, maxItems: 2 } } },
  });
  const result = {
    ...step.resultTemplate,
    skillsRead: true,
    status: 'succeeded',
    summary: 'reviewed both',
    entries: step.resultTemplate.entries!.map((entry) => ({
      ...entry,
      status: 'passed',
      reason: 'checked actual code',
    })),
  };
  const status = view('verify', 'invoking');
  Object.assign(status.state.workExecution!.hostInvocation!, invocation);
  const router = { execute: vi.fn().mockResolvedValue(packet) };
  const submit = (overrides = {}) =>
    taskOutcome(router, status, executor, { ...result, ...overrides });
  await expect(submit({ action: 'stale' })).rejects.toThrow(/Stale/);
  expect(router.execute).not.toHaveBeenCalled();
  await expect(submit({ skillsRead: false })).rejects.toThrow(/skillsRead/);
  await expect(submit({ entries: result.entries.slice(0, 1) })).rejects.toThrow();
  await expect(
    submit({ entries: result.entries.map((e) => ({ ...e, reason: '' })) }),
  ).rejects.toThrow(/reason/);
  await expect(
    submit({ entries: result.entries.map((e) => ({ ...e, status: 'unknown' })) }),
  ).rejects.toThrow(/passed/);
  const first = await submit();
  expect(router.execute).toHaveBeenCalledWith(
    'run.work.content',
    expect.objectContaining({ executor, invocationId: 'invocation' }),
  );
  expect(first).toMatchObject({
    consumedLayerDigests: [inputDigest],
    result: { inputDigest, entries: acceptanceIds.map((acceptanceId) => ({ acceptanceId })) },
  });
  expect(await submit()).toEqual(first);
  expect(await submit({ status: 'failed' })).not.toHaveProperty('result');
  router.execute.mockRejectedValueOnce(new Error('Wrong runner'));
  await expect(submit()).rejects.toThrow(/Wrong runner/);
  status.state.workExecution!.status = 'submitted';
  await expect(submit()).rejects.toThrow(/inactive/);
});

it('keeps details read-only and corrects invalid fields on the original command without writing', async () => {
  const root = await temporaryDirectory('rp-cli-correction-');
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const saved = process.argv;
  const exit = process.exitCode;
  try {
    process.argv = [process.execPath, 'repoctopus', '--help'];
    const { main } = await import('../app/cli/main.js');
    const next = ['run', 'next', '--run', 'r', '--json'];
    const last = (ok = true) =>
      JSON.parse(String((ok ? stdout : stderr).mock.calls.at(-1)?.[0])) as unknown;
    executeCommand.mockReset();
    for (const args of [
      ['--auto'],
      ['--candidate-file', 'a'],
      ['--host-capabilities', 'read'],
      ['--task-result', 'a'],
      ['--shape-file', 'a'],
      ['--checkout', 'a'],
    ]) {
      expect(await main([...next, '--details', ...args])).toBe(1);
    }
    expect(executeCommand).not.toHaveBeenCalled();
    const build = view('build');
    executeCommand.mockResolvedValue(build);
    expect(await main([...next, '--details'])).toBe(0);
    expect(last()).toMatchObject({
      result: {
        hostStep: {
          kind: 'candidate',
          inputSchema: { properties: { expectedRevision: { const: 2 } } },
        },
      },
    });
    expect(await main([...next, '--auto'])).toBe(0);
    expect(JSON.stringify(last())).not.toMatch(
      /inputSchema|taskRevision|workExecution|trigger|sha256:/,
    );
    expect(last()).toMatchObject({
      result: {
        detailsArgv: ['repoctopus', 'run', 'next', '--run', 'r', '--details', '--json'],
        hostStep: {
          resultTemplate: {
            summary: '<actual-implementation-summary>',
            checks: [],
          },
        },
      },
    });
    expect(await main(['run', 'next', '--run', 'r', '--auto'])).toBe(0);
    expect(String(stdout.mock.calls.at(-1)?.[0])).toContain('<actual-implementation-summary>');
    const input = path.join(root, '修正.json');
    const submit = [...next, '--candidate-file', input, '--auto'];
    const invalid = {
      runId: 'r',
      expectedRevision: 2,
      implementationRunnerId: 'builder',
      checks: [
        { name: 'lint', result: 'ok', note: '<actual-observation>', covers: [1] },
        { name: '<check-name>', result: 'passed', note: 'valid', covers: [2] },
      ],
    };
    await writeFile(input, JSON.stringify(invalid));
    expect(await main(submit)).toBe(1);
    expect(last(false)).toMatchObject({
      ok: false,
      runId: 'r',
      result: {
        status: 'needs-correction',
        errors: [
          {
            path: 'checks[0].result',
            allowed: ['passed', 'failed', 'unknown', 'not-run', 'timeout'],
          },
          { path: 'checks[0].note' },
          { path: 'checks[1].name' },
        ],
        hostStep: { kind: 'correct', argv: ['repoctopus', ...submit] },
      },
    });
    await writeFile(input, JSON.stringify({ ...invalid, expectedRevision: 1 }));
    expect(await main(submit)).toBe(1);
    expect(last(false)).toMatchObject({ ok: false, result: null });
    expect(executeCommand.mock.calls.every(([name]) => name === 'run.status')).toBe(true);
    const waiting = view('shape');
    waiting.changeLifecycle!.status = 'waiting';
    waiting.changeLifecycle!.waitCondition = { kind: 'human-decision' } as NonNullable<
      typeof waiting.changeLifecycle
    >['waitCondition'];
    executeCommand.mockReset().mockResolvedValueOnce(waiting).mockResolvedValueOnce({
      status: 'accepted',
      currentRequest: true,
      requiresSubmission: false,
    });
    expect(await main([...next, '--details'])).toBe(0);
    expect(executeCommand.mock.calls.map(([name]) => name)).toEqual(['run.status', 'run.decision']);
    const active = view('verify', 'invoking');
    Object.assign(active.state.workExecution!.hostInvocation!, {
      invocationId: 'active-action',
      host: { id: 'external:cli:test' },
      packet: { packetDigest: inputDigest },
    });
    const packet = {
      claim: { runId: 'r' },
      work: { kind: 'evidence.verify', inputDigest },
      hostRequirement: { capabilities: [] },
      context: {
        layers: [{ kind: 'change-inputs', content: JSON.stringify({ tasks, candidate }) }],
      },
    };
    executeCommand
      .mockReset()
      .mockImplementation((name) => Promise.resolve(name === 'run.status' ? active : packet));
    expect(await main([...next, '--details'])).toBe(1);
    expect(await main([...next, '--details', '--runner', 'test'])).toBe(0);
    expect(last()).toMatchObject({
      result: {
        executionAcquired: false,
        hostStep: {
          inputSchema: { properties: { action: { const: 'active-action' } } },
          resultTemplate: { action: 'active-action' },
        },
      },
    });
    await writeFile(
      input,
      JSON.stringify({
        action: 'active-action',
        status: 'ok',
        summary: '<actual-summary>',
        skillsRead: false,
      }),
    );
    expect(await main([...next, '--runner', 'test', '--task-result', input, '--auto'])).toBe(1);
    expect(last(false)).toMatchObject({
      result: { status: 'needs-correction', errors: [{ path: 'status' }, { path: 'summary' }] },
    });
    expect(executeCommand.mock.calls.map(([name]) => name)).toEqual([
      'run.status',
      'run.status',
      'run.work.content',
      'run.status',
      'run.work.content',
    ]);
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
    process.argv = saved;
    process.exitCode = exit;
    await removeTemporaryDirectory(root);
  }
});

it('routes only the matching unresolved built-in publication to its journal', () => {
  const preview = view('archive');
  const actionSkill = { name: 'repoctopus-publish-branches', provider: 'repoctopus-lifecycle' };
  const work = {
    kind: 'delivery.publish',
    workId: 'publish',
    checkEpoch: 3,
    actionSkill,
    augmentationSkills: [],
    capabilities: ['git.publish'],
    skillComposition: {
      workKind: 'delivery.publish',
      layers: [{ role: 'action', origin: 'builtin', skill: actionSkill }],
    },
  };
  Object.assign(preview.changeLifecycle!, {
    currentWork: work,
    verificationInput: { schemaVersion: 'host-review-v1' },
    hostReview: { id: 'review' },
    archiveDeliveryInput: { digest: 'bound', evidenceBundleId: 'review' },
    specificationClosure: { status: 'closed' },
  });
  Object.assign(preview.state, { status: 'running', changeLifecycle: preview.changeLifecycle });
  Object.assign(preview.continuation!, {
    continuation: 'reconcile',
    reason: 'external-result-unknown',
    workId: 'publish',
    checkEpoch: 3,
  });
  expect(hostStep(preview)).toMatchObject({
    kind: 'archive-publish',
    reason: 'external-result-unknown',
  });
  Object.assign(preview.continuation!, { checkEpoch: 2 });
  expect(hostStep(preview)?.kind).toBe('reconcile');
});

it('only offers bound publication for reviewed tasks and leaves custom or unresolved work alone', () => {
  const preview = view('archive');
  Object.assign(preview.changeLifecycle!, { candidate });
  expect(hostStep(preview)).toMatchObject({
    authorizedArgv: [
      'repoctopus',
      'run',
      'archive',
      '--run',
      'r',
      '--intent',
      'intent.json',
      '--confirm-publish',
      '2',
      '--json',
    ],
  });
  const work = {
    kind: 'specification.close',
    actionSkill: { provider: 'repoctopus-lifecycle', name: 'repoctopus-archive-change' },
    augmentationSkills: [],
    capabilities: ['repository.read', 'specification.write'],
  };
  const builtin = {
    ...work,
    workId: 'close',
    inputDigest: 'bound',
    checkEpoch: 1,
    skillComposition: {
      workKind: work.kind,
      layers: [{ role: 'action', origin: 'builtin', skill: work.actionSkill }],
    },
  };
  const allowed = (change: object, status: object = {}) => {
    const lifecycle = {
      ...preview.changeLifecycle!,
      currentWork: { ...builtin, ...change },
      archiveDeliveryInput: { digest: 'bound' },
    };
    const state = {
      ...preview.state,
      status: 'running',
      changeLifecycle: lifecycle,
      ...status,
    } as unknown as typeof preview.state;
    return authorizedArchiveWork(
      state,
      'specification.close',
      'bound',
      state.changeLifecycle!.currentWork!,
    );
  };
  expect(allowed({})).toBe(true);
  for (const change of [
    { augmentationSkills: [{}] },
    { capabilities: ['mcp:custom'] },
    { actionSkill: { provider: 'custom', name: work.actionSkill.name } },
    { skillComposition: { ...builtin.skillComposition, mcpCapabilities: ['tool'] } },
  ])
    expect(allowed(change)).toBe(false);
  for (const status of ['unknown', 'invoking', 'submitted', 'validated'])
    expect(allowed({}, { workExecution: { status } })).toBe(false);
  expect(allowed({}, { reconciliationRequired: true })).toBe(false);
});
