import { createHash } from 'node:crypto';
import { canonicalJson } from '../domains/workflow-contract/canonical.js';
import { expect, it } from 'vitest';
import { lifecycleContributorSnapshot } from '../domains/change-lifecycle/contributors.js';
import { confirmDesignTargets, reviewRevision } from '../services/design-upgrade.js';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { temporaryDirectory, removeTemporaryDirectory } from './helpers/fixtures.js';
import {
  executionCommitPaths,
  isExecutionRevisionAncestor,
} from '../platform/git/execution-workspace.js';
import type { BuildProtocolState } from '../domains/change-lifecycle/build-protocol.js';
import type { ProjectSnapshot } from '../domains/project/types.js';
import type { RunState } from '../domains/engine/types.js';
import type { TrajectoryEvent } from '../domains/trajectory/types.js';
import {
  assertDesignRevision,
  assertUpgradePair,
  designUpgradeCommit,
  matchesPreservedDesign,
} from '../domains/runtime/design-upgrade.js';

import { createWorkExecutionSubmission } from '../domains/work-execution/submission.js';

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

it.each(['succeeded', 'failed'] as const)(
  'permits only the exact %s handoff result and denies status changes or other targets',
  (status) => {
    const { state, history } = pendingDesign(status);
    const next = designUpgradeCommit(
      state,
      { ...state.composition, compositionDigest: 'sha256:new' },
      history.length + 1,
      '2026-12-15T01:10:00Z',
      'new-config',
      [],
      'sha256:skills',
      assertDesignRevision(state, history),
      lifecycleContributorSnapshot([]),
    );
    const execution = state.workExecution!;
    const pending = execution.pendingSubmission!;
    const intent = {
      runId: state.runId,
      workId: execution.workId,
      attempt: execution.attempt,
      checkEpoch: execution.checkEpoch,
      intentId: execution.intentId,
      composition: state.composition,
      compositionDigest: state.composition.compositionDigest,
    } as Parameters<typeof matchesPreservedDesign>[2];
    const outcome = {
      status,
      summary: pending.outcome.summary,
      outcomeId: pending.payloadDigest,
    } as Parameters<typeof matchesPreservedDesign>[3];
    const events = [...history, next.event];
    const check = () => matchesPreservedDesign(next.state, events, intent, outcome, 'sha256:new');
    expect(check()).toBe(true);
    expect(
      matchesPreservedDesign(
        next.state,
        events,
        intent,
        { ...outcome, status: status === 'failed' ? 'succeeded' : 'failed' },
        'sha256:new',
      ),
    ).toBe(false);
    expect(matchesPreservedDesign(next.state, history, intent, outcome, 'sha256:new')).toBe(false);
    expect(matchesPreservedDesign(next.state, events, intent, outcome, 'other')).toBe(false);
    expect(
      matchesPreservedDesign(
        next.state,
        events,
        intent,
        { ...outcome, outcomeId: 'another' },
        'sha256:new',
      ),
    ).toBe(false);
    expect(
      matchesPreservedDesign(
        next.state,
        events,
        { ...intent, runId: 'another' },
        outcome,
        'sha256:new',
      ),
    ).toBe(false);
    events.push({ ...next.event, data: {} });
    expect(check()).toBe(false);
  },
);

it('never adopts an unknown outcome even when the stored digest and completion event agree', () => {
  const { state, history } = pendingDesign('unknown');
  expect(() => assertDesignRevision(state, history)).toThrow(/migration_required/);
});

