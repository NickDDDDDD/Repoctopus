import { describe } from 'vitest';
import { testManagedChanges } from './managed-change-scenarios.js';

describe('managed Change execution production composition', () => {
  testManagedChanges([
    {
      label: 'autonomous mode with two business repositories',
      executionMode: 'autonomous',
      multiRepository: true,
    },
    {
      label: 'subagent-driven-development mode with two business repositories',
      executionMode: 'subagent-driven-development',
      multiRepository: true,
    },
    {
      label: 'protected writable repositories fail closed before Execute',
      executionMode: 'autonomous',
      multiRepository: true,
      protectedWriteRepositories: true,
    },
    {
      label: 'matching protected branch reconciliation poison recovers in the same Run',
      executionMode: 'autonomous',
      multiRepository: true,
      protectedWriteRepositories: true,
      prepoisonedProtectedRecovery: true,
    },
  ]);
});
