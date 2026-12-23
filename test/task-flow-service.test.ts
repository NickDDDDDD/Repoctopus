import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { it, expect, vi } from 'vitest';
import { EvidenceCoordinator } from '../services/evidence-coordinator.js';
import { WorkflowRuns } from '../services/workflow-runs.js';
import { SpecificationPlanning } from '../services/specification-planning.js';
import {
  createExecutionWorkspaceBinding,
  type ExecutionWorkspaceIntent,
} from '../domains/change-lifecycle/build-protocol.js';
import { FileRuntimeStore } from '../platform/runtime/file-runtime-store.js';
import { loadProjectConfig } from '../platform/project-configuration/file-config.js';
import { createSpecificationPlanningManifest } from '../domains/specification/planning-manifest.js';
import { parseSpecificationTasks } from '../domains/specification/tasks.js';
import {
  compositionFixture,
  projectFixture,
  temporaryDirectory,
  removeTemporaryDirectory,
  specificationSchemaFixture,
} from './helpers/fixtures.js';
import { verificationInputFixture } from './helpers/evidence-inputs.js';
import { hostStep } from '../app/cli/host-step.js';

import { locateChange } from '../platform/runtime/locate-change.js';
import { endLocalRun } from '../domains/runtime/task-recovery.js';

it.each([
  'end',
  'reject',
  'revise',
  'independent',
  'repair',
  'drift',
  'current-recovery',
  'approval-advance',
  'verify-advance',
  'progress-commit',
  'progress-mixed',
  'progress-pending',
  'progress-drift',
] as const)(
  'starts %s Shape and binds candidate checks through real approval and Run stores',
  async (scenario) => {
    const independent = scenario === 'independent';
    const root = await temporaryDirectory('rp-shape-service-');
    const context = new Context();
    try {
      const workspaceId = 'team';
      const repositoryId = 'workspace';
      const changeId = 'sample';
      const branch = 'change/sample';
      const head = 'a'.repeat(40);
      let observedHead = head;
      const remoteIdentity = 'github.com/team/workspace';
      const target = {
        repositoryId,
        remote: 'origin',
        remoteIdentity,
        targetBranch: 'main',
        remoteOid: '1'.repeat(40),
      };
      const workspace = { id: workspaceId, repositoryId };
      const repositories = [{ id: repositoryId, path: '.' }];
      await writeFile(
        path.join(root, 'repoctopus.yaml'),
        JSON.stringify({
          apiVersion: 'repoctopus/v1alpha1',
          kind: 'RepoctopusWorkspace',
          workspace,
          repositories,
          specificationProvider: {
            id: 'specification-openspec',
            store: { id: workspaceId, repositoryId },
          },
        }),
      );
      const config = await loadProjectConfig(root);
      const projectSnapshot = projectFixture({
        projectId: workspaceId,
        root,
        repositories: [
          {
            id: repositoryId,
            name: repositoryId,
            path: root,
            branch,
            head,
            remoteIdentity,
            worktree: { dirty: false, digest: 'clean', staged: 0, unstaged: 0, untracked: 0 },
          },
        ],
      });
      const schema = specificationSchemaFixture();
      const { provider } = schema;
      const digest = `sha256:${'c'.repeat(64)}` as const;
      const specificationRoot = {
        schemaVersion: 1,
        kind: 'SpecificationRoot',
        storeId: workspaceId,
        repositoryId,
      } as const;
      const manifest = createSpecificationPlanningManifest({
        specificationRoot,
        schema,
        change: {
          apiVersion: 'repoctopus.specification/v1alpha1',
          kind: 'SpecificationChange',
          changeId,
          title: 'Sample',
          provider,
          changeDigest: digest,
          planningComplete: true,
          affectedCapabilities: ['demo'],
          retiredCapabilities: [],
          artifacts: schema.artifacts.map(({ id, kind }) => ({
            id,
            kind,
            digest,
            status: 'ready',
          })),
        },
      });
      const contributors = { snapshot: () => ({ contributors: [] }) };
      const taskSet = parseSpecificationTasks(
        changeId,
        '- [ ] 1.1 Read outputs\n  **Acceptance:** Outputs match.\n- [ ] 1.2 Inspect logs\n  **Acceptance:** No warnings.\n',
      );
      const skill = verificationInputFixture('fixture').skills[0]!;
      const recordWorkCreated = vi.fn();
      const store = new FileRuntimeStore(root);
      const machinePlan = vi.fn();
      const mocks = {
        runStore: store,
        evidenceAdapters: { create: () => ({}) },
        delivery: { validateArchiveIntent: vi.fn() },
        compositionIdentity: { current: compositionFixture },
        workflowTelemetry: { async export() {} },
        workDispatcher: contributors,
        lifecycleDefinitions: contributors,
        lifecycleExtensions: contributors,
        lifecycleValidators: { ...contributors, optional: () => undefined },
        repositoryInputPolicies: { current: () => ({ rules: [] }) },
        project: {
          snapshot: vi.fn().mockResolvedValue(projectSnapshot),
          targetBranch: vi.fn().mockResolvedValue(target),
          changeBranch: vi.fn().mockResolvedValue({ ...target, sourceBranch: branch }),
        },
        executionWorkspace: {
          bind: ({ intent }: { intent: ExecutionWorkspaceIntent }) =>
            createExecutionWorkspaceBinding({
              intent,
              repositories: [
                {
                  repositoryId,
                  branch,
                  head: observedHead,
                  checkoutPath: root,
                  worktreeId: null,
                  workspaceOwned: true,
                },
              ],
            }),
          commitPaths: vi.fn().mockResolvedValue(['src/demo.ts']),
          readTrackedInputs: vi.fn().mockResolvedValue([]),
        },
        specification: {
          archiveLocal: vi.fn(
            async ({ checkWorkspace }: { checkWorkspace: (paths: string[]) => Promise<void> }) => {
              await checkWorkspace([]);
              return {
                archiveId: '2026-12-17-sample',
                changedFiles: ['openspec/specs/sample/spec.md'],
              };
            },
          ),
          identity: () => provider,
          verifyRoot: vi.fn().mockResolvedValue(specificationRoot),
          inspect: vi.fn().mockResolvedValue(manifest.change),
          root: () => specificationRoot,
          planningManifest: vi.fn().mockResolvedValue(manifest),
          tasks: vi.fn().mockResolvedValue(taskSet),
          validate: vi.fn().mockResolvedValue({
            apiVersion: 'repoctopus.specification/v1alpha1',
            kind: 'SpecificationValidation',
            provider,
            changeId,
            strict: true,
            valid: true,
            validationDigest: digest,
            diagnostics: [],
          }),
          reviewDocuments: () =>
            schema.artifacts.map(({ id, kind }) => ({
              artifactId: id,
              kind,
              path: id + '.md',
              absolutePath: path.join(root, id + '.md'),
              summary: 'Review ' + kind,
              digest,
            })),
        },
        teamSkillComposition: {
          resolveWork: vi.fn((_definition, kind) =>
            Promise.resolve(
              kind === 'specification.close'
                ? {
                    effectiveComposition: { digest, works: [] },
                    actionSkill: { ...skill, name: 'repoctopus-archive-change' },
                    augmentationSkills: [],
                  }
                : {
                    effectiveComposition: { digest, works: [] },
                    actionSkill: {
                      ...skill,
                      name:
                        kind === 'delivery.publish'
                          ? 'repoctopus-publish-branches'
                          : 'repoctopus-verify-change',
                    },
                    augmentationSkills: [],
                  },
            ),
          ),
        },
        ...(independent
          ? {
              evidenceCoordinator: {
                compile: vi.fn(),
                plan: machinePlan,
              },
            }
          : {}),
        workExecutionAuthority: {
          recordContinuation: vi.fn(),
          recordSkillComposition: async () => {},
          recordWorkCreated,
        },
      };
      Object.assign(context, mocks);
      const evidence = !independent
        ? new EvidenceCoordinator(context, { workspaceRoot: root })
        : null;
      const planning = new SpecificationPlanning(context, { workspaceRoot: root });
      const service = new WorkflowRuns(context, {
        workspaceRoot: root,
        projectInput: {
          workspaceRoot: root,
          workspaceId,
          workspaceRepositoryId: repositoryId,
          repositories,
        },
      });
      const start = {
        workspaceId,
        workspaceRepositoryId: repositoryId,
        changeId,
        projectSnapshot,
        repositoryIds: [repositoryId],
        targetBranch: 'main',
        remote: 'origin',
        projectConfigDigest: ('sha256:' + config.effectiveDigest) as `sha256:${string}`,
        executionCheckouts: [{ repositoryId, checkoutPath: root }],
      };
      await expect(
        service.startChange({ ...start, protocol: 'legacy' } as unknown as typeof start),
      ).rejects.toThrow(/Unsupported Change/);
      await expect(
        service.startChange({ ...start, verificationProfileId: 'verify' }),
      ).rejects.toThrow(/lifecycle.skillBindings/);
      const started = await service.startChange(start);
      expect(started.value.state.trigger?.facts).not.toHaveProperty('verificationProfileId');
      expect(hostStep(started.value)?.kind).toBe('shape');
      const runId = started.value.state.runId;
      const submission = {
        runId,
        expectedRevision: 4,
        candidate: {
          implementationRunnerId: 'builder',
          checks: taskSet.tasks.map((task) => ({
            name: 'read-' + task.taskId,
            result: 'passed' as const,
            note: task.taskId === '1.1' ? 'Outputs match' : 'No warnings',
            acceptanceIds: task.acceptanceCriteria.map((c) => c.acceptanceId),
          })),
          taskIds: ['1.1', '1.2'],
        },
      };
      const shape = {
        runId,
        isolation: 'branch' as const,
        requireIndependentReview: independent,
        repositories: [
          {
            repositoryId,
            role:
              independent || scenario === 'progress-commit'
                ? ('requirements' as const)
                : ('implementation' as const),
          },
        ],
        constraints: ['Read only outside authorized paths'],
      };
      const proposed = await service.prepareShape(shape);
      expect(hostStep(proposed.value)?.kind).toBe('decision');
      const view = await service.readHumanDecision({ runId });
      expect(view).toMatchObject({
        phase: 'shape',
        decisionKind: 'specification-shape',
        status: 'pending',
      });
      expect(view.presentation?.messageMarkdown).toContain('Read only');
      expect(view.presentation?.messageMarkdown).toContain('**Proposed approach**');
      expect(view.presentation?.messageMarkdown).toContain('Review design');
      expect(view.hostInstructions.join(' ')).toMatch(/chat only.*mermaid/);
      expect(view.presentation?.messageMarkdown).not.toContain('```mermaid');
      const decision = {
        runId,
        actor: { actorId: 'test', authenticated: true, source: 'cli' as const },
        response: {
          ...view.responseTemplate,
          decision: 'approve',
          interaction: {
            channel: 'conversation',
            authorization: 'user-response',
            reference: 'approved',
          },
        },
      };
      if (scenario === 'reject' || scenario === 'revise') {
        const check = vi
          .spyOn(planning, 'assertCurrentProposal')
          .mockRejectedValue(new Error('Changed'));
        const reply = { ...decision, response: { ...decision.response, decision: scenario } };
        await expect(
          service.submitHumanDecision({
            ...reply,
            actor: { ...reply.actor, authenticated: false },
          }),
        ).rejects.toThrow(/trusted/);
        await expect(
          service.submitHumanDecision({
            ...reply,
            response: { ...reply.response, proposalHash: 'sha256:' + '1'.repeat(64) },
          }),
        ).rejects.toThrow();
        await expect(service.submitHumanDecision(reply)).resolves.toMatchObject({
          status: 'accepted',
        });
        expect(check).not.toHaveBeenCalled();
        expect((await store.loadRun(runId)).changeLifecycle?.phase).not.toBe('build');
        return;
      }
      if (scenario === 'approval-advance') {
        observedHead = 'b'.repeat(40);
        const fresh = {
          ...projectSnapshot,
          repositories: projectSnapshot.repositories.map((repo) => ({
            ...repo,
            head: observedHead,
          })),
        };
        mocks.project.snapshot.mockResolvedValue(fresh);
      }
      const reviewReads = vi.spyOn(planning, 'reviewDocuments');
      const proposalChecks = vi.spyOn(planning, 'assertCurrentProposal');
      reviewReads.mockClear();
      expect(await service.submitHumanDecision(decision)).toMatchObject({
        status: 'accepted',
        currentPhase: 'build',
        runParticipation: 'adopted',
      });
      if (scenario.startsWith('progress-')) {
        const file = 'openspec/changes/sample/tasks.md';
        if (scenario === 'progress-pending') {
          Object.assign(mocks.executionWorkspace, {
            pendingTaskPaths: vi.fn().mockResolvedValue([file]),
          });
          Object.assign(mocks.specification, {
            matchesApprovedPlan: vi.fn().mockResolvedValue(true),
          });
        } else {
          observedHead = 'b'.repeat(40);
          mocks.project.snapshot.mockResolvedValue({
            ...projectSnapshot,
            repositories: projectSnapshot.repositories.map((repo) => ({
              ...repo,
              head: observedHead,
            })),
          });
          mocks.executionWorkspace.commitPaths.mockResolvedValue(
            scenario === 'progress-mixed' ? [file, 'src/demo.ts'] : [file],
          );
        }
        const submit = () =>
          service.submitCandidate({
            ...submission,
            expectedRevision: 2,
          });
        if (scenario === 'progress-mixed') {
          mocks.executionWorkspace.commitPaths.mockResolvedValueOnce([
            file,
            'src/helper.ts',
            'peer/historical.txt',
          ]);
        }
        if (scenario === 'progress-drift') {
          vi.spyOn(planning, 'observeAuthority').mockResolvedValueOnce({
            status: 'invalid',
            observationKind: 'semantic',
            invalidationKind: 'semantic',
            reason: 'Changed task text',
            reasonCode: 'semantic-drift',
            planningDigest: digest,
            evidenceDigests: [],
            snapshot: null,
          });
        }
        expect((await submit()).value.changeLifecycle?.phase).toBe(
          scenario === 'progress-drift' ? 'shape' : 'verify',
        );
        if (scenario === 'progress-mixed') {
          // #175: the target ref can lag behind the approved checkout.
          expect(mocks.executionWorkspace.commitPaths).toHaveBeenCalledWith(
            root,
            head,
            observedHead,
          );
        }
        return;
      }
      if (scenario === 'approval-advance') {
        expect((await store.loadRun(runId)).changeLifecycle?.implementationBases).toEqual([
          { repositoryId, head: observedHead },
        ]);
        mocks.executionWorkspace.commitPaths.mockClear();
        const accepted = await service.submitCandidate({
          ...submission,
          expectedRevision: 2,
        });
        expect(accepted.value.changeLifecycle?.phase).toBe('verify');
        expect(mocks.executionWorkspace.commitPaths).not.toHaveBeenCalled();
        return;
      }
      expect(proposalChecks).toHaveBeenCalledTimes(1);
      expect(reviewReads).not.toHaveBeenCalled();
      expect(await service.submitHumanDecision(decision)).toMatchObject({
        status: 'accepted',
        currentPhase: 'build',
      });
      expect(recordWorkCreated).not.toHaveBeenCalled();
      expect((await service.prepareShape(shape)).value.changeLifecycle).toMatchObject({
        phase: 'build',
        revision: 2,
      });
      const revised = await service.prepareShape({
        ...shape,
        constraints: ['Check runtime behavior only'],
      });
      expect(revised.value.changeLifecycle).toMatchObject({
        phase: 'shape',
        status: 'waiting',
        revision: 3,
      });
      const revisedView = await service.readHumanDecision({ runId });
      expect(revisedView.proposalHash).not.toBe(view.proposalHash);
      await service.submitHumanDecision({
        ...decision,
        response: {
          ...decision.response,
          proposalHash: revisedView.proposalHash,
          requestId: revisedView.requestId,
        },
      });
      expect(recordWorkCreated).not.toHaveBeenCalled();
      await expect(
        service.submitCandidate({
          ...submission,
          candidate: {
            ...submission.candidate,
            checks: [{ ...submission.candidate.checks[0]!, name: '' }],
          },
        }),
      ).rejects.toThrow(/check name/);
      if (scenario === 'end') {
        await expect(service.startChange({ ...start, restart: true })).rejects.toThrow(
          /manually ended/,
        );
        const request = { runId, to: 'end' as const, actor: 'operator' };
        const preview = await endLocalRun(store, request);
        if (preview.status !== 'preview') throw new Error('Missing preview');
        const confirmation = {
          ...request,
          confirm: preview.confirmation,
          reason: 'No further work needed',
        };
        expect(await endLocalRun(store, confirmation)).toMatchObject({ status: 'applied' });
        expect(await endLocalRun(store, confirmation)).toMatchObject({ status: 'replayed' });
        expect((await store.loadRun(runId)).status).toBe('manually_ended');
        expect(mocks.specification.archiveLocal).not.toHaveBeenCalled();
        const fresh = await service.startChange({ ...start, restart: true });
        const retry = fresh.value.state.runId;
        expect(retry).toBe(runId + '-r2');
        expect((await service.startChange(start)).value.state.runId).toBe(retry);
        expect(
          (await locateChange(root, workspaceId, changeId)).candidates.map((x) => x.runId),
        ).toEqual([retry]);
        const proposedAgain = await service.prepareShape({ ...shape, runId: retry });
        expect(hostStep(proposedAgain.value)?.kind).toBe('decision');
        expect((await service.readHumanDecision({ runId: retry })).requestId).not.toBe(
          view.requestId,
        );
        await expect(service.submitHumanDecision({ ...decision, runId: retry })).rejects.toThrow(
          /different Run/,
        );
        expect((await store.loadRun(runId)).status).toBe('manually_ended');
        return;
      }
      if (scenario === 'current-recovery') {
        const request = { runId, to: 'verify' as const, actor: 'operator' };
        const preview = await service.recoverRun(request);
        if (preview.status !== 'preview') throw new Error('Missing preview');
        const reason = 'Implementation already committed';
        await expect(service.recoverRun({ ...request, confirm: 'stale', reason })).rejects.toThrow(
          /Stale/,
        );
        expect(
          await service.recoverRun({ ...request, confirm: preview.confirmation, reason }),
        ).toMatchObject({ status: 'applied', phase: 'verify' });
        const inspected = await store.loadRun(runId);
        expect(inspected.changeLifecycle?.candidate?.checks).toEqual([]);
        await expect(service.recoverRun({ ...request, to: 'archive' })).rejects.toThrow(
          /successful Verify/,
        );
        return;
      }
      const candidateReport = {
        runId,
        expectedRevision: submission.expectedRevision,
        implementationRunnerId: 'builder',
        checks: submission.candidate.checks.map(({ name, result, note }, i) => ({
          name,
          result,
          note,
          covers: [i + 1],
        })),
      };
      await expect(
        service.submitCandidate({ ...candidateReport, expectedRevision: 1 }),
      ).rejects.toThrow(/Stale/);

      const planningReads = vi.spyOn(planning, 'observeAuthority');
      const result = await service.submitCandidate(candidateReport);
      expect(planningReads).toHaveBeenCalledTimes(1);
      expect(mocks.executionWorkspace.commitPaths).not.toHaveBeenCalled();
      expect(mocks.executionWorkspace.readTrackedInputs).not.toHaveBeenCalled();
      planningReads.mockRestore();
      expect(result.value.changeLifecycle?.candidate).toEqual(submission.candidate);
      expect(result.value.changeLifecycle?.verificationInput).not.toHaveProperty('evidenceProfile');
      expect(result.value.changeLifecycle).toMatchObject({
        phase: 'verify',
        currentWork: { kind: 'evidence.verify' },
        revision: 5,
      });
      await service.submitCandidate(submission);
      expect(recordWorkCreated).toHaveBeenCalledTimes(1);
      if (!evidence) {
        expect(machinePlan).not.toHaveBeenCalled();
        expect(view.presentation?.messageMarkdown).toContain('Independent Verify runner required');
        await expect(
          service.claimWork({
            runId,
            adapter: 'process',
            executor: { actorId: 'test', runnerId: 'builder', authenticated: true, source: 'cli' },
          }),
        ).rejects.toThrow(/independent/);
        return;
      }
      // Supply a managed host checkpoint. Use the real Evidence and Run stores
      // through Archive preflight, keeping Git and publication outside this test.
      async function seedReview(status: 'succeeded' | 'failed') {
        return store.commitGuarded(runId, ({ state, trajectory }) => {
          const work = state.changeLifecycle!.currentWork!;
          const { workId, checkEpoch, inputDigest } = work;
          const packet = {
            schemaVersion: 1 as const,
            packetDigest: digest,
            packetId: digest,
            contextDigest: digest,
          };
          const stateVersion = state.stateVersion + 1;
          const timestamp = new Date().toISOString();
          const claim = { runId, workId, checkEpoch, inputDigest, attempt: 1, claimToken: digest };
          return {
            value: undefined,
            state: {
              ...state,
              stateVersion,
              workExecution: {
                ...claim,
                schemaVersion: 3,
                packet,
                updatedAt: timestamp,
                intentId: 'intent',
                status: 'validated',
                validatorId: work.validatorProfile.id,
                receiptId: 'host-' + checkEpoch,
                continuation: 'wait',
                actionOutcome: {
                  ...claim,
                  schemaVersion: 2,
                  outcomeId: digest,
                  status,
                  summary: status,
                },
                hostOutcome: {
                  schemaVersion: 1,
                  hostId: 'builder',
                  invocationId: 'test',
                  packetDigest: digest,
                  status,
                  summary: status,
                  completedAt: timestamp,
                  consumedLayerDigests: [],
                  ...(status === 'succeeded'
                    ? {
                        result: {
                          kind: 'verification-review' as const,
                          schemaVersion: 1 as const,
                          inputDigest,
                          entries: submission.candidate.checks.flatMap((c) =>
                            c.acceptanceIds.map((acceptanceId) => ({
                              acceptanceId,
                              status: 'passed' as const,
                              evidenceRef: c.name,
                            })),
                          ),
                        },
                      }
                    : {
                        findings: [
                          {
                            kind: 'implementation_failure' as const,
                            code: 'warning',
                            taskIds: ['1.2'],
                            summary: 'Found warnings',
                          },
                        ],
                      }),
                },
              },
            },
            event: {
              schemaVersion: 1,
              type: 'work.outcome-accepted',
              eventId: 'host-' + checkEpoch,
              runId,
              stateVersion,
              sequence: trajectory.length + 1,
              timestamp,
              compositionDigest: state.composition.compositionDigest,
              data: {},
            },
          };
        });
      }
      await seedReview('failed');
      const failed = await service.verifyChange({ runId });
      expect(failed.value).toMatchObject({
        gate: 'blocked',
        run: {
          changeLifecycle: {
            phase: 'build',
            evidence: { gateStatus: 'failed' },
            taskProgress: { completed: 1, total: 2 },
            rework: { reason: 'failed', reusableChecks: submission.candidate.checks },
          },
        },
      });
      const retry = {
        ...submission,
        expectedRevision: 6,
        candidate: {
          ...submission.candidate,
          checks: submission.candidate.checks.map((c) => ({
            ...c,
            reuseReason: 'Only logs changed',
          })),
        },
      };
      await expect(
        service.submitCandidate({
          ...retry,
          candidate: {
            ...retry.candidate,
            checks: [{ ...retry.candidate.checks[0]!, reuseReason: ' ' }],
          },
        }),
      ).rejects.toThrow(/reuseReason/);
      const corrected = await service.submitCandidate({
        ...retry,
        candidate: {
          ...retry.candidate,
          checks: [retry.candidate.checks[0]!, submission.candidate.checks[1]!],
        },
      });
      expect(corrected.value.changeLifecycle?.evidence.gateStatus).toBe('pending');
      expect(corrected.value.changeLifecycle?.verificationInput?.digest).not.toBe(
        result.value.changeLifecycle?.verificationInput?.digest,
      );
      await seedReview('succeeded');
      const observe = vi.spyOn(planning, 'observeAuthority');
      if (scenario === 'verify-advance') {
        observedHead = 'b'.repeat(40);
        expect((await service.verifyChange({ runId })).value.run.changeLifecycle?.phase).toBe(
          'archive',
        );
        expect(mocks.executionWorkspace.commitPaths).not.toHaveBeenCalled();
        return;
      }
      if (scenario === 'drift') {
        observe.mockRejectedValueOnce(new Error('offline'));
        const blocked = await service.verifyChange({ runId });
        expect(blocked.value.run.continuation?.continuation).toBe('reobserve');
        expect((await store.loadRun(runId)).changeLifecycle?.phase).toBe('verify');
        observe.mockResolvedValueOnce({
          status: 'invalid',
          observationKind: 'semantic',
          invalidationKind: 'semantic',
          reason: 'Changed design',
          reasonCode: 'semantic-drift',
          planningDigest: digest,
          evidenceDigests: [],
          snapshot: null,
        });
        const revised = await service.verifyChange({ runId });
        expect(revised.value.gate).toBe('blocked');
        expect(revised.value.run.changeLifecycle?.phase).toBe('shape');
        expect(observe).toHaveBeenCalledTimes(2);
        return;
      }
      const request = { runId, to: 'archive' as const, actor: 'reviewer' };
      const preview = await service.recoverRun(request);
      if (preview.status !== 'preview') throw new Error('Missing approved review');
      expect(preview.skipped).toEqual([]);
      const accepted = await service.recoverRun({
        ...request,
        confirm: preview.confirmation,
        reason: 'Use the approved review',
      });
      expect(accepted).toMatchObject({ status: 'applied', phase: 'archive' });
      expect(observe).toHaveBeenCalledTimes(1);
      const saved = await store.loadRun(runId);
      const report = saved.changeLifecycle?.hostReview;
      if (!report) throw new Error('Expected a host review');
      expect(saved.acceptedEvidenceBundleIds).toEqual([]);
      expect(saved.changeLifecycle?.verificationInput?.schemaVersion).toBe('host-review-v1');
      expect(saved.changeLifecycle?.localArchive).toEqual({ status: 'pending' });
      const pendingTaskPaths = vi.fn().mockResolvedValue(['notes.txt']);
      Object.assign(mocks.executionWorkspace, { pendingTaskPaths });
      for (const file of ['openspec/changes/sample/tasks.md', 'openspec/config.yaml']) {
        pendingTaskPaths.mockResolvedValueOnce([file]);
        await expect(service.archiveLocal({ runId })).rejects.toThrow(/pending candidate/);
      }
      pendingTaskPaths.mockResolvedValueOnce(['src/demo.ts', 'src/pending.ts']);
      const archived = await service.archiveLocal({ runId });
      expect(archived.value.state.status).toBe('completed');
      expect(archived.value.changeLifecycle?.publicationReceipt).toBeUndefined();
      expect(archived.value.changeLifecycle?.archiveDeliveryInput).toBeUndefined();
      expect(hostStep(archived.value)).toMatchObject({
        kind: 'done',
        gitDelivery: { status: 'separate' },
      });
      expect(archived.freshArchive).toBe(true);
      expect((await service.archiveLocal({ runId })).freshArchive).toBeUndefined();
      expect(mocks.specification.archiveLocal).toHaveBeenCalledTimes(3);
      expect(mocks.delivery.validateArchiveIntent).not.toHaveBeenCalled();
    } finally {
      await context.fiber.dispose();
      await removeTemporaryDirectory(root);
    }
  },
);
