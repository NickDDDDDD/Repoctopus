import { describe, expect, it, vi } from 'vitest';
import { strategyCandidateFixture } from './helpers/strategy-candidate.js';

import type { ActionClaimInput } from '../domains/action/types.js';
import type {
  ExternalWorkExecutionOutcome,
  WorkExecutionHost,
  WorkExecutionHostInvocation,
  WorkExecutionHostOutcome,
  WorkExecutionPacket,
  WorkExecutionResult,
  WorkExecutionSessionIdentity,
} from '../domains/work-execution/types.js';
import type { RunState } from '../domains/engine/types.js';
import { ManagedWorkExecutor } from '../services/managed-work-executor.js';
import { WorkDispatcher } from '../services/work-dispatcher.js';
import { WorkExecutionAuthority } from '../services/work-execution-authority.js';

const digest = (character: string) => `sha256:${character.repeat(64)}` as const;

function frozenPacket(kind = 'build.execute', capabilities: string[] = []): WorkExecutionPacket {
  const packet = {
    schemaVersion: 2,
    identity: {
      schemaVersion: 1,
      packetId: digest('a'),
      packetDigest: digest('b'),
      contextDigest: digest('c'),
    },
    claim: {
      intentId: 'intent-1',
      runId: 'run-1',
      workId: 'work-1',
      attempt: 1,
      checkEpoch: 4,
      claimToken: digest('d'),
      inputDigest: digest('e'),
      compositionDigest: digest('f'),
    },
    work: {
      phase: kind === 'change.intake' ? 'open' : kind === 'specification.plan' ? 'design' : 'build',
      kind,
      packageId: 'package-1',
    },
    context: {
      layers: [
        { kind: 'action-skill', digest: digest('1'), content: 'Execute action protocol' },
        { kind: 'augmentation-skill', digest: digest('2'), content: 'TDD protocol' },
        {
          kind: 'change-inputs',
          digest: digest('3'),
          content: JSON.stringify({
            change: { changeId: 'filter-disabled-products' },
            build: { strategy: { executionMode: 'subagent-driven-development' } },
          }),
        },
      ],
    },
    hostRequirement: {
      schemaVersion: 1,
      actionKind: 'agent',
      capabilities: ['subagent.dispatch.attested', ...capabilities],
      sideEffectClass: 'repository-write',
    },
  } as unknown as WorkExecutionPacket;
  const freeze = (value: unknown): void => {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  };
  freeze(packet);
  return packet;
}

function executor(
  resultOverride?: Record<string, unknown>,
  delegationReceiptsOverride?: WorkExecutionHostOutcome['delegationReceipts'],
  invokeError?: Error,
  workKind = 'build.execute',
  consumedLayerDigests: readonly `sha256:${string}`[] = [digest('1'), digest('2')],
  hostOutcomeOverride?: (outcome: WorkExecutionHostOutcome) => unknown,
  packet = frozenPacket(workKind),
) {
  const intent = {
    runId: 'run-1',
    workId: 'work-1',
    attempt: 1,
    checkEpoch: 4,
  };
  const authority = {
    markHostStarted: vi
      .fn()
      .mockImplementation((_intent: unknown, invocation: WorkExecutionHostInvocation) =>
        Promise.resolve({
          acquired: true,
          checkpoint: { hostInvocation: invocation },
        }),
      ),
    markHostUnknown: vi.fn(),
    markHostCompleted: vi.fn().mockResolvedValue({ status: 'submitted' }),
    rejectHostSubmission: vi.fn().mockResolvedValue({ status: 'rejected' }),
    recordDelegationFacts: vi.fn(),
    recordSkillFacts: vi.fn(),
    recordSkillConsumptionRejected: vi.fn(),
  };
  const invoke = vi.fn((_packet: WorkExecutionPacket, session: WorkExecutionSessionIdentity) => {
    if (invokeError) return Promise.reject(invokeError);
    const outcome = {
      schemaVersion: 1 as const,
      invocationId: session.invocationId,
      hostId: 'coordinator-1',
      packetDigest: packet.identity.packetDigest,
      status: 'succeeded' as const,
      summary: 'delegated package completed',
      consumedLayerDigests,
      result: (resultOverride ?? {
        schemaVersion: 1,
        kind: 'build-package-completion',
        packageId: 'package-1',
        acceptanceEvidenceIds: ['acceptance-1'],
        testEvidenceIds: ['test-1'],
        tddEvidence: {
          redEvidenceId: 'red-1',
          greenEvidenceId: 'green-1',
          regressionEvidenceId: 'regression-1',
        },
        implementationDigest: digest('6'),
      }) as WorkExecutionResult,
      delegationReceipts: delegationReceiptsOverride ?? [
        {
          schemaVersion: 1 as const,
          receiptId: 'receipt-1',
          parentInvocationId: session.invocationId,
          coordinatorHostId: 'coordinator-1',
          executionId: 'subagent-implementation-1',
          role: 'implementer' as const,
          packageId: 'package-1',
          status: 'succeeded' as const,
          outcomeDigest: digest('7'),
        },
      ],
      completedAt: '2026-10-28T00:00:00.000Z',
    } satisfies WorkExecutionHostOutcome;
    return Promise.resolve(
      (hostOutcomeOverride ? hostOutcomeOverride(outcome) : outcome) as WorkExecutionHostOutcome,
    );
  });
  const host: WorkExecutionHost = {
    identity: {
      schemaVersion: 1 as const,
      id: 'coordinator-1',
      version: '1',
      codeDigest: digest('4'),
      capabilities: ['subagent.dispatch.attested'],
      actionKinds: ['agent' as const],
      reconcile: true,
    },
    preflight: vi.fn().mockResolvedValue({ accepted: true }),
    invoke,
  };
  const service = Object.create(ManagedWorkExecutor.prototype) as ManagedWorkExecutor;
  const workDispatcher = {
    claim: vi.fn().mockResolvedValue({ packet, intent }),
    outcome: vi.fn().mockReturnValue({}),
    acceptOutcome: vi.fn().mockResolvedValue({ accepted: true }),
  };
  Object.defineProperty(service, 'ctx', {
    value: {
      workDispatcher,
      workExecutionHosts: { select: vi.fn().mockReturnValue(host) },
      workExecutionSessions: {
        open: vi.fn((input: Omit<WorkExecutionSessionIdentity, 'schemaVersion' | 'sessionId'>) => ({
          ...input,
          schemaVersion: 2,
          sessionId: 'session-1',
        })),
        close: vi.fn(),
      },
      workExecutionAuthority: authority,
    },
  });
  return { service, authority, host, invoke, workDispatcher };
}

