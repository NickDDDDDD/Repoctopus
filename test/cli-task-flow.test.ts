import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { parseArguments } from '../app/cli/arguments.js';
import { taskContext, taskView } from '../app/cli/task-view.js';
import { hostStep } from '../app/cli/host-step.js';
import { advanceTasks } from '../app/cli/task-advance.js';
import { readJsonFile, taskInput } from '../app/cli/task-input.js';
import { taskOutcome, taskResultStep } from '../app/cli/task-handoff.js';
import {
  candidateFromReport,
  assertCandidateChecks,
} from '../domains/change-lifecycle/task-acceptance.js';
import { parseSpecificationTasks } from '../domains/specification/tasks.js';
import { classifyWorkContinuation } from '../domains/change-lifecycle/continuation.js';
import type { RunStatusView } from '../domains/runtime/types.js';
import type { ExternalWorkClaimResult } from '../services/managed-work-executor.js';
import { removeTemporaryDirectory, temporaryDirectory } from './helpers/fixtures.js';

const executeCommand = vi.hoisted(() =>
  vi.fn<(command: string, input: unknown) => Promise<unknown>>(),
);
vi.mock('../app/boot/bootstrap.js', () => ({
  bootProjectComposition: () => ({
    config: { shared: {} },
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
      repositories: [],
    },
    evidence: { latestAttemptId: 'evidence-1' },
    nextActions: phase === 'archive' && !currentWork ? [{ id: 'archive.local' }] : [],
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
          instruction: expect.stringMatching(
            /proposal, spec deltas, design and tasks.*chat only.*mermaid.*decision\.presentation.*response\.json/,
          ) as unknown,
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
    const args = path.join(root, '命令 参数.json');
    await writeFile(
      args,
      '\uFEFF' + JSON.stringify(['run', 'next', '--run', 'r', '--details', '--json']),
    );
    executeCommand.mockClear().mockResolvedValueOnce(view('archive'));
    expect(await main(['--args-file', args])).toBe(0);
    expect(executeCommand.mock.calls.map(([command]) => command)).toEqual(['run.status']);
    expect(JSON.parse(String(stdout.mock.calls.at(-1)?.[0]))).toMatchObject({
      ok: true,
      result: { hostStep: { kind: 'archive' } },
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

it('infers single repository and requires roles for multiple checkouts', () => {
  const v = view('shape');
  expect(taskInput(v, 'shape', { constraints: [] })).not.toHaveProperty('repositories');
  expect(() => taskInput(v, 'shape', { constraints: [], writeScopes: [] })).toThrow(
    /repositories.*writeScopes/,
  );
  v.state.trigger!.facts.repositoryIds = ['web', 'api'];
  expect(() => taskInput(v, 'shape', { constraints: [] })).toThrow(/repositories/);
  expect(() =>
    taskInput(v, 'shape', {
      constraints: [],
      repositories: [{ repositoryId: 'api', role: 'writer' }],
    }),
  ).toThrow();
  expect(hostStep(v)).toHaveProperty('resultTemplate.repositories', [
    { repositoryId: 'web', role: 'reference' },
    { repositoryId: 'api', role: 'reference' },
  ]);
});

it('lists missing fields together and uses one Shape and never implies passing checks', () => {
  const ready = hostStep(view('shape'), false, 'provided');
  expect(ready).not.toHaveProperty('createSpecArgv');
  expect(ready).toHaveProperty('instruction', expect.stringContaining('Change already exists'));
  expect(ready).toHaveProperty('instruction', expect.stringContaining('result.repositories'));
  expect(ready).toHaveProperty('instruction', expect.stringContaining('one read pass'));
  expect(ready).toHaveProperty(
    'instruction',
    expect.stringMatching(/result.specification in full/),
  );
  expect(ready).toHaveProperty('instruction', expect.stringMatching(/only the missing artifact/));
  expect(hostStep(view('build'))).toHaveProperty(
    'instruction',
    expect.stringContaining('rev-parse'),
  );
  expect(hostStep(view('build'))).toHaveProperty(
    'instruction',
    expect.stringMatching(/reuse .*observations across scripts/i),
  );
  expect(ready).toHaveProperty('instruction', expect.stringContaining('result.specification'));
  for (const details of [false, true]) {
    const resumed = hostStep(view('shape'), details);
    expect(resumed).not.toHaveProperty('createSpecArgv');
    expect(resumed).toHaveProperty('instruction', expect.stringContaining('run start --auto'));
  }
  expect(hostStep(view('shape'), false, 'manual-start')).toMatchObject({
    schema: 'spec-driven',
    createSpecArgv: ['repoctopus', 'spec', 'create', '--change', 'repair', '--json'],
    resultTemplate: { isolation: 'branch' },
  });
  expect(() => taskInput(view('shape'), 'shape', {})).toThrow(/constraints/);
  expect(hostStep(view('shape'))).not.toHaveProperty('resultTemplate.specBehaviorChanged');
  expect(hostStep(view('shape'), true)).toMatchObject({
    inputSchema: { required: ['constraints'] },
  });
  expect(hostStep(view('build'), true)).toMatchObject({
    inputSchema: {
      properties: {
        expectedRevision: { const: 2 },
        checks: { items: { required: ['name', 'result'] } },
      },
    },
  });
  expect(hostStep(view('build'))).toHaveProperty(
    'instruction',
    expect.stringContaining('tasks.md progress uncommitted'),
  );
  expect(hostStep(view('archive'), true)).toHaveProperty(
    'instruction',
    expect.stringContaining('recheck affected criteria'),
  );
  expect(hostStep(view('archive'), true)).toMatchObject({
    kind: 'archive',
  });
  expect(() => taskInput(view('build'), 'candidate', {})).toThrow(
    /runId.*expectedRevision.*implementationRunnerId/,
  );
  expect(() => taskInput(view('build'), 'candidate', { candidate: {} })).toThrow(
    /expectedRevision.*implementationRunnerId.*taskIds/,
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
    kind: 'archive',
    argv: ['repoctopus', 'run', 'archive', '--run', 'r', '--json'],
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
    view('archive'),
  ])
    await advanceTasks({ execute }, { value, diagnostics: [] });
  expect(execute).not.toHaveBeenCalled();
  expect(hostStep(view('verify'))).toMatchObject({
    kind: 'claim',
    attempt: 1,
    requireIndependentReview: true,
  });
  expect(hostStep(legacy)?.kind).toBe('read-only');
});

it('derives identities only from an explicit, complete coverage decision', () => {
  const report = {
    implementationRunnerId: 'builder',
    checks: [{ name: '路径 测试', result: 'passed' as const, note: '路径完整', covers: [1, 2] }],
  };
  const compact = { ...report, runId: 'r', expectedRevision: 2 };
  const withoutNotes = { ...compact, checks: [{ name: 'lint', result: 'failed' }] };
  expect(taskInput(view('build'), 'candidate', withoutNotes)).toEqual(withoutNotes);
  expect(taskInput(view('build'), 'candidate', compact)).toEqual(compact);
  expect(() => taskInput(view('build'), 'candidate', { ...compact, candidate })).toThrow();
  expect(() =>
    taskInput(view('build'), 'candidate', { ...compact, implementationRunnerId: undefined }),
  ).toThrow();
  expect(candidateFromReport(tasks, report)).toEqual(candidate);
  const check = report.checks[0]!;
  const make = (covers: number[]) => candidateFromReport(tasks, { checks: [{ ...check, covers }] });
  for (const covers of [[], [0], [1, 3], [1, 1]])
    expect(() => assertCandidateChecks(tasks, make(covers))).toThrow();
  const single = parseSpecificationTasks('one', '- [ ] 1.1 Test a single output.').tasks;
  for (const result of ['passed', 'failed', 'unknown'] as const) {
    const resolved = candidateFromReport(single, { checks: [{ name: 'check', result }] });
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
  const reviewScope = {
    constraints: ['No API change'],
    repositories: [
      { repositoryId: 'web', role: 'implementation', branch: 'fix', base: 'a'.repeat(40) },
    ],
  };
  const packet = {
    claim: { runId: 'r' },
    work: { kind: 'evidence.verify', inputDigest },
    hostRequirement: { capabilities: [] },
    context: {
      layers: [
        { kind: 'change-inputs', content: JSON.stringify({ tasks, candidate, reviewScope }) },
        { kind: 'action-skill', digest: inputDigest },
      ],
    },
  };
  const claim = {
    packet,
    invocation,
    executionAcquired: true,
  } as unknown as ExternalWorkClaimResult;
  const reviewPacket = (independent = false) => ({
    ...claim.packet,
    context: {
      ...claim.packet.context,
      layers: [
        {
          ...claim.packet.context.layers[0]!,
          content: JSON.stringify({
            tasks,
            reviewScope,
            requireIndependentReview: independent,
            candidate: {
              ...candidate,
              summary: 'observed',
              checks: [
                { ...candidate.checks[0], acceptanceIds: [acceptanceIds[0]] },
                {
                  name: 'lint',
                  result: 'timeout',
                  note: 'slow',
                  acceptanceIds: [acceptanceIds[0]],
                },
                { name: 'other', result: 'passed', acceptanceIds: [] },
              ],
            },
          }),
        },
        ...claim.packet.context.layers.slice(1),
      ],
    },
  });
  const compact = taskContext(reviewPacket(), 'builder');
  expect(compact).toMatchObject({
    reviewScope,
    review: { context: 'continuation', missingChecks: [2], needsAttention: [1], unlinkedChecks: 1 },
  });
  expect(compact).not.toHaveProperty('candidate.summary');
  expect(compact).not.toHaveProperty('candidate.checks.0.note');
  expect(compact).toHaveProperty('candidate.checks.1.note', 'slow');
  for (const full of [
    taskContext(reviewPacket()),
    taskContext(reviewPacket(), 'other'),
    taskContext(reviewPacket(true), 'builder'),
  ]) {
    expect(full).toMatchObject({
      reviewScope,
      review: { context: 'full' },
      candidate: { summary: 'observed' },
    });
    expect(full).toHaveProperty('candidate.checks.0.note', '路径完整');
  }
  expect(taskContext(claim.packet)).toMatchObject({
    reviewScope,
    review: { missingChecks: [], needsAttention: [], unlinkedChecks: 0 },
  });
  const step = taskResultStep(claim, 'reviewer')!;
  expect(step.argv).not.toContain('--packet-digest');
  expect(step.resultTemplate).not.toHaveProperty('skillsRead');
  expect(step).not.toHaveProperty('inputSchema');
  expect(taskResultStep(claim, 'reviewer', true)!.inputSchema).toMatchObject({
    properties: { action: { const: 'invocation' } },
    then: { required: ['entries'], properties: { entries: { minItems: 2, maxItems: 2 } } },
  });
  const result = {
    ...step.resultTemplate,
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
  expect(step.requiredInputs).not.toContain('skillsRead');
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
    consumedLayerDigests: [],
    result: { inputDigest, entries: acceptanceIds.map((acceptanceId) => ({ acceptanceId })) },
  });
  expect(await submit()).toEqual(first);
  await expect(submit({ status: 'failed' })).rejects.toThrow(/failed criteria/);
  await expect(submit({ status: 'failed', entries: undefined })).resolves.not.toHaveProperty(
    'findings',
  );
  await expect(
    submit({
      status: 'failed',
      entries: [{ criterion: 2, status: 'failed', reason: 'missing marker' }],
    }),
  ).resolves.toMatchObject({
    findings: [
      {
        taskIds: [
          tasks.find((t) => t.acceptanceCriteria.some((a) => a.acceptanceId === acceptanceIds[1]))!
            .taskId,
        ],
      },
    ],
    summary: expect.stringContaining('missing marker') as string,
  });
  await expect(submit({ entries: [result.entries[0], result.entries[0]] })).rejects.toThrow(
    /only once/,
  );
  await expect(submit({ status: 'unknown' })).rejects.toThrow(/Omit entries/);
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
    expect(last()).toHaveProperty(
      'result.hostStep.instruction',
      expect.stringContaining('before submitting'),
    );
    expect(last()).toHaveProperty(
      'result.hostStep.resultTemplate.summary',
      expect.stringContaining('reused'),
    );
    await writeFile(
      input,
      JSON.stringify({
        action: 'active-action',
        status: 'ok',
        summary: '<actual-summary>',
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

    // Stop at validation to inspect the identity sent to the real authority boundary.
    const resultArgs = [...next, '--task-result', input];
    vi.stubEnv('REPOCTOPUS_RUNNER', 'session-host');
    vi.stubEnv('REPOCTOPUS_HOST_CAPABILITIES', 'repository.read,process.execute');
    const expectMissing = async (args: string[]) => {
      executeCommand.mockClear();
      expect(await main(args)).toBe(1);
      expect(last(false)).toMatchObject({
        diagnostics: [{ message: 'Missing required option: --runner' }],
      });
      expect(executeCommand.mock.calls.some(([name]) => name === 'run.work.content')).toBe(false);
    };
    await expectMissing([...resultArgs, '--auto']); // Independent review requires explicit identity.
    expect(await main([...next, '--details', '--runner', 'session-host'])).toBe(0);
    expect(last()).toHaveProperty(
      'result.hostStep.argv',
      expect.arrayContaining(['--runner', 'session-host']),
    );
    active.changeLifecycle!.scope!.requireIndependentReview = false;
    await expectMissing(resultArgs);
    await expectMissing([...next, '--details']);
    for (const runner of ['session-host', 'other-host']) {
      expect(await main([...next, '--details', '--runner', runner])).toBe(0);
      const step = last() as { result: { hostStep: { argv: string[] } } };
      expect(step.result.hostStep.argv.includes('--runner')).toBe(runner !== 'session-host');
      expect(step.result.hostStep.argv).toContain('--task-result');
    }
    for (const runner of [undefined, 'other-host']) {
      executeCommand.mockClear();
      const args = [...resultArgs, '--auto', ...(runner ? ['--runner', runner] : [])];
      expect(await main(args)).toBe(1);
      expect(last(false)).toMatchObject({
        result: { status: 'needs-correction', hostStep: { argv: ['repoctopus', ...args] } },
      });
      expect(executeCommand.mock.calls.at(-1)).toMatchObject([
        'run.work.content',
        { executor: { runnerId: runner ?? 'session-host' } },
      ]);
    }
    vi.stubEnv('REPOCTOPUS_HOST_CAPABILITIES', '');
    expect(await main([...next, '--details', '--runner', 'session-host'])).toBe(0);
    expect(last()).toHaveProperty(
      'result.hostStep.argv',
      expect.arrayContaining(['--runner', 'session-host']),
    );
    await expectMissing([...resultArgs, '--auto']);
    vi.stubEnv('REPOCTOPUS_HOST_CAPABILITIES', 'repository.read');
    vi.stubEnv('REPOCTOPUS_RUNNER', ' ');
    await expectMissing([...resultArgs, '--auto']);
  } finally {
    vi.unstubAllEnvs();
    stdout.mockRestore();
    stderr.mockRestore();
    process.argv = saved;
    process.exitCode = exit;
    await removeTemporaryDirectory(root);
  }
});

it('only reuses an explicitly configured host for non-independent Build', () => {
  vi.stubEnv('REPOCTOPUS_RUNNER', 'real-host');
  vi.stubEnv('REPOCTOPUS_HOST_CAPABILITIES', 'repository.read,process.execute');
  try {
    const runtime = view('build');
    expect(hostStep(runtime)?.argv).not.toContain('--runner');
    runtime.changeLifecycle!.scope!.requireIndependentReview = false;
    expect(hostStep(runtime)?.argv).not.toContain('--runner');
    expect(hostStep(runtime)).toHaveProperty(
      'instruction',
      expect.stringContaining('same session'),
    );
    vi.stubEnv('REPOCTOPUS_HOST_CAPABILITIES', '');
    expect(hostStep(runtime)?.argv).not.toContain('--runner');
  } finally {
    vi.unstubAllEnvs();
  }
});
it('reports the approval baseline after an incidental advance', () => {
  const runtime = view('archive');
  Object.assign(runtime.changeLifecycle!, {
    status: 'completed',
    candidate,
    localArchive: { status: 'archived' },
    implementationBases: [{ repositoryId: 'web', head: 'approved' }],
    scope: {
      repositories: [
        { repositoryId: 'web', role: 'implementation' },
        { repositoryId: 'ref', role: 'reference' },
        { repositoryId: 'protected', role: 'implementation' },
      ],
      binding: {
        repositories: [
          { repositoryId: 'web', head: 'before', branch: 'feature/web' },
          { repositoryId: 'ref', branch: 'ref' },
          { repositoryId: 'protected', branch: 'stable/1' },
        ],
      },
    },
  });
  expect(taskView(runtime)).not.toHaveProperty('detailsArgv');
  expect(hostStep(runtime)).toHaveProperty('instruction', expect.stringContaining('No run status'));
  expect(hostStep(runtime)).toHaveProperty(
    'instruction',
    expect.stringMatching(/files.*line counts.*commit and push status.*local edits/),
  );
  expect(hostStep(runtime)).toHaveProperty(
    'instruction',
    expect.stringContaining('skip Git and remote probes'),
  );
  expect(hostStep(runtime)).toMatchObject({
    kind: 'done',

    gitDelivery: {
      default: 'manual',
      replay: true,
      repositories: [{ base: 'approved' }, { action: 'manual' }],
    },
  });
  Object.assign(runtime.state, {
    trigger: { facts: { targetBranch: { targetBranch: 'main' }, protectedBranches: ['stable/*'] } },
  });
  for (const mode of ['manual', 'commit', 'push'] as const) {
    expect(hostStep(runtime, false, 'resume', mode)).toMatchObject({
      gitDelivery: {
        default: mode,
        replay: false,
        repositories: [
          { repositoryId: 'web', action: mode },
          { repositoryId: 'protected', action: 'manual' },
        ],
      },
    });
  }
});
