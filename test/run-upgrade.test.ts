import type { Context } from '@deepseek-ai/cordis';
import { inspectRunUpgrade, prepareRunUpgrade } from '../services/run-upgrade.js';
import { UPGRADE } from '../domains/runtime/design-upgrade.js';
import { expect, it } from 'vitest';
import type { RunState } from '../domains/engine/types.js';
import type { CompositionIdentitySnapshot } from '../domains/composition/types.js';
import { planRunUpgrade, executionOrigin } from '../domains/runtime/run-upgrade.js';

const hash = (v: string): `sha256:${string}` => `sha256:${v.repeat(64)}`;
function catalog(id: string, previous?: string): CompositionIdentitySnapshot {
  return {
    id: 'repoctopus-project',
    kind: 'project',
    compositionDigest: hash(id),
    plugins: [
      {
        id: 'workflow-runs',
        version: '1',
        configDigest: hash('0'),
        codeDigest: hash(id),
        descriptorDigest: hash(id),
        authorities: ['workflow-transition'],
        stateSchemas: { run: '1' },
        ...(previous
          ? {
              compatibleImplementations: [
                { codeDigest: hash(previous), descriptorDigest: hash(previous) },
              ],
            }
          : {}),
      },
    ],
  };
}
const state = {
  runId: 'run',
  status: 'running',
  composition: catalog('a'),
  stateVersion: 7,
  workflowVersion: '4',
  workflowDigest: 'original',
} as RunState;
it('separates completed, unchanged, exact predecessor and unsupported inputs', () => {
  expect(planRunUpgrade({ ...state, status: 'completed' }, catalog('b')).kind).toBe('terminal');
  expect(planRunUpgrade(state, catalog('a')).kind).toBe('same');
  expect(planRunUpgrade(state, catalog('b', 'a')).kind).toBe('compatible');
  expect(planRunUpgrade(state, catalog('b')).kind).toBe('blocked');
  expect(planRunUpgrade(state, catalog('b', 'c')).kind).toBe('blocked');
  const changed = catalog('b', 'a');
  changed.plugins[0]!.configDigest = hash('7');
  expect(planRunUpgrade(state, changed).kind).toBe('blocked');
});
it('keeps a detached execution origin with the recorded work and original implementation', () => {
  const original = structuredClone(state);
  const origin = executionOrigin(original);
  original.stateVersion++;
  expect(origin).toMatchObject({
    workflowDigest: 'original',
    stateVersion: 7,
    compositionDigest: hash('a'),
  });
});
it('does not authorize an unknown composition from a package label or an arbitrary stage', () => {
  const previous = structuredClone(state);
  previous.workflowVersion = '0.1.10';
  expect(planRunUpgrade(previous, catalog('f')).kind).toBe('blocked');
});

function existing() {
  const adopted = { ...state, composition: catalog('b') };
  const trajectory = [
    {
      type: 'composition.changed',
      compositionDigest: adopted.composition.compositionDigest,
      runId: state.runId,
      data: { upgrade: UPGRADE },
    },
  ];
  const stored = {
    state: adopted,
    trajectory,
    pendingTransition: false,
    checkpoint: { stateVersion: 7, trajectoryOffset: 1 },
  };
  let locks = 0;
  const ctx = {
    compositionIdentity: { current: () => catalog('b') },
    runStore: {
      inspect: () => Promise.resolve(stored),
      loadRun: () => Promise.resolve(adopted),
      commitGuarded: async (_id: string, operation: (x: typeof stored) => Promise<object>) => {
        locks++;
        const decision = await operation(stored);
        expect(decision).not.toHaveProperty('event');
        expect(decision).not.toHaveProperty('state');
        return (decision as { value: unknown }).value;
      },
    },
  } as unknown as Context;
  return { ctx, stored, locks: () => locks };
}
it('inspects without a transition lock and refuses a pending or torn checkpoint', async () => {
  const { ctx, stored, locks } = existing();
  expect(await inspectRunUpgrade(ctx, '.', 'run')).toMatchObject({ kind: 'same' });
  stored.pendingTransition = true;
  await expect(inspectRunUpgrade(ctx, '.', 'run')).rejects.toThrow(/unsettled/);
  stored.pendingTransition = false;
  stored.checkpoint.trajectoryOffset = 0;
  await expect(inspectRunUpgrade(ctx, '.', 'run')).rejects.toThrow(/unsettled/);
  expect(locks()).toBe(0);
});
it('cold retries reuse the matching receipt only and never request another write', async () => {
  const { ctx, stored, locks } = existing();
  expect(await prepareRunUpgrade(ctx, '.', 'run')).toBeUndefined();
  expect(locks()).toBe(0);
  expect(await prepareRunUpgrade(ctx, '.', 'run', undefined, true)).toEqual({
    runId: 'run',
    stateVersion: 7,
    adopted: false,
  });
  stored.trajectory[0]!.runId = 'foreign';
  await expect(prepareRunUpgrade(ctx, '.', 'run', undefined, true)).rejects.toThrow(
    /migration_required/,
  );
});
it('rejects stale reviewed heads for an unrelated run', async () => {
  const { ctx, stored } = existing();
  stored.trajectory.length = 0;
  await expect(prepareRunUpgrade(ctx, '.', 'run', 'web-front=stale')).rejects.toThrow(
    /migration_required/,
  );
});
