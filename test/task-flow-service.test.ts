import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { it, expect, vi } from 'vitest';
import { EvidenceCoordinator } from '../services/evidence-coordinator.js';
import { WorkflowRuns } from '../services/workflow-runs.js';
import { SpecificationPlanning } from '../services/specification-planning.js';
import {
  createExecutionWorkspaceIntent,
  createBuildStrategy,
  createBuildProtocolState,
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

it.each([
  'independent',
  'repair',
  'current-recovery',
  'recover-verify',
  'recover-archive',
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
          ...(scenario.startsWith('recover-')
            ? {
                profiles: [
                  {
                    id: 'verify',
                    nodes: [
                      {
                        id: 'review',
                        type: 'host-review',
                        repository: repositoryId,
                        covers: ['*'],
                        required: true,
                      },
                    ],
                  },
                ],
              }
            : {}),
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
      const checkClean = vi.fn().mockResolvedValue(true);
      const mocks = {
        runStore: store,
        evidenceAdapters: { create: () => ({}) },
        delivery: { validateArchiveIntent: vi.fn() },
        compositionIdentity: { current: compositionFixture },
        workflowTelemetry: { async export() {} },
        workDispatcher: contributors,
        lifecycleDefinitions: contributors,
        lifecycleExtensions: contributors,
        lifecycleValidators: contributors,
        repositoryInputPolicies: { current: () => ({}) },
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
                  head,
                  checkoutPath: root,
                  worktreeId: null,
                  workspaceOwned: true,
                },
              ],
            }),
          isCheckoutClean: checkClean,
          isAncestor: vi.fn().mockResolvedValue(true),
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
                    augmentationSkills: [{ ...skill, name: 'code-review' }],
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
      await expect(service.startChange({ ...start, mode: 'hotfix' })).rejects.toThrow(
        /spec-driven Shape/,
      );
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
          commits: [{ repositoryId, head }],
        },
      };
      const archiveInput = (attemptId: string) => ({
        runId,
        attemptId,
        intent: {
          schemaVersion: 3 as const,
          changeId,
          changeBranch: {
            repositoryId,
            remoteIdentity,
            sourceBranch: branch,
            targetBranch: 'main',
            remoteOid: head,
          },
          businessDeliveries: [
            {
              deliveryId: 'app',
              repositoryId,
              sourceBranch: branch,
              targetBranch: 'main',
              commitMessage: 'feat: change',
              actions: ['push' as const],
            },
          ],
        },
        policy: {
          apiVersion: 'repoctopus/v1alpha1' as const,
          kind: 'DeliveryPolicy' as const,
          checkpoint: {
            automatic: false,
            protectedBranches: ['main'],
            commitMessagePattern: '.+',
            quickChecks: {},
          },
          publication: {
            provider: 'git' as const,
            remote: 'origin',
            archiveBranchPrefix: 'archive/',
          },
        },
      });
      if (scenario === 'recover-verify' || scenario === 'recover-archive') {
        // Model a pre-Tasks Build checkpoint with the original approved digest and no Plan.
        const strategy = createBuildStrategy({
          runId,
          revision: 1,
          reviewMode: 'standard',
          executionMode: 'autonomous',
          tddMode: 'direct',
          isolationIntent: 'branch',
        });
        const approval = await planning.prepare({
          changeId,
          approvalPhase: 'open',
          decisionRunId: runId,
          changeBranch: { ...target, sourceBranch: branch },
          buildStrategyDigest: strategy.semanticDigest,
        });
        const { requestId, proposalHash } = approval.decisionRequest;
        await planning.decide({
          changeId,
          approvalPhase: 'open',
          actor: { actorId: 'test', authenticated: true, source: 'cli' },
          recordedViaRunId: runId,
          response: {
            apiVersion: 'repoctopus/v1alpha1',
            kind: 'HumanDecisionResponse',
            decision: 'approve',
            requestId,
            proposalHash,
          },
        });
        await store.commitGuarded(runId, ({ state, trajectory }) => {
          const old = state.changeLifecycle!;
          old.phase = 'build';
          old.mode = 'hotfix';
          old.workspaceIntent = createExecutionWorkspaceIntent({
            workspaceId,
            changeId,
            isolation: 'branch',
          });
          old.tasks = taskSet.tasks;
          old.planningDigest = manifest.semanticDigest;
          old.buildProtocol = createBuildProtocolState({
            runId,
            planningDigest: manifest.semanticDigest,
            strategy,
          });
          delete old.scope;
          delete old.protocol;
          delete old.localArchive;
          state.trigger!.facts.verificationProfileId = 'verify';
          const stateVersion = state.stateVersion + 1;
          return {
            state: { ...state, stateVersion },
            value: undefined,
            event: {
              schemaVersion: 1,
              runId,
              stateVersion,
              sequence: trajectory.length + 1,
              eventId: 'legacy-build',
              type: 'run.resumed',
              timestamp: state.updatedAt,
              compositionDigest: state.composition.compositionDigest,
              data: {},
            },
          };
        });
        // Current OpenSpec adds schemaName and carries a new provider identity.
        const upgradedProvider = { ...provider, version: '2.4.1' };
        const upgraded = createSpecificationPlanningManifest({
          specificationRoot,
          schema: specificationSchemaFixture(upgradedProvider),
          change: { ...manifest.change, schemaName: 'spec-driven', provider: upgradedProvider },
        });
        mocks.specification.planningManifest.mockResolvedValue(upgraded);
        context.specification.identity = () => upgradedProvider;
        mocks.specification.validate.mockResolvedValue({
          ...(await context.specification.validate(changeId, { strict: true })),
          provider: upgradedProvider,
        });
        const changed = projectFixture({
          ...projectSnapshot,
          repositories: projectSnapshot.repositories.map((r) => ({ ...r, head: 'b'.repeat(40) })),
        });
        mocks.project.snapshot.mockResolvedValue(changed);
        const bind = context.executionWorkspace.bind.bind(context.executionWorkspace);
        context.executionWorkspace.bind = async (input) => {
          const current = await bind(input);
          return {
            ...current,
            repositories: current.repositories.map((r) => ({ ...r, head: 'b'.repeat(40) })),
          };
        };
        const to = scenario === 'recover-verify' ? ('verify' as const) : ('archive' as const);
        const candidate = {
          ...submission.candidate,
          commits: [{ repositoryId, head: 'b'.repeat(40) }],
        };
        const review = candidate.checks.flatMap((c) =>
          c.acceptanceIds.map((acceptanceId) => ({
            acceptanceId,
            status: 'passed',
            evidenceRef: c.name,
          })),
        );
        const request = {
          runId,
          to,
          actor: 'reviewer',
          evidence: { candidate, ...(to === 'archive' ? { review } : {}) },
        };
        const before = await store.inspect(runId);
        mocks.specification.planningManifest.mockResolvedValueOnce(
          createSpecificationPlanningManifest({
            ...upgraded,
            change: { ...upgraded.change, title: 'Other change' },
          }),
        );
        expect(await service.recoverLegacy(request)).toMatchObject({ status: 'blocked' });
        expect(
          await service.recoverLegacy({
            ...request,
            evidence: { candidate: { ...candidate, checks: [] } },
          }),
        ).toMatchObject({ status: 'blocked' });
        if (to === 'archive')
          expect(
            await service.recoverLegacy({
              ...request,
              evidence: { candidate, review: review.slice(1) },
            }),
          ).toMatchObject({ status: 'blocked' });
        const preview = await service.recoverLegacy(request);
        expect(preview.status, JSON.stringify(preview)).toBe('preview');
        if (preview.status !== 'preview') throw Error('missing preview');
        expect(await store.inspect(runId)).toEqual(before);
        const confirmed = {
          ...request,
          confirm: preview.confirmation,
          reason: 'Reviewed original implementation',
        };
        const applied = await service.recoverLegacy(confirmed);
        expect(applied.status).toBe('applied');
        expect(await service.recoverLegacy(confirmed)).toMatchObject({ status: 'replayed' });
        const saved = await store.loadRun(runId);
        expect(saved.acceptedEvidenceBundleIds).toEqual([]);
        expect(saved.changeLifecycle?.phase).toBe(to);
        expect(saved.changeLifecycle?.buildProtocol).toBeUndefined();
        expect(saved.skillUsageSnapshots?.map((skill) => skill.name)).toEqual(
          expect.arrayContaining(['repoctopus-archive-change', 'repoctopus-publish-branches']),
        );
        expect(
          (await store.loadTrajectory(runId)).at(-1)?.data.changeLifecycleTransition?.transitionId,
        ).toBe('recovery.to-' + to);
        expect(mocks.delivery.validateArchiveIntent).not.toHaveBeenCalled();
        if (to === 'verify') {
          expect(recordWorkCreated).toHaveBeenCalledTimes(1);
          expect(saved.changeLifecycle?.currentWork).toMatchObject({
            kind: 'evidence.verify',
            inputDigest: saved.changeLifecycle?.verificationInput?.digest,
          });
          await seedReview('succeeded');
          const verified = await service.verifyChange({ runId });
          expect(verified.value.gate, JSON.stringify(verified.diagnostics)).toBe('satisfied');
          expect(verified.value.run.changeLifecycle?.phase).toBe('archive');
        } else {
          expect(recordWorkCreated).not.toHaveBeenCalled();
          expect(saved.changeLifecycle?.currentWork).toBeNull();
          const id = saved.changeLifecycle!.legacyHandoff!.archiveReview!.id;
          await expect(service.prepareArchiveDelivery(archiveInput('other'))).rejects.toThrow(
            /review ID/,
          );
          const prepared = await service.prepareArchiveDelivery(archiveInput(id));
          expect(prepared.value.changeLifecycle?.currentWork?.kind).toBe('specification.close');
          expect(prepared.value.changeLifecycle?.evidence.gateStatus).toBe('not-evaluated');
        }
        return;
      }
      const shape = {
        runId,
        isolation: 'branch' as const,
        requireIndependentReview: independent,
        writeScopes: !independent ? [{ repositoryId, paths: ['src/**'] }] : [],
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
      expect(await service.submitHumanDecision(decision)).toMatchObject({
        status: 'accepted',
        currentPhase: 'build',
        runParticipation: 'adopted',
      });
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
          candidate: { ...submission.candidate, commits: [{ repositoryId, head: 'c'.repeat(40) }] },
        }),
      ).rejects.toThrow(/HEAD/);
      await expect(
        service.submitCandidate({
          ...submission,
          candidate: {
            ...submission.candidate,
            checks: [...submission.candidate.checks, submission.candidate.checks[0]!],
          },
        }),
      ).rejects.toThrow(/unique check/);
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

      const result = await service.submitCandidate(candidateReport);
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
            rework: { reason: 'failed', reusableChecks: [submission.candidate.checks[0]] },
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
      await expect(service.submitCandidate(retry)).rejects.toThrow(/reuseReason/);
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
      const saved = await store.loadRun(runId);
      const report = saved.changeLifecycle?.hostReview;
      if (!report) throw new Error('Expected a host review');
      const attemptId = report.id;
      expect(saved.acceptedEvidenceBundleIds).toEqual([]);
      expect(saved.changeLifecycle?.verificationInput?.schemaVersion).toBe('host-review-v1');
      expect(saved.changeLifecycle?.localArchive).toEqual({ status: 'pending' });
      await expect(service.prepareArchiveDelivery(archiveInput(attemptId))).rejects.toThrow(
        /local Archive/,
      );
      checkClean.mockResolvedValue(false);
      await expect(service.archiveLocal({ runId })).rejects.toThrow(/clean candidate/);
      const pendingTaskPaths = vi.fn().mockResolvedValue(['notes.txt']);
      Object.assign(mocks.executionWorkspace, { pendingTaskPaths });
      for (const file of ['openspec/changes/sample/tasks.md', 'openspec/config.yaml']) {
        pendingTaskPaths.mockResolvedValueOnce([file]);
        await expect(service.archiveLocal({ runId })).rejects.toThrow(/pending candidate/);
      }
      if (!independent) {
        pendingTaskPaths.mockResolvedValueOnce(['src/demo.ts', 'src/pending.ts']);
        await expect(service.archiveLocal({ runId })).rejects.toThrow(
          /src\/demo.ts, src\/pending.ts/,
        );
      }
      const archived = await service.archiveLocal({ runId });
      expect(archived.value.state.status).toBe('completed');
      expect(archived.value.changeLifecycle?.publicationReceipt).toBeUndefined();
      expect(archived.value.changeLifecycle?.archiveDeliveryInput).toBeUndefined();
      expect(hostStep(archived.value)).toMatchObject({
        kind: 'done',
        gitDelivery: { status: 'separate' },
      });
      await service.archiveLocal({ runId });
      expect(mocks.specification.archiveLocal).toHaveBeenCalledTimes(independent ? 4 : 5);
      expect(mocks.delivery.validateArchiveIntent).not.toHaveBeenCalled();
    } finally {
      await context.fiber.dispose();
      await removeTemporaryDirectory(root);
    }
  },
);