function pendingDesign(status: 'failed' | 'succeeded' | 'unknown' = 'succeeded') {
  const { state, history } = superseded();
  const claim = history.splice(-2, 1)[0]!;
  const packetDigest = ('sha256:' + 'd'.repeat(64)) as `sha256:${string}`;
  const outcome = {
    schemaVersion: 1,
    invocationId: 'host-action',
    hostId: 'host',
    status,
    summary: status === 'failed' ? 'Abandon Design attempt' : 'Design ready',
    consumedLayerDigests: [],
    completedAt: '2026-12-15T01:00:00.000Z',
    packetDigest,
  } as const;
  const pending = createWorkExecutionSubmission('submission', outcome);
  const identity = { workId: 'plan', checkEpoch: 17, attempt: 1, packetDigest };
  Object.assign(state.workExecution!, identity, {
    executionChainId: 'execution-chain:sha256:' + '3'.repeat(64),
    retryPolicy: 'idempotent',
    packet: { packetDigest },
    status: 'submitted',
    pendingSubmission: pending,
    hostInvocation: {
      invocationId: outcome.invocationId,
      host: { id: outcome.hostId },
      packet: { packetDigest },
    },
  });
  Object.assign(claim.data, identity);
  history.push(claim, {
    ...claim,
    type: 'work.host-completed',
    data: {
      ...identity,
      invocationId: outcome.invocationId,
      hostId: outcome.hostId,
      submissionId: pending.submissionId,
      submissionDigest: pending.payloadDigest,
      result: outcome.status,
    },
  });
  return { state, history };
}

it('preserves the current submitted Design for the normal validator without accepting it (#146)', () => {
  const { state, history } = pendingDesign();
  const before = structuredClone(state);
  const decision = assertDesignRevision(state, history);
  const next = designUpgradeCommit(
    state,
    { ...state.composition, compositionDigest: 'sha256:new' },
    history.length + 1,
    '2026-12-15T01:10:00Z',
    'new-config',
    [],
    'sha256:skills',
    decision,
    lifecycleContributorSnapshot([]),
  );
  expect(state).toEqual(before);
  expect(next.state.workExecution).toEqual(before.workExecution);
  expect(next.state.changeLifecycle?.currentWork).toEqual(before.changeLifecycle?.currentWork);
  expect(next.event.data.executionRetirement).toBeUndefined();
  expect(next.event.data.preservedSubmission).toMatchObject({
    workId: 'plan',
    checkEpoch: 17,
    attempt: 1,
  });
  expect(JSON.stringify(next.event)).not.toContain('secret-token');
});

it.each([
  'pending',
  'receipt',
  'payload',
  'host',
  'invocation',
  'superseded',
  'claim-order',
  'unresolved',
  'accepted',
])('refuses a pending Design with inconsistent %s', (scenario) => {
  const { state, history } = pendingDesign();
  const execution = state.workExecution!;
  switch (scenario) {
    case 'pending':
      execution.pendingSubmission = null;
      break;
    case 'receipt':
      history.pop();
      break;
    case 'payload':
      execution.pendingSubmission!.outcome.summary = 'overwritten';
      break;
    case 'host':
      execution.hostInvocation!.host.id = 'other';
      break;
    case 'invocation':
      history.at(-1)!.data.invocationId = 'other';
      break;
    case 'superseded':
      execution.workId = 'old';
      break;
    case 'claim-order':
      history.unshift(history.splice(-2, 1)[0]!);
      break;
    case 'unresolved':
      execution.unknownKind = 'host-result';
      break;
    case 'accepted':
      execution.acceptedSubmission = execution.pendingSubmission!;
      break;
  }
  expect(() => assertDesignRevision(state, history)).toThrow(/migration_required/);
});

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

