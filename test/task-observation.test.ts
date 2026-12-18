import { FileRuntimeStore } from '../platform/runtime/file-runtime-store.js';
import { atomicWriteJson } from '../platform/filesystem/atomic-write.js';
import { temporaryDirectory, removeTemporaryDirectory } from './helpers/fixtures.js';
import { isIncidentalAdvance } from '../domains/change-lifecycle/task-flow.js';
import { selectExecutionIsolation } from '../domains/change-lifecycle/isolation-selection.js';
import { expect, it, vi } from 'vitest';
import {
  checkReview,
  invalidateTaskReads,
  batchWorkTelemetry,
  requestWorkTelemetry,
  withTaskObservation,
  readOnce,
  resetTaskReads,
  offerReview,
  takeReview,
} from '../services/task-observation.js';

it('shares only a successful read within one command and expires it at the write boundary', async () => {
  const source = vi.fn(() => Promise.resolve({ files: ['proposal.md'] }));
  const current = () => readOnce('current', undefined, source);
  await withTaskObservation(async () => {
    const [first, second] = await Promise.all([current(), current()]);
    first.files.push('untrusted.md');
    expect(second.files).toEqual(['proposal.md']);
    expect(await current()).toEqual(second);
    expect(source).toHaveBeenCalledTimes(1);
    resetTaskReads();
    await current();
    expect(source).toHaveBeenCalledTimes(2);
  });
  await withTaskObservation(current);
  expect(source).toHaveBeenCalledTimes(3);
});

it('never caches failure or returns an observation to a cancelled operation', async () => {
  await withTaskObservation(async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(5);
    await expect(readOnce('id', undefined, read)).rejects.toThrow('offline');
    expect(await readOnce('id', undefined, read)).toBe(5);
    await expect(readOnce('id', AbortSignal.abort(), read)).rejects.toThrow();
    expect(read).toHaveBeenCalledTimes(2);
  });
});

it('only consumes a handoff once, for the matching run, version, work and command', async () => {
  await withTaskObservation(async () => {
    const issue = () => offerReview('r', 2, 'review');
    const match = () => takeReview('r', 2, 'review');
    issue();
    expect(await withTaskObservation(() => Promise.resolve(match()))).toBe(false);
    expect(match()).toBe(true);
    expect(match()).toBe(false);
    issue();
    expect(takeReview('other', 2, 'review')).toBe(false);
    issue();
    expect(takeReview('r', 3, 'review')).toBe(false);
    issue();
    expect(takeReview('r', 2, 'other')).toBe(false);
    issue();
  });
  expect(takeReview('r', 2, 'review')).toBe(false);
});

it('flushes once per run before a failed command exits without losing the original error', async () => {
  const publish = vi.fn().mockResolvedValue(undefined);
  await expect(
    batchWorkTelemetry(async () => {
      await requestWorkTelemetry('a', publish);
      await requestWorkTelemetry('a', publish);
      await requestWorkTelemetry('b', () => Promise.reject(new Error('offline')));
      expect(publish).not.toHaveBeenCalled();
      throw new Error('original');
    }),
  ).rejects.toThrow('original');
  expect(publish).toHaveBeenCalledTimes(1);
  await requestWorkTelemetry('a', publish);
  expect(publish).toHaveBeenCalledTimes(2);
});

it('keeps unrelated drafts on the current branch only when isolation permits it', () => {
  const options = {
    dirtyRepositoryIds: ['worker'],
    linkedCheckout: false,
    protectedSource: false,
    parallel: false,
    isolationRequested: false,
    otherChanges: [],
  };
  expect(selectExecutionIsolation(options).selection).toBe('current');
  for (const conflict of [
    { protectedSource: true },
    { linkedCheckout: true },
    { isolationRequested: true },
    { otherChanges: ['active'] },
  ])
    expect(selectExecutionIsolation({ ...options, ...conflict }).selection).toBeNull();
  expect(selectExecutionIsolation({ ...options, parallel: true }).selection).toBe('worktree');
});

it('keeps the Store selection but expires document projections on creation', async () => {
  const read = vi.fn(() => Promise.resolve(1));
  await withTaskObservation(async () => {
    for (const key of ['store', 'spec-document:show']) await readOnce(key, undefined, read);
    invalidateTaskReads('spec-document:');
    for (const key of ['store', 'spec-document:show']) await readOnce(key, undefined, read);
    expect(read).toHaveBeenCalledTimes(3);
  });
});

it('re-reads atomic state replacements inside the command, preserving isolated projections', async ({
  onTestFinished,
}) => {
  const root = await temporaryDirectory('rp-read-');
  onTestFinished(() => removeTemporaryDirectory(root));
  const store = new FileRuntimeStore(root);
  const id = 'observe-123';
  const file = store.paths(id).run;
  await withTaskObservation(async () => {
    await atomicWriteJson(file, { runId: id, stateVersion: 1 });
    const first = await store.loadRun(id);
    first.stateVersion = 4;
    expect((await store.loadRun(id)).stateVersion).toBe(1);
    await atomicWriteJson(file, { runId: id, stateVersion: 2 });
    expect((await store.loadRun(id)).stateVersion).toBe(2);
  });
});

it('rechecks runner, review and criteria if they change in a managed handoff', async () => {
  const input = {
    candidate: { implementationRunnerId: 'a', checks: [], commits: [], taskIds: [] },
    independent: true,
    runner: 'b',
    digest: 'd',
    criteria: ['A'],
    result: {
      schemaVersion: 1,
      kind: 'verification-review',
      inputDigest: 'd',
      entries: [{ acceptanceId: 'A', status: 'passed', reason: 'observed' }],
    },
  };
  await withTaskObservation(async () => {
    checkReview(input);
    checkReview(structuredClone(input));
    expect(() => checkReview({ ...input, runner: 'a' })).toThrow(/independent/);
    expect(() => checkReview({ ...input, criteria: ['B'] })).toThrow();
    input.result.entries = [];
    expect(() => checkReview(input)).toThrow();
    await Promise.resolve();
  });
});

it('limits incidental advances to documents outside approved paths', () => {
  const scope = {
    writeScopes: [{ repositoryId: 'web', paths: ['docs/api/**', 'README.md'] }],
    constraints: [],
  };
  expect(isIncidentalAdvance(scope, 'web', ['docs/usage.md'])).toBe(true);
  for (const file of [
    'README.md',
    'docs/api/demo.md',
    'docs/build.ts',
    'src/index.ts',
    'openspec/specs/x/spec.md',
    'docs/../a.md',
  ])
    expect(isIncidentalAdvance(scope, 'web', [file])).toBe(false);
});
