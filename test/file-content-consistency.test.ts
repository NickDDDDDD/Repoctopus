import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  hashFileRaceSafe,
  readFileRaceSafe,
  type RaceSafeReadOptions,
} from '../platform/filesystem/race-safe-read.js';

let root: string;
let file: string;
const block = 64 * 1024;
const time = new Date('2020-01-01T00:00:00Z');

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(tmpdir(), 'repoctopus-content-'));
  file = path.join(root, 'observed.bin');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

describe.each(['read', 'hash'])('%s content consistency', (kind) => {
  function observe(options: RaceSafeReadOptions) {
    return kind === 'read'
      ? readFileRaceSafe(file, block * 3, options)
      : hashFileRaceSafe(file, options);
  }

  it('rejects a same-object rewrite between open and read', async () => {
    await fs.writeFile(file, 'alpha');
    await fs.utimes(file, time, time);
    await expect(
      observe({ hooks: { afterOpen: () => fs.writeFile(file, 'bravo') } }),
    ).rejects.toMatchObject({ reason: 'changed' });
  });

  it.each(['', 'bravo', 'longer'])('rejects a write to "%s" before returning', async (text) => {
    await fs.writeFile(file, 'alpha');
    await fs.utimes(file, time, time);
    await expect(
      observe({ bigint: true, hooks: { beforeFinalCheck: () => fs.writeFile(file, text) } }),
    ).rejects.toMatchObject({ reason: 'changed' });
  });

  it.skipIf(process.platform !== 'win32')(
    'detects an equal-length overwrite across the block boundary even with identical stat results',
    async () => {
      const bytes = Buffer.alloc(block * 2 + 3, 1);
      await fs.writeFile(file, bytes);
      await fs.utimes(file, time, time);
      const initial = await fs.lstat(file, { bigint: true });
      // Model a single Windows clock tick. Only stat observations are frozen.
      const open = fs.open.bind(fs);
      vi.spyOn(fs, 'open').mockImplementation(async (...args) => {
        const handle = await open(...args);
        vi.spyOn(handle, 'stat').mockResolvedValue(initial);
        return handle;
      });
      vi.spyOn(fs, 'lstat').mockResolvedValue(initial);
      const beforeFinalCheck = async () => {
        bytes[block] = 2;
        await fs.writeFile(file, bytes);
        await fs.utimes(file, time, time);
      };
      await expect(observe({ bigint: true, hooks: { beforeFinalCheck } })).rejects.toMatchObject({
        reason: 'changed',
      });
      const after = await fs.stat(file, { bigint: true });
      expect(after.ino).toBe(initial.ino);
      expect(after.mtimeNs).toBe(initial.mtimeNs);
      expect((await fs.readFile(file))[block]).toBe(2);
    },
  );
});

it.each([0, block, block + 1, block * 3 + 37])(
  'keeps %i stable bytes and the configured digest',
  async (size) => {
    const bytes = Buffer.alloc(size, 35);
    await fs.writeFile(file, bytes);
    const observed = await readFileRaceSafe(file, Math.max(size, 1));
    expect(observed.bytes.equals(bytes)).toBe(true);
    const hashed = await hashFileRaceSafe(file, { algorithm: 'sha512', bigint: true });
    expect(hashed.digest).toBe(createHash('sha512').update(bytes).digest('hex'));
    expect(hashed.stat.size).toBe(BigInt(size));
  },
);

it('rejects growth past the byte budget during reading', async () => {
  await fs.writeFile(file, 'alpha');
  await expect(
    readFileRaceSafe(file, 5, { hooks: { afterOpen: () => fs.appendFile(file, '!') } }),
  ).rejects.toMatchObject({ reason: 'too-large' });
});