function externalReplayHarness(
  persisted = true,
  rejectedSubmissionId?: string,
  capabilities: string[] = [],
) {
  const packet = frozenPacket('build.execute', capabilities);
  const persistedOutcome: WorkExecutionHostOutcome = {
    schemaVersion: 1,
    invocationId: 'invocation-1',
    hostId: 'external:cli:codex-root',
    packetDigest: packet.identity.packetDigest,
    status: 'succeeded',
    summary: 'package completed',
    consumedLayerDigests: [digest('1'), digest('2')],
    findings: [
      {
        kind: 'implementation_failure',
        code: 'implementation-failed',
        summary: 'A bounded finding remains stable across transport retries.',
        taskIds: ['6.1'],
      },
    ],
    result: {
      schemaVersion: 1,
      kind: 'build-package-completion',
      packageId: 'package-1',
      acceptanceEvidenceIds: ['acceptance-1'],
      testEvidenceIds: ['test-1'],
      implementationDigest: digest('6'),
    },
    delegationReceipts: [
      {
        schemaVersion: 1,
        receiptId: 'receipt-1',
        parentInvocationId: 'invocation-1',
        coordinatorHostId: 'external:cli:codex-root',
        executionId: 'subagent-1',
        role: 'implementer',
        packageId: 'package-1',
        status: 'succeeded',
        outcomeDigest: digest('7'),
      },
    ],
    completedAt: '2026-10-28T00:00:00.000Z',
  };
  const assertSubmissionCompatible = vi.fn().mockResolvedValue(undefined);
  const markHostCompleted = vi.fn().mockResolvedValue({ status: 'submitted' });
  const rejectHostSubmission = vi.fn().mockResolvedValue({ status: 'invoking' });
  const acceptOutcome = vi.fn().mockResolvedValue({ accepted: true });
  const service = Object.create(ManagedWorkExecutor.prototype) as ManagedWorkExecutor;
  Object.defineProperty(service, 'ctx', {
    value: {
      runStore: {
        loadRun: vi.fn().mockResolvedValue({
          workExecution: {
            hostInvocation: {
              invocationId: persistedOutcome.invocationId,
              host: {
                schemaVersion: 1,
                id: persistedOutcome.hostId,
                version: '1',
                codeDigest: digest('8'),
                capabilities: ['subagent.dispatch.attested', ...capabilities],
                actionKinds: ['agent'],
                reconcile: false,
              },
              packet: { packetDigest: persistedOutcome.packetDigest },
            },
            packet: { packetDigest: persistedOutcome.packetDigest },
            ...(persisted ? { hostOutcome: persistedOutcome } : {}),
            ...(rejectedSubmissionId
              ? { rejectedSubmissions: [{ submissionId: rejectedSubmissionId }] }
              : {}),
          },
        }),
      },
      actionDispatcher: { assertSubmissionCompatible },
      workExecutionAuthority: {
        loadIntent: vi.fn().mockResolvedValue({}),
        markHostCompleted,
        rejectHostSubmission,
        recordDelegationFacts: vi.fn(),
        recordSkillFacts: vi.fn(),
      },
      workDispatcher: {
        resumeClaim: vi.fn().mockResolvedValue({ packet }),
        outcome: vi.fn().mockReturnValue({}),
        acceptOutcome,
      },
    },
  });
  const input: ExternalWorkExecutionOutcome = {
    schemaVersion: 3,
    runId: 'run-1',
    submissionId: 'submission-1',
    invocationId: persistedOutcome.invocationId,
    hostId: persistedOutcome.hostId,
    packetDigest: persistedOutcome.packetDigest,
    status: persistedOutcome.status,
    summary: persistedOutcome.summary,
    consumedLayerDigests: persistedOutcome.consumedLayerDigests,
    findings: persistedOutcome.findings!,
    result: persistedOutcome.result!,
    delegationReceipts: persistedOutcome.delegationReceipts!,
  };
  return {
    acceptOutcome,
    assertSubmissionCompatible,
    input,
    markHostCompleted,
    persistedOutcome,
    rejectHostSubmission,
    service,
  };
}

