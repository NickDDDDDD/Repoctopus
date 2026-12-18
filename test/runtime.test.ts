import { evidenceDependencyFixture } from './helpers/evidence-inputs.js';
import { afterEach, describe, expect, it } from 'vitest';

import { WorkflowRunCoordinator } from '../domains/runtime/workflow-runs.js';
import { projectReconciliationDigest } from '../domains/runtime/authorized-rebind.js';
import { reconcileProjectSnapshots } from '../domains/project/snapshot.js';
import type { EvidenceGatePort, TelemetryBatch, TelemetryPort } from '../domains/runtime/types.js';
import { createWorkflowPackage } from '../domains/workflow-contract/package.js';
import { FileRuntimeStore } from '../platform/runtime/file-runtime-store.js';
import {
  compositionFixture,
  projectFixture,
  removeTemporaryDirectory,
  temporaryDirectory,
  workflowFixture,
} from './helpers/fixtures.js';

const cleanup: string[] = [];
afterEach(async () => Promise.all(cleanup.splice(0).map(removeTemporaryDirectory)));

class FlakyTelemetry implements TelemetryPort {
  attempts = 0;
  batches: TelemetryBatch[] = [];

  export(batch: TelemetryBatch): Promise<void> {
    this.attempts += 1;
    if (this.attempts === 1) return Promise.reject(new Error('collector unavailable'));
    this.batches.push(structuredClone(batch));
    return Promise.resolve();
  }
}

