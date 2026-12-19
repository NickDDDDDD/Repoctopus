import { evidenceInputDigest } from '../domains/evidence/input-snapshot.js';
import { WorkflowRunCoordinator } from '../domains/runtime/workflow-runs.js';
import { FileRuntimeStore } from '../platform/runtime/file-runtime-store.js';
import {
  compositionFixture,
  projectFixture,
  workflowFixture,
  temporaryDirectory,
  removeTemporaryDirectory,
} from './helpers/fixtures.js';
import { verificationInputFixture } from './helpers/evidence-inputs.js';
import { createHostReviewInput } from '../domains/change-lifecycle/verification-input.js';
import { createVerifyWork } from '../domains/change-lifecycle/verify-work.js';
import {
  assertCandidateHeads,
  completedTasks,
  assertTaskProjection,
} from '../domains/change-lifecycle/task-flow.js';
import path from 'node:path';
import { expect, it } from 'vitest';
import {
  createChangeLifecycleSnapshot,
  BUILTIN_CHANGE_LIFECYCLE_DEFINITION as definition,
} from '../domains/change-lifecycle/definition.js';
import {
  evolveChangeLifecycle,
  type ChangeLifecycleObservation,
  type ChangeLifecycleSnapshot,
} from '../domains/change-lifecycle/transition.js';
import {
  createExecutionWorkspaceBinding,
  createExecutionWorkspaceIntent,
} from '../domains/change-lifecycle/build-protocol.js';
import { createShapeScope } from '../domains/change-lifecycle/task-flow.js';
import { parseSpecificationTasks } from '../domains/specification/tasks.js';

const identity = { workspaceId: 'workspace', changeId: 'sample', runId: 'run-tasks' };
const intent = createExecutionWorkspaceIntent({ ...identity, isolation: 'branch' });
const binding = createExecutionWorkspaceBinding({
  intent,
  repositories: [
    {
      repositoryId: 'app',
      branch: 'change/sample',
      checkoutPath: path.resolve('app'),
      head: 'a'.repeat(40),
      worktreeId: null,
      workspaceOwned: true,
    },
    {
      repositoryId: 'lib',
      branch: 'main',
      checkoutPath: path.resolve('lib'),
      head: 'b'.repeat(40),
      worktreeId: null,
      workspaceOwned: true,
    },
  ],
});
const tasks = parseSpecificationTasks(
  'sample',
  '- [ ] 1.1 Check results\n  **Acceptance:** Output matches input.',
).tasks;
const digest = ('sha256:' + 'a'.repeat(64)) as `sha256:${string}`;
const approval = { requestId: 'shape-1', proposalDigest: digest, inputDigest: digest };
function advance(current: ChangeLifecycleSnapshot, observation: ChangeLifecycleObservation) {
  return evolveChangeLifecycle({ definition, current, observation }).snapshot;
}
it('persists Shape, approves the original Tasks once and accepts no legacy build machinery', () => {
  const initial = createChangeLifecycleSnapshot({ identity, protocol: 'tasks-v1' });
  expect(initial.phase).toBe('shape');
  const scope = createShapeScope(
    { intent, binding, repositories: [], constraints: ['only inspect'] },
    ['main'],
  );
  const pending = advance(initial, {
    kind: 'shape-proposed',
    expectedRevision: 0,
    ...approval,
    scope,
    tasks,
  });
  const resumed = structuredClone(pending);
  expect(resumed.status).toBe('waiting');
  expect(() =>
    advance(resumed, {
      kind: 'shape-approved',
      ...approval,
      requestId: 'old',
      evidenceIds: [digest],
    }),
  ).toThrow();
  const build = advance(resumed, { kind: 'shape-approved', ...approval, evidenceIds: [digest] });
  expect(build).toMatchObject({
    phase: 'build',
    status: 'running',
    tasks,
    currentWork: null,
    scope: {
      repositories: [
        { repositoryId: 'app', role: 'reference' },
        { repositoryId: 'lib', role: 'reference' },
      ],
    },
  });
  expect(build.buildProtocol).toBeUndefined();
  expect(createChangeLifecycleSnapshot({ identity })).toMatchObject({
    protocol: 'tasks-v1',
    phase: 'shape',
  });
  expect(
    advance(build, {
      kind: 'shape-revision',
      expectedRevision: build.revision,
      reason: 'New requirements',
    }),
  ).toMatchObject({ phase: 'shape', status: 'running' });
});
it('allows a read-only peer to advance but binds the actual candidate and rejects undeclared submissions', () => {
  const scope = createShapeScope(
    {
      intent,
      binding,
      repositories: [{ repositoryId: 'app', role: 'implementation' }],
      constraints: [],
    },
    ['main'],
  );
  const current = structuredClone(binding);
  const moved = {
    ...current,
    repositories: current.repositories.map((repo) =>
      repo.repositoryId === 'lib' ? { ...repo, head: 'd'.repeat(40) } : repo,
    ),
  };
  const candidate = {
    commits: [{ repositoryId: 'app', head: 'a'.repeat(40) }],
    checks: [],
    taskIds: ['1.1'],
  };
  expect(() => assertCandidateHeads(scope, candidate, moved, 'app')).not.toThrow();
  expect(() =>
    assertCandidateHeads(
      scope,
      {
        ...candidate,
        commits: [...candidate.commits, { repositoryId: 'lib', head: 'd'.repeat(40) }],
      },
      moved,
      'app',
    ),
  ).toThrow();
  expect(() =>
    assertCandidateHeads(
      scope,
      { ...candidate, commits: [{ repositoryId: 'app', head: 'c'.repeat(40) }] },
      moved,
      'app',
    ),
  ).toThrow();
});

