import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { it, expect } from 'vitest';
import { temporaryDirectory, removeTemporaryDirectory } from './helpers/fixtures.js';
import { explainCompatibility, recoveryAdvice } from '../app/cli/run-guidance.js';
import { successEnvelope } from '../app/cli/envelope.js';
import { parseArguments } from '../app/cli/arguments.js';
import { PRODUCT_VERSION } from '../platform/product/version.js';

it('recovers the recorded version without changing a historical Run', async () => {
  const dir = await temporaryDirectory('rp-versions-');
  try {
    const runId = 'history-test';
    const root = path.join(dir, '.repoctopus', 'runs', runId);
    await mkdir(root, { recursive: true });
    const state = JSON.stringify({ runId, changeLifecycle: { protocol: 'legacy' } });
    await writeFile(path.join(root, 'run.json'), state);
    await writeFile(
      path.join(root, 'trajectory.jsonl'),
      JSON.stringify({
        type: 'run.started',
        schemaVersion: 1,
        sequence: 1,
        eventId: 'start',
        data: { runtimeVersion: '1.2.0' },
      }) + '\n',
    );
    const envelope = successEnvelope({
      command: 'run status',
      result: { hostStep: { kind: 'read-only' } },
    });
    await explainCompatibility(
      parseArguments(['run', 'status', '--workspace', dir, '--run', runId]),
      envelope,
    );
    expect(envelope.nextActions.join(' ')).toContain(
      'v1.2.0/repoctopus-1.2.0.tgz repoctopus run status --run history-test --json',
    );
    expect(await readFile(path.join(root, 'run.json'), 'utf8')).toBe(state);
  } finally {
    await removeTemporaryDirectory(dir);
  }
});
it('separates obsolete scopes from configuration drift and never guesses a version', () => {
  const inspect = (version: unknown, scope = {}) =>
    recoveryAdvice({
      state: { runId: 'change-test', changeLifecycle: { protocol: 'tasks-v1', scope } },
      trajectory: [{ type: 'run.started', data: { runtimeVersion: version } }],
    } as unknown as Parameters<typeof recoveryAdvice>[0]);
  expect(inspect('1.3.0', { writeScopes: [] })).toMatchObject({
    reason: 'legacy-shape',
    started: '1.3.0',
  });
  expect(inspect(PRODUCT_VERSION)).toMatchObject({ reason: 'migration', current: PRODUCT_VERSION });
  for (const version of [undefined, PRODUCT_VERSION, '1.3.0 & echo bad', '1.2.0-rc.1']) {
    const advice = inspect(version);
    expect(advice?.actions.join(' ')).toContain('configuration');
    expect(advice?.actions.join(' ')).not.toContain('npx');
  }
});
it('redirects retired commands even when legacy flags are supplied', async () => {
  const cli = path.resolve('dist/repoctopus.mjs');
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [cli, 'run', ...args]);
  const { stdout } = await run('work-content', '--help');
  expect(stdout).toContain('run next --run <id> --details');
  for (const cmd of [
    'work-claim',
    'work-content',
    'work-outcome',
    'work-reconcile',
    'work-activity',
  ]) {
    const result = await run(cmd, '--claim-token', 'private-value', '--json').catch(
      (e: { stderr: string }) => e,
    );
    expect(JSON.parse(result.stderr)).toMatchObject({
      ok: false,
      diagnostics: [
        {
          code: 'runtime.retired-command',
          message: expect.stringContaining('run status') as unknown,
        },
      ],
    });
    expect(result.stderr).not.toContain('private-value');
  }
});