it.each(['evidence.verify', 'specification.close', 'delivery.publish'])(
  'revalidates a persisted %s submission after interruption without invoking the Host again',
  async (kind) => {
    const packet = structuredClone(frozenPacket(kind));
    packet.work = {
      ...packet.work,
      phase: kind === 'evidence.verify' ? 'verify' : 'archive',
      inputDigest: digest('e'),
    };
    packet.context = {
      ...packet.context,
      layers: packet.context.layers.map((layer) =>
        layer.kind === 'change-inputs'
          ? {
              ...layer,
              content: JSON.stringify({
                tasks: [{ acceptanceCriteria: [{ acceptanceId: 'a' }] }],
                candidate: { checks: [{ name: 'unit', acceptanceIds: ['a'] }] },
              }),
            }
          : layer,
      ),
    };
    const { service, authority, invoke, workDispatcher } = executor();
    Object.assign(authority, {
      loadAuthoritativePacket: vi.fn().mockResolvedValue({ packet, intent: packet.claim }),
    });
    const checkpoint = {
      intentId: packet.claim.intentId,
      status: 'submitted',
      hostInvocation: { invocationId: 'i', host: { id: 'host' }, packet: packet.identity },
      pendingSubmission: {
        submissionId: 's1',
        payloadDigest: digest('d'),
        outcome: {
          schemaVersion: 1,
          invocationId: 'i',
          hostId: 'host',
          packetDigest: packet.identity.packetDigest,
          status: 'succeeded',
          summary: 'Checked',
          consumedLayerDigests: [digest('1'), digest('2')],
          completedAt: '2026-11-01T00:00:00.000Z',
          ...(kind === 'evidence.verify'
            ? {
                result: {
                  schemaVersion: 1,
                  kind: 'verification-review',
                  inputDigest: digest('e'),
                  entries: [{ acceptanceId: 'a', status: 'passed', evidenceRef: 'unit' }],
                },
              }
            : {}),
        },
      },
    } as unknown as Parameters<ManagedWorkExecutor['resumePendingOutcome']>[1];
    await service.resumePendingOutcome('run-1', checkpoint);
    expect(workDispatcher.acceptOutcome).toHaveBeenCalledWith({}, checkpoint.pendingSubmission);
    expect(authority.markHostCompleted).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
    await expect(
      service.resumePendingOutcome('run-1', { ...checkpoint, intentId: 'stale' }),
    ).rejects.toThrow(/authoritative/);
    expect(workDispatcher.acceptOutcome).toHaveBeenCalledTimes(1);
  },
);