it('resolves roles once, rejecting ambiguous grants and protected branches', () => {
  const role = (repositoryId: string) => ({ repositoryId, role: 'implementation' as const });
  const scope = (...ids: string[]) =>
    createShapeScope(
      { intent, binding, repositories: ids.map(role), constraints: [] },
      ['main'],
      'app',
    );
  expect(() => scope('lib')).toThrow(/protected/);
  expect(() => scope('unknown')).toThrow(/registered/);
  expect(() => scope('app', 'app')).toThrow(/unique/);
  expect(scope().repositories).toEqual([
    { repositoryId: 'app', role: 'requirements' },
    { repositoryId: 'lib', role: 'reference' },
  ]);
  expect(() => createShapeScope({ intent, binding, constraints: [] }, [])).toThrow(
    /multi-repository/,
  );
  expect(
    createShapeScope(
      {
        intent,
        binding: { ...binding, repositories: binding.repositories.slice(0, 1) },
        constraints: [],
      },
      [],
    ).repositories,
  ).toEqual([role('app')]);
});

it.each(['full', 'hotfix'])(
  'persists a %s Shape approval across reload, rework and Verify through Archive',
  async (mode) => {
    const root = await temporaryDirectory('rp-task-flow-');
    try {
      const runtime = () =>
        new WorkflowRunCoordinator(
          new FileRuntimeStore(root),
          { async export() {} },
          compositionFixture(),
        );
      const initial = createChangeLifecycleSnapshot({ identity, protocol: 'tasks-v1' });
      if (mode === 'hotfix') initial.mode = 'hotfix';
      const runId = identity.runId;
      const options = {
        workflow: workflowFixture(),
        projectSnapshot: projectFixture(),
        runId,
        changeLifecycle: initial,
      };
      await runtime().start(options);
      const scope = createShapeScope(
        {
          intent,
          binding,
          repositories: [{ repositoryId: 'app', role: 'implementation' }],
          constraints: [],
        },
        ['main'],
      );
      expect(JSON.stringify(scope)).not.toContain('checkoutPath');
      const proposed = await runtime().acceptChangeObservation(runId, {
        kind: 'shape-proposed',
        expectedRevision: 0,
        ...approval,
        scope,
        tasks,
      });
      expect(proposed.value.changeLifecycle?.protocol).toBe('tasks-v1');
      const approved = { kind: 'shape-approved' as const, ...approval, evidenceIds: [digest] };
      await expect(runtime().acceptChangeObservation(runId, approved)).rejects.toThrow(
        /Specification evidence/,
      );
      await runtime().acceptChangeObservation(runId, approved, {
        reobserve: async () => {},
        specificationAcceptance: {
          expectedRevision: 1,
          expectedCheckEpoch: 1,
          expectedWorkId: null,
          expectedWaitId: proposed.value.changeLifecycle!.waitCondition!.waitId,
          snapshot: {
            schemaVersion: 1,
            changeId: identity.changeId,
            validationDigest: digest,
            provider: {
              id: 'test',
              version: '1',
              protocolVersion: 'repoctopus.specification/v1alpha1',
            },
          },
        },
      });
      const candidate = {
        checks: [
          {
            name: 'read',
            result: 'passed' as const,
            note: 'Outputs match',
            acceptanceIds: tasks[0]!.acceptanceCriteria.map((c) => c.acceptanceId),
          },
        ],
        taskIds: ['1.1'],
        commits: binding.repositories
          .slice(0, 1)
          .map(({ repositoryId, head }) => ({ repositoryId, head })),
      };
      assertCandidateHeads(scope, candidate, binding);
      expect(() => assertCandidateHeads(scope, { ...candidate, commits: [] }, binding)).toThrow();
      expect(() =>
        assertCandidateHeads(scope, candidate, { ...binding, localDigest: digest }),
      ).toThrow();
      expect(() => completedTasks(tasks, { ...candidate, taskIds: [] })).toThrow();
      async function submit() {
        const build = (await runtime().status(runId)).changeLifecycle!;
        expect(build).toMatchObject({ phase: 'build', currentWork: null, build: null });
        const checkEpoch = build.checkEpoch + 1;
        const fixture = verificationInputFixture(runId, checkEpoch);
        const verificationInput = createHostReviewInput({
          runId,
          checkEpoch,
          projectConfigDigest: fixture.projectConfigDigest,
          compositionDigest: fixture.compositionDigest,
          candidateDigest: evidenceInputDigest(candidate),
          tasks: completedTasks(tasks, candidate),
        });
        const skill = fixture.skills[0]!;
        const work = createVerifyWork({
          definition,
          checkEpoch,
          verification: verificationInput,
          workspaceRepositoryId: 'app',
          repositoryIds: ['app', 'lib'],
          actionSkill: { ...skill, name: 'repoctopus-verify-change' },
          augmentationSkills: [],
        });
        const observation = {
          kind: 'tasks-submitted' as const,
          expectedRevision: build.revision,
          candidate,
          verificationInput,
          work,
        };
        await expect(
          runtime().acceptChangeObservation(runId, {
            ...observation,
            verificationInput: fixture,
          } as unknown as typeof observation),
        ).rejects.toThrow();
        await runtime().acceptChangeObservation(runId, observation);
        const replay = await runtime().acceptChangeObservation(runId, observation);
        expect(replay.value.changeLifecycle).toMatchObject({
          phase: 'verify',
          revision: build.revision + 1,
          candidate,
        });
        const verified = replay.value.changeLifecycle!;
        assertTaskProjection(verified, tasks);
        expect(() =>
          assertTaskProjection(verified, [{ ...tasks[0]!, taskRevision: digest }]),
        ).toThrow();
        expect(() =>
          assertTaskProjection({ ...verified, candidate: { ...candidate, taskIds: [] } }, tasks),
        ).toThrow();
        expect(() =>
          assertTaskProjection(
            { ...createChangeLifecycleSnapshot({ identity }), tasks: verified.tasks! },
            verified.tasks!,
          ),
        ).toThrow();
        return { work, verificationInput };
      }
      await submit();
      await runtime().acceptChangeObservation(runId, {
        kind: 'tasks-rework',
        expectedRevision: 3,
        reason: 'Test failed',
      });
      expect((await runtime().status(runId)).changeLifecycle?.rework).toMatchObject({
        reason: 'Test failed',
        reusableChecks: candidate.checks,
      });
      const { work } = await submit();
      const sha256 = 'a'.repeat(64);
      await runtime().acceptChangeObservation(runId, {
        kind: 'tasks-reviewed',
        expectedRevision: (await runtime().status(runId)).changeLifecycle!.revision,
        workId: work.workId,
        inputDigest: work.inputDigest,
        review: {
          id: 'review-' + sha256,
          inputDigest: work.inputDigest,
        },
      });
      const archive = await runtime().status(runId);
      expect(archive.changeLifecycle).toMatchObject({
        phase: 'archive',
        status: 'running',
        currentWork: null,
        scope,
        candidate,
      });
      expect(archive.state.acceptedEvidenceBundleIds).toEqual([]);
      expect(archive.changeLifecycle?.publicationReceipt).toBeUndefined();
    } finally {
      await removeTemporaryDirectory(root);
    }
  },
);
