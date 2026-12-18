import { selectExecutionIsolation } from '../domains/change-lifecycle/isolation-selection.js';
import { expect, it, vi } from 'vitest';
import {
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
