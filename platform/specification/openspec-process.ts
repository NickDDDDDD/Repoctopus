import { capture, type CapturedOutput } from '../process/capture.js';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export interface SpecificationProcessResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  failureKind?: 'aborted' | 'timeout' | 'output-limit' | 'non-zero-exit' | 'spawn-error';
}

export interface SpecificationProcessPort {
  execute(
    args: readonly string[],
    options: { cwd: string; signal?: AbortSignal },
  ): Promise<SpecificationProcessResult>;
}

const require = createRequire(import.meta.url);

function installedOpenSpecRoot(): string {
  const entry = require.resolve('@fission-ai/openspec');
  return path.dirname(path.dirname(entry));
}

export function installedOpenSpecEntry(): string {
  return path.join(installedOpenSpecRoot(), 'bin', 'openspec.js');
}

export function installedOpenSpecVersion(): string {
  const manifestFile = path.join(installedOpenSpecRoot(), 'package.json');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as { version?: unknown };
  if (typeof manifest.version !== 'string' || manifest.version.length === 0) {
    throw new Error('Installed OpenSpec package has no valid version');
  }
  return manifest.version;
}

export class OpenSpecProcess implements SpecificationProcessPort {
  constructor(
    private readonly entry = installedOpenSpecEntry(),
    private readonly timeoutMs = 60_000,
    private readonly maxBufferBytes = 16 * 1024 * 1024,
    private readonly environment: NodeJS.ProcessEnv = {},
  ) {}

  async execute(
    args: readonly string[],
    options: { cwd: string; signal?: AbortSignal },
  ): Promise<SpecificationProcessResult> {
    try {
      const result = await capture(process.execPath, [this.entry, ...args], {
        cwd: path.resolve(options.cwd),
        maxBuffer: this.maxBufferBytes,
        timeout: this.timeoutMs,
        env: { ...process.env, ...this.environment },
        signal: options.signal,
      });
      return { exitCode: 0, ...result };
    } catch (error) {
      const {
        code,
        killed,
        stdout = '',
        stderr = '',
      } = error as Partial<CapturedOutput> & {
        code?: string | number;
        killed?: boolean;
      };
      const failureKind =
        code === 'ABORT_ERR'
          ? 'aborted'
          : code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
            ? 'output-limit'
            : killed
              ? 'timeout'
              : typeof code === 'number'
                ? 'non-zero-exit'
                : 'spawn-error';
      return { exitCode: typeof code === 'number' ? code : 1, stdout, stderr, failureKind };
    }
  }
}
