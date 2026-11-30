import { promises as fs } from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import { RecoverableFileTransition } from '../platform/runtime/recoverable-file-transition.js';
import { temporaryDirectory, removeTemporaryDirectory } from './helpers/fixtures.js';

const roots: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map(removeTemporaryDirectory));
});

it('recovers the current journal when another valid transition replaces it during the read-side probe', async () => {
  const root = await temporaryDirectory('repoctopus-transition-probe-');
  roots.push(root);
  const journal = path.join(root, 'journal.json');
  const lock = path.join(root, 'transition.lock');
  const transition = new RecoverableFileTransition<string>(lock, journal);
  await fs.writeFile(journal, JSON.stringify('previous'));
  const completed: string[] = [];
  const replay = (value: string) => {
    completed.push(value);
    return Promise.resolve();
  };
  const open = fs.open.bind(fs);
  let interleaved = false;
  vi.spyOn(fs, 'open').mockImplementation(async (...args) => {
    if (!interleaved && (args[0] === journal || args[0] === lock)) {
      interleaved = true;
      // Let another writer finish the prior transaction, then stop with its new journal durable.
      await expect(
        transition.run(replay, (context) =>
          context.commit('next transaction', replay, () => {
            throw new Error('simulated writer interruption');
          }),
        ),
      ).rejects.toThrow('simulated writer interruption');
    }
    return open(...args);
  });
  await expect(transition.recover(replay)).resolves.toBe(true);
  expect(interleaved).toBe(true);
  expect(completed).toEqual(['previous', 'next transaction']);
  await expect(transition.recover(replay)).resolves.toBe(false);
});

it('rejects a non-regular journal during the locked read', async () => {
  const root = await temporaryDirectory('repoctopus-transition-invalid-');
  roots.push(root);
  const journal = path.join(root, 'journal.json');
  await fs.mkdir(journal);
  const replay = vi.fn();
  await expect(
    new RecoverableFileTransition(path.join(root, 'transition.lock'), journal).recover(replay),
  ).rejects.toThrow('must be a regular file');
  expect(replay).not.toHaveBeenCalled();
});
