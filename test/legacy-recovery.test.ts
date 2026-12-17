import { it, expect } from 'vitest';
import { createChangeLifecycleSnapshot } from '../domains/change-lifecycle/definition.js';
import { changeRunId } from '../domains/change-lifecycle/host-workflow.js';
import { startRun } from '../domains/engine/loop.js';
import {
  createExecutionWorkspaceIntent,
  createExecutionWorkspaceBinding,
} from '../domains/change-lifecycle/build-protocol.js';
import { verifyRepairFixture } from './helpers/verify-repair-fixture.js';
import { hostAbsolutePath } from './helpers/host-path.js';
import { endLocalRun, recoveryPreview, recoveryScope } from '../domains/runtime/legacy-recovery.js';
import { WorkflowRunCoordinator, NoopTelemetry } from '../domains/runtime/workflow-runs.js';
import { FileRuntimeStore } from '../platform/runtime/file-runtime-store.js';
import { locateChange } from '../platform/runtime/locate-change.js';
import {
  workflowFixture,
  projectFixture,
  compositionFixture,
  temporaryDirectory,
  removeTemporaryDirectory,
} from './helpers/fixtures.js';

const workspaceId = 'team';
const changeId = 'legacy';
const runId = changeRunId({ workspaceId, changeId });
const request = { runId, to: 'end' as const, actor: 'local-user' };
const workflow = workflowFixture();
const projectSnapshot = projectFixture();
const composition = compositionFixture();
const timestamp = '2026-12-01T10:00:00Z';

function fixture(phase: 'shape' | 'build' | 'verify' | 'archive') {
  const state = startRun({
    workflow,
    runId,
    composition,
    timestamp,
    projectSnapshotDigest: projectSnapshot.digest,
  });
  const { identity, definition } = createChangeLifecycleSnapshot({
    identity: { workspaceId, changeId, runId },
  });
  state.status = 'blocked';
  state.reconciliationRequired = true;
  state.changeLifecycle = {
    schemaVersion: 2,
    identity,
    definition,
    phase,
    ...(phase === 'shape' ? { protocol: 'tasks-v1' as const } : {}),
    revision: 3,
    checkEpoch: 2,
    currentWork: null,
    waitCondition: null,
    blocker: {
      code: 'checks-failed',
      message: 'Team checks failed',
      evidenceIds: [],
      sinceRevision: 3,
    },
  };
  if (phase === 'verify')
    Object.assign(state.changeLifecycle, { verificationInput: { schemaVersion: 1 } });
  if (phase === 'build')
    Object.assign(state.changeLifecycle, { buildProtocol: { schemaVersion: 1 } });
  if (phase === 'archive') {
    const digest = 'sha256:' + 'a'.repeat(64);
    Object.assign(state, {
      workExecution: {
        schemaVersion: 3,
        workId: 'publish',
        status: 'unknown',
        unknownKind: 'external-side-effect',
        inputDigest: digest,
        checkEpoch: 2,
        attempt: 1,
      },
    });
  }
  return state;
}

it('offers local termination to active Runs, including those already handed off', () => {
  const state = fixture('archive');
  const lifecycle = state.changeLifecycle!;
  lifecycle.protocol = 'tasks-v1';
  for (const phase of ['shape', 'build', 'verify', 'archive'] as const) {
    lifecycle.phase = phase;
    expect(recoveryPreview(state, request).phase).toBe(phase);
  }
  lifecycle.legacyHandoff = { strategyDigest: `sha256:${'a'.repeat(64)}` };
  expect(recoveryPreview(state, request).phase).toBe('archive');
});

