import { createHash } from 'node:crypto';
import { canonicalJson } from '../domains/workflow-contract/canonical.js';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { it, expect, vi } from 'vitest';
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
  'starts %s Shape and submits a read-only candidate through real approval and Run stores',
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
                {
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
        '- [ ] 1.1 Read outputs\n  **Acceptance:** Outputs match.\n',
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
      Object.assign(context, {
        runStore: new FileRuntimeStore(root),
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
          isCheckoutClean: vi.fn().mockResolvedValue(true),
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
          resolveWork: vi.fn().mockResolvedValue({
            effectiveComposition: { digest, works: [] },
            actionSkill: { ...skill, name: 'repoctopus-verify-change' },
            augmentationSkills: [{ ...skill, name: 'code-review' }],
          }),
        },
        evidenceCoordinator: {
          compile: vi.fn().mockResolvedValue(plan),
          plan: vi.fn().mockResolvedValue({ plan, fingerprint }),
        },
        workExecutionAuthority: { recordSkillComposition: async () => {}, recordWorkCreated },
      });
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
        writeScopes: [],
        constraints: ['Read only'],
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
        candidate: { taskIds: ['1.1'], commits: [{ repositoryId, head }] },
      };
      await expect(
        service.submitCandidate({
          ...submission,
          candidate: { ...submission.candidate, commits: [{ repositoryId, head: 'c'.repeat(40) }] },
        }),
      ).rejects.toThrow(/HEAD/);
      const result = await service.submitCandidate(submission);
      expect(result.value.changeLifecycle).toMatchObject({
        phase: 'verify',
        currentWork: { kind: 'evidence.verify' },
        revision: 5,
      });
      await service.submitCandidate(submission);
      expect(recordWorkCreated).toHaveBeenCalledTimes(1);
    } finally {
      await context.fiber.dispose();
      await removeTemporaryDirectory(root);
    }
  },
);
