import { createHash } from 'node:crypto';
import { canonicalJson } from '../domains/workflow-contract/canonical.js';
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
import { compileEvidenceProfile } from '../domains/feedback/profile.js';
import { createEvidenceFingerprint } from '../domains/evidence/fingerprint.js';
import {
  compositionFixture,
  projectFixture,
  temporaryDirectory,
  removeTemporaryDirectory,
  specificationSchemaFixture,
} from './helpers/fixtures.js';
import { verificationInputFixture, evidenceNodeInputFixture } from './helpers/evidence-inputs.js';
import { hostStep } from '../app/cli/host-step.js';

it.each(['full', 'hotfix'] as const)(
  'starts %s Shape and binds candidate checks through real approval and Run stores',
  async (mode) => {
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
          profiles: [
            {
              id: 'verify',
              nodes: [
                mode === 'hotfix'
                  ? {
                      id: 'review',
                      type: 'host-review',
                      repository: repositoryId,
                      covers: ['*'],
                      required: true,
                    }
                  : {
                      id: 'check',
                      type: 'command',
                      repository: repositoryId,
                      covers: ['*'],
                      executable: 'node',
                      args: ['--version'],
                    },
              ],
            },
          ],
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
      if (mode === 'hotfix') {
        schema.schemaName = 'quick-fix';
        schema.artifacts = schema.artifacts.filter(
          (item) => item.kind === 'tasks' || item.kind === 'proposal',
        );
        const { schemaVersion, schemaName, provider, artifacts } = schema;
        schema.digest = `sha256:${createHash('sha256').update(canonicalJson({ schemaVersion, schemaName, provider, artifacts })).digest('hex')}`;
      }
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
          affectedCapabilities: mode === 'hotfix' ? [] : ['demo'],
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
      const plan = compileEvidenceProfile(config, 'verify');
      const fingerprint = createEvidenceFingerprint({
        schemaVersion: 3,
        profileId: 'verify',
        sharedConfigDigest: config.sharedDigest,
        localConfigDigest: null,
        repositories: [
          {
            repositoryId,
            head,
            tree: 'b'.repeat(40),
            inputPolicyDigest: digest,
            dirtyFiles: [],
            controlPlane: { digest, files: [] },
          },
        ],
        nodeInputs: [evidenceNodeInputFixture()],
        planningProjection: null,
        tools: {},
        adapters: {},
        inputArtifactDigests: [],
      });
      const store = new FileRuntimeStore(root);
      const machinePlan = vi.fn().mockResolvedValue({ plan, fingerprint });
      const checkClean = vi.fn().mockResolvedValue(true);
      Object.assign(context, {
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
                    actionSkill: { ...skill, name: 'repoctopus-verify-change' },
                    augmentationSkills: [{ ...skill, name: 'code-review' }],
                  },
            ),
          ),
        },
        ...(mode === 'full'
          ? {
              evidenceCoordinator: {
                compile: vi.fn().mockResolvedValue(plan),
                plan: machinePlan,
              },
            }
          : {}),
        workExecutionAuthority: {
          recordContinuation: vi.fn(),
          recordSkillComposition: async () => {},
          recordWorkCreated,
        },
      });
      const evidence =
        mode === 'hotfix' ? new EvidenceCoordinator(context, { workspaceRoot: root }) : null;
      new SpecificationPlanning(context, { workspaceRoot: root });
      const service = new WorkflowRuns(context, {
        workspaceRoot: root,
        projectInput: {
          workspaceRoot: root,
          workspaceId,
          workspaceRepositoryId: repositoryId,
          repositories,
        },
      });
      const started = await service.startChange({
        ...(mode === 'hotfix' ? { mode } : {}),
        workspaceId,
        workspaceRepositoryId: repositoryId,
        changeId,
        projectSnapshot,
        repositoryIds: [repositoryId],
        targetBranch: 'main',
        remote: 'origin',
        projectConfigDigest: ('sha256:' + config.effectiveDigest) as `sha256:${string}`,
        verificationProfileId: 'verify',
        executionCheckouts: [{ repositoryId, checkoutPath: root }],
      });
      expect(hostStep(started.value)?.kind).toBe('shape');
      const runId = started.value.state.runId;
      const shape = {
        runId,
        isolation: 'branch' as const,
        requireIndependentReview: mode === 'full',
        writeScopes: mode === 'hotfix' ? [{ repositoryId, paths: ['src/**'] }] : [],
        constraints: ['Read only outside authorized paths'],
        specBehaviorChanged: false,
      };
      if (mode === 'hotfix')
        await expect(service.prepareShape({ ...shape, specBehaviorChanged: true })).rejects.toThrow(
          /Hotfix/,
        );
      const proposed = await service.prepareShape(shape);
      expect(hostStep(proposed.value)?.kind).toBe('decision');
      const view = await service.readHumanDecision({ runId });
      expect(view).toMatchObject({
        phase: 'shape',
        decisionKind: 'specification-shape',
        status: 'pending',
      });
      expect(view.presentation?.messageMarkdown).toContain('Read only');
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
      await expect(
        service.submitCandidate({
          ...submission,
          candidate: { ...submission.candidate, commits: [{ repositoryId, head: 'c'.repeat(40) }] },
        }),
      ).rejects.toThrow(/HEAD/);
      await expect(
        service.submitCandidate({
          ...submission,
          candidate: { ...submission.candidate, checks: [] },
        }),
      ).rejects.toThrow(/Missing acceptanceIds/);
      const result = await service.submitCandidate(submission);
      expect(result.value.changeLifecycle).toMatchObject({
        phase: 'verify',
        currentWork: { kind: 'evidence.verify' },
        revision: 5,
      });
      await service.submitCandidate(submission);
      expect(recordWorkCreated).toHaveBeenCalledTimes(1);
      if (!evidence) {
        expect(machinePlan).toHaveBeenCalledTimes(2);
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
      const seedReview = async (status: 'succeeded' | 'failed') =>
        store.commitGuarded(runId, ({ state, trajectory }) => {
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
      const accepted = await service.verifyChange({ runId });
      expect(accepted.value.gate, JSON.stringify(accepted.diagnostics)).toBe('satisfied');
      expect(accepted.value.run.changeLifecycle?.phase).toBe('archive');
      const attemptId = accepted.value.attemptId;
      const report = await evidence.status(attemptId);
      expect(report.context.fingerprint.manifest.repositories).toEqual([]);
      expect(report.bundle?.verificationReport?.artifactType).toBe('verification-report');
      const archive = {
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
      };
      checkClean.mockResolvedValue(false);
      await expect(service.prepareArchiveDelivery(archive)).rejects.toThrow(/clean candidate/);
      checkClean.mockResolvedValue(true);
      const prepared = await service.prepareArchiveDelivery(archive);
      expect(prepared.value.changeLifecycle).toMatchObject({
        currentWork: { kind: 'specification.close' },
        archiveDeliveryInput: {
          evidenceBundleId: accepted.value.bundleId,
          verificationReport: report.bundle?.verificationReport,
        },
      });
    } finally {
      await context.fiber.dispose();
      await removeTemporaryDirectory(root);
    }
  },
);