it.each(['shape', 'build', 'verify', 'archive'] as const)(
  'ends %s locally, retains unknowns and refuses late writes',
  async (phase) => {
    const root = await temporaryDirectory('local-end-');
    try {
      const store = new FileRuntimeStore(root);
      const state = fixture(phase);
      const event = {
        schemaVersion: 1 as const,
        sequence: 1,
        stateVersion: 0,
        eventId: 'start',
        timestamp,
        runId,
        compositionDigest: composition.compositionDigest,
        type: 'run.started' as const,
        data: {},
      };
      await store.initialize({ state, workflow, projectSnapshot, event });
      const before = await store.inspect(runId);
      const preview = await endLocalRun(store, request);
      if (preview.status !== 'preview') throw new Error('Preview expected');
      expect(preview.phase).toBe(phase);
      if (phase === 'archive') expect(preview.pending).toHaveLength(2);
      expect(await store.inspect(runId)).toEqual(before);
      const confirm = { ...request, confirm: preview.confirmation, reason: 'Stop local execution' };
      await expect(endLocalRun(store, { ...confirm, actor: 'someone-else' })).rejects.toThrow(
        /Stale/,
      );
      await expect(endLocalRun(store, { ...confirm, reason: ' ' })).rejects.toThrow(/reason/);
      const advanced = { ...state, stateVersion: 1 };
      await store.commit({
        state: advanced,
        previousStateVersion: 0,
        event: { ...event, eventId: 'changed', sequence: 2, stateVersion: 1 },
      });
      await expect(endLocalRun(store, confirm)).rejects.toThrow(/Stale/);
      confirm.confirm = recoveryPreview(advanced, request).confirmation;
      expect((await endLocalRun(store, confirm)).status).toBe('applied');
      const restarted = new FileRuntimeStore(root);
      expect((await endLocalRun(restarted, confirm)).status).toBe('replayed');
      await expect(endLocalRun(restarted, { ...confirm, reason: 'different' })).rejects.toThrow(
        /original confirmation/,
      );
      const ended = await restarted.loadRun(runId);
      expect(ended.status).toBe('manually_ended');
      expect(ended.workExecution).toEqual(state.workExecution);
      expect(ended.acceptedEvidenceBundleIds).toEqual([]);
      expect((await locateChange(root, workspaceId)).kind).toBe('none');
      expect((await locateChange(root, workspaceId, changeId)).kind).toBe('done');
      const coordinator = new WorkflowRunCoordinator(restarted, new NoopTelemetry(), composition);
      expect((await coordinator.next(runId)).value.changeLifecycle?.nextActions).toEqual([]);
      expect((await coordinator.resume({ runId })).value.continuation?.continuation).toBe('done');
      await expect(
        restarted.commit({
          state: { ...state, status: 'running', stateVersion: 3 },
          previousStateVersion: 2,
          event: { ...event, eventId: 'late', sequence: 4, stateVersion: 3 },
        }),
      ).rejects.toThrow(/immutable/);
      const trajectory = await restarted.loadTrajectory(runId);
      expect(trajectory).toHaveLength(3);
      expect(trajectory.at(-1)?.data).toMatchObject({
        preview: { phase, actor: request.actor, blocker: state.changeLifecycle!.blocker },
        reason: confirm.reason,
        changeLifecycleTransition: {
          transitionId: 'run.manually-ended',
          to: { status: 'manually_ended' },
        },
      });
    } finally {
      await removeTemporaryDirectory(root);
    }
  },
);

it.each(['failed', 'completed', 'migration_required', 'manually_ended'] as const)(
  'protects %s history',
  (status) => {
    expect(() => recoveryPreview({ ...fixture('archive'), status }, request)).toThrow(/active/);
  },
);

it('checks original authorization per repository even without a remaining Plan', () => {
  const { protocol } = verifyRepairFixture();
  const intent = createExecutionWorkspaceIntent({ workspaceId, changeId, isolation: 'branch' });
  const branch = 'codex/repair';
  const repositories = ['workspace', 'other'].map((repositoryId) => ({
    repositoryId,
    checkoutPath: hostAbsolutePath(repositoryId),
    branch,
    head: 'b'.repeat(40),
    worktreeId: repositoryId,
    workspaceOwned: true as const,
  }));
  const binding = createExecutionWorkspaceBinding({ intent, repositories });
  const project = projectFixture({
    repositories: repositories.map(({ repositoryId: id, checkoutPath: path }) => ({
      id,
      name: id,
      path,
      branch,
      head: 'a'.repeat(40),
      remoteIdentity: null,
      worktree: { dirty: false, staged: 0, unstaged: 0, untracked: 0, digest: 'clean' },
    })),
  });
  const lifecycle = {
    ...fixture('build').changeLifecycle!,
    workspaceIntent: intent,
    buildProtocol: { ...protocol, binding: null, plan: null, planEvidence: null },
  };
  const changed = (repositoryId: string) => ({ repositoryId, paths: ['src/0/main.ts'] });
  const accepted = changed('workspace');
  expect(recoveryScope(lifecycle, binding, project, [accepted], []).writeScopes).toEqual([
    accepted,
  ]);
  expect(() =>
    recoveryScope(lifecycle, binding, project, [accepted, changed('other')], []),
  ).toThrow(/outside approved/);
  expect(() => recoveryScope(lifecycle, binding, project, [accepted], [branch])).toThrow(
    /protected branch/,
  );
});
