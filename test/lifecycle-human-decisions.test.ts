import { describe, expect, it, vi } from 'vitest';

import {
  LifecycleHumanDecisions,
  type ApplyLifecycleDecisionInput,
} from '../services/lifecycle-human-decisions.js';
import { createChangeLifecycleSnapshot } from '../domains/change-lifecycle/definition.js';
import { startRun } from '../domains/engine/loop.js';
import {
  createPlanningSnapshot,
  recordSpecificationApprovalDecision,
  requestSpecificationApproval,
} from '../domains/specification/planning-approval.js';
import type {
  SpecificationApprovalState,
  SpecificationValidation,
} from '../domains/specification/types.js';
import type { RunStorePort } from '../domains/runtime/types.js';
import type { TrajectoryEvent } from '../domains/trajectory/types.js';
import {
  compositionFixture,
  specificationSchemaFixture,
  workflowFixture,
} from './helpers/fixtures.js';

const hash = (s: string): `sha256:${string}` => `sha256:${s.repeat(64)}`;
const actor = { actorId: 'operator', source: 'cli', authenticated: true } as const;

function fixture(
  phase: 'open' | 'design' | 'build' = 'open',
  kind = phase === 'build' ? 'build-plan' : `${phase}-approval`,
) {
  const provider = {
    id: 'test',
    version: '1',
    protocolVersion: 'repoctopus.specification/v1alpha1',
  } as const;
  const change = {
    apiVersion: 'repoctopus.specification/v1alpha1',
    kind: 'SpecificationChange',
    changeId: 'sample',
    title: 'Sample',
    provider,
    changeDigest: hash('a'),
    planningComplete: true,
    affectedCapabilities: ['demo'],
    retiredCapabilities: [],
    artifacts: [
      { id: 'proposal', kind: 'proposal', status: 'ready', digest: hash('1') },
      { id: 'design', kind: 'design', status: 'ready', digest: hash('2') },
      { id: 'specs', kind: 'delta-specs', status: 'ready', digest: hash('3') },
      { id: 'tasks', kind: 'tasks', status: 'ready', digest: hash('4') },
    ],
  } as const;
  const root = {
    schemaVersion: 1,
    kind: 'SpecificationRoot',
    storeId: 'team',
    repositoryId: 'workspace',
  } as const;
  const validation = {
    apiVersion: 'repoctopus.specification/v1alpha1',
    kind: 'SpecificationValidation',
    changeId: 'sample',
    provider,
    strict: true,
    valid: true,
    validationDigest: hash('b'),
    diagnostics: [] as SpecificationValidation['diagnostics'],
  } as const;
  const snapshot = createPlanningSnapshot({
    change: structuredClone({
      ...change,
      artifacts: [...change.artifacts],
      affectedCapabilities: [...change.affectedCapabilities],
      retiredCapabilities: [],
    }),
    validation,
    schema: specificationSchemaFixture(provider),
    specificationRoot: root,
    approvalPhase: phase === 'design' ? 'design' : 'open',
    changeBranch: {
      repositoryId: 'workspace',
      remoteIdentity: 'github.com/team/workspace',
      sourceBranch: 'change/sample',
      targetBranch: 'main',
      remoteOid: '1'.repeat(40),
    },
    ...(phase === 'design' ? { buildStrategyDigest: hash('c') } : {}),
  });
  let approval: SpecificationApprovalState = requestSpecificationApproval({
    current: null,
    snapshot,
    requestId: 'request',
    timestamp: '2026-11-11T00:00:00.000Z',
  });
  const state = startRun({
    workflow: workflowFixture(),
    runId: 'run-b',
    projectSnapshotDigest: hash('d'),
    composition: compositionFixture(),
    timestamp: '2026-11-11T00:00:00.000Z',
  });
  state.status = 'waiting';
  state.trigger = {
    schemaVersion: 1,
    kind: 'test',
    identityDigest: hash('f'),
    facts: { specificationRoot: root },
  };
  state.changeLifecycle = {
    ...createChangeLifecycleSnapshot({
      identity: { runId: 'run-b', workspaceId: 'team', changeId: 'sample' },
    }),
    phase,
    currentWork: null,
    waitCondition: {
      schemaVersion: 1,
      kind: 'human-decision',
      waitId: `${kind}:request`,
      requestId: 'request',
      proposalDigest: approval.decisionRequest.proposalHash,
      inputDigest: hash('e'),
      reason: 'review',
    },
  };
  const events: TrajectoryEvent[] = [];
  const apply = vi.fn((input: ApplyLifecycleDecisionInput) => {
    approval = recordSpecificationApprovalDecision({
      state: approval,
      response: input.response,
      actor,
      timestamp: '2026-11-11T00:00:01.000Z',
      recordedViaRunId: 'run-b',
      isolation: 'branch',
    });
    return Promise.resolve();
  });
  const status = vi.fn(() => Promise.resolve(approval));
  const assertCurrentProposal = vi.fn(() => Promise.resolve({ approval, validation }));
  let changedDocumentDigest: `sha256:${string}` | undefined;
  const openCodeArtsReview = vi.fn(() => Promise.resolve());
  const showTerminalReview = vi.fn(() => Promise.resolve());
  const commitGuarded: RunStorePort['commitGuarded'] = async (_id, operation) => {
    const result = await operation({ state, trajectory: events, workflow: workflowFixture() });
    if (result.event && result.state) {
      events.push(result.event);
      Object.assign(state, result.state);
    }
    return result.value;
  };
  const reviewDocuments = vi.fn(() =>
    Promise.resolve(
      snapshot.artifacts.map((artifact) => ({
        artifactId: artifact.id,
        kind: artifact.kind,
        path: artifact.id + '.md',
        absolutePath: '/project/' + artifact.id + '.md',
        summary: 'Review ' + artifact.kind,
        digest: changedDocumentDigest ?? artifact.digest,
      })),
    ),
  );
  const service = new LifecycleHumanDecisions({
    workspaceRoot: '/project',
    openCodeArtsReview,
    showTerminalReview,
    store: {
      commitGuarded,
      recover: () => Promise.resolve(false),
      loadRun: () => Promise.resolve(state),
      loadTrajectory: () => Promise.resolve(events),
    },
    planning: {
      status,
      assertCurrentProposal,
      reviewDocuments,
    },
    apply,
  });
  const response = () => ({
    apiVersion: 'repoctopus/v1alpha1',
    kind: 'LifecycleHumanDecisionResponse',
    runId: 'run-b',
    phase,
    decisionKind:
      kind === 'workspace-intent'
        ? 'workspace-intent-revision'
        : phase === 'build'
          ? 'build-plan-risk'
          : `specification-${phase}`,
    requestId: 'request',
    proposalHash: approval.decisionRequest.proposalHash,
    decision: 'approve',
    ...(phase === 'open' ? { isolation: 'branch' } : {}),
    interaction: {
      channel: 'native',
      authorization: 'user-response',
      reference: 'test-private-reference',
    },
  });
  return {
    state,
    reviewDocuments,
    events,
    apply,
    status,
    assertCurrentProposal,
    service,
    response,
    openCodeArtsReview,
    showTerminalReview,
    changeDocument: () => {
      changedDocumentDigest = hash('7');
    },
    approveShared: () => {
      approval = recordSpecificationApprovalDecision({
        state: approval,
        response: {
          apiVersion: 'repoctopus/v1alpha1',
          kind: 'HumanDecisionResponse',
          requestId: 'request',
          proposalHash: approval.decisionRequest.proposalHash,
          decision: 'approve',
        },
        actor,
        timestamp: '2026-11-11T00:00:01.000Z',
        recordedViaRunId: 'run-a',
        isolation: 'worktree',
      });
    },
    approval: () => approval,
  };
}

