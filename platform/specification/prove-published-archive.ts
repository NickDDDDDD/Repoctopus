import type { ArchiveRecoveryEvidence } from '../../domains/specification/types.js';
import { verifyArchiveTrees } from './archive-tree-proof.js';
import { verifyArchiveConfig } from '../project-configuration/archive-config.js';
import { randomUUID } from 'node:crypto';
import { readdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { executeArchiveGit } from '../git/archive-git.js';
import { GitSpecificationCheckoutManager } from '../git/specification-checkout.js';

export async function provePublishedArchive(
  workspace: string,
  changeId: string,
  base: string,
  head: string,
  remote: string,
  branch: string,
  replay: (cwd: string) => Promise<unknown>,
  evidence?: ArchiveRecoveryEvidence,
) {
  const git = async (cwd: string, ...args: string[]) =>
    (await executeArchiveGit(cwd, args)).stdout.trim();
  if (
    !/^[a-z0-9][a-z0-9-]*$/u.test(changeId) ||
    !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(head) ||
    !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(base) ||
    !remote ||
    remote.startsWith('-')
  )
    throw new Error('Expected a full archive OID and the approved Change and remote');
  const checkoutHead = await git(workspace, 'rev-parse', 'HEAD');
  const remoteRef = 'refs/heads/' + branch;
  const sourceHead = (await git(workspace, 'ls-remote', '--heads', remote, remoteRef)).split(
    '\t',
  )[0]!;
  if (
    checkoutHead !== head &&
    (!evidence ||
      (await git(workspace, 'rev-list', '--parents', '-n', '1', checkoutHead)) !==
        checkoutHead + ' ' + head ||
      (await git(workspace, 'diff', '--no-renames', '--name-only', head, checkoutHead)) !==
        'repoctopus.yaml')
  )
    throw new Error('Expected one clean, config-only restoration immediately after the archive');
  if (sourceHead !== head && sourceHead !== checkoutHead)
    throw new Error('Expected one clean, published archive or its configuration restoration');
  const verify = async () => {
    if (
      (await git(workspace, 'rev-parse', 'HEAD')) !== checkoutHead ||
      (await git(workspace, 'rev-list', '--parents', '-n', '1', head)) !== head + ' ' + base ||
      (await git(workspace, 'symbolic-ref', '--short', 'HEAD')) !== branch ||
      (await git(workspace, 'status', '--porcelain')) ||
      (await git(workspace, 'ls-remote', '--heads', remote, 'refs/heads/' + branch)) !==
        sourceHead + '\trefs/heads/' + branch
    )
      throw new Error(
        'Expected exactly one clean, pushed archive commit on the approved source branch',
      );
  };
  await verify();
  if (evidence) await verifyArchiveConfig(workspace, base, head, checkoutHead, evidence);
  const changedFiles = (
    await git(workspace, 'diff', '--no-renames', '--name-only', base, head)
  ).split('\n');
  const prefix = 'openspec/changes/archive/';
  const ids = [
    ...new Set(
      changedFiles
        .filter((file) => file.startsWith(prefix))
        .map((file) => file.slice(prefix.length).split('/')[0]!),
    ),
  ];
  const archiveId = ids[0];
  if (
    ids.length !== 1 ||
    !archiveId ||
    !/^\d{4}-\d{2}-\d{2}-/u.test(archiveId) ||
    archiveId.slice(11) !== changeId ||
    changedFiles.some(
      (file) =>
        !(evidence && file === 'repoctopus.yaml') &&
        !file.startsWith(prefix + archiveId + '/') &&
        !file.startsWith('openspec/changes/' + changeId + '/') &&
        !file.startsWith('openspec/specs/'),
    )
  )
    throw new Error('Archive contains changes outside this Change');
  // Only the disposable, detached checkout is mutated. Compare the entire Git tree,
  // including file modes, main spec contents, and any unrelated tracked changes.
  const manager = new GitSpecificationCheckoutManager(workspace);
  const checkout = await manager.create('proof-' + randomUUID().slice(0, 12), base);
  try {
    const dir = path.join(checkout.root, prefix);
    const before = new Set(
      await readdir(dir).catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return [];
        throw err;
      }),
    );
    await replay(checkout.root);
    const created = (await readdir(dir)).filter((name) => !before.has(name));
    if (created.length !== 1 || !created[0]?.endsWith('-' + changeId) || before.has(archiveId))
      throw new Error('Ambiguous OpenSpec archive');
    if (created[0] !== archiveId)
      await rename(path.join(dir, created[0]), path.join(dir, archiveId));
    await git(checkout.root, 'add', '-A', '--', 'openspec');
    if (evidence && changedFiles.includes('repoctopus.yaml'))
      await git(checkout.root, 'restore', '--staged', '--source=' + head, '--', 'repoctopus.yaml');
    await verifyArchiveTrees(
      checkout.root,
      base,
      await git(checkout.root, 'write-tree'),
      await git(workspace, 'rev-parse', head + '^{tree}'),
      archiveId,
      changeId,
      evidence?.verifiedTasks ?? [],
    );
  } finally {
    await manager.cleanup(checkout);
  }
  await verify();
  return { archiveId, changedFiles, checkoutHead, sourceHead };
}
