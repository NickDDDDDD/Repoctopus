import path from 'node:path';
import type { EffectiveProjectConfig } from './types.js';

// A linked checkout reuses the committed relative layout, never machine-local paths.
export function validateManagedLayout({ local, repositories }: EffectiveProjectConfig) {
  if (local?.repositoryPaths && Object.keys(local.repositoryPaths).length)
    throw new Error('Use manually prepared worktrees for custom local paths');
  if (repositories.some((repo) => path.isAbsolute(repo.path)))
    throw new Error('Managed worktrees require relative repository paths');
}
