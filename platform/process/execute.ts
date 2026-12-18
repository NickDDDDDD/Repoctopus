import { capture, type CapturedOutput } from './capture.js';

export type ProcessResult = CapturedOutput;

export async function execute(
  executable: string,
  args: readonly string[],
  options: { cwd?: string; allowFailure?: boolean } = {},
): Promise<ProcessResult> {
  try {
    return await capture(executable, args, {
      ...(options.cwd ? { cwd: options.cwd } : {}),
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (executable === 'git' && code && ['EACCES', 'EPERM', 'ENOENT'].includes(code)) {
      const hint =
        code === 'ENOENT'
          ? 'Check Git on PATH and the working directory'
          : 'Check Git execution permissions and sandbox rules';
      throw new Error(`Cannot start Git (${code}). ${hint}.`, { cause: error });
    }
    if (options.allowFailure && error && typeof error === 'object') {
      const detail = error as { stdout?: string; stderr?: string };
      return { stdout: detail.stdout ?? '', stderr: detail.stderr ?? '' };
    }
    throw error;
  }
}