describe('Managed Work Executor Build contract', () => {
  it('rejects an incompatible external attempt before persisting a failed result (#146)', async () => {
    const { input, service, markHostCompleted, assertSubmissionCompatible, acceptOutcome } =
      externalReplayHarness(false);
    assertSubmissionCompatible.mockRejectedValueOnce(new Error('migration_required'));
    await expect(service.acceptExternalOutcome({ ...input, status: 'failed' })).rejects.toThrow(
      /migration_required/,
    );
    expect(markHostCompleted).not.toHaveBeenCalled();
    expect(acceptOutcome).not.toHaveBeenCalled();
  });
  it.each([null, {}, [{ receiptId: 'bad-parent', parentInvocationId: 'other-invocation' }]])(
    'rejects malformed Design delegation receipts before accepting the submission: %j',
    async (receipts) => {
      const { service, authority, workDispatcher } = executor(
        strategyCandidateFixture() as unknown as Record<string, unknown>,
        [],
        undefined,
        'specification.plan',
        undefined,
        (outcome) => ({ ...outcome, delegationReceipts: receipts }),
      );
      await expect(service.execute({} as never)).resolves.toMatchObject({ acceptance: null });
      expect(authority.markHostCompleted).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.objectContaining<{ diagnostic: unknown }>({ diagnostic: expect.any(String) }),
      );
      expect(authority.recordDelegationFacts).not.toHaveBeenCalled();
      expect(workDispatcher.acceptOutcome).not.toHaveBeenCalled();
    },
  );
  it('rejects current planning outputs mixed with background observations in the real catalog no-question outcome', async () => {
    const result = {
      schemaVersion: 1,
      kind: 'open-clarification',
      mode: 'no-questions',
      facts: [
        {
          reference: 'catalog.mjs:1-3',
          finding: 'exportCatalog 当前输出所有商品，无过滤逻辑',
        },
        {
          reference: 'README.md:3',
          finding: 'README 确认当前导出器同时输出启用和停用商品',
        },
        {
          reference: 'openspec/changes/filter-disabled-products/proposal.md',
          finding: '需求明确：导出时过滤 enabled !== true 的商品',
        },
        {
          reference: 'openspec/changes/filter-disabled-products/design.md',
          finding: '在 exportCatalog 中 map 前加 filter(item => item.enabled)',
        },
        {
          reference: 'openspec/changes/filter-disabled-products/tasks.md',
          finding: '两个任务：修改过滤逻辑 + 验证格式不变',
        },
      ],
    };
    const { service, authority, workDispatcher } = executor(result, [], undefined, 'change.intake');
    await expect(service.execute({} as never)).resolves.toMatchObject({ acceptance: null });
    expect(authority.markHostCompleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining<{ diagnostic: unknown }>({
        diagnostic: expect.stringMatching(/independent.*source/iu),
      }),
    );
    expect(workDispatcher.acceptOutcome).not.toHaveBeenCalled();
  });
  it('explains the eight extra context layers when a host submits every digest from its ten-layer Open claim', async () => {
    const kinds = [
      'runtime-contract',
      'action-skill',
      'specification-protocol',
      'specification-protocol',
      'specification-protocol',
      'specification-protocol',
      'specification-protocol',
      'augmentation-skill',
      'method-profile',
      'change-inputs',
    ] as const;
    const base = frozenPacket('change.intake');
    const layers = kinds.map((kind, index) => ({
      kind,
      digest: digest(String(index)),
      source: kind,
      priority: index,
      content: kind === 'change-inputs' ? '{"change":{"changeId":"catalog"}}' : kind,
    }));
    const packet = { ...base, context: { ...base.context, layers } };
    const { service, authority } = executor(
      {
        schemaVersion: 1,
        kind: 'open-clarification',
        mode: 'confirmed-answers',
        answers: [{ question: 'Which field?', answer: 'Use status.' }],
      },
      [],
      undefined,
      'change.intake',
      layers.map((l) => l.digest),
      undefined,
      packet,
    );
    await service.execute({} as never);
    const diagnosis = JSON.stringify(authority.markHostCompleted.mock.calls[0]?.[3]);
    expect(diagnosis).toContain('Extra');
    for (const index of [0, 2, 3, 4, 5, 6, 8, 9])
      expect(diagnosis).toContain(digest(String(index)));
    expect(diagnosis).toContain('result.layer.digest');
  });
  it('keeps the largest malformed Skill set inside the durable rejection bound', async () => {
    const invalid = Array.from(
      { length: 256 },
      (_, index) => `sha256:${index.toString(16).padStart(64, '0')}` as const,
    );
    const { service, authority } = executor(undefined, [], undefined, 'change.intake', invalid);
    await service.execute({} as never);
    const reason = authority.markHostCompleted.mock.calls[0]?.[3] as { diagnostic: string };
    expect(reason.diagnostic).toContain('Extra (256)');
    expect(reason.diagnostic.length).toBeLessThanOrEqual(2048);
  });
  it('keeps a successful Open submission correctable when no clarification result accompanies consumed skills', async () => {
    const { service, authority, workDispatcher } = executor(
      undefined,
      [],
      undefined,
      'change.intake',
      undefined,
      (outcome) => ({ ...outcome, result: undefined }),
    );
    await expect(service.execute({} as never)).resolves.toMatchObject({ acceptance: null });
    expect(authority.markHostCompleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining<{ diagnostic: unknown }>({
        diagnostic: expect.stringMatching(/Open clarification/u),
      }),
    );
    expect(workDispatcher.acceptOutcome).not.toHaveBeenCalled();
  });
  it('keeps a successful Design submission correctable until both strategy axes are supplied', async () => {
    const { service, authority, workDispatcher } = executor(
      undefined,
      [],
      undefined,
      'specification.plan',
      undefined,
      (outcome) => ({ ...outcome, result: undefined }),
    );
    await expect(service.execute({} as never)).resolves.toMatchObject({ acceptance: null });
    expect(authority.markHostCompleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining<{ diagnostic: unknown }>({
        diagnostic: expect.stringMatching(/strategy.*candidate/iu),
      }),
    );
    expect(workDispatcher.acceptOutcome).not.toHaveBeenCalled();
  });
  it.each([
    { calls: undefined, accepted: false },
    { calls: [], accepted: true },
    { calls: ['mcp:docs:lookup'], accepted: true },
    { calls: ['mcp:docs:edit'], accepted: false },
    { calls: ['mcp:docs:lookup', 'mcp:other:lookup'], accepted: false },
    { calls: ['mcp:docs:lookup:payload'], accepted: false },
    { calls: Array<string>(257).fill('mcp:docs:lookup'), accepted: false },
  ])('checks external MCP receipts against the frozen Work %#', async ({ calls, accepted }) => {
    const { input, service, markHostCompleted } = externalReplayHarness(false, undefined, [
      'mcp:docs:lookup',
    ]);
    await service.acceptExternalOutcome({ ...input, ...(calls ? { mcpCalls: calls } : {}) });
    expect(markHostCompleted).toHaveBeenCalledOnce();
    const rejection = markHostCompleted.mock.calls[0]?.[3] as { diagnostic: string } | undefined;
    if (accepted) expect(rejection).toBeUndefined();
    else expect(rejection?.diagnostic).toMatch(/mcp/iu);
  });

  it('keeps malformed MCP parameters out of the rejected submission', async () => {
    const { input, service, markHostCompleted } = externalReplayHarness(false, undefined, [
      'mcp:docs:lookup',
    ]);
    const invalid = {
      ...input,
      mcpCalls: [{ tool: 'lookup', args: 'private-argument' }],
    } as unknown as ExternalWorkExecutionOutcome;
    await service.acceptExternalOutcome(invalid);
    expect(markHostCompleted).toHaveBeenCalledOnce();
    expect(JSON.stringify(markHostCompleted.mock.calls)).not.toContain('private-argument');
    expect(JSON.stringify(markHostCompleted.mock.calls)).toContain('mcpCallsDigest');
  });

  it('does not invoke the Host when another Runner owns the durable invocation', async () => {
    const { service, authority, invoke } = executor();
    authority.markHostStarted.mockImplementation(
      (_intent: unknown, invocation: WorkExecutionHostInvocation) =>
        Promise.resolve({
          acquired: false,
          checkpoint: { hostInvocation: invocation },
        }),
    );

    await expect(service.execute({} as never)).resolves.toMatchObject({
      executionAcquired: false,
      hostOutcome: null,
      acceptance: null,
    });
    expect(invoke).not.toHaveBeenCalled();
    expect(authority.markHostCompleted).not.toHaveBeenCalled();
  });

  it.each([
    ['status', (input: ExternalWorkExecutionOutcome) => ({ ...input, status: 'failed' as const })],
    ['summary', (input: ExternalWorkExecutionOutcome) => ({ ...input, summary: 'drifted' })],
    [
      'consumed layers',
      (input: ExternalWorkExecutionOutcome) => ({
        ...input,
        consumedLayerDigests: [digest('1')],
      }),
    ],
    [
      'result',
      (input: ExternalWorkExecutionOutcome) => ({
        ...input,
        result: {
          ...(input.result as Extract<WorkExecutionResult, { kind: 'build-package-completion' }>),
          implementationDigest: digest('9'),
        },
      }),
    ],
    [
      'findings',
      (input: ExternalWorkExecutionOutcome) => ({
        ...input,
        findings: [{ ...input.findings![0]!, summary: 'drifted finding' }],
      }),
    ],
    [
      'MCP calls',
      (input: ExternalWorkExecutionOutcome) => ({ ...input, mcpCalls: ['mcp:docs:read'] }),
    ],
    [
      'delegation receipts',
      (input: ExternalWorkExecutionOutcome) => ({
        ...input,
        delegationReceipts: [{ ...input.delegationReceipts![0]!, outcomeDigest: digest('9') }],
      }),
    ],
  ] as const)('fails closed when replayed Host Outcome %s drift', async (_field, mutate) => {
    const { input, service } = externalReplayHarness();

    await expect(service.acceptExternalOutcome(mutate(input))).rejects.toThrow(
      /conflicts with the persisted invocation result/u,
    );
  });

  it('reuses the persisted Host completion timestamp without emitting another completion', async () => {
    const { acceptOutcome, input, markHostCompleted, persistedOutcome, service } =
      externalReplayHarness();

    const result = await service.acceptExternalOutcome(input);

    expect(result.executionAcquired).toBe(true);
    if (!result.executionAcquired) throw new Error('Expected replay acceptance to be acquired');
    expect(result.hostOutcome).toBe(persistedOutcome);
    expect(result.hostOutcome.completedAt).toBe('2026-10-28T00:00:00.000Z');
    expect(markHostCompleted).not.toHaveBeenCalled();
    expect(acceptOutcome).not.toHaveBeenCalled();
  });

  it.each([
    ['null consumed layers', { consumedLayerDigests: null }, /bounded digest array/u],
    ['coercible non-string status', { status: ['succeeded'] }, /status is invalid/u],
  ] as const)(
    'audits an external Host envelope with %s before rejecting it',
    async (_label, mutation, diagnostic) => {
      const { input, markHostCompleted, rejectHostSubmission, service } =
        externalReplayHarness(false);
      const malformed = { ...input, ...mutation } as unknown as ExternalWorkExecutionOutcome;

      await expect(service.acceptExternalOutcome(malformed)).resolves.toMatchObject({
        hostOutcome: { status: 'failed' },
        acceptance: null,
      });
      expect(markHostCompleted).toHaveBeenCalledOnce();
      const completion = markHostCompleted.mock.calls[0] as unknown as readonly unknown[];
      expect(completion[3]).toEqual({
        rawPayload: malformed,
        diagnostic: expect.stringMatching(diagnostic) as unknown,
      });
      expect(rejectHostSubmission).not.toHaveBeenCalled();
    },
  );

  it('routes replay of a rejected ID to submission identity checks after a correction is accepted', async () => {
    const { input, markHostCompleted, service } = externalReplayHarness(true, 'rejected-1');
    const malformed = {
      ...input,
      submissionId: 'rejected-1',
      status: ['succeeded'],
    } as unknown as ExternalWorkExecutionOutcome;

    await expect(service.acceptExternalOutcome(malformed)).resolves.toMatchObject({
      acceptance: null,
    });
    expect(markHostCompleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'failed' }),
      'rejected-1',
      { rawPayload: malformed, diagnostic: expect.stringMatching(/status is invalid/u) as unknown },
    );
  });

  it('persists exactly the external Runner capabilities declared independently of one Work', async () => {
    const packet = frozenPacket();
    const service = Object.create(ManagedWorkExecutor.prototype) as ManagedWorkExecutor;
    const markHostStarted = vi
      .fn()
      .mockImplementation((_intent: unknown, invocation: WorkExecutionHostInvocation) =>
        Promise.resolve({
          acquired: true,
          checkpoint: { hostInvocation: invocation },
        }),
      );
    Object.defineProperty(service, 'ctx', {
      value: {
        workDispatcher: {
          claim: vi.fn().mockResolvedValue({
            packet,
            intent: { runId: 'run-1', workId: 'work-1', attempt: 1, checkEpoch: 4 },
          }),
        },
        workExecutionAuthority: { markHostStarted },
        runStore: {
          loadRun: vi.fn().mockResolvedValue({
            changeLifecycle: {
              phase: 'build',
              currentWork: {
                kind: 'build.configure',
                capabilities: ['subagent.dispatch.attested'],
              },
              buildProtocol: { binding: null },
            },
          }),
        },
      },
    });

    const claimed = await service.claimExternal({
      runId: 'run-1',
      adapter: 'manual',
      hostCapabilities: ['subagent.dispatch.attested', 'build.autonomous'],
      executor: {
        actorId: 'user-1',
        runnerId: 'codex-root',
        source: 'cli',
        authenticated: true,
      },
    });

    expect(claimed.invocation.host.capabilities).toEqual([
      'build.autonomous',
      'subagent.dispatch.attested',
    ]);
    expect(markHostStarted).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ host: claimed.invocation.host }),
    );
  });

  it.each([2, 3])(
    'rejects public external first claim attempt %s before Host invocation',
    async (attempt) => {
      const work = {
        workId: 'open:change-intake',
        inputDigest: digest('e'),
        checkEpoch: 1,
        phase: 'open',
        kind: 'change.intake',
        capabilities: [],
        sideEffectClass: 'none',
      };
      let run = {
        runId: 'run-1',
        status: 'running',
        stateVersion: 1,
        composition: { compositionDigest: digest('f') },
        changeLifecycle: {
          identity: { changeId: 'change-1' },
          phase: 'open',
          checkEpoch: 1,
          currentWork: work,
          waitCondition: null,
        },
      } as unknown as RunState;
      const runStore = {
        loadRun: vi.fn().mockImplementation(() => Promise.resolve(run)),
        commitGuarded: vi.fn().mockImplementation(
          (
            _runId: string,
            reduce: (input: { state: RunState; trajectory: never[] }) => {
              state?: RunState;
              value: unknown;
            },
          ) => {
            const reduced = reduce({ state: run, trajectory: [] });
            if (reduced.state) run = reduced.state;
            return Promise.resolve(reduced.value);
          },
        ),
      };
      const authority = Object.create(WorkExecutionAuthority.prototype) as WorkExecutionAuthority;
      const markHostStarted = vi.fn();
      Object.defineProperty(authority, 'ctx', {
        value: {
          runStore,
          workExecutionPacketStore: {
            save: vi
              .fn()
              .mockImplementation((packet: WorkExecutionPacket) =>
                Promise.resolve({ status: 'created', packet }),
              ),
          },
        },
      });
      authority.markHostStarted = markHostStarted;
      const dispatcher = Object.create(WorkDispatcher.prototype) as WorkDispatcher;
      Object.defineProperty(dispatcher, 'contributors', { value: new Map() });
      Object.defineProperty(dispatcher, 'ctx', {
        value: {
          runStore,
          workExecutionAuthority: authority,
          workContextAssembler: {
            assemble: vi.fn().mockResolvedValue({
              schemaVersion: 1,
              workId: work.workId,
              layers: [],
              digest: digest('c'),
            }),
          },
          actionDispatcher: {
            claim: vi.fn().mockImplementation((input: ActionClaimInput) =>
              Promise.resolve({
                schemaVersion: 3,
                intentId: `intent-${attempt}`,
                idempotencyKey: `claim-${attempt}`,
                runId: input.runId,
                workId: input.workId,
                attempt: input.attempt,
                checkEpoch: input.checkEpoch,
                claimToken: digest('d'),
                inputDigest: input.inputDigest,
                compositionDigest: digest('f'),
                composition: input.composition,
                action: input.action,
                adapter: input.adapter,
                executor: input.executor,
                executionContext: input.executionContext,
                createdAt: '2026-11-05T00:00:00.000Z',
              }),
            ),
          },
        },
      });
      dispatcher.register({
        id: 'manual',
        identity: { id: 'manual', kind: 'work' } as never,
        requiredCapabilities: [],
      });
      const service = Object.create(ManagedWorkExecutor.prototype) as ManagedWorkExecutor;
      Object.defineProperty(service, 'ctx', {
        value: { runStore, workDispatcher: dispatcher, workExecutionAuthority: authority },
      });

      await expect(
        service.claimExternal({
          runId: 'run-1',
          adapter: 'manual',
          attempt,
          executor: {
            actorId: 'user-1',
            runnerId: 'runner-1',
            source: 'api',
            authenticated: true,
          },
        }),
      ).rejects.toThrow(/attempt 1/u);
      expect(markHostStarted).not.toHaveBeenCalled();
      expect(run.workExecution).toBeUndefined();
    },
  );

  it.each([
    { status: 'claimed', recovered: true },
    { status: 'context-delivered', recovered: true },
    { status: 'claimed', recovered: false },
    { status: 'context-delivered', recovered: false },
  ] as const)(
    'handles legacy $status resource recovery ($recovered)',
    async ({ status, recovered }) => {
      const packet = structuredClone(frozenPacket('specification.plan'));
      packet.context = {
        ...packet.context,
        layers: [
          {
            kind: 'action-skill',
            priority: 2,
            source: 'test',
            content: 'Skill body',
            digest: digest('1'),
          },
        ],
      };
      packet.work = {
        ...packet.work,
        workId: packet.claim.workId,
        checkEpoch: packet.claim.checkEpoch,
        actionSkill: {
          schemaVersion: 1,
          name: 'test',
          provider: 'test',
          invocation: { modelInvocable: true, userInvocable: true },
          contentDigest: digest('1'),
          resourceManifestDigest: digest('2'),
        },
        augmentationSkills: [],
        capabilities: [],
      };
      const markContextDelivered = vi.fn();
      const markHostStarted = vi.fn().mockResolvedValue({ acquired: true });
      const recoveredResources = [
        {
          path: 'reference.md',
          digest: digest('5'),
          encoding: 'utf8',
          content: 'Original resource',
        },
      ];
      const recoverSkillResources = recovered
        ? vi.fn().mockResolvedValue(recoveredResources)
        : vi.fn().mockRejectedValue(new Error('resource drift'));
      const runStore = {
        loadRun: vi.fn().mockResolvedValue({
          status: 'running',
          changeLifecycle: { phase: 'design', currentWork: packet.work },
          workExecution: {
            workId: packet.work.workId,
            attempt: 1,
            checkEpoch: packet.work.checkEpoch,
            status,
          },
        }),
      };
      const authority = {
        loadAuthoritativePacket: vi.fn().mockResolvedValue({ packet, intent: {} }),
        markContextDelivered,
        markHostStarted,
        recordSkillFacts: vi.fn(),
      };
      const dispatcher = Object.create(WorkDispatcher.prototype) as WorkDispatcher;
      Object.defineProperty(dispatcher, 'contributors', { value: new Map() });
      Object.defineProperty(dispatcher, 'ctx', {
        value: {
          runStore,
          workExecutionAuthority: authority,
          workContextAssembler: { recoverSkillResources },
        },
      });
      dispatcher.register({
        id: 'manual',
        identity: { id: 'manual', kind: 'work' } as never,
        requiredCapabilities: [],
      });
      const service = Object.create(ManagedWorkExecutor.prototype) as ManagedWorkExecutor;
      Object.defineProperty(service, 'ctx', {
        value: { runStore, workDispatcher: dispatcher, workExecutionAuthority: authority },
      });
      const result = service.claimExternal({
        runId: 'run-1',
        adapter: 'manual',
        executor: { actorId: 'user', runnerId: 'runner', source: 'cli', authenticated: true },
      });
      if (recovered) {
        await expect(result).resolves.toMatchObject({
          executionAcquired: true,
          packet,
          recoveredSkillResources: [
            { layerIndex: 0, layerDigest: digest('1'), resources: recoveredResources },
          ],
        });
        expect(packet.context.layers[0]?.resources).toBeUndefined();
        expect(markHostStarted).toHaveBeenCalledOnce();
      } else {
        await expect(result).rejects.toMatchObject({
          code: 'runtime.work-packet-resources-missing',
        });
        expect(markContextDelivered).not.toHaveBeenCalled();
        expect(markHostStarted).not.toHaveBeenCalled();
      }
    },
  );

  it('rejects an under-capable external Runner before persisting the Work claim', async () => {
    const claim = vi
      .fn()
      .mockRejectedValue(
        new Error(
          'External Work Execution Host cannot claim work-plan; missing specification.read',
        ),
      );
    const markHostStarted = vi.fn();
    const service = Object.create(ManagedWorkExecutor.prototype) as ManagedWorkExecutor;
    Object.defineProperty(service, 'ctx', {
      value: {
        workDispatcher: { claim },
        workExecutionAuthority: { markHostStarted },
        runStore: {
          loadRun: vi.fn().mockResolvedValue({
            changeLifecycle: {
              phase: 'build',
              currentWork: {
                kind: 'build.plan',
                capabilities: ['build.autonomous', 'repository.read', 'specification.read'],
              },
              buildProtocol: {
                binding: { coordinatorHostId: 'external:cli:codex-root' },
              },
            },
          }),
        },
      },
    });

    await expect(
      service.claimExternal({
        runId: 'run-1',
        adapter: 'manual',
        hostCapabilities: ['build.autonomous', 'repository.read'],
        executor: {
          actorId: 'user-1',
          runnerId: 'codex-root',
          source: 'cli',
          authenticated: true,
        },
      }),
    ).rejects.toThrow(/missing specification\.read/u);
    expect(claim).toHaveBeenCalledOnce();
    expect(markHostStarted).not.toHaveBeenCalled();
  });

  it('rejects Build claims from a Runner outside the approved Host before persisting a claim', async () => {
    const packet = frozenPacket();
    const claim = vi.fn().mockResolvedValue({
      packet,
      intent: { runId: 'run-1', workId: 'work-plan', attempt: 1, checkEpoch: 4 },
    });
    const service = Object.create(ManagedWorkExecutor.prototype) as ManagedWorkExecutor;
    Object.defineProperty(service, 'ctx', {
      value: {
        workDispatcher: { claim },
        workExecutionAuthority: { markHostStarted: vi.fn() },
        runStore: {
          loadRun: vi.fn().mockResolvedValue({
            changeLifecycle: {
              phase: 'build',
              currentWork: {
                kind: 'build.plan',
                capabilities: ['repository.read', 'specification.read'],
              },
              buildProtocol: {
                binding: { coordinatorHostId: 'external:cli:codex-root' },
              },
            },
          }),
        },
      },
    });

    await expect(
      service.claimExternal({
        runId: 'run-1',
        adapter: 'manual',
        hostCapabilities: [
          'build.autonomous',
          'repository.read',
          'repository.write',
          'specification.read',
        ],
        executor: {
          actorId: 'user-1',
          runnerId: 'cli:ephemeral-pid',
          source: 'cli',
          authenticated: true,
        },
      }),
    ).rejects.toThrow(/Execution Binding Host/u);
    expect(claim).not.toHaveBeenCalled();
  });

  it('records attested Build Execute completion without terminal acceptance', async () => {
    const { service, authority, workDispatcher } = executor();
    await expect(service.execute({} as never)).resolves.toMatchObject({
      hostOutcome: { status: 'succeeded' },
      acceptance: null,
    });
    expect(authority.markHostCompleted).toHaveBeenCalledOnce();
    expect(authority.recordDelegationFacts).toHaveBeenCalledOnce();
    expect(authority.recordSkillFacts).toHaveBeenCalledWith(
      expect.anything(),
      'consumed',
      [digest('1'), digest('2')],
      expect.stringMatching(/^sha256:[a-f0-9]{64}$/u),
    );
    expect(authority.markHostUnknown).not.toHaveBeenCalled();
    expect(workDispatcher.acceptOutcome).not.toHaveBeenCalled();
  });

  it.each([
    ['an old or unknown layer', [digest('1'), digest('2'), digest('9')]],
    ['a missing team layer', [digest('1')]],
  ] as const)('rejects successful completion that claims %s', async (_label, consumed) => {
    const { service, authority } = executor(
      undefined,
      undefined,
      undefined,
      'build.execute',
      consumed,
    );

    await expect(service.execute({} as never)).resolves.toMatchObject({
      hostOutcome: { status: 'succeeded' },
      acceptance: null,
    });
    expect(authority.markHostCompleted).toHaveBeenCalledOnce();
    expect(authority.markHostCompleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      { diagnostic: expect.stringMatching(/must prove consumption/u) as unknown },
    );
    expect(authority.rejectHostSubmission).not.toHaveBeenCalled();
    expect(authority.recordSkillConsumptionRejected).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        reasonCode: consumed.length === 1 ? 'missing-layer' : 'unknown-layer',
      }),
    );
  });

  it.each([
    [
      'build.configure',
      {
        schemaVersion: 1,
        kind: 'execution-binding-candidate',
        strategyDigest: digest('5'),
      },
    ],
    ['build.plan', { schemaVersion: 1, kind: 'build-plan-candidate', packages: [] }],
    [
      'build.check',
      {
        schemaVersion: 1,
        kind: 'build-check-candidate',
        completedPackageIds: ['package-1'],
        acceptedTaskIds: ['1.1'],
        testEvidenceIds: ['test-1'],
        implementationDigest: digest('6'),
        reviewerExecutionId: 'reviewer-1',
      },
    ],
  ] as const)(
    'records a %s submission without accepting a terminal Action Outcome',
    async (workKind, result) => {
      const { service, authority, workDispatcher } = executor(
        result,
        undefined,
        undefined,
        workKind,
      );

      await expect(service.execute({} as never)).resolves.toMatchObject({
        hostOutcome: { status: 'succeeded' },
        acceptance: null,
      });
      expect(authority.markHostCompleted).toHaveBeenCalledOnce();
      expect(workDispatcher.acceptOutcome).not.toHaveBeenCalled();
    },
  );

  it('rejects a Host-selected next Action as an unsupported result field', async () => {
    const { service, authority } = executor({
      schemaVersion: 1,
      kind: 'build-package-completion',
      packageId: 'package-1',
      acceptanceEvidenceIds: ['acceptance-1'],
      testEvidenceIds: ['test-1'],
      implementationDigest: digest('6'),
      requestedNextAction: 'check',
    });
    await expect(service.execute({} as never)).resolves.toMatchObject({
      hostOutcome: { status: 'succeeded' },
      acceptance: null,
    });
    expect(authority.markHostCompleted).toHaveBeenCalledOnce();
    expect(authority.markHostCompleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      { diagnostic: expect.stringMatching(/managed Build result schema/u) as unknown },
    );
    expect(authority.rejectHostSubmission).not.toHaveBeenCalled();
  });

  it('fails closed when a successful Build Work has no registered Outcome processor', async () => {
    const { service, authority, workDispatcher } = executor(
      {
        schemaVersion: 1,
        kind: 'future-build-candidate',
      },
      undefined,
      undefined,
      'build.future',
    );

    await expect(service.execute({} as never)).resolves.toMatchObject({
      hostOutcome: { status: 'succeeded' },
      acceptance: null,
    });
    expect(authority.markHostCompleted).toHaveBeenCalledOnce();
    const rejection = authority.rejectHostSubmission.mock.calls[0]?.[0] as unknown as {
      reasonCode: string;
      diagnostic: string;
    };
    expect(rejection.reasonCode).toBe('outcome-processing-error');
    expect(rejection.diagnostic).toMatch(/no Build Work Outcome processor is registered/iu);
    expect(workDispatcher.acceptOutcome).not.toHaveBeenCalled();
  });

  it.each([
    [
      'status',
      (outcome: WorkExecutionHostOutcome) => ({ ...outcome, status: 'pending' }),
      /status is invalid/u,
    ],
    [
      'coercible non-string status',
      (outcome: WorkExecutionHostOutcome) => ({ ...outcome, status: ['succeeded'] }),
      /status is invalid/u,
    ],
    [
      'consumedLayerDigests',
      (outcome: WorkExecutionHostOutcome) => ({ ...outcome, consumedLayerDigests: null }),
      /bounded digest array/u,
    ],
  ] as const)(
    'persists and rejects a bounded Host Outcome with an invalid outer %s',
    async (_field, mutate, diagnostic) => {
      const { service, authority, workDispatcher } = executor(
        undefined,
        undefined,
        undefined,
        'build.execute',
        [digest('1'), digest('2')],
        mutate,
      );

      await expect(service.execute({} as never)).resolves.toMatchObject({
        hostOutcome: { status: 'failed' },
        acceptance: null,
      });
      expect(authority.markHostCompleted).toHaveBeenCalledOnce();
      const completion = authority.markHostCompleted.mock.calls[0] as unknown as readonly unknown[];
      expect(completion[3]).toEqual({
        rawPayload: expect.anything() as unknown,
        diagnostic: expect.stringMatching(diagnostic) as unknown,
      });
      expect(authority.rejectHostSubmission).not.toHaveBeenCalled();
      expect(workDispatcher.acceptOutcome).not.toHaveBeenCalled();
    },
  );

  it('fails closed when a subagent response is lost before an attested receipt exists', async () => {
    const missingReceipt = executor(undefined, []);
    await expect(missingReceipt.service.execute({} as never)).resolves.toMatchObject({
      hostOutcome: { status: 'succeeded' },
      acceptance: null,
    });
    expect(missingReceipt.authority.markHostCompleted).toHaveBeenCalledOnce();
    expect(missingReceipt.authority.markHostCompleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      { diagnostic: expect.stringMatching(/bounded delegation receipts/u) as unknown },
    );
    expect(missingReceipt.authority.rejectHostSubmission).not.toHaveBeenCalled();

    const lostResponse = executor(
      undefined,
      undefined,
      new Error('subagent response lost after dispatch'),
    );
    await expect(lostResponse.service.execute({} as never)).rejects.toThrow(/response lost/u);
    expect(lostResponse.authority.markHostUnknown).toHaveBeenCalledWith(
      expect.anything(),
      'subagent response lost after dispatch',
    );
    expect(lostResponse.authority.markHostCompleted).not.toHaveBeenCalled();
  });
});
