import type { ExecutionIsolation } from './build-protocol.js';

export function parseExecutionIsolation(value: unknown): ExecutionIsolation {
  if (value === 'current' || value === 'branch' || value === 'worktree') return value;
  throw new Error('Isolation must be current, branch, or worktree');
}

export function selectExecutionIsolation(input: {
  explicit?: ExecutionIsolation;
  parallel: boolean;
  isolationRequested: boolean;
  dirtyRepositoryIds: readonly string[];
  otherChanges: readonly string[];
  linkedCheckout: boolean;
  protectedSource: boolean;
}) {
  const options: ExecutionIsolation[] = [
    ...(input.linkedCheckout || input.protectedSource ? [] : ['current' as const]),
    ...(input.dirtyRepositoryIds.length ? [] : ['branch' as const]),
    'worktree',
  ];
  if (input.explicit) {
    if (!options.includes(input.explicit))
      return { selection: null, reason: 'explicit-unavailable', options } as const;
    return { selection: input.explicit, reason: 'explicit', options } as const;
  }
  if (input.parallel) return { selection: 'worktree', reason: 'parallel', options } as const;
  if (
    (input.dirtyRepositoryIds.length && input.protectedSource) ||
    input.otherChanges.length ||
    input.isolationRequested ||
    input.linkedCheckout
  ) {
    return { selection: null, reason: 'needs-choice', options } as const;
  }
  return input.protectedSource
    ? ({ selection: 'branch', reason: 'source-needs-branch', options } as const)
    : ({
        selection: 'current',
        reason: input.dirtyRepositoryIds.length ? 'current-with-drafts' : 'clean-default',
        options,
      } as const);
}
