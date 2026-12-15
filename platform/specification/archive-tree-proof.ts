import { matchesVerifiedTaskProjection } from '../../domains/specification/tasks.js';
import type { ArchiveRecoveryEvidence } from '../../domains/specification/types.js';
import { executeArchiveGit } from '../git/archive-git.js';

const mismatch = 'Published tree differs from the approved OpenSpec archive';

async function markdownBlob(root: string, oid: string) {
  const { stdout } = await executeArchiveGit(root, ['cat-file', 'blob', oid]);
  // executeArchiveGit decodes UTF-8. Never equate binary or lossy decodings.
  if (stdout.includes('\0') || stdout.includes('\uFFFD')) return undefined;
  return stdout.replaceAll('\r\n', '\n');
}

function displayPath(file: string) {
  return JSON.stringify(file.slice(0, 180)).replace(
    /[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/gu,
    '?',
  );
}

// Both trees are immutable. Check every difference, even when only a bounded
// number can be shown to the operator. Never print blob contents or absolute paths.
export async function verifyArchiveTrees(
  root: string,
  base: string,
  replay: string,
  published: string,
  archiveId: string,
  changeId: string,
  verifiedTasks: ArchiveRecoveryEvidence['verifiedTasks'],
) {
  if (replay === published) return;
  const { stdout } = await executeArchiveGit(root, [
    'diff-tree',
    '-r',
    '--no-commit-id',
    '--raw',
    '--no-renames',
    '--no-abbrev',
    '--ignore-submodules=none',
    '-z',
    replay,
    published,
  ]);
  const fields = stdout.split('\0');
  if (fields.pop() !== '' || !fields.length || fields.length % 2 !== 0) throw new Error(mismatch);
  const outputs = new Set(
    (
      await executeArchiveGit(root, [
        'diff-tree',
        '-r',
        '--no-commit-id',
        '--no-renames',
        '--name-only',
        '-z',
        base,
        replay,
      ])
    ).stdout.split('\0'),
  );
  const differences: string[] = [];
  const prefix = 'openspec/changes/archive/' + archiveId + '/';
  for (let i = 0; i < fields.length; i += 2) {
    const file = fields[i + 1]!;
    const row = /^:(\d{6}) (\d{6}) ([a-f0-9]+) ([a-f0-9]+) ([A-Z])$/u.exec(fields[i]!);
    if (!row || !file || file.includes('\uFFFD')) throw new Error(mismatch);
    const [, before, after, left, right, kind] = row;
    const document =
      (file.startsWith(prefix) && (file.endsWith('.md') || file === prefix + '.openspec.yaml')) ||
      /^openspec\/specs\/[^/]+\/spec\.md$/u.test(file);
    let detail = '';
    if (document && outputs.has(file) && kind === 'M' && before === '100644' && after === before) {
      const a = await markdownBlob(root, left!);
      const b = await markdownBlob(root, right!);
      if (a !== undefined && b !== undefined) {
        if (a === b) continue;
        if (
          file === prefix + 'tasks.md' &&
          matchesVerifiedTaskProjection(changeId, a, b, verifiedTasks)
        )
          continue;
        let line = 1;
        for (let j = 0; j < a.length && a[j] === b[j]; j++) if (a[j] === '\n') line++;
        detail = ' (first difference at line ' + line + ')';
      } else detail = ' (binary or undecodable)';
    }
    const reason =
      kind === 'A' ? 'added' : kind === 'D' ? 'missing' : before !== after ? 'mode' : 'content';
    differences.push(reason + ' ' + displayPath(file) + detail);
  }
  if (differences.length) {
    const more = differences.length > 8 ? ' (+' + (differences.length - 8) + ' more)' : '';
    throw new Error(
      mismatch + ' (replay -> published): ' + differences.slice(0, 8).join(', ') + more,
    );
  }
}
