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

function fixture(phase: 'shape' = 'shape', kind = 'shape-approval') {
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
    approvalPhase: 'design',
    changeBranch: {
      repositoryId: 'workspace',
      remoteIdentity: 'github.com/team/workspace',
      sourceBranch: 'change/sample',
      targetBranch: 'main',
      remoteOid: '1'.repeat(40),
    },
    buildStrategyDigest: hash('c'),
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
    decisionKind: 'specification-shape',
    requestId: 'request',
    proposalHash: approval.decisionRequest.proposalHash,
    decision: 'approve',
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
  it.each(['shape'] as const)(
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
  it.each(['shape'] as const)(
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
            kind: phase + '-proposed',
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
      await f.service.submit({ runId: 'run-b', response, actor });
      expect(f.apply).toHaveBeenCalledOnce();
    },
  );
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
