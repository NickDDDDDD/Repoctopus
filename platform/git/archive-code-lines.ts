import type { BusinessDeliveryFactsV3 } from '../../domains/delivery/types.js';
import type { ProjectSnapshot } from '../../domains/project/types.js';
import {
  nonnegativeCount,
  type ArchiveCodeLines,
} from '../../domains/telemetry/archive-change-metrics.js';
import { executeArchiveGit } from './archive-git.js';

const COMMIT = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
const DOCUMENT_DIRECTORY = /(?:^|\/)(?:doc|docs|documentation|openspec)(?:\/|$)/iu;
const CODE_EXTENSION =
  /\.(?:astro|bash|c|cc|clj|cpp|cs|css|dart|exs?|fs|go|h|hpp|html?|java|js|jsx|kt|kts|lua|mjs|cjs|mts|cts|php|pl|ps1|psm1|py|r|rb|rs|sass|scala|scss|sh|sql|svelte|swift|ts|tsx|vue|zig|zsh)$/iu;
const CODE_BASENAME = /(?:^|\/)(?:Dockerfile(?:\.[^/]+)?|Makefile|Jenkinsfile)$/u;

function isCode(path: string): boolean {
  return !DOCUMENT_DIRECTORY.test(path) && (CODE_EXTENSION.test(path) || CODE_BASENAME.test(path));
}

export function parseArchiveNumstat(output: string): ArchiveCodeLines {
  const fields = output.split('\0');
  if (fields.pop() !== '') throw new Error('Incomplete Git numstat');
  let added = 0;
  let deleted = 0;
  for (let index = 0; index < fields.length; index += 1) {
    const entry = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/u.exec(fields[index]!);
    if (!entry) throw new Error('Invalid Git numstat');
    const [, additions, deletions, filename] = entry;
    const before = filename || fields[++index];
    const after = filename || fields[++index];
    if (!before || !after) throw new Error('Incomplete Git rename');
    if (additions === '-' || deletions === '-') continue;
    if (isCode(after)) added += Number(additions);
    if (isCode(before)) deleted += Number(deletions);
  }
  if (!nonnegativeCount(added + deleted)) throw new Error('Git numstat count overflow');
  return { added, deleted, changed: added + deleted };
}

export async function measureArchiveCodeLines(
  project: ProjectSnapshot,
  deliveries: readonly Pick<BusinessDeliveryFactsV3, 'repositoryId' | 'head' | 'remoteTargetOid'>[],
  comparison: 'merge-base' | 'endpoints' | 'workspace' = 'merge-base',
): Promise<ArchiveCodeLines | null> {
  const seen = new Set<string>();
  let added = 0;
  let deleted = 0;
  try {
    const results = await Promise.all(
      deliveries.map(async ({ repositoryId, head, remoteTargetOid }) => {
        const repository = project.repositories.find(({ id }) => id === repositoryId);
        if (!repository || !COMMIT.test(head) || !COMMIT.test(remoteTargetOid)) return null;
        const base =
          comparison !== 'merge-base'
            ? remoteTargetOid
            : (
                await executeArchiveGit(repository.path, ['merge-base', remoteTargetOid, head])
              ).stdout.trim();
        if (!COMMIT.test(base)) return null;
        const range = `${repositoryId}\0${base}\0${head}`;
        if (seen.has(range)) return { added: 0, deleted: 0 };
        seen.add(range);
        const workspace = comparison === 'workspace' && repository.worktree.dirty;
        // Git diff omits untracked files. Do not claim zero or publish a partial count
        // when new source cannot be attributed without reading private drafts.
        if (workspace && repository.worktree.untracked) {
          const { stdout } = await executeArchiveGit(repository.path, [
            'ls-files',
            '--others',
            '--exclude-standard',
            '-z',
          ]);
          if (stdout.split('\0').some(isCode)) return null;
        }
        if (
          base === head &&
          (!workspace || !(repository.worktree.staged || repository.worktree.unstaged))
        )
          return { added: 0, deleted: 0 };
        const diff = await executeArchiveGit(repository.path, [
          'diff',
          '--numstat',
          '-z',
          '--find-renames',
          '--no-ext-diff',
          '--no-textconv',
          base,
          ...(workspace ? [] : [head]),
          '--',
        ]);
        return parseArchiveNumstat(diff.stdout);
      }),
    );
    for (const counts of results) {
      if (!counts) return null;
      added += counts.added;
      deleted += counts.deleted;
    }
    return nonnegativeCount(added + deleted) ? { added, deleted, changed: added + deleted } : null;
  } catch {
    return null;
  }
}
