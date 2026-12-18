import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { captureWithFiles } from '../platform/process/capture.js';

const run = (source: string, options = {}) =>
  captureWithFiles(process.execPath, ['-e', source], { maxBuffer: 4096, ...options });

it('isolates concurrent captures and preserves Unicode, NUL delimiters and literal arguments', async () => {
  const values = ['文件 & %USERPROFILE%', 'second | "argument"'];
  const results = await Promise.all(
    values.map((value) =>
      captureWithFiles(
        process.execPath,
        [
          '-e',
          'process.stdout.write(process.argv[1]+String.fromCharCode(0));process.stderr.write(process.env.NOTE)',
          value,
        ],
        { maxBuffer: 4096, env: { ...process.env, NOTE: value } },
      ),
    ),
  );
  expect(results).toEqual(values.map((value) => ({ stdout: value + '\0', stderr: value })));
});

it('reports numeric exit codes and both streams on failure', async () => {
  await expect(
    run('process.stdout.write("out"); process.stderr.write("err"); process.exitCode=7'),
  ).rejects.toMatchObject({ code: 7, stdout: 'out', stderr: 'err' });
});

it('distinguishes timeout from cancellation', async () => {
  const source = 'setInterval(()=>{},1000)';
  await expect(run(source, { timeout: 30 })).rejects.toMatchObject({ killed: true });
  const controller = new AbortController();
  const pending = run(source, { signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ code: 'ABORT_ERR' });
});

it('limits each stream even on a fast exit and stops a live writer', async () => {
  for (const source of [
    'process.stderr.write("12345")',
    'process.stdout.write("12345");setInterval(()=>{},1000)',
  ]) {
    await expect(run(source, { maxBuffer: 4, timeout: 3000 })).rejects.toMatchObject({
      code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
    });
  }
});

it('propagates launch errors and removes its temporary files', async () => {
  const dirs = () => readdirSync(tmpdir()).filter((name) => name.startsWith('repoctopus-stdio-'));
  const before = dirs();
  await expect(
    captureWithFiles('repoctopus-missing-executable-404', [], { maxBuffer: 1024 }),
  ).rejects.toMatchObject({ code: 'ENOENT' });
  expect(dirs().filter((name) => !before.includes(name))).toEqual([]);
});