function external(base = 'base', before = 'before') {
  const project = {
    repositories: [{ id: 'web', branch: 'fix', path: '/web', head: 'after' }],
  } as unknown as ProjectSnapshot;
  const protocol = {
    revision: 7,
    binding: { repositories: [{ repositoryId: 'web', headRevision: base }] },
    invalidations: [],
    workspaceCheckpoint: {
      revision: 3,
      repositories: [{ repositoryId: 'web', branchRef: 'fix', headRevision: before }],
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
  expect(result?.invalidation?.affectedPackageIds).toEqual(['p1', 'p2']);
  expect(result?.protocol.packageCompletions).toEqual([protocol.packageCompletions[2]]);
  expect(result?.protocol.workspaceCheckpoint?.repositories[0]?.headRevision).toBe('after');
  expect(protocol.packageCompletions).toHaveLength(3);
});

it('reviews rebased changes against the confirmed target and retains the target for Archive', async () => {
  const { git, project, protocol } = external();
  const oid = 'a'.repeat(40);
  const reviewed = new Map([
    ['web', { remote: 'origin', remoteIdentity: 'local', targetBranch: 'main', remoteOid: oid }],
  ]);

  const history = {
    ...git,
    isAncestor: (_path: string, from: string, to: string) =>
      Promise.resolve(from === 'base' && [oid, 'after', 'before'].includes(to)),
    commitPaths: (_path: string, from: string) =>
      Promise.resolve(from === oid ? ['a.ts'] : ['others.ts']),
  };
  await expect(
    reviewRevision(history, protocol, project, 'workspace', 'web=after'),
  ).rejects.toThrow(/divergent/);
  const recover = () =>
    reviewRevision(history, protocol, project, 'workspace', 'web=after', reviewed);
  const result = await recover();
  expect(result?.protocol.workspaceCheckpoint?.repositories[0]).toMatchObject({
    headRevision: 'after',
    externalInputHead: oid,
  });
  expect(result?.invalidation?.affectedPackageIds).toEqual(['p1', 'p2']);
  expect(result?.reviewed[0]).toMatchObject({
    from: 'before',
    head: 'after',
    targetBranch: 'main',
    targetHead: oid,
  });
  history.commitPaths = () => Promise.resolve(['a.ts', 'outside.ts']);
  await expect(recover()).rejects.toThrow(/outside approved/);
  history.isAncestor = () => Promise.resolve(false);
  await expect(recover()).rejects.toThrow(/unrelated/);
});

it('checks the entire PR even when the old checkpoint is still an ancestor', async () => {
  const { git, project, protocol } = external();

  const targets = new Map([
    [
      'web',
      { remote: 'origin', remoteIdentity: 'local', targetBranch: 'main', remoteOid: 'target' },
    ],
  ]);
  const history = {
    ...git,
    commitPaths: (_path: string, from: string) =>
      Promise.resolve(from === 'target' ? ['a.ts'] : ['others.ts']),
  };
  await expect(
    reviewRevision(history, protocol, project, 'workspace', 'web=after', targets),
  ).resolves.toBeDefined();
  await expect(
    reviewRevision(history, protocol, project, 'workspace', 'web=old', targets),
  ).rejects.toThrow(/review every/);
  targets.set('extra', {
    remote: 'origin',
    remoteIdentity: 'local',
    targetBranch: 'main',
    remoteOid: 'other',
  });
  await expect(
    reviewRevision(history, protocol, project, 'workspace', 'web=after', targets),
  ).rejects.toThrow(/target/);
});
it('filters target-only changes after a real rebase, never reverted source commits (#146)', async () => {
  const root = await temporaryDirectory('repoctopus-rebase-scope-');
  const run = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, stdio: 'pipe', encoding: 'utf8' }).trim();
  const commit = async (name: string, content: string) => {
    await writeFile(path.join(root, name), content);
    run('add', '--', name);
    run('commit', '--no-gpg-sign', '-m', name);
    return run('rev-parse', 'HEAD');
  };
  try {
    run('init', '-b', 'main');
    run('config', 'user.name', 'Fixture');
    run('config', 'user.email', 'test@example.invalid');
    const base = await commit('base.txt', 'base');
    run('switch', '-c', 'fix');
    const before = await commit('a.ts', 'v1');
    run('switch', 'main');
    const target = await commit('team.ts', 'team');
    run('switch', 'fix');
    run('rebase', 'main');
    const after = await commit('a.ts', 'v2');
    const { project, protocol } = external(base, before);
    const repo = project.repositories[0]!;
    Object.assign(repo, { head: after, path: root, remoteIdentity: 'local' });

    const history = { isAncestor: isExecutionRevisionAncestor, commitPaths: executionCommitPaths };
    const provider = {
      targetBranch: () =>
        Promise.resolve({
          repositoryId: 'web',
          remote: 'origin',
          remoteIdentity: 'local',
          targetBranch: 'main',
          remoteOid: target,
        }),
    };
    const confirm = (value: string) => confirmDesignTargets(provider, project, 'origin', value);
    const spec = 'web=main@' + target;
    for (const wrong of [
      'web=fix@' + target,
      'web=main@' + after,
      spec + ',' + spec,
      'web=main@bad',
      'web=main@' + target.slice(0, 8),
    ]) {
      await expect(confirm(wrong)).rejects.toThrow(/migration_required/);
    }
    const targets = await confirm(spec);
    const review = () =>
      reviewRevision(history, protocol, project, 'workspace', 'web=' + repo.head, targets);
    await expect(
      reviewRevision(history, protocol, project, 'workspace', 'web=' + after),
    ).rejects.toThrow(/divergent/);
    expect(await executionCommitPaths(root, before, after)).toContain('team.ts');
    await expect(review()).resolves.toMatchObject({
      reviewed: [{ targetHead: target, head: after }],
    });
    run('switch', 'main');
    const later = await commit('next.ts', 'next');
    run('switch', 'fix');
    targets.set('web', {
      remote: 'origin',
      remoteIdentity: 'local',
      targetBranch: 'main',
      remoteOid: later,
    });
    await expect(review()).resolves.toBeDefined();
    await commit('outside.ts', 'not allowed');
    run('revert', '--no-edit', 'HEAD');
    repo.head = run('rev-parse', 'HEAD');
    await expect(review()).rejects.toThrow(/outside approved/);
  } finally {
    await removeTemporaryDirectory(root);
  }
});
it('accepts an empty PR range only with a pinned target containing the reviewed HEAD (#146)', async () => {
  const { git, project, protocol } = external();
  const targets = new Map([
    [
      'web',
      {
        targetBranch: 'main',
        remoteOid: 'target',
        remote: 'origin',
        remoteIdentity: 'example/web',
      },
    ],
  ]);
  const history = {
    ...git,
    commitPaths: () => Promise.resolve([] as string[]),
    isAncestor: (_path: string, from: string, to: string) =>
      Promise.resolve(from === 'base' || (from === 'after' && to === 'target')),
  };
  const recover = () =>
    reviewRevision(history, protocol, project, 'workspace', 'web=after', targets);
  const result = await recover();
  expect(result?.protocol.workspaceCheckpoint?.repositories[0]?.integratedTarget).toMatchObject({
    targetBranch: 'main',
    remoteOid: 'target',
  });
  expect(result?.invalidation?.affectedPackageIds).toEqual(['p1', 'p2']);
  await expect(
    reviewRevision(history, protocol, project, 'workspace', undefined, targets),
  ).rejects.toThrow(/review every/);
  history.isAncestor = (_path, from) => Promise.resolve(from === 'base');
  await expect(recover()).rejects.toThrow(/outside approved/);
  await expect(
    reviewRevision(
      { ...git, commitPaths: history.commitPaths },
      protocol,
      project,
      'workspace',
      'web=after',
    ),
  ).rejects.toThrow(/outside approved/);
});

