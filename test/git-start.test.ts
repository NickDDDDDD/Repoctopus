import { it, expect, vi } from 'vitest';
import { execute } from '../platform/process/execute.js';
import { inspectRepository } from '../platform/git/probe.js';
const execFile = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ execFile }));
it.each(['EPERM', 'EACCES', 'ENOENT'])(
  'reports Git launch failure %s even on optional probes',
  async (code) => {
    execFile.mockImplementationOnce(() => {
      throw Object.assign(new Error('spawn git'), { code });
    });
    await expect(inspectRepository('.')).rejects.toThrow('Cannot start Git (' + code + ')');
  },
);
it('distinguishes a non-repository from an unavailable executable', async () => {
  execFile.mockImplementationOnce((_exe, _args, _opts, done: (error: Error) => void) =>
    done(Object.assign(new Error('not a repository'), { code: 128 })),
  );
  expect(await inspectRepository('.')).toBeNull();
  execFile.mockImplementationOnce(() => {
    throw Object.assign(new Error('other executable'), { code: 'ENOENT' });
  });
  expect(await execute('other', [], { allowFailure: true })).toEqual({ stdout: '', stderr: '' });
});

it('does not retry a command that reported EPERM after launch', async () => {
  execFile.mockImplementationOnce((_exe, _args, _opts, done: (error: Error) => void) =>
    done(Object.assign(new Error('denied'), { code: 'EPERM', syscall: 'spawn' })),
  );
  await expect(execute('git', ['status'])).rejects.toThrow('Cannot start Git (EPERM)');
});