describe('Repoctopus runtime', () => {
  function evidenceWorkflow() {
    const definition = structuredClone(workflowFixture().definition);
    definition.steps[1]!.action.evidenceProfile = 'verify';
    return createWorkflowPackage(definition);
  }

  it('binds the first Skill use to Run, Checkpoint, and Trajectory idempotently', async () => {
    const workspace = await temporaryDirectory('repoctopus-skill-binding-');
    cleanup.push(workspace);
    const store = new FileRuntimeStore(workspace);
    const runtime = new WorkflowRunCoordinator(store, { async export() {} }, compositionFixture());
    await runtime.start({
      workflow: workflowFixture(),
      projectSnapshot: projectFixture(),
      runId: 'run-skill-binding',
    });
    const snapshot = {
      schemaVersion: 1 as const,
      name: 'tdd',
      provider: 'matt-builtins',
      invocation: { modelInvocable: true, userInvocable: true },
      contentDigest: `sha256:${'a'.repeat(64)}` as const,
      resourceManifestDigest: `sha256:${'b'.repeat(64)}` as const,
    };
    await runtime.bindSkill('run-skill-binding', snapshot);
    await runtime.bindSkill('run-skill-binding', snapshot);
    expect((await store.loadRun('run-skill-binding')).skillUsageSnapshots).toEqual([snapshot]);
    expect((await store.loadCheckpoint('run-skill-binding')).skillUsageSnapshots).toEqual([
      snapshot,
    ]);
    const trajectory = await store.loadTrajectory('run-skill-binding');
    expect(trajectory.map((item) => item.type)).toEqual(['run.started', 'skill.bound']);
    expect(JSON.stringify(trajectory)).not.toContain('SKILL.md');
    expect(JSON.stringify(trajectory)).not.toContain('.repoctopus/learning');
    await expect(
      runtime.bindSkill('run-skill-binding', {
        ...snapshot,
        contentDigest: `sha256:${'c'.repeat(64)}`,
      }),
    ).rejects.toThrow('Skill drift detected');
  });

  it('records compatible composition changes and blocks incompatible writes while keeping reads', async () => {
    const workspace = await temporaryDirectory('repoctopus-composition-drift-');
    cleanup.push(workspace);
    const telemetryBefore = compositionFixture({
      compositionDigest: `sha256:${'1'.repeat(64)}`,
      plugins: [
        {
          id: 'telemetry',
          version: '1.0.0',
          configDigest: `sha256:${'a'.repeat(64)}`,
          codeDigest: `sha256:${'a'.repeat(64)}`,
          descriptorDigest: `sha256:${'a'.repeat(64)}`,
          authorities: [],
          stateSchemas: {},
        },
      ],
    });
    const telemetryAfter = structuredClone(telemetryBefore);
    telemetryAfter.compositionDigest = `sha256:${'2'.repeat(64)}`;
    telemetryAfter.plugins[0]!.codeDigest = `sha256:${'b'.repeat(64)}`;
    telemetryAfter.plugins[0]!.descriptorDigest = `sha256:${'b'.repeat(64)}`;

    const initial = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      telemetryBefore,
    );
    await initial.start({
      workflow: workflowFixture(),
      projectSnapshot: projectFixture(),
      runId: 'run-composition-drift',
    });
    const compatible = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      telemetryAfter,
    );
    const proposed = await compatible.next('run-composition-drift');
    expect(proposed.value.state.composition.compositionDigest).toBe(
      telemetryAfter.compositionDigest,
    );
    expect(
      (await new FileRuntimeStore(workspace).loadTrajectory('run-composition-drift')).map(
        (item) => item.type,
      ),
    ).toEqual(['run.started', 'composition.changed', 'action.proposed']);

    const incompatibleComposition = compositionFixture({
      compositionDigest: `sha256:${'3'.repeat(64)}`,
      plugins: [
        {
          id: 'workflow-runs',
          version: '2.0.0',
          configDigest: `sha256:${'a'.repeat(64)}`,
          codeDigest: `sha256:${'c'.repeat(64)}`,
          descriptorDigest: `sha256:${'c'.repeat(64)}`,
          authorities: ['workflow-transition'],
          stateSchemas: { run: '2' },
        },
      ],
    });
    const incompatible = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      incompatibleComposition,
    );
    expect(
      (await incompatible.status('run-composition-drift')).compositionCompatibility.status,
    ).toBe('migration_required');
    const beforeRejectedWrite = await new FileRuntimeStore(workspace).loadTrajectory(
      'run-composition-drift',
    );
    await expect(incompatible.next('run-composition-drift')).rejects.toThrow(/migration_required/i);
    expect(
      (await incompatible.status('run-composition-drift')).compositionCompatibility.status,
    ).toBe('migration_required');
    expect(await new FileRuntimeStore(workspace).loadTrajectory('run-composition-drift')).toEqual(
      beforeRejectedWrite,
    );
  });

  async function waitingAtEvidence(runtime: WorkflowRunCoordinator, runId: string) {
    await runtime.start({
      workflow: evidenceWorkflow(),
      projectSnapshot: projectFixture(),
      runId,
    });
    const inspect = await runtime.next(runId);
    await runtime.record({
      runId,
      actionId: inspect.value.state.pendingActionId!,
      status: 'succeeded',
      summary: 'inspection complete',
    });
    return runtime.next(runId);
  }

  it('isolates runs started from the same project snapshot', async () => {
    const workspace = await temporaryDirectory('repoctopus-run-isolation-');
    cleanup.push(workspace);
    const runtime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      compositionFixture(),
    );
    const projectSnapshot = projectFixture();
    const workflow = workflowFixture();
    await runtime.start({ workflow, projectSnapshot, runId: 'run-isolated-a' });
    await runtime.start({ workflow, projectSnapshot, runId: 'run-isolated-b' });
    const first = await runtime.next('run-isolated-a');
    const second = await runtime.status('run-isolated-b');
    expect(first.value.state.pendingActionId).not.toBeNull();
    expect(second.state.pendingActionId).toBeNull();
    await expect(
      runtime.record({
        runId: 'run-isolated-b',
        actionId: first.value.state.pendingActionId!,
        status: 'succeeded',
        summary: 'wrong run',
      }),
    ).rejects.toThrow(/does not match pending action/i);
  });

  it('serializes concurrent writers and rejects the stale transition', async () => {
    const workspace = await temporaryDirectory('repoctopus-concurrent-writers-');
    cleanup.push(workspace);
    const runtime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      compositionFixture(),
    );
    await runtime.start({
      workflow: workflowFixture(),
      projectSnapshot: projectFixture(),
      runId: 'run-concurrent-writers',
    });
    const proposed = await runtime.next('run-concurrent-writers');
    const actionId = proposed.value.state.pendingActionId!;
    const results = await Promise.allSettled([
      runtime.record({
        runId: 'run-concurrent-writers',
        actionId,
        status: 'succeeded',
        summary: 'writer one',
        eventId: 'event-writer-one',
      }),
      runtime.record({
        runId: 'run-concurrent-writers',
        actionId,
        status: 'succeeded',
        summary: 'writer two',
        eventId: 'event-writer-two',
      }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await runtime.status('run-concurrent-writers')).trajectoryLength).toBe(3);
  });

  it('allows only one concurrent initializer for the same run identity', async () => {
    const workspace = await temporaryDirectory('repoctopus-concurrent-start-');
    cleanup.push(workspace);
    const runtime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      compositionFixture(),
    );
    const options = {
      workflow: workflowFixture(),
      projectSnapshot: projectFixture(),
      runId: 'run-concurrent-start',
    };
    const results = await Promise.allSettled([runtime.start(options), runtime.start(options)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await runtime.status(options.runId)).trajectoryLength).toBe(1);
  });

  it('replays telemetry backlog and records outcomes idempotently', async () => {
    const workspace = await temporaryDirectory('repoctopus-runtime-');
    cleanup.push(workspace);
    const telemetry = new FlakyTelemetry();
    let tick = 0;
    const runtime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      telemetry,
      compositionFixture(),
      () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)),
      () => `uuid-${tick}`,
    );
    const started = await runtime.start({
      workflow: workflowFixture(),
      projectSnapshot: projectFixture(),
      runId: 'run-runtime-1',
    });
    expect(started.diagnostics[0]?.code).toBe('telemetry.export-failed');
    const resumedRuntime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      telemetry,
      compositionFixture(),
      () => new Date(Date.UTC(2026, 0, 1, 0, 1, tick++)),
      () => `resumed-${tick}`,
    );
    const proposed = await resumedRuntime.next('run-runtime-1');
    expect(telemetry.batches[0]?.events.map((event) => event.type)).toEqual([
      'run.started',
      'action.proposed',
    ]);
    const actionId = proposed.value.state.pendingActionId!;
    const recorded = await resumedRuntime.record({
      runId: 'run-runtime-1',
      actionId,
      status: 'succeeded',
      summary: 'verified',
      eventId: 'event-runtime-1',
    });
    const replay = await resumedRuntime.record({
      runId: 'run-runtime-1',
      actionId,
      status: 'succeeded',
      summary: 'ignored duplicate payload',
      eventId: 'event-runtime-1',
    });
    expect(recorded.value.trajectoryLength).toBe(3);
    expect(replay.value.trajectoryLength).toBe(3);
    expect(replay.diagnostics[0]?.code).toBe('runtime.idempotent-replay');
  });

  it('blocks new decisions when repositories changed after a checkpoint', async () => {
    const workspace = await temporaryDirectory('repoctopus-reconcile-');
    cleanup.push(workspace);
    const runtime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      compositionFixture(),
      () => new Date('2026-01-01T00:00:00.000Z'),
      () => 'resume-event',
    );
    const previous = projectFixture({
      repositories: [
        {
          id: 'repository-1',
          name: 'workspace',
          path: 'C:/project',
          remoteIdentity: 'example.com/team/project',
          branch: 'main',
          head: 'a'.repeat(40),
          worktree: { dirty: false, digest: 'clean', staged: 0, unstaged: 0, untracked: 0 },
        },
      ],
    });
    await runtime.start({
      workflow: workflowFixture(),
      projectSnapshot: previous,
      runId: 'run-reconcile',
    });
    const current = projectFixture({ root: 'C:/different-project' });
    const [resumed, replayedResume] = await Promise.all([
      runtime.resume({
        runId: 'run-reconcile',
        currentProjectSnapshot: current,
      }),
      runtime.resume({
        runId: 'run-reconcile',
        currentProjectSnapshot: current,
      }),
    ]);
    expect(resumed.value.reconciliation).toMatchObject({ changed: true });
    expect(resumed.value.state.reconciliationRequired).toBe(true);
    expect(resumed.value.nextAction).toBeNull();
    expect(replayedResume.value.trajectoryLength).toBe(resumed.value.trajectoryLength);
    const blocked = await runtime.next('run-reconcile');
    expect(blocked.value.nextAction).toBeNull();
    expect(blocked.diagnostics[0]?.message).toMatch(/reconciliation/i);
  });

  it('reports content drift without globally blocking the recovered continuation', async () => {
    const workspace = await temporaryDirectory('repoctopus-content-drift-');
    cleanup.push(workspace);
    const runtime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      compositionFixture(),
      () => new Date('2026-01-01T00:00:00.000Z'),
      () => 'resume-content-event',
    );
    const previous = projectFixture({
      repositories: [
        {
          id: 'repository-1',
          name: 'workspace',
          path: 'C:/project',
          remoteIdentity: 'example.com/team/project',
          branch: 'main',
          head: 'a'.repeat(40),
          worktree: { dirty: false, digest: 'clean', staged: 0, unstaged: 0, untracked: 0 },
        },
      ],
    });
    await runtime.start({
      workflow: workflowFixture(),
      projectSnapshot: previous,
      runId: 'run-content-drift',
    });
    const current = projectFixture({
      repositories: previous.repositories.map((repository, index) =>
        index === 0 ? { ...repository, head: 'b'.repeat(40) } : repository,
      ),
    });

    const resumed = await runtime.resume({
      runId: 'run-content-drift',
      currentProjectSnapshot: current,
    });

    expect(resumed.value.reconciliation).toMatchObject({
      changed: true,
      changeClass: 'content',
      requiresReconciliation: false,
    });
    expect(resumed.value.state.reconciliationRequired).toBe(false);
    expect(resumed.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain(
      'runtime.project-changed',
    );
  });

  it.each([
    ['branch', { branch: 'feature' }],
    ['remote', { remoteIdentity: 'example.com/other/project' }],
    ['topology', null],
  ] as const)('keeps %s identity drift fail closed', async (label, repositoryPatch) => {
    const workspace = await temporaryDirectory(`repoctopus-${label}-drift-`);
    cleanup.push(workspace);
    const runtime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      compositionFixture(),
      () => new Date('2026-01-01T00:00:00.000Z'),
      () => `resume-${label}-event`,
    );
    const repository = {
      id: 'repository-1',
      name: 'workspace',
      path: 'C:/project',
      remoteIdentity: 'example.com/team/project',
      branch: 'main',
      head: 'a'.repeat(40),
      worktree: { dirty: false, digest: 'clean', staged: 0, unstaged: 0, untracked: 0 },
    };
    const previous = projectFixture({ repositories: [repository] });
    await runtime.start({
      workflow: workflowFixture(),
      projectSnapshot: previous,
      runId: `run-${label}-drift`,
    });
    const current = projectFixture({
      repositories:
        repositoryPatch === null
          ? [repository, { ...repository, id: 'repository-2', name: 'worker' }]
          : [{ ...repository, ...repositoryPatch }],
    });

    const resumed = await runtime.resume({
      runId: `run-${label}-drift`,
      currentProjectSnapshot: current,
      ...(label === 'branch'
        ? {
            authorizedReconciliation: {
              kind: 'authorized-protected-branch-rebind' as const,
              authorizationDigest: `sha256:${'f'.repeat(64)}` as const,
              projectReconciliationDigest: projectReconciliationDigest(
                reconcileProjectSnapshots(previous, current),
              ),
            },
          }
        : {}),
    });

    expect(resumed.value.reconciliation).toMatchObject({
      changeClass: 'identity',
      requiresReconciliation: true,
    });
    expect(resumed.value.state.reconciliationRequired).toBe(true);
    expect(resumed.value.nextAction).toBeNull();
  });

  it('keeps the frozen workflow and reports source drift', async () => {
    const workspace = await temporaryDirectory('repoctopus-workflow-drift-');
    cleanup.push(workspace);
    const original = workflowFixture();
    const changed = workflowFixture();
    changed.definition.metadata.version = '2.0.0';
    changed.digest = 'changed-workflow-digest';
    const runtime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      compositionFixture(),
      () => new Date('2026-01-01T00:00:00.000Z'),
      () => 'unused',
      { load: () => Promise.resolve(changed) },
    );
    await runtime.start({
      workflow: original,
      workflowSource: 'workflows/project.yaml',
      projectSnapshot: projectFixture(),
      runId: 'run-workflow-drift',
    });
    const status = await runtime.status('run-workflow-drift');
    expect(status.state.workflowDigest).toBe(original.digest);
    expect(status.workflowDrift).toMatchObject({
      checked: true,
      changed: true,
      expectedDigest: original.digest,
      currentDigest: changed.digest,
    });
  });

  it('rejects a manually reported success for an evidence-protected step', async () => {
    const workspace = await temporaryDirectory('repoctopus-runtime-evidence-required-');
    cleanup.push(workspace);
    const runtime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      compositionFixture(),
    );
    const waiting = await waitingAtEvidence(runtime, 'run-evidence-required');
    await expect(
      runtime.record({
        runId: 'run-evidence-required',
        actionId: waiting.value.state.pendingActionId!,
        status: 'succeeded',
        summary: 'manual success',
      }),
    ).rejects.toThrow(/Runtime evidence attempt/i);
    expect((await runtime.status('run-evidence-required')).state.status).toBe('waiting');
  });

  it('re-evaluates a bound Evidence Gate and records it in the transition', async () => {
    const workspace = await temporaryDirectory('repoctopus-runtime-evidence-gate-');
    cleanup.push(workspace);
    const evaluations: Parameters<EvidenceGatePort['evaluate']>[0][] = [];
    const gate: EvidenceGatePort = {
      evaluate(input) {
        evaluations.push(input);
        return Promise.resolve({
          schemaVersion: 3,
          dependencies: evidenceDependencyFixture('gate', 'gate-fixture'),
          kind: 'EvidenceGateProjection',
          failureKind: 'none',
          workflowRunId: input.workflowRunId,
          workflowActionId: input.workflowActionId,
          workflowStepId: input.workflowStepId,
          workflowStateVersion: input.workflowStateVersion ?? null,
          checkEpoch: input.checkEpoch ?? null,
          compositionDigest: compositionFixture().compositionDigest,
          profileId: input.profileId,
          bundleId: 'bundle-verified',
          inputFingerprint: 'fingerprint-current',
          verificationInputDigest: null,
          acceptanceSetHash: null,
          outcome: 'passed',
          status: 'satisfied',
          reason: 'current Runtime evidence passed',
        });
      },
    };
    const runtime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      compositionFixture(),
      undefined,
      undefined,
      undefined,
      gate,
    );
    const waiting = await waitingAtEvidence(runtime, 'run-evidence-gate');
    const completed = await runtime.record({
      runId: 'run-evidence-gate',
      actionId: waiting.value.state.pendingActionId!,
      status: 'succeeded',
      summary: 'verified by Runtime',
      evidenceAttemptId: 'attempt-verified',
    });
    expect(completed.value.state.status).toBe('completed');
    expect(evaluations).toEqual([
      expect.objectContaining({
        attemptId: 'attempt-verified',
        workflowRunId: 'run-evidence-gate',
        workflowActionId: waiting.value.state.pendingActionId,
        workflowStepId: waiting.value.state.currentStep,
        workflowStateVersion: waiting.value.state.stateVersion,
        profileId: 'verify',
      }),
    ]);
    const store = new FileRuntimeStore(workspace);
    const trajectory = await store.loadTrajectory('run-evidence-gate');
    expect(trajectory.at(-1)?.data).toMatchObject({
      evidenceAttemptId: 'attempt-verified',
      evidenceGate: {
        workflowRunId: 'run-evidence-gate',
        bundleId: 'bundle-verified',
        status: 'satisfied',
      },
    });
    expect(completed.value.state.acceptedEvidenceBundleIds).toEqual(['bundle-verified']);
    expect((await store.loadCheckpoint('run-evidence-gate')).acceptedEvidenceBundleIds).toEqual([
      'bundle-verified',
    ]);
  });

  it('keeps the protected step waiting when the Evidence Gate is blocked', async () => {
    const workspace = await temporaryDirectory('repoctopus-runtime-evidence-blocked-');
    cleanup.push(workspace);
    const gate: EvidenceGatePort = {
      evaluate(input) {
        return Promise.resolve({
          schemaVersion: 3,
          dependencies: evidenceDependencyFixture('gate', 'gate-fixture'),
          kind: 'EvidenceGateProjection',
          failureKind: 'none',
          workflowRunId: input.workflowRunId,
          workflowActionId: input.workflowActionId,
          workflowStepId: input.workflowStepId,
          workflowStateVersion: input.workflowStateVersion ?? null,
          checkEpoch: input.checkEpoch ?? null,
          compositionDigest: compositionFixture().compositionDigest,
          profileId: input.profileId,
          bundleId: 'bundle-stale',
          inputFingerprint: 'fingerprint-stale',
          verificationInputDigest: null,
          acceptanceSetHash: null,
          outcome: 'incomplete',
          status: 'blocked',
          reason: 'inputs changed after verification',
        });
      },
    };
    const runtime = new WorkflowRunCoordinator(
      new FileRuntimeStore(workspace),
      { async export() {} },
      compositionFixture(),
      undefined,
      undefined,
      undefined,
      gate,
    );
    const waiting = await waitingAtEvidence(runtime, 'run-evidence-blocked');
    await expect(
      runtime.record({
        runId: 'run-evidence-blocked',
        actionId: waiting.value.state.pendingActionId!,
        status: 'succeeded',
        summary: 'stale evidence',
        evidenceAttemptId: 'attempt-stale',
      }),
    ).rejects.toThrow(/inputs changed after verification/i);
    expect((await runtime.status('run-evidence-blocked')).state.status).toBe('waiting');
  });
});
