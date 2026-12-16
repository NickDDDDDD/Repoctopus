import { createHash } from 'node:crypto';
import { canonicalJson } from '../domains/workflow-contract/canonical.js';
import { expect, it } from 'vitest';
import { lifecycleContributorSnapshot } from '../domains/change-lifecycle/contributors.js';
import { reviewRevision } from '../services/design-upgrade.js';
import type { BuildProtocolState } from '../domains/change-lifecycle/build-protocol.js';
import type { ProjectSnapshot } from '../domains/project/types.js';
import type { RunState } from '../domains/engine/types.js';
import type { TrajectoryEvent } from '../domains/trajectory/types.js';
import {
  assertDesignRevision,
  assertUpgradePair,
  designUpgradeCommit,
} from '../domains/runtime/design-upgrade.js';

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
function superseded() {
  const { state, history } = checkpoint();
  const facts = { projectConfigDigest: 'old' };
  const execution = {
    schemaVersion: 3,
    workId: 'earlier-plan',
    checkEpoch: 16,
    attempt: 1,
    status: 'claimed',
    continuation: 'execute',
    intentId: 'prior-intent',
    packet: { packetDigest: 'sha256:old-packet' },
    claimToken: 'secret-token',
  };
  Object.assign(state, {
    workExecution: execution,
    stateVersion: 48,
    trigger: {
      facts,
      identityDigest: 'sha256:' + createHash('sha256').update(canonicalJson(facts)).digest('hex'),
    },
    composition: { compositionDigest: 'sha256:old', plugins: [] },
  });
  history.splice(-1, 0, {
    schemaVersion: 1,
    sequence: 3,
    eventId: 'claim',
    stateVersion: 47,
    timestamp: '2026-12-15T00:00:00Z',
    compositionDigest: 'sha256:old',
    runId: state.runId,
    type: 'work.claimed',
    data: {
      phase: 'design',
      workKind: 'specification.plan',
      workId: execution.workId,
      checkEpoch: 16,
      attempt: 1,
      intentId: execution.intentId,
      packetDigest: execution.packet.packetDigest,
    },
  } as TrajectoryEvent);
  return { state, history };
}

it('retires a superseded Design claim only in the guarded upgrade candidate (#146)', () => {
  const { state, history } = superseded();
  const original = structuredClone(state);
  const retirement = assertDesignRevision(state, history);
  const contributors = lifecycleContributorSnapshot([]);
  const next = designUpgradeCommit(
    state,
    { ...state.composition, compositionDigest: 'sha256:new' },
    history.length + 1,
    '2026-12-15T00:00:00Z',
    'new-config',
    [],
    'sha256:skills',
    retirement,
    contributors,
  );
  expect(next.state.lifecycleContributorSnapshot).toEqual(contributors);
  expect(next.event.data.lifecycleContributorDigest).toBe(contributors.digest);
  expect(state).toEqual(original);
  expect(next.state.workExecution).toBeUndefined();
  expect(next.state.stateVersion).toBe(49);
  expect(next.state.changeLifecycle?.buildProtocol).toEqual(
    original.changeLifecycle?.buildProtocol,
  );
  expect(next.state.changeLifecycle?.currentWork).toEqual(original.changeLifecycle?.currentWork);
  expect(next.state.acceptedEvidenceBundleIds).toEqual(['bundle']);
  expect(next.event.data.executionRetirement).toMatchObject({
    reason: 'checkpoint-superseded',
    retiredWorkId: 'earlier-plan',
    retiredCheckEpoch: 16,
    attempt: 1,
    nextWorkId: 'plan',
    nextCheckEpoch: 17,
  });
  expect(JSON.stringify(next.event)).not.toContain('secret-token');
});

it.each(['claimed', 'context-delivered', 'not-executed', 'outcome', 'validated'])(
  'uses the accepted repair history for a retired %s checkpoint without changing task IDs',
  (status) => {
    const { state, history } = superseded();
    Object.assign(state.workExecution!, { status });
    const lifecycle = state.changeLifecycle!;
    const current = lifecycle.currentWork!;
    Object.assign(lifecycle, { checkEpoch: 35 });
    Object.assign(current, { checkEpoch: 35 });
    Object.assign(history.at(-1)!.data.changeLifecycleTransition!.to, { checkEpoch: 35 });
    const protocol = lifecycle.buildProtocol!;
    Object.assign(protocol, {
      packageCompletions: Array.from({ length: 5 }, (_, i) => ({ taskId: '1.' + (i + 1) })),
    });
    const before = structuredClone(state);
    expect(assertDesignRevision(state, history)).toMatchObject({
      retiredWorkId: 'earlier-plan',
      nextCheckEpoch: 35,
    });
    expect(state).toEqual(before);
  },
);

it('keeps the current Design claim even when a previous Work was repaired', () => {
  const { state, history } = superseded();
  Object.assign(state.workExecution!, { workId: 'plan', checkEpoch: 17 });
  Object.assign(history.at(-2)!.data, { workId: 'plan', checkEpoch: 17 });
  expect(() => assertDesignRevision(state, history)).toThrow(/migration_required/);
});
it.each(['invoking', 'unknown', 'submitted', 'unrecognized'])(
  'keeps a superseded %s execution locked',
  (status) => {
    const { state, history } = superseded();
    Object.assign(state.workExecution!, { status });
    expect(() => assertDesignRevision(state, history)).toThrow(/migration_required/);
  },
);

it.each([
  { workId: 'plan', checkEpoch: 17 },
  { pendingSubmission: {} },
  { unknownKind: 'host-result' },
  { checkEpoch: 18 },
  { intentId: 'other' },
  { packet: undefined },
  { hostInvocation: {} },
])('refuses active, uncertain or unrelated execution %o', (patch) => {
  const { state, history } = superseded();
  Object.assign(state.workExecution!, patch);
  expect(() => assertDesignRevision(state, history)).toThrow(/migration_required/);
});

it('requires the claim to predate the repair, with the same Run and packet', () => {
  const { state, history } = superseded();
  const claim = history.splice(-2, 1)[0]!;
  expect(() => assertDesignRevision(state, [...history, claim])).toThrow(/migration_required/);
  history.splice(-1, 0, { ...claim, runId: 'foreign' });
  expect(() => assertDesignRevision(state, history)).toThrow(/migration_required/);
  history.splice(-2, 1, { ...claim, data: { ...claim.data, packetDigest: 'other' } });
  expect(() => assertDesignRevision(state, history)).toThrow(/migration_required/);
});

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
