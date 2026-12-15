import { describe } from 'vitest';
import { testManagedChanges } from './managed-change-scenarios.js';

describe('managed Change execution production composition', () => {
  testManagedChanges([
    {
      label: 'autonomous mode with one business repository',
      executionMode: 'autonomous',
      multiRepository: false,
    },
  ]);
});