describe('Lifecycle Human Decision authority facade', () => {
  it.each([
    { error: new Error('CodeArts unavailable'), status: 'failed' },
    { error: Object.assign(new Error('interrupted'), { signal: 'SIGINT' }), status: 'opening' },
  ])(
    'holds the original approval after a $status launch without relaunching',
    async ({ error, status }) => {
      const f = fixture();
      const wait = f.state.changeLifecycle!.waitCondition!;
      if (wait.kind !== 'human-decision') throw new Error('Expected a planning wait');
      wait.presentationHost = 'codearts';
      const ask = {
        schemaVersion: 2,
        continuation: 'ask',
        reason: 'human-decision',
        workId: null,
        attempt: null,
        checkEpoch: null,
      } as const;
      f.openCodeArtsReview.mockRejectedValueOnce(error);
      const held = await f.service.preparePlanningAsk('run-b', wait, ask);
      expect(held).toMatchObject({
        continuation: 'wait',
        planningPresentation: {
          terminalArgv: ['repoctopus', 'run', 'decide', '--run', 'run-b'],
        },
      });
      if (status === 'opening') expect(held.planningPresentation?.retryArgv).toBeUndefined();
      else
        expect(held.planningPresentation?.retryArgv).toEqual(
          expect.arrayContaining([wait.requestId, wait.proposalDigest]),
        );
      expect(held.humanDecision).toBeUndefined();
      vi.spyOn(f.service, 'read').mockRejectedValueOnce(
        new Error('temporary provider observation failure'),
      );
      expect(await f.service.preparePlanningAsk('run-b', wait, ask)).toMatchObject({
        continuation: 'wait',
      });
      const recovered = await f.service.read({ runId: 'run-b' });
      expect(recovered.presentation!.codearts?.status).toBe(status);
      expect(
        recovered.presentation!.choiceArgv.some((option) => option.decision === 'approve'),
      ).toBe(false);
      expect(await f.service.preparePlanningAsk('run-b', wait, ask)).toEqual(held);
      expect(f.openCodeArtsReview).toHaveBeenCalledOnce();
      expect(f.apply).not.toHaveBeenCalled();
    },
  );
  it.each(['open', 'design'] as const)(
    'opens all original files before the first %s ask and holds concurrent next',
    async (phase) => {
      const f = fixture(phase);
      const wait = f.state.changeLifecycle!.waitCondition!;
      if (wait.kind !== 'human-decision') throw new Error('Expected the planning wait');
      wait.presentationHost = 'codearts';
      const ask = {
        schemaVersion: 2,
        continuation: 'ask',
        reason: 'human-decision',
        workId: null,
        attempt: null,
        checkEpoch: null,
      } as const;
      let release!: () => void;
      let started!: () => void;
      const opening = new Promise<void>((resolve) => {
        started = resolve;
      });
      f.openCodeArtsReview.mockImplementationOnce(() => {
        started();
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      });
      const first = f.service.preparePlanningAsk('run-b', wait, ask);
      await opening;
      expect(await f.service.preparePlanningAsk('run-b', wait, ask)).toMatchObject({
        continuation: 'wait',
        reason: 'planning-presentation-required',
      });
      expect(f.openCodeArtsReview).toHaveBeenCalledOnce();
      release();
      expect(await first).toEqual(ask);
      expect(await f.service.preparePlanningAsk('run-b', wait, ask)).toEqual(ask);
      expect(f.openCodeArtsReview).toHaveBeenCalledOnce();
      expect(f.openCodeArtsReview.mock.calls[0]).toEqual([
        '/project',
        expect.arrayContaining([
          '/project/proposal.md',
          '/project/design.md',
          '/project/specs.md',
          '/project/tasks.md',
        ]),
      ]);
      expect(f.apply).not.toHaveBeenCalled();
    },
  );
  it.each(['open', 'design'] as const)(
    'binds CodeArts editor launch to the pending %s request, and never to a Host attestation',
    async (phase) => {
      const f = fixture(phase);
      const response = f.response();
      f.events.push({
        schemaVersion: 1,
        sequence: 1,
        eventId: 'gate',
        timestamp: '2026-11-30T00:00:00Z',
        type: 'change.lifecycle.transitioned',
        runId: 'run-b',
        stateVersion: f.state.stateVersion,
        compositionDigest: f.state.composition.compositionDigest,
        data: {
          observation: {
            kind: phase + '-gate',
            requestId: response.requestId,
            proposalDigest: response.proposalHash,
            presentationHost: 'codearts',
          },
        },
      });
      const input = {
        runId: 'run-b',
        requestId: response.requestId,
        proposalHash: response.proposalHash,
      };
      const wait = f.state.changeLifecycle!.waitCondition!;
      if (wait.kind !== 'human-decision') throw new Error('Expected a planning wait');
      expect(wait.presentationHost).toBeUndefined();
      f.reviewDocuments.mockRejectedValueOnce(
        new Error('Transient Provider error in recovered gate'),
      );
      const ask = {
        schemaVersion: 2,
        continuation: 'ask',
        reason: 'human-decision',
        workId: null,
        attempt: null,
        checkEpoch: null,
      } as const;
      expect(await f.service.preparePlanningAsk('run-b', wait, ask)).toMatchObject({
        continuation: 'wait',
        reason: 'planning-presentation-required',
      });
      const pending = await f.service.read(input);
      expect(pending.presentation?.codearts?.status).toBe('pending');
      expect(pending.presentation?.messageMarkdown).toContain('file:///');
      expect(f.openCodeArtsReview).not.toHaveBeenCalled();
      await expect(f.service.submit({ runId: 'run-b', response, actor })).rejects.toThrow(
        /must open the current planning documents/u,
      );
      await expect(f.service.present({ ...input, requestId: 'stale' })).rejects.toThrow(
        /No current CodeArts/u,
      );
      expect(f.openCodeArtsReview).not.toHaveBeenCalled();
      f.openCodeArtsReview.mockRejectedValueOnce(new Error('IDE missing'));
      await expect(f.service.present(input)).rejects.toThrow('IDE missing');
      expect((await f.service.read(input)).presentation?.codearts?.status).toBe('failed');
      expect((await f.service.present(input)).presentation?.codearts?.status).toBe('opened');
      await f.service.present(input);
      expect(f.openCodeArtsReview).toHaveBeenCalledTimes(2);
      expect(f.openCodeArtsReview).toHaveBeenLastCalledWith(
        '/project',
        expect.arrayContaining([
          '/project/proposal.md',
          '/project/design.md',
          '/project/specs.md',
          '/project/tasks.md',
        ]),
      );
      expect(f.apply).not.toHaveBeenCalled();
      const eventCount = f.events.length;
      await f.service.present(input, 'terminal');
      expect(f.showTerminalReview).toHaveBeenCalledOnce();
      expect(f.events).toHaveLength(eventCount);
      f.changeDocument();
      expect((await f.service.read(input)).presentation?.codearts?.status).toBe('pending');
      await expect(f.service.submit({ runId: 'run-b', response, actor })).rejects.toThrow(
        'must open the current planning documents',
      );
      await f.service.present(input);
      if (phase === 'open') f.approveShared();
      await f.service.submit({ runId: 'run-b', response, actor });
      expect(f.apply).toHaveBeenCalledOnce();
    },
  );
  it('explains the current approval choices and the resulting isolation without changing their IDs', async () => {
    const f = fixture();
    const current = await f.service.read({ runId: f.state.runId });
    expect(current).toMatchObject({
      requiresSubmission: true,
      presentation: {
        options: [{ id: 'approve' }, { id: 'revise' }, { id: 'reject' }],
        isolationOptions: [{ id: 'current' }, { id: 'branch' }, { id: 'worktree' }],
      },
    });
    expect(current.presentation?.question).toContain('Open');
    await f.service.submit({ runId: f.state.runId, response: f.response(), actor });
    expect((await f.service.read({ runId: f.state.runId })).presentation?.options).toMatchObject([
      { id: 'approve', label: 'Choose checkout' },
    ]);
    f.state.changeLifecycle!.waitCondition = null;
    expect((await f.service.read({ runId: f.state.runId })).presentation).toBeNull();
  });
  it('keeps a Verify repair answer scoped to the original Run and exposes its committed replay', async () => {
    const f = fixture('build', 'verify-repair');
    const response = { ...f.response(), phase: 'verify', decisionKind: 'verify-repair-stagnation' };
    const lifecycle = f.state.changeLifecycle!;
    lifecycle.phase = 'verify';
    const wait = lifecycle.waitCondition!;
    if (wait.kind !== 'human-decision') throw new Error('Expected fixture Human Decision');
    wait.verifyRepair = {
      attemptId: 'failed-attempt',
      bundleId: 'failed-bundle',
      failureSignature: hash('f'),
      failedNodeIds: ['check-a'],
      failedAcceptanceIds: ['acceptance-a'],
      affectedPackageIds: ['package-a'],
    };
    const record = (observation: Record<string, unknown>) =>
      f.events.push({
        schemaVersion: 1,
        sequence: f.events.length + 1,
        eventId: `event-${f.events.length}`,
        timestamp: '2026-11-11T00:00:00.000Z',
        type: 'change.lifecycle.transitioned',
        runId: f.state.runId,
        stateVersion: 1,
        compositionDigest: f.state.composition.compositionDigest,
        data: { observation },
      });
    record({ kind: 'verify-repair-decision-required', wait });
    const pending = await f.service.read({ runId: f.state.runId });
    expect(pending.presentation?.options[0]?.consequence).toContain('one');
    expect(pending.presentation?.pauseWithoutSubmission).toContain('paused');
    expect(await f.service.read({ runId: f.state.runId })).toMatchObject({
      phase: 'verify',
      status: 'pending',
      choices: ['approve'],
      presentation: {
        options: [{ id: 'approve' }],
      },
      materials: { wait },
    });
    f.apply.mockImplementationOnce(({ response: submitted }) => {
      record({
        kind: 'verify-repair-decision',
        requestId: submitted.requestId,
        proposalDigest: submitted.proposalHash,
        humanDecision: {
          decision: submitted.decision,
          actorId: actor.actorId,
          source: actor.source,
        },
      });
      lifecycle.waitCondition = null;
      lifecycle.phase = 'build';
      f.state.status = 'running';
      return Promise.resolve();
    });
    for (let i = 0; i < 2; i++)
      expect(await f.service.submit({ runId: f.state.runId, response, actor })).toMatchObject({
        phase: 'verify',
        status: 'accepted',
        authorityScope: 'run',
      });
    expect(f.apply).toHaveBeenCalledOnce();
    expect(f.status).not.toHaveBeenCalled();
    await expect(
      f.service.submit({
        runId: f.state.runId,
        response: { ...response, decision: 'reject' },
        actor,
      }),
    ).rejects.toThrow(/leave it pending/);
  });

  it.each(['approve', 'revise', 'reject'] as const)(
    'preserves the original Build Plan %s choice across recovery and rejects conflicting replay',
    async (choice) => {
      const f = fixture('build');
      const request = f.response();
      const event = (observation: Record<string, unknown>): TrajectoryEvent => ({
        schemaVersion: 1,
        sequence: f.events.length + 1,
        eventId: `event-${f.events.length}`,
        timestamp: '2026-11-11T00:00:00.000Z',
        type: 'change.lifecycle.transitioned',
        runId: 'run-b',
        stateVersion: 1,
        compositionDigest: f.state.composition.compositionDigest,
        data: { observation },
      });
      f.events.push(
        event({
          kind: 'build-plan-approval-required',
          requestId: request.requestId,
          evidence: { validationDigest: request.proposalHash },
        }),
      );
      f.apply.mockImplementationOnce((input) => {
        f.events.push(
          event({
            kind: 'build-plan-decision',
            requestId: input.response.requestId,
            proposalDigest: input.response.proposalHash,
            decision: choice === 'approve' ? 'approve' : 'reject',
            humanDecision: {
              decision: input.response.decision,
              actorId: input.actor.actorId,
              source: input.actor.source,
              interaction: input.interaction,
            },
          }),
        );
        f.state.changeLifecycle!.waitCondition = null;
        return Promise.resolve();
      });
      const response = { ...request, decision: choice };
      expect((await f.service.submit({ runId: 'run-b', response, actor })).decision?.decision).toBe(
        choice,
      );
      expect((await f.service.submit({ runId: 'run-b', response, actor })).decision?.decision).toBe(
        choice,
      );
      expect(f.apply).toHaveBeenCalledOnce();
      await expect(
        f.service.submit({
          runId: 'run-b',
          response: { ...response, decision: choice === 'approve' ? 'reject' : 'approve' },
          actor,
        }),
      ).rejects.toThrow(/conflicts/);
    },
  );

  it('recovers an Open intent selected before the approval write without asking for a new isolation', async () => {
    const f = fixture();
    const { createExecutionWorkspaceIntent } =
      await import('../domains/change-lifecycle/build-protocol.js');
    f.state.changeLifecycle!.workspaceIntent = createExecutionWorkspaceIntent({
      workspaceId: 'team',
      changeId: 'sample',
      isolation: 'branch',
    });
    const view = await f.service.read({ runId: 'run-b' });
    expect(view).toMatchObject({
      status: 'pending',
      selectedIsolation: 'branch',
      requiresSubmission: true,
    });
    await expect(
      f.service.submit({
        runId: 'run-b',
        response: { ...f.response(), isolation: 'worktree' },
        actor,
      }),
    ).rejects.toThrow(/already selected/);
    expect(f.apply).not.toHaveBeenCalled();
    expect((await f.service.submit({ runId: 'run-b', response: f.response(), actor })).status).toBe(
      'accepted',
    );
    expect(f.apply).toHaveBeenCalledOnce();
  });
  it('rejects another CLI Run before consulting shared approval or writing anything', async () => {
    const f = fixture();
    await expect(
      f.service.submit({ runId: 'run-other', response: f.response(), actor }),
    ).rejects.toThrow(/different Run/);
    expect(f.status).not.toHaveBeenCalled();
    expect(f.apply).not.toHaveBeenCalled();
  });
  it('does not let a Run without participation borrow a shared approved proposal', async () => {
    const f = fixture();
    f.approveShared();
    f.state.changeLifecycle!.waitCondition = null;
    const view = await f.service.read({
      runId: 'run-b',
      requestId: 'request',
      proposalHash: f.response().proposalHash,
    });
    expect(view.status).toBe('not-found');
    expect(f.status).not.toHaveBeenCalled();
    await expect(
      f.service.submit({ runId: 'run-b', response: f.response(), actor }),
    ).rejects.toThrow(/not attributable|original phase/);
    expect(f.apply).not.toHaveBeenCalled();
  });
  it('reuses shared approval provenance while still validating this Run isolation', async () => {
    const f = fixture();
    f.approveShared();
    f.apply.mockImplementationOnce(async () => {});
    const view = await f.service.submit({ runId: 'run-b', response: f.response(), actor });
    expect(f.apply).toHaveBeenCalledOnce();
    expect(view).toMatchObject({
      status: 'accepted',
      authorityScope: 'planning-change',
      recordedViaRunId: 'run-a',
    });
    expect(view.decision?.decision).toBe('approve');
  });
  it('gives the Host a response template when a shared approved proposal still needs this Run isolation', async () => {
    const f = fixture();
    f.approveShared();
    const view = await f.service.read({ runId: 'run-b' });
    expect(view).toMatchObject({
      status: 'accepted',
      requiresSubmission: true,
      runParticipation: 'waiting',
      requiredInputs: { approve: ['isolation'] },
    });
    expect(view.responseTemplate).toMatchObject({ runId: 'run-b', requestId: 'request' });
  });
  it('does not turn Open approval into Design authorization', async () => {
    const f = fixture('design');
    await expect(
      f.service.submit({
        runId: 'run-b',
        response: {
          ...f.response(),
          phase: 'open',
          decisionKind: 'specification-open',
          isolation: 'branch',
        },
        actor,
      }),
    ).rejects.toThrow(/original phase/);
    expect(f.apply).not.toHaveBeenCalled();
  });
  it('leaves an intent revision waiting when the user requests revision', async () => {
    const f = fixture('open', 'workspace-intent');
    f.apply.mockImplementationOnce(async () => {});
    const response: Record<string, unknown> = f.response();
    delete response.isolation;
    const view = await f.service.submit({
      runId: 'run-b',
      response: { ...response, decision: 'revise' },
      actor,
    });
    expect(view.status).toBe('not-applied');
    expect(f.state.status).toBe('waiting');
    expect(f.status).not.toHaveBeenCalled();
  });
  it('refuses pending planning drift before writing any decision', async () => {
    const f = fixture();
    f.assertCurrentProposal.mockRejectedValueOnce(new Error('Provider drift'));
    await expect(
      f.service.submit({ runId: 'run-b', response: f.response(), actor }),
    ).rejects.toThrow(/Provider drift/);
    expect(f.apply).not.toHaveBeenCalled();
    expect(f.approval().decision).toBeNull();
  });
  it('requires request selectors together and never creates a request on read', async () => {
    const f = fixture();
    await expect(f.service.read({ runId: 'run-b', requestId: 'request' })).rejects.toThrow(
      /together/,
    );
    f.state.changeLifecycle!.waitCondition = null;
    expect((await f.service.read({ runId: 'run-b' })).status).toBe('none');
    expect(f.apply).not.toHaveBeenCalled();
  });
  it('rejects untrusted execution actors even with a filled response file', async () => {
    const f = fixture();
    await expect(
      f.service.submit({
        runId: 'run-b',
        response: f.response(),
        actor: { ...actor, authenticated: false },
      }),
    ).rejects.toThrow(/trusted/);
    expect(f.apply).not.toHaveBeenCalled();
  });
});
