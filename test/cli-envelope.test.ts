import { describe, expect, it } from 'vitest';

import { failureEnvelope } from '../app/cli/envelope.js';

describe('CLI failure envelope', () => {
  it('preserves a bounded public Runtime error code', () => {
    const error = Object.assign(new Error('local diagnostic'), {
      code: 'runtime.workspace-binding-conflict',
    });
    expect(failureEnvelope('run start', error).diagnostics[0]).toMatchObject({
      code: 'runtime.workspace-binding-conflict',
    });
  });

  it.each(['EPERM', 'EACCES'])(
    'explains an unidentified spawn denial without guessing the tool (%s)',
    (code) => {
      const error = Object.assign(new Error(`spawn ${code}`), { code });
      const [diagnostic] = failureEnvelope('run isolation', error).diagnostics;
      expect(diagnostic?.code).toBe('cli.spawn-denied');
      expect(diagnostic?.message).toContain('sandbox');
      expect(diagnostic?.message).not.toMatch(/git|openspec/i);
    },
  );

  it('does not expose arbitrary error codes', () => {
    const error = Object.assign(new Error('local diagnostic'), { code: 'SECRET_BRANCH_NAME' });
    expect(failureEnvelope('run start', error).diagnostics[0]).toMatchObject({
      code: 'cli.command-failed',
    });
  });
});
