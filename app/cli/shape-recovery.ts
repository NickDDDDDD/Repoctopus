import path from 'node:path';
import { localRecoveryStore } from '../../plugins/run/file-run-store-provider.js';
import { type ParsedArguments, stringFlag } from './arguments.js';
import type { CliEnvelope } from './envelope.js';

export function refreshShape(parsed: ParsedArguments, runId: string) {
  const workspace = stringFlag(parsed, 'workspace');
  const argv = [
    'repoctopus',
    'run',
    'next',
    '--run',
    runId,
    ...(workspace ? ['--workspace', workspace] : []),
    '--shape-file',
    'shape.json',
    '--auto',
    '--json',
  ];
  const instruction =
    'Keep this Run and the edited documents. Check shape.json repository roles, resubmit Shape and review the new proposal. Never replay an earlier approval or end the Run to fix an edit.';
  return { kind: 'shape', instruction, argv };
}

// Only diagnose saved formats on failures. Reading must never resume a transition.
export async function explainShapeFailure(parsed: ParsedArguments, failure: CliEnvelope<unknown>) {
  if (
    !['run decide', 'run status', 'run decision', 'run next', 'run resume', 'run present'].includes(
      failure.command,
    )
  )
    return failure;
  const runId = parsed.flags.get('run');
  if (typeof runId !== 'string') return failure;
  if (failure.diagnostics[0]?.code === 'runtime.shape-changed') {
    const hostStep = refreshShape(parsed, runId);
    return {
      ...failure,
      runId,
      result: { status: 'needs-review', hostStep },
      nextActions: [hostStep.instruction, JSON.stringify(hostStep.argv)],
    };
  }
  const workspace = parsed.flags.get('workspace');
  const { state } = await localRecoveryStore(
    path.resolve(typeof workspace === 'string' ? workspace : process.cwd()),
  ).inspect(runId);
  const scope = state?.changeLifecycle?.scope;
  if (!scope || !('writeScopes' in scope) || 'repositories' in scope) return failure;
  const ended = state.status === 'manually_ended' || state.status === 'failed';
  const instruction = ended
    ? 'Start a fresh Shape in this Workspace with run start --change ' +
      state.changeLifecycle!.identity.changeId +
      ' --restart and the original target and isolation.'
    : 'Check repoctopus --version and PATH in every host. Use the original compatible CLI for this Run. Preserve the files and history. Do not end the Run to repair an edit.';
  return {
    ...failure,
    runId,
    diagnostics: [
      {
        level: 'error',
        code: 'runtime.legacy-shape',
        message:
          'This Run uses an older writeScopes format. A roles-based CLI cannot reuse that approval.',
      },
      ...failure.diagnostics,
    ],
    nextActions: [instruction],
  };
}
