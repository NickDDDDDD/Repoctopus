import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { promisify, stripVTControlCharacters } from 'node:util';
import { createHash } from 'node:crypto';
import type { PlanningReviewDocument } from '../../domains/specification/types.js';
import { readFileRaceSafe } from '../filesystem/race-safe-read.js';

const execFileAsync = promisify(execFile);

export async function showTerminalReview(
  documents: readonly PlanningReviewDocument[],
): Promise<void> {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new Error(
      'A real interactive terminal is required to present the complete planning documents.',
    );
  for (const file of documents) {
    const { bytes } = await readFileRaceSafe(file.absolutePath, 4 * 1024 * 1024);
    if ('sha256:' + createHash('sha256').update(bytes).digest('hex') !== file.digest)
      throw new Error('The planning files changed. Read the current decision before approving.');
    const content = stripVTControlCharacters(file.path + '\n' + bytes.toString('utf8')) + '\n';
    await new Promise<void>((resolve, reject) =>
      process.stdout.write(content, (error) => (error ? reject(error) : resolve())),
    );
  }
}

export async function openCodeArtsReview(
  workspace: string,
  documents: readonly string[],
): Promise<void> {
  if (process.platform !== 'win32')
    throw new Error(
      'CodeArts document opening requires the installed Windows IDE. Use interactive run decide to review the full documents in a terminal.',
    );
  const roots = [
    process.env.ProgramFiles,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
  ];
  for (const root of roots) {
    if (!root || !path.isAbsolute(root)) continue;
    const installation = path.join(root, 'CodeArts Agent');
    const executable = path.join(installation, 'codearts-agent.exe');
    const cli = path.join(installation, 'resources', 'app', 'out', 'cli.js');
    try {
      await Promise.all([access(executable), access(cli)]);
    } catch {
      continue;
    }
    // The installed codearts-agent.cmd runs this exact executable and CLI with Electron in Node mode.
    // Direct argv keeps all Workspace and Provider file names out of the Windows shell.
    await execFileAsync(executable, [cli, '--new-window', workspace, ...documents], {
      cwd: workspace,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', VSCODE_DEV: '' },
      windowsHide: true,
      timeout: 30000,
      maxBuffer: 64 * 1024,
    });
    return;
  }
  throw new Error(
    'The installed CodeArts Agent CLI is unavailable. Install the IDE or use interactive run decide to review the complete documents in a terminal.',
  );
}
