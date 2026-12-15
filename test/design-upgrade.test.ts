import { expect, it } from 'vitest';
import { reviewRevision } from '../services/design-upgrade.js';
import type { BuildProtocolState } from '../domains/change-lifecycle/build-protocol.js';
import type { ProjectSnapshot } from '../domains/project/types.js';
import type { RunState } from '../domains/engine/types.js';
import type { TrajectoryEvent } from '../domains/trajectory/types.js';
import { assertDesignRevision, assertUpgradePair } from '../domains/runtime/design-upgrade.js';

function checkpoint() {
  const state = {
    schemaVersion: 1,
    runId: 'run',
    workflowName: 'change-lifecycle-host',
    workflowVersion: '4.12.0',
    workflowDigest: '8014b883a97c7b75580fb6141e0d131154fb77cce8b206af177ed6e50dc0a90b',
    status: 'running',
    pendingActionId: null,
    reconciliationRequired: false,
    acceptedEvidenceBundleIds: ['bundle'],
    changeLifecycle: {
      schemaVersion: 2,
      identity: { runId: 'run' },
      phase: 'design',
      checkEpoch: 17,
      revision: 17,
      waitCondition: null,
      blocker: null,
      definition: {
        digest: 'sha256:7eebe322d5319097e2cf854bdc5ffad58dbf5937ea191b8aee157ad568cb959a',
      },
      buildProtocol: {
        schemaVersion: 3,
        status: 'suspended-for-design',
        suspension: { reasonCode: 'semantic-drift' },
        checkEvidence: { accepted: true },
        packageCompletions: [{}],
      },
      currentWork: { phase: 'design', kind: 'specification.plan', workId: 'plan', checkEpoch: 17 },
    },
  } as unknown as RunState;
  const history = ['verify.satisfied', 'archive.planning-drift', 'design.work-repaired'].map(
    (transitionId) => ({
      data: {
        changeLifecycleTransition: {
          transitionId,
          revision: 17,
          workId: 'plan',
          to: { phase: 'design', checkEpoch: 17 },
        },
      },
    }),
  ) as unknown as TrajectoryEvent[];
  return { state, history };
}
it('requires the last repair of a verified run returning from archive', () => {
  const { state, history } = checkpoint();
  expect(() => assertDesignRevision(state, history)).not.toThrow();
  expect(() => assertDesignRevision(state, history.slice(1))).toThrow(/migration_required/);
  expect(() => assertDesignRevision(state, [...history, ...history.slice(0, 1)])).toThrow(
    /migration_required/,
  );
  state.changeLifecycle!.checkEpoch++;
  expect(() => assertDesignRevision(state, history)).toThrow(/migration_required/);
});
it.each([
  { workExecution: { status: 'invoking' } },
  { pendingActionId: 'action' },
  { reconciliationRequired: true },
  { status: 'completed' },
  { workflowDigest: 'different' },
  { workflowVersion: '4.11.0' },
  { acceptedEvidenceBundleIds: [] },
])('prevents upgrade with %o', (patch) => {
  const { state, history } = checkpoint();
  Object.assign(state, patch);
  expect(() => assertDesignRevision(state, history)).toThrow(/migration_required/);
});
it.each([
  { archiveDeliveryInput: {} },
  { publicationReceipt: {} },
  { specificationClosure: {} },
  { waitCondition: {} },
  { phase: 'build' },
  { blocker: {} },
  { strategyProposal: {} },
])('does not consume a claim, approval or publication with %o', (patch) => {
  const { state, history } = checkpoint();
  Object.assign(state.changeLifecycle!, patch);
  expect(() => assertDesignRevision(state, history)).toThrow(/migration_required/);
});
it('never authorizes unknown releases by their label or a matching configuration', () => {
  const fake = {
    kind: 'project' as const,
    id: 'repoctopus-project',
    compositionDigest: 'sha256:123' as const,
    plugins: [],
    configuration: { sharedDigest: 'a', localDigest: null, effectiveDigest: 'a' },
  };
  expect(() =>
    assertUpgradePair(fake, { ...fake, compositionDigest: 'sha256:456' }, {} as never, null),
  ).toThrow(/migration_required/);
});

it('stops when the suspended Build or its accepted check cannot be established', () => {
  for (const delta of [
    { status: 'running' },
    { schemaVersion: 2 },
    { checkEvidence: null },
    { packageCompletions: [] },
  ]) {
    const { state, history } = checkpoint();
    Object.assign(state.changeLifecycle!.buildProtocol!, delta);
    expect(() => assertDesignRevision(state, history)).toThrow(/migration_required/);
  }
});

function external() {
  const project = {
    repositories: [{ id: 'web', branch: 'fix', path: '/web', head: 'after' }],
  } as unknown as ProjectSnapshot;
  const protocol = {
    revision: 7,
    invalidations: [],
    workspaceCheckpoint: {
      revision: 3,
      repositories: [{ repositoryId: 'web', branchRef: 'fix', headRevision: 'before' }],
    },
    plan: {
      digest: 'sha256:' + 'a'.repeat(64),
      packages: [
        {
          packageId: 'p1',
          repositoryIds: ['web'],
          writeScopes: [{ repositoryId: 'web', paths: ['a.ts'] }],
          dependsOn: [],
        },
        { packageId: 'p2', repositoryIds: ['backend'], writeScopes: [], dependsOn: ['p1'] },
        { packageId: 'p3', repositoryIds: ['widget'], writeScopes: [], dependsOn: [] },
      ],
    },
    packageCompletions: [1, 2, 3].map((i) => ({ packageId: 'p' + i, completionId: 'c' + i })),
  } as unknown as BuildProtocolState;
  const git = {
    isAncestor: () => Promise.resolve(true),
    commitPaths: () => Promise.resolve(['a.ts']),
  };
  return { git, project, protocol };
}
it('pins every reviewed head and rejects out-of-scope files even if later reverted', async () => {
  const { git, project, protocol } = external();
  for (const selection of [undefined, 'web=other', 'web=after,extra=x']) {
    await expect(reviewRevision(git, protocol, project, 'workspace', selection)).rejects.toThrow(
      /migration_required/,
    );
  }
  git.commitPaths = () => Promise.resolve(['a.ts', 'other.ts']);
  await expect(reviewRevision(git, protocol, project, 'workspace', 'web=after')).rejects.toThrow(
    /outside approved/,
  );
  git.isAncestor = () => Promise.resolve(false);
  await expect(reviewRevision(git, protocol, project, 'workspace', 'web=after')).rejects.toThrow(
    /divergent/,
  );
});
it('keeps the original checkpoint for unchanged heads and rejects stale review arguments', async () => {
  const { git, project, protocol } = external();
  project.repositories[0]!.head = 'before';
  await expect(reviewRevision(git, protocol, project, 'workspace')).resolves.toBeUndefined();
  await expect(reviewRevision(git, protocol, project, 'workspace', 'web=after')).rejects.toThrow(
    /Remove stale/,
  );
});

it('requires new execution of reviewed changes and dependents while retaining unrelated completions', async () => {
  const { git, project, protocol } = external();
  const result = await reviewRevision(git, protocol, project, 'workspace', 'web=after');
  expect(result?.invalidation.affectedPackageIds).toEqual(['p1', 'p2']);
  expect(result?.protocol.packageCompletions).toEqual([protocol.packageCompletions[2]]);
  expect(result?.protocol.workspaceCheckpoint?.repositories[0]?.headRevision).toBe('after');
  expect(protocol.packageCompletions).toHaveLength(3);
});
