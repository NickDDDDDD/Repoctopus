import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { temporaryDirectory, removeTemporaryDirectory } from '../helpers/fixtures.js';

it('shares the personal dashboard setting across workspaces without starting a service', async () => {
  const home = await temporaryDirectory('rp-preferences-');
  const cli = path.resolve(import.meta.dirname, '../../bin/repoctopus.js');
  const first = path.join(home, 'one');
  const second = path.join(home, 'two');
  const file = path.join(home, '.repoctopus', 'preferences.json');
  const run = async (cwd: string, args: string[], override = '') => {
    const { stdout } = await promisify(execFile)(process.execPath, [cli, ...args, '--json'], {
      cwd,
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        VITEST: '',
        CI: 'true',
        REPOCTOPUS_DASHBOARD: override,
      },
    });
    return (JSON.parse(stdout) as { result: unknown }).result;
  };
  try {
    await mkdir(first);
    await mkdir(second);
    expect(await run(first, ['preferences'])).toEqual({
      dashboard: 'auto',
      git: 'manual',
      autoOpen: false,
    });
    expect(await readdir(home)).not.toContain('.repoctopus');
    expect(await run(first, ['preferences', '--dashboard', 'off'])).toEqual({
      dashboard: 'off',
      git: 'manual',
      autoOpen: false,
    });
    expect(await run(second, ['preferences'], 'on')).toEqual({
      dashboard: 'off',
      git: 'manual',
      autoOpen: true,
      environmentOverride: 'on',
    });
    await writeFile(file, '{"other":123,"dashboard":"off"}');
    expect(await run(second, ['preferences', '--dashboard', 'on'])).toEqual({
      dashboard: 'on',
      git: 'manual',
      autoOpen: true,
    });
    expect(await run(first, ['preferences', '--dashboard', 'auto'])).toMatchObject({
      dashboard: 'auto',
    });
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      dashboard: 'auto',
      git: 'manual',
      other: 123,
    });
    await expect(run(first, ['preferences', '--dashboard', 'bad'])).rejects.toThrow(
      'auto, on or off',
    );
    await expect(run(first, ['preferences', '--dashboard'])).rejects.toThrow(
      'Missing required option',
    );
    await expect(run(first, ['dashboard', '--dashboard', 'off'])).rejects.toThrow(
      'with preferences',
    );
    expect(await readdir(first)).toEqual([]);
    expect(await readdir(second)).toEqual([]);
    expect(await readdir(path.dirname(file))).toEqual(['preferences.json']);
    for (const git of ['commit', 'push', 'manual']) {
      expect(await run(first, ['preferences', '--git', git])).toMatchObject({
        git,
        dashboard: 'auto',
      });
      expect(await run(second, ['preferences'])).toMatchObject({ git });
    }
    await run(first, ['preferences', '--dashboard', 'off', '--git', 'push']);
    await expect(
      run(first, ['preferences', '--git', 'other', '--dashboard', 'on']),
    ).rejects.toThrow('manual, commit or push');
    await expect(run(first, ['preferences', '--git'])).rejects.toThrow('Missing required option');
    await expect(run(first, ['dashboard', '--git', 'push'])).rejects.toThrow('with preferences');
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      other: 123,
      dashboard: 'off',
      git: 'push',
    });
    await writeFile(file, '{broken');
    await expect(run(first, ['preferences', '--dashboard', 'on'])).rejects.toThrow(
      'preferences.json',
    );
    expect(await readFile(file, 'utf8')).toBe('{broken');
  } finally {
    await removeTemporaryDirectory(home);
  }
});