it('archives the old provider validation when reopening Design and requires new evidence', () => {
  const { state, history } = pendingDesign();
  const decision = assertDesignRevision(state, history);
  const previous = {
    id: 'openspec',
    version: '1.14.3',
    protocolVersion: 'repoctopus.specification/v1alpha1' as const,
  };
  const facts = { ...state.trigger!.facts, specificationProvider: previous };
  state.trigger = {
    ...state.trigger!,
    facts,
    identityDigest: `sha256:${createHash('sha256').update(canonicalJson(facts)).digest('hex')}`,
  };
  state.changeLifecycle!.identity.changeId = 'reopen';
  state.specificationUsageSnapshot = {
    schemaVersion: 1,
    changeId: 'reopen',
    provider: previous,
    validationDigest: 'sha256:old',
  };
  const adopt = (version: string) =>
    designUpgradeCommit(
      state,
      { ...state.composition, compositionDigest: 'sha256:new' },
      history.length + 1,
      '2026-12-17T00:00:00Z',
      'new-config',
      [],
      'sha256:skills',
      decision,
      lifecycleContributorSnapshot([]),
      { ...previous, version },
    );
  const next = adopt('2.4.1');
  expect(next.state.specificationUsageSnapshot).toBeUndefined();
  expect(next.event.data.previousSpecificationUsageSnapshot).toEqual(
    state.specificationUsageSnapshot,
  );
  expect(next.state.trigger?.facts.specificationProvider).toEqual({
    ...previous,
    version: '2.4.1',
  });
  expect(next.state.workExecution).toEqual(state.workExecution);
  expect(() => adopt('unknown')).toThrow(/migration_required/);
  state.changeLifecycle!.planningDigest = 'sha256:approved';
  expect(() => adopt('2.4.1')).toThrow(/migration_required/);
});
