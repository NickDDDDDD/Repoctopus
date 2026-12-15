import { link, unlink, writeFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FileArtifactStore } from '../platform/evidence/file-artifact-store.js';
import * as reads from '../platform/filesystem/race-safe-read.js';
import { removeTemporaryDirectory, temporaryDirectory } from './helpers/fixtures.js';

const cleanup: string[] = [];
afterEach(async () => Promise.all(cleanup.splice(0).map(removeTemporaryDirectory)));

describe('file artifact store', () => {
  it('deduplicates identical content and verifies reads', async () => {
    const workspace = await temporaryDirectory('repoctopus-artifact-');
    cleanup.push(workspace);
    const store = new FileArtifactStore(workspace);
    const first = await store.put('same content', {
      artifactType: 'test-log',
      mediaType: 'text/plain',
      redacted: true,
    });
    const second = await store.put('same content', {
      artifactType: 'test-log',
      mediaType: 'text/plain',
      redacted: true,
    });
    expect(second.sha256).toBe(first.sha256);
    expect((await store.read(first)).toString('utf8')).toBe('same content');
  });

  it('revalidates a concurrent publication after its temporary hard link disappears', async () => {
    const workspace = await temporaryDirectory('repoctopus-artifact-link-');
    cleanup.push(workspace);
    const store = new FileArtifactStore(workspace);
    const options = { artifactType: 'screenshot', mediaType: 'image/png', redacted: false };
    const reference = await store.put('same screen', options);
    const target = store.objectPath(reference.sha256);
    const temporary = target + '.tmp';
    await link(target, temporary);
    const original = reads.readFileRaceSafe;
    const spy = vi
      .spyOn(reads, 'readFileRaceSafe')
      .mockImplementationOnce((file, limit, config) =>
        original(file, limit, { ...config, hooks: { beforeFinalCheck: () => unlink(temporary) } }),
      );
    try {
      await expect(store.put('same screen', options)).resolves.toEqual(reference);
      await expect(store.read(reference)).resolves.toEqual(Buffer.from('same screen'));
    } finally {
      spy.mockRestore();
    }
  });

  it('rejects persistent changes and never accepts a mismatching retry', async () => {
    const workspace = await temporaryDirectory('repoctopus-artifact-changed-');
    cleanup.push(workspace);
    const store = new FileArtifactStore(workspace);
    const options = { artifactType: 'test-log', mediaType: 'text/plain', redacted: true };
    const reference = await store.put('original', options);
    const changed = new reads.RaceSafeReadError('changed', 'file changed');
    const spy = vi.spyOn(reads, 'readFileRaceSafe').mockRejectedValue(changed);
    try {
      await expect(store.put('original', options)).rejects.toBe(changed);
      expect(spy).toHaveBeenCalledTimes(2);
      await writeFile(store.objectPath(reference.sha256), 'tampered');
      spy.mockReset().mockRejectedValueOnce(changed);
      await expect(store.put('original', options)).rejects.toThrow(/digest collision/i);
      spy.mockRejectedValueOnce(changed);
      await expect(store.read(reference)).rejects.toThrow(/integrity check failed/i);
    } finally {
      spy.mockRestore();
    }
  });

  it('rejects a corrupted object', async () => {
    const workspace = await temporaryDirectory('repoctopus-artifact-corrupt-');
    cleanup.push(workspace);
    const store = new FileArtifactStore(workspace);
    const reference = await store.put('original', {
      artifactType: 'test-log',
      mediaType: 'text/plain',
      redacted: true,
    });
    await writeFile(store.objectPath(reference.sha256), 'tampered');
    await expect(store.read(reference)).rejects.toThrow(/integrity check failed/i);
  });
});
