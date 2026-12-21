import {
  mkdir,
  readFile,
  writeFile,
  rename,
  rm,
  access,
  realpath,
  symlink,
} from 'node:fs/promises';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { applyLocalArchive } from '../platform/specification/local-archive.js';
import { temporaryDirectory, removeTemporaryDirectory } from './helpers/fixtures.js';

const changeId = 'change-one';
const archiveId = '2026-12-17-' + changeId;
const source = 'openspec/changes/' + changeId;
const target = 'openspec/changes/archive/' + archiveId;
const spec = 'openspec/specs/demo/spec.md';

async function fixture(workspace: string) {
  await mkdir(path.join(workspace, source), { recursive: true });
  await mkdir(path.dirname(path.join(workspace, spec)), { recursive: true });
  await writeFile(path.join(workspace, source, 'proposal.md'), 'reviewed');
  await writeFile(path.join(workspace, spec), 'old');
  const history = 'openspec/changes/archive/previous/proposal.md';
  await mkdir(path.dirname(path.join(workspace, history)), { recursive: true });
  await writeFile(path.join(workspace, history), 'past');
  const stage = vi.fn(async (root: string) => {
    await expect(access(path.join(root, history))).rejects.toMatchObject({ code: 'ENOENT' });
    await mkdir(path.dirname(path.join(root, target)), { recursive: true });
    await rename(path.join(root, source), path.join(root, target));
    await writeFile(path.join(root, spec), 'new');
    return { archiveId, changedFiles: [spec, source + '/proposal.md', target + '/proposal.md'] };
  });
  return {
    workspace,
    runId: 'run-1',
    reviewId: 'review-1',
    sourceOid: 'a'.repeat(40),
    changeId,
    capabilities: ['demo'],
    stage,
    checkWorkspace: vi.fn(async () => {}),
  };
}
it('recovers a partially projected archive without rerunning OpenSpec or overwriting conflicting edits', async () => {
  const root = await temporaryDirectory('rp-spec-recovery-');
  try {
    const input = await fixture(root);
    const result = await applyLocalArchive(input);
    expect(result.archiveId).toBe(archiveId);
    await expect(access(path.join(root, source))).rejects.toMatchObject({ code: 'ENOENT' });
    // Reproduce the state between copying the archive and retiring the active folder.
    await mkdir(path.join(root, source), { recursive: true });
    await writeFile(path.join(root, source, 'proposal.md'), 'reviewed');
    await writeFile(path.join(root, spec), 'outside edit');
    await expect(applyLocalArchive(input)).rejects.toThrow(/conflict/);
    expect(await readFile(path.join(root, spec), 'utf8')).toBe('outside edit');
    await writeFile(path.join(root, spec), 'old');
    const recovered = await applyLocalArchive(input);
    expect(recovered.changedFiles).toEqual(result.changedFiles);
    await recovered.clearCheckpoint();
    expect(await readFile(path.join(root, target, 'proposal.md'), 'utf8')).toBe('reviewed');
    expect(await readFile(path.join(root, spec), 'utf8')).toBe('new');
    expect(input.stage).toHaveBeenCalledTimes(1);
    expect(input.checkWorkspace).toHaveBeenLastCalledWith(result.changedFiles);
  } finally {
    await removeTemporaryDirectory(root);
  }
});
it('leaves the original tree untouched on a failed strict validation or out-of-scope output', async () => {
  const root = await temporaryDirectory('rp-spec-failed-');
  try {
    const input = await fixture(root);
    input.stage.mockImplementationOnce(async (stage) => {
      await rm(path.join(stage, source), { recursive: true });
      throw new Error('invalid store');
    });
    await expect(applyLocalArchive(input)).rejects.toThrow(/invalid store/);
    input.stage.mockResolvedValueOnce({
      archiveId,
      changedFiles: [target + '/ok.md', 'openspec/specs/other/spec.md'],
    });
    await expect(applyLocalArchive(input)).rejects.toThrow(/Invalid local Archive/);
    expect(await readFile(path.join(root, source, 'proposal.md'), 'utf8')).toBe('reviewed');
    expect(await readFile(path.join(root, spec), 'utf8')).toBe('old');
    expect((await applyLocalArchive(input)).archiveId).toBe(archiveId);
  } finally {
    await removeTemporaryDirectory(root);
  }
});

it('uses the canonical staging root when the system temp path is an alias', async () => {
  const root = await temporaryDirectory('rp-archive-alias-');
  const temp = path.join(root, 'temp');
  const alias = path.join(root, 'alias');
  try {
    const input = await fixture(root);
    await mkdir(temp);
    await symlink(temp, alias, process.platform === 'win32' ? 'junction' : 'dir');
    for (const name of ['TMPDIR', 'TMP', 'TEMP']) vi.stubEnv(name, alias);
    const result = await applyLocalArchive(input);
    expect(result.archiveId).toBe(archiveId);
    const [stage] = input.stage.mock.calls[0]!;
    expect(path.dirname(stage)).toBe(await realpath(temp));
    await expect(access(stage)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    vi.unstubAllEnvs();
    await removeTemporaryDirectory(root);
  }
});
