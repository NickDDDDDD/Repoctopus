import { describe } from 'vitest';
import { testManagedChanges, testWorkspaceRecovery } from './managed-change-scenarios.js';

describe('managed Change execution production composition', () => {
  testManagedChanges([
    {
      label: 'deferred Verify configuration with two business repositories',
      executionMode: 'autonomous',
      multiRepository: true,
      deferredVerify: true,
    },
    {
      label: 'derived output drift blocks direct Archive Close',
      executionMode: 'autonomous',
      multiRepository: true,
      derivedCloseDrift: true,
    },
  ]);
  testWorkspaceRecovery();
});
