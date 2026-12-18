import { execFile, spawn } from 'node:child_process';
import { closeSync, fstatSync, mkdtempSync, openSync, readSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface CapturedOutput {
  stdout: string;
  stderr: string;
}

interface CaptureOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal | undefined;
  timeout?: number;
  maxBuffer: number;
}

export function capture(
  command: string,
  args: readonly string[],
  options: CaptureOptions,
): Promise<CapturedOutput> {
  if (options.signal?.aborted)
    return Promise.reject(Object.assign(new Error('Execution cancelled'), { code: 'ABORT_ERR' }));
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = execFile(
        command,
        args,
        { ...options, windowsHide: true, encoding: 'utf8' },
        (error, stdout, stderr) => {
          if (error) {
            const failure: Error = Object.assign(error, { stdout, stderr });
            reject(failure);
          } else resolve({ stdout, stderr });
        },
      );
    } catch (error) {
      // Only a synchronous spawn failure is safe to retry. A started command may have side effects.
      const failure = error as NodeJS.ErrnoException;
      if (process.platform !== 'win32' || failure?.code !== 'EPERM' || failure.syscall !== 'spawn')
        throw error;
      resolve(captureWithFiles(command, args, options));
      return;
    }
    child?.stdin?.end();
  });
}

// Windows restricted tokens can deny libuv's named pipes even when the executable is allowed.
// Keep the same token, cwd, environment and argv. Never pass output through a shell.
export async function captureWithFiles(
  command: string,
  args: readonly string[],
  { maxBuffer, ...options }: CaptureOptions,
): Promise<CapturedOutput> {
  const directory = mkdtempSync(path.join(tmpdir(), 'repoctopus-stdio-'));
  const handles: number[] = [];
  function open(name: string) {
    const fd = openSync(path.join(directory, name), 'wx+', 0o600);
    handles.push(fd);
    return fd;
  }
  try {
    const stdout = open('stdout');
    const stderr = open('stderr');
    const child = spawn(command, args, {
      ...options,
      windowsHide: true,
      stdio: ['ignore', stdout, stderr],
    });
    let failure: Error | undefined;
    const overLimit = () => handles.some((fd) => fstatSync(fd).size > maxBuffer);
    const timer = setInterval(() => {
      try {
        if (overLimit()) child.kill();
      } catch (error) {
        failure = error as Error;
        child.kill();
      }
    }, 50);
    const code = await new Promise<number | null>((resolve) => {
      child.once('error', (error) => {
        failure = error;
      });
      child.once('close', resolve);
    }).finally(() => clearInterval(timer));
    if (failure) throw failure;
    if (overLimit()) {
      throw Object.assign(new RangeError('Command output exceeded maxBuffer'), {
        code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
      });
    }
    const read = (fd: number) => {
      const buffer = Buffer.alloc(Math.min(fstatSync(fd).size, maxBuffer));
      let size = 0;
      while (size < buffer.length) {
        const bytes = readSync(fd, buffer, size, buffer.length - size, size);
        if (bytes === 0) break;
        size += bytes;
      }
      return buffer.toString('utf8', 0, size);
    };
    const result = { stdout: read(stdout), stderr: read(stderr) };
    if (code !== 0) {
      throw Object.assign(new Error(`Command failed: ${command}\n${result.stderr}`), result, {
        code,
        killed: child.killed,
      });
    }
    return result;
  } finally {
    for (const fd of handles) closeSync(fd);
    rmSync(directory, { recursive: true, force: true, maxRetries: 3 });
  }
}
