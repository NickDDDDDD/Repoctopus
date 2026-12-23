import { execFile } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import { removeTemporaryDirectory, temporaryDirectory } from '../helpers/fixtures.js';

const execFileAsync = promisify(execFile);
const packageRoot = path.resolve(import.meta.dirname, '..', '..');
const entry = path.join(packageRoot, 'bin', 'repoctopus.js');
const cleanup: string[] = [];
afterEach(async () => Promise.all(cleanup.splice(0).map(removeTemporaryDirectory)));

describe('CLI preflight', () => {
  it('reports its packaged version outside the product without reading the business package', async () => {
    const cwd = await temporaryDirectory('repoctopus-cli-version-');
    cleanup.push(cwd);
    await writeFile(path.join(cwd, 'package.json'), '{"name":"business-app","version":"99.0.0"}');
    const metadata = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8')) as {
      version: string;
    };
    const result = await execFileAsync(process.execPath, [entry, '--version'], { cwd });
    expect(result.stdout.trim()).toBe(metadata.version);
    expect(result.stderr).toBe('');
    expect(await readdir(cwd)).toEqual(['package.json']);
  });

  it('preserves explicit help precedence when version is also requested', async () => {
    const cwd = await temporaryDirectory('repoctopus-cli-version-help-');
    cleanup.push(cwd);
    const result = await execFileAsync(process.execPath, [entry, '--version', '--help'], { cwd });
    expect(result.stdout).toMatch(/^Usage: repoctopus /u);
    expect(await readdir(cwd)).toEqual([]);
  });

  it('reads UTF-8 Windows argument files without splitting Unicode or spaces', async () => {
    const cwd = await temporaryDirectory('repoctopus-cli-argfile-');
    cleanup.push(cwd);
    const filename = '测试 argv.json';
    await writeFile(
      path.join(cwd, filename),
      '\uFEFF' + JSON.stringify(['run', 'next', '--未知（字段）', '你好 世界', '--json']),
    );
    const failure = await execFileAsync(process.execPath, [entry, '--args-file', filename], {
      cwd,
    }).then(
      () => '',
      (error: unknown) =>
        error && typeof error === 'object' && 'stderr' in error ? String(error.stderr) : '',
    );
    expect(failure).toContain('Unknown option: --未知（字段）');
    expect(await readdir(cwd)).toEqual([filename]);
  });

  it('summarizes command families and lists only the requested family for scoped help', async () => {
    const cwd = await temporaryDirectory('repoctopus-cli-help-');
    cleanup.push(cwd);
    const showHelp = async (...args: string[]) =>
      (await execFileAsync(process.execPath, [entry, ...args, '--help'], { cwd })).stdout;
    const summary = await showHelp();
    expect(summary).toContain('Usage: repoctopus <command> [options]');
    expect(summary).toMatch(/^ {2}project +.+$/mu);
    expect(summary).toMatch(/^ {2}run +.+$/mu);
    expect(summary).toContain('repoctopus <command> --help');
    expect(summary.split(/\r?\n/u).every((line) => line.length <= 80)).toBe(true);
    const runHelp = await showHelp('run');
    expect(runHelp).toMatch(/^ {2}run start$/mu);
    expect(runHelp).toMatch(/^ {2}run archive$/mu);
    expect(runHelp).not.toMatch(/archive-publish|work-claim|upgrade/);
    expect(runHelp).not.toContain('project init');
    const approvalHelp = await showHelp('spec', 'approval');
    expect(approvalHelp).toMatch(/^ {2}spec approval status$/mu);
    expect(approvalHelp).not.toContain('spec validate');
    expect(await readdir(cwd)).toEqual([]);
  });

  it.each([['--help'], ['--version'], ['run', 'start', '--help']])(
    'answers %s without booting a composition',
    async (...args) => {
      const cwd = await temporaryDirectory('repoctopus-cli-preflight-');
      cleanup.push(cwd);
      await expect(
        execFileAsync(process.execPath, [entry, ...args], { cwd }),
      ).resolves.toBeDefined();
      expect(await readdir(cwd)).toEqual([]);
    },
  );

  it.each([
    ...['work-claim', 'work-outcome'].map((retired) => ({
      args: ['run', retired],
      message: 'runtime.retired-command',
    })),
    ...['archive-prepare', 'archive-publish', 'upgrade-check', 'recover-design'].map((retired) => ({
      args: ['run', retired],
      message: 'Usage:',
    })),
    { args: ['run', 'start', '--protocol', 'legacy'], message: 'Unknown option: --protocol' },
    { args: ['run', 'start', '--mode', 'hotfix'], message: 'Unknown option: --mode' },
    {
      args: [
        'run',
        'decide',
        '--run',
        'sample',
        '--request-id',
        'old',
        '--response-file',
        'absent.json',
      ],
      message: 'Choose either --response-file or the decision choice argv.',
    },
    {
      args: ['run', 'decide', '--run', 'sample', '--proposal-hash', 'old'],
      message:
        'Missing required option: --phase, --decision-kind, --request-id, --choice, --channel, --interaction-ref',
    },
  ] as const)(
    'rejects invalid input before composition and persistence',
    async ({ args, message }) => {
      const cwd = await temporaryDirectory('repoctopus-cli-preflight-');
      cleanup.push(cwd);
      const failure: unknown = await execFileAsync(process.execPath, [entry, ...args, '--json'], {
        cwd,
      }).catch((error: unknown) => error);
      if (
        !failure ||
        typeof failure !== 'object' ||
        !('stderr' in failure) ||
        typeof failure.stderr !== 'string'
      ) {
        throw new Error('CLI failure did not expose bounded stderr');
      }
      expect(failure.stderr).toContain(message);
      expect(await readdir(cwd)).toEqual([]);
    },
  );
});
