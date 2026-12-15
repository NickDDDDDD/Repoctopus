import { defineConfig } from 'vitest/config';
import { testSelection } from './test/helpers/ci-groups.js';

export default defineConfig({
  test: {
    environment: 'node',
    ...testSelection(process.env.REPOCTOPUS_CI_GROUP),
    // Many suites start Git, Node, and PowerShell subprocesses of their own.
    // Bound file-level workers so high-core Windows hosts do not oversubscribe
    // those process trees and turn deterministic 1-20s tests into 30s timeouts.
    maxWorkers: 4,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
    },
  },
});
