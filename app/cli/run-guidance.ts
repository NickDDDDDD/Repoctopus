import path from 'node:path';
import { runtimeVersion } from '../../domains/trajectory/diagnostic-facts.js';
import type { RunStoreInspection } from '../../domains/runtime/types.js';
import { PRODUCT_VERSION } from '../../platform/product/version.js';
import { localRecoveryStore } from '../../plugins/run/file-run-store-provider.js';
import type { ParsedArguments } from './arguments.js';
import type { CliEnvelope } from './envelope.js';

export function retiredHelp(command: string) {
  if (!/^run work-(?:claim|content|activity|outcome|reconcile)$/u.test(command)) return;
  return `Repoctopus ${PRODUCT_VERSION}: "${command}" was retired in 1.4.0. Do not retry old flags. In the original workspace run repoctopus run status --run <id> --json first. For current tasks inspect repoctopus run next --run <id> --details --json and follow hostStep. For historical Runs use the compatible CLI indicated by status.`;
}

export function recoveryAdvice({
  state,
  trajectory,
}: Pick<RunStoreInspection, 'state' | 'trajectory'>) {
  const lifecycle = state?.changeLifecycle;
  if (!state || !lifecycle) return;
  const scope = lifecycle.scope;
  const historical = lifecycle.protocol !== 'tasks-v1' || !!lifecycle.legacyHandoff;
  const oldShape = scope && 'writeScopes' in scope && !('repositories' in scope);
  const reason = historical ? 'historical-protocol' : oldShape ? 'legacy-shape' : 'migration';
  const started = runtimeVersion(
    trajectory.find((event) => event.type === 'run.started')?.data.runtimeVersion,
  );
  const actions = [
    `Started with Repoctopus ${started ?? 'unknown'}; installed ${PRODUCT_VERSION}. Keep this Run and the original workspace.`,
  ];
  if (reason === 'migration') {
    actions.push(
      'Same protocol. Check the reported workflow, configuration, Skills and repository bindings. Restore the matching inputs before resuming. A version change alone may not resolve drift.',
    );
  } else {
    actions.push(
      'Read-only here. Inspect with the original compatible CLI. After confirming compatibility, use run resume with the same CLI and Run ID. Never edit state or replay approvals.',
    );
  }
  // Only emit a command for a recorded stable version and a shell-safe identifier.
  if (
    started &&
    started !== PRODUCT_VERSION &&
    /^\d+\.\d+\.\d+$/u.test(started) &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(state.runId)
  ) {
    const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    actions.push(
      `${npx} --yes --ignore-scripts --legacy-peer-deps --package=https://github.com/NickDDDDDD/Repoctopus/releases/download/v${started}/repoctopus-${started}.tgz repoctopus run status --run ${state.runId} --json`,
    );
  } else if (!started) {
    actions.push(
      'Check the original installation or Run report for the CLI version before choosing a package.',
    );
  }
  return { reason, started, current: PRODUCT_VERSION, actions };
}

// Only inspect stored history on compatibility boundaries. Never run npx here.
export async function explainCompatibility(
  parsed: ParsedArguments,
  envelope: CliEnvelope<unknown>,
) {
  const id = parsed.flags.get('run');
  if (typeof id !== 'string' || !envelope.command.startsWith('run ')) return;
  const result = envelope.result as {
    hostStep?: { kind?: string; instruction?: string };
    changeLifecycle?: { status?: string; scope?: object };
    state?: { status?: string };
  } | null;
  const step = result?.hostStep;
  const scope = result?.changeLifecycle?.scope;
  const migration =
    result?.state?.status === 'migration_required' ||
    result?.changeLifecycle?.status === 'migration_required' ||
    envelope.diagnostics.some((d) =>
      /migration[-_]required|historical run|legacy runs|legacy-shape/i.test(
        d.code + ' ' + d.message,
      ),
    );
  if (
    !migration &&
    step?.kind !== 'read-only' &&
    !(scope && 'writeScopes' in scope && !('repositories' in scope))
  )
    return;
  const workspace = parsed.flags.get('workspace');
  try {
    const saved = await localRecoveryStore(
      path.resolve(typeof workspace === 'string' ? workspace : process.cwd()),
    ).inspect(id);
    const advice = recoveryAdvice(saved);
    if (!advice) return;
    if (step && advice.reason !== 'migration') {
      Object.assign(result, {
        hostStep: {
          kind: 'read-only',
          argv: null,
          requiredInputs: [],
          instruction: advice.actions[0],
        },
      });
    }
    envelope.nextActions = [
      ...advice.actions,
      ...(advice.reason === 'legacy-shape'
        ? envelope.nextActions.filter((a) => a.includes('--restart'))
        : []),
    ];
    envelope.runId = id;
  } catch {
    // Keep the original diagnostic if the local record cannot be inspected.
  }
}
