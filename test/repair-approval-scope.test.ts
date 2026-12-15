import { EvidenceCoordinator } from '../services/evidence-coordinator.js';
import { createEvidenceReceipt } from '../domains/evidence/receipt.js';
import { createEvidenceBundle } from '../domains/evidence/gate.js';
import { applyLifecycleRecoveryDecision } from '../domains/change-lifecycle/transition.js';
import { BUILTIN_CHANGE_LIFECYCLE_DEFINITION as definition } from '../domains/change-lifecycle/definition.js';
import { expect, it, vi } from 'vitest';
import { WorkflowRuns } from '../services/workflow-runs.js';
import type { RunState } from '../domains/engine/types.js';
import { repairDigest as sha, verifyRepairFixture } from './helpers/verify-repair-fixture.js';
import { createVerificationInput } from '../domains/change-lifecycle/verification-input.js';
import type { EvidenceExecutionPlan } from '../domains/feedback/profile.js';

it.each([
  [1, 1],
  [1, 2],
  [1, 4],
  [4, 4],
])('binds Verify approval to the original scope (%i then %i)', async (first, final) => {
  const f = verifyRepairFixture();
  const plan: EvidenceExecutionPlan = {
    schemaVersion: 1,
    profileId: 'verify',
    configDigest: sha('config'),
    order: ['check'],
    nodes: [
      {
        id: 'check',
        type: 'command',
        repository: 'workspace',
        repositoryPath: '.',
        required: true,
        covers: ['*'],
        dependsOn: [],
        executable: 'node',
        args: [],
        timeoutMs: 1000,
        cache: false,
        zeroTests: 'blocking',
      },
    ],
  };
  plan.nodes = f.plan.packages.map((p, i) => ({
    ...plan.nodes[0]!,
    id: 'check-' + i,
    covers: [...p.acceptanceRefs],
  }));
  plan.order = plan.nodes.map((n) => n.id);
  const verification = createVerificationInput({
    runId: f.runId,
    checkEpoch: 9,
    tasks: f.tasks.tasks.map((t) => ({ ...t, status: 'completed' })),
    plan,
    fingerprint: {
      algorithm: 'sha256',
      digest: 'fingerprint',
      manifest: {
        schemaVersion: 3,
        profileId: 'verify',
        sharedConfigDigest: sha('config'),
        localConfigDigest: null,
        repositories: [
          {
            repositoryId: 'workspace',
            head: 'a'.repeat(40),
            tree: 'b'.repeat(40),
            dirtyFiles: [],
            inputPolicyDigest: sha('policy'),
            controlPlane: { digest: sha('control'), files: [] },
          },
        ],
        nodeInputs: [],
        planningProjection: null,
        tools: {},
        adapters: {},
        inputArtifactDigests: [],
      },
    },
    projectConfigDigest: sha('config'),
    compositionDigest: sha('composition'),
    skills: [
      {
        schemaVersion: 1,
        name: 'repoctopus-verify-change',
        provider: 'test',
        invocation: { modelInvocable: true, userInvocable: false },
        contentDigest: sha('skill'),
        resourceManifestDigest: sha('resources'),
      },
    ],
  });
  const work = {
    workId: 'verify-work',
    kind: 'evidence.verify',
    checkEpoch: 9,
    inputDigest: verification.digest,
    validatorProfile: { id: 'verify-validator' },
  };
  const lifecycle = {
    phase: 'verify',
    status: 'running',
    checkEpoch: 9,
    currentWork: work,
    verificationInput: verification,
    buildProtocol: f.protocol,
  };
  const state = {
    runId: f.runId,
    status: 'running',
    changeLifecycle: lifecycle,
    workExecution: {
      workId: work.workId,
      checkEpoch: 9,
      inputDigest: verification.digest,
      attempt: 1,
      status: 'validated',
      validatorId: 'verify-validator',
      receiptId: 'review-receipt',
      actionOutcome: { status: 'succeeded' },
    },
  } as unknown as RunState;
  const coverage = [...verification.acceptanceCoverage].sort((a, b) =>
    a.nodeIds[0]!.localeCompare(b.nodeIds[0]!),
  );
  const receipts = coverage.map((_, i) =>
    createEvidenceReceipt({
      compositionDigest: sha('composition'),
      attemptId: 'original-attempt',
      nodeId: `check-${i}`,
      adapter: 'command',
      trust: 'verified',
      freshness: 'fresh',
      status: i === 0 ? 'failed' : 'passed',
      inputFingerprint: sha(`inputs-${i}`).slice(7),
      startedAt: '2026-11-09T00:00:00Z',
      completedAt: '2026-11-09T00:00:01Z',
      artifacts: [],
      findings: [],
    }),
  );
  const bundle = createEvidenceBundle({
    attemptId: 'original-attempt',
    compositionDigest: sha('composition'),
    profileId: 'verify',
    inputFingerprint: 'fingerprint',
    createdAt: '2026-11-09T00:00:02Z',
    artifactDigests: [],
    receiptIds: receipts.map((r) => r.receiptId),
    findings: [],
    checks: receipts.map((r) => ({
      nodeId: r.nodeId,
      required: true,
      status: r.status,
      trust: r.trust,
      freshness: r.freshness,
      receiptId: r.receiptId,
    })),
    acceptanceTrace: {
      schemaVersion: 1,
      verificationInputDigest: verification.digest,
      acceptanceSetHash: verification.acceptanceSetHash,
      total: 4,
      passed: 3,
      failed: 1,
      missing: 0,
      digest: sha('trace'),
      entries: coverage.map((c, i) => ({
        ...c,
        nodeIds: [...c.nodeIds],
        status: i === 0 ? 'failed' : 'passed',
        receiptIds: [receipts[i]!.receiptId],
      })),
    },
  });

  const fp = {
    manifest: {
      repositories: [],
      nodeInputs: receipts.map((r) => ({
        nodeId: r.nodeId,
        derivedFrom: [],
        outputs: [],
        dependencies: r.dependencies.dependencies,
        predecessorNodeIds: [],
        fingerprint: r.sourceFingerprint,
      })),
    },
  };
  const ec = Object.create(EvidenceCoordinator.prototype) as EvidenceCoordinator;
  const sequence = [first, final];
  Object.defineProperties(ec, {
    status: {
      value: () =>
        Promise.resolve({
          context: {
            workflowBinding: {
              workflowRunId: f.runId,
              workflowActionId: work.workId,
              checkEpoch: 9,
              workflowInputDigest: verification.digest,
            },
            profileId: 'verify',
            plan,
            fingerprint: fp,
          },
          bundle,
        }),
    },
    store: {
      value: {
        loadReceipt: (id: string) => Promise.resolve(receipts.find((r) => r.receiptId === id)),
      },
    },
    effectiveConfig: { value: () => Promise.resolve({}) },
    workspace: { value: process.cwd() },
    fingerprint: {
      value: () => {
        const n = sequence.shift() ?? final;
        return Promise.resolve(
          n === 1
            ? fp
            : {
                manifest: {
                  ...fp.manifest,
                  nodeInputs: fp.manifest.nodeInputs.map((x, i) =>
                    i > 0 && i < n ? { ...x, fingerprint: sha('drift' + i).slice(7) } : x,
                  ),
                },
              },
        );
      },
    },
  });
  const detectRepairScope = vi.fn(ec.verifyRepairFacts.bind(ec));
  const recordContinuation = vi.fn();
  const gate = {
    schemaVersion: 3,
    workflowRunId: f.runId,
    workflowActionId: work.workId,
    workflowStepId: 'verify',
    checkEpoch: 9,
    profileId: 'verify',
    compositionDigest: sha('composition'),
    inputFingerprint: 'fingerprint',
    verificationInputDigest: verification.digest,
    acceptanceSetHash: verification.acceptanceSetHash,
    status: 'blocked',
    failureKind: 'implementation',
    bundleId: bundle.bundleId,
    reason: 'implementation failed',
  };
  const runOrResume = vi.fn().mockResolvedValue({
    context: { attemptId: 'original-attempt' },
    bundle,
  });

  Object.assign(lifecycle, {
    identity: { runId: f.runId, workspaceId: 'team', changeId: 'verify-repair' },
    definition: { id: definition.id, version: definition.version },
    revision: 3,
    workspaceIntent: {
      workspaceId: 'team',
      changeId: 'verify-repair',
      isolation: 'branch',
      semanticDigest: sha('intent'),
    },
    tasks: f.tasks.tasks,
    planningDigest: f.tasks.digest,
    blocker: null,
    waitCondition: null,
  });
  Object.assign(work, { phase: 'verify' });
  Object.assign(state, {
    composition: { compositionDigest: sha('composition') },
    projectSnapshotDigest: sha('snapshot'),
    trigger: {
      facts: {
        projectConfigDigest: sha('config'),
        specificationRoot: { repositoryId: 'workspace' },
      },
    },
  });
  let reduced: ReturnType<typeof applyLifecycleRecoveryDecision>['snapshot'] | undefined;
  const acceptRecoveryDecision = async (
    _id: string,
    decision: Parameters<typeof applyLifecycleRecoveryDecision>[0]['decision'],
    materialization: Parameters<typeof applyLifecycleRecoveryDecision>[0]['materialization'],
    options: { reobserve: (state: RunState) => Promise<void> },
  ) => {
    await options.reobserve(state);
    reduced = applyLifecycleRecoveryDecision({
      definition,
      current: { ...state.changeLifecycle!, status: 'running' },
      decision,
      materialization,
    }).snapshot;
    return { value: { state: { ...state, changeLifecycle: reduced } }, diagnostics: [] };
  };
  const acceptChangeObservation = vi.fn().mockResolvedValue({
    value: { state: { ...state, status: 'waiting' } },
    diagnostics: [],
  });
  const service = Object.create(WorkflowRuns.prototype) as WorkflowRuns;
  Object.defineProperties(service, {
    operations: {
      value: { run: (_options: unknown, operation: () => Promise<unknown>) => operation() },
    },
    recoverEvidenceWorkspace: { value: vi.fn() },
    observeChangePlanning: {
      value: vi
        .fn()

        .mockResolvedValue({ status: 'authorized' }),
    },
    coordinator: {
      value: {
        status: vi.fn().mockResolvedValue({ state }),
        acceptChangeObservation,
        bindSkill: vi.fn(),
        acceptRecoveryDecision,
      },
    },
    ctx: {
      value: {
        runStore: {
          loadProjectSnapshot: vi.fn().mockResolvedValue({ repositories: [{ id: 'workspace' }] }),
          loadRun: vi.fn().mockResolvedValue(state),
        },
        workExecutionAuthority: { recordContinuation, recordWorkCreated: vi.fn() },
        evidenceCoordinator: {
          unsettledWorkAttemptIds: vi.fn().mockResolvedValue([]),
          runOrResume,
          evaluate: vi.fn().mockResolvedValue(gate),
          verifyRepairFacts: detectRepairScope,
        },
      },
    },
  });

  Object.defineProperties(service, {
    assertEvidenceWorkspaceAuthorityCurrent: { value: vi.fn() },
    resolveLifecycleWorkSkills: {
      value: vi.fn().mockResolvedValue({
        actionSkill: {
          schemaVersion: 1,
          name: 'repoctopus-build-plan',
          provider: 'test',
          invocation: { modelInvocable: true, userInvocable: false },
          contentDigest: sha('skill'),
          resourceManifestDigest: sha('resources'),
        },
        augmentationSkills: [],
      }),
    },
  });
  const attempt = service.verifyChange({ runId: f.runId, attemptId: 'original-attempt' });
  if (first !== final) {
    expect((await attempt).value).toMatchObject({
      gate: 'blocked',
      attemptId: 'original-attempt',
      bundleId: bundle.bundleId,
    });
    expect(recordContinuation.mock.calls.at(-1)?.[1]).toMatchObject({ continuation: 'reobserve' });
    expect(reduced).toBeUndefined();
    expect(lifecycle.buildProtocol.packageCompletions).toHaveLength(4);
  } else {
    await attempt;
    if (first === 4) {
      expect(acceptChangeObservation).toHaveBeenCalledOnce();
      expect(reduced).toBeUndefined();
    } else {
      expect(reduced?.currentWork?.kind).toBe('build.plan');
      expect(reduced?.buildProtocol?.packageCompletions).toHaveLength(3);
    }
  }
});
