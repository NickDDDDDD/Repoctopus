import { ownsWorktreeRun } from '../../domains/runtime/worktree-cleanup.js';
import { readJsonFile } from './task-input.js';
import { z } from 'zod';
import path from 'node:path';
import { realpath } from 'node:fs/promises';
import {
  cleanup,
  inventory,
  prepareWorktrees,
  retainedRun,
} from '../../services/worktree-cleanup.js';
import { exclusive, managedOwner, managedRecords } from '../../platform/runtime/worktree-record.js';
import { primaryForRun, samePath } from '../../platform/git/managed-worktree.js';
import { stringFlag, booleanFlag, type ParsedArguments } from './arguments.js';
import { successEnvelope, type CliEnvelope } from './envelope.js';

export async function withManagedWorkspace(
  parsed: ParsedArguments,
  dispatch: () => Promise<CliEnvelope<unknown>>,
) {
  const command = parsed.command.join(' ');
  if (!command.startsWith('worktree ') && !command.startsWith('run ')) return dispatch();
  if (command === 'run recover' && stringFlag(parsed, 'to') === 'end') return dispatch();
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run');
  if (command.startsWith('worktree ')) {
    const prepare = command === 'worktree prepare';
    const allowed = new Set([
      'workspace',
      'json',
      ...(prepare
        ? ['change', 'branch', 'branches-file', 'target', 'base', 'bases-file', 'fetch']
        : ['run', 'apply', 'repository-id']),
    ]);
    for (const flag of parsed.flags.keys())
      if (!allowed.has(flag)) throw new Error('Unexpected worktree option --' + flag);
    for (const flag of [
      'workspace',
      'branch',
      'run',
      'repository-id',
      'base',
      'target',
      'bases-file',
      'branches-file',
    ]) {
      if (parsed.flags.has(flag)) stringFlag(parsed, flag, { required: true });
    }
    if (parsed.checkoutPaths.length) throw new Error('Unexpected checkout path');
    if (prepare) {
      const change = stringFlag(parsed, 'change', { required: true })!;
      const file = stringFlag(parsed, 'branches-file');
      const branches = file
        ? z.record(z.string().min(1), z.string().min(1)).parse(await readJsonFile(file))
        : {};
      const target = stringFlag(parsed, 'target');
      const base = stringFlag(parsed, 'base');
      const basesFile = stringFlag(parsed, 'bases-file');
      if (parsed.flags.has('fetch') && parsed.flags.get('fetch') !== true)
        throw new Error('Use --fetch without a value.');
      if (base && target) throw new Error('Choose --target or --base, not both.');
      if (target === 'HEAD')
        throw new Error('Use --base HEAD to explicitly select the current checkouts.');
      const bases = basesFile
        ? z.record(z.string().min(1), z.string().min(1)).parse(await readJsonFile(basesFile))
        : {};
      const fetch = booleanFlag(parsed, 'fetch');
      if (fetch && base === 'HEAD' && !basesFile)
        throw new Error('--fetch requires a named base branch.');
      const result = await prepareWorktrees(
        workspace,
        change,
        stringFlag(parsed, 'branch') ?? 'change/' + change,
        branches,
        { ...(base || target ? { base: (base || target)! } : {}), bases, fetch },
      );
      return successEnvelope({ command, result, runId: result.runId });
    }
    const result = await inventory(
      workspace,
      runId,
      stringFlag(parsed, 'repository-id'),
      booleanFlag(parsed, 'apply'),
    );
    return successEnvelope({ command, result });
  }
  const root = await realpath(workspace);
  const owner = await managedOwner(root);
  if (!owner) {
    const records = await managedRecords(false);
    const primary = await primaryForRun(root, records);
    // A manual checkout can reference the same business paths as a managed Run.
    if (['run status', 'run resume', 'run next', 'run locate'].includes(command)) {
      if (command === 'run locate' && parsed.flags.has('run')) return dispatch();
      const record = records.find(
        (r) =>
          samePath(root, r.primary) &&
          (command === 'run locate'
            ? r.changeId === stringFlag(parsed, 'change')
            : r.runId === runId),
      );
      if (record) {
        const saved = await retainedRun(record);
        if (saved)
          return successEnvelope({
            command,
            runId: record.runId,
            result:
              command === 'run locate'
                ? {
                    kind: 'done',
                    candidates: [
                      {
                        runId: record.runId,
                        changeId: record.changeId,
                        phase: saved.state.changeLifecycle?.phase,
                        pendingTransition: false,
                        decision: false,
                        status: 'completed',
                        done: true,
                      },
                    ],
                    argv: null,
                  }
                : saved,
          });
      }
    }
    const start = async () => {
      if (
        command === 'run start' &&
        (await managedRecords(false)).some(
          (r) =>
            samePath(root, r.primary) &&
            (r.changeId === stringFlag(parsed, 'change') || r.runId === runId),
        )
      )
        throw new Error(
          'This Change already has a managed Run. Use its original Workspace or retained status.',
        );
      return dispatch();
    };
    return primary ? exclusive(primary, start) : start();
  }
  return exclusive(owner.primary, async () => {
    const record = await managedOwner(root);
    if (!record || record.runId !== owner.runId || !samePath(owner.primary, record.primary))
      throw new Error('Worktree retired. Use run status from the primary Workspace.');
    if (
      (runId && !ownsWorktreeRun(record, runId)) ||
      (command === 'run start' && stringFlag(parsed, 'change') !== record.changeId)
    )
      throw new Error('Use the Run and Change selected during worktree preparation.');
    const result = await dispatch();
    if (
      result.ok &&
      !parsed.flags.has('details') &&
      record.runId === runId &&
      ['run archive', 'run archive-publish', 'run next', 'run resume'].includes(command)
    ) {
      const output = result.result;
      const value = (
        ['run archive', 'run archive-publish'].includes(command) &&
        output &&
        typeof output === 'object' &&
        'value' in output
          ? output.value
          : output
      ) as {
        worktreeCleanupRunId?: string;
        state?: { status?: string };
        worktreeCleanup?: unknown;
      } | null;
      const ready = ['run archive', 'run archive-publish'].includes(command)
        ? value?.worktreeCleanupRunId === record.runId
        : value?.state?.status === 'completed';
      if (value && ready) {
        try {
          value.worktreeCleanup = await cleanup(record, true);
        } catch {
          value.worktreeCleanup = {
            status: 'failed',
            next: 'Retry worktree cleanup from the primary Workspace.',
          };
        }
      }
    }
    return result;
  });
}
