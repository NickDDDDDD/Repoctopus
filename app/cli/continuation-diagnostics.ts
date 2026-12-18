import type { RuntimeDiagnostic } from '../../domains/runtime/types.js';
import type { WorkExecutionRecovery } from '../../domains/work-execution/types.js';

type Correction = NonNullable<WorkExecutionRecovery['outcomeCorrection']>;

function displayCorrectionArgv(argv: readonly string[]): string {
  // Use the common shell spelling for plain and spaced identities. Other characters have
  // different escaping rules across cmd, PowerShell and POSIX shells, so retain exact argv.
  if (argv.some((arg) => !/^[a-zA-Z0-9 ._:/-]+$/u.test(arg) && !/^<[a-z-]+>$/u.test(arg)))
    return `Pass this argv directly, preserving each element: ${JSON.stringify(argv)}`;
  return argv.map((arg) => (arg.includes(' ') ? `"${arg}"` : arg)).join(' ');
}

export function outcomeCorrectionActions(correction: Correction): string[] {
  return [
    'Correct result.json on the same action and submit once. Keep valid entries. Do not claim again.',
    ...(correction.readArgv ? [displayCorrectionArgv(correction.readArgv)] : []),
    ...(correction.submitArgv ? [displayCorrectionArgv(correction.submitArgv)] : []),
  ];
}

export function outcomeCorrectionDiagnostic(correction: Correction): RuntimeDiagnostic {
  return {
    level: 'warning',
    code: 'runtime.continuation.correction-required',
    message: `${correction.reasonCode}: ${correction.diagnostic}`,
  };
}

/** Returns bounded, path-free diagnostics for continuations that require operator action. */
export function continuationDiagnostics(
  continuation: WorkExecutionRecovery | undefined,
): RuntimeDiagnostic[] {
  if (!continuation) return [];
  if (continuation.workspaceCorrection) {
    return [
      {
        level: 'warning',
        code: `planning.${continuation.reason}`,
        message: continuation.workspaceCorrection,
      },
    ];
  }
  if (continuation.continuation === 'reconcile') {
    return [
      {
        level: 'warning',
        code: 'runtime.continuation.reconciliation-required',
        message: `Committed continuation requires reconciliation (${continuation.reason})`,
      },
    ];
  }
  if (continuation.continuation === 'awaiting-correction') {
    if (continuation.outcomeCorrection)
      return [outcomeCorrectionDiagnostic(continuation.outcomeCorrection)];
    return [
      {
        level: 'warning',
        code: 'runtime.continuation.correction-required',
        message: `Committed continuation requires a corrected Outcome (${continuation.reason})`,
      },
    ];
  }
  if (continuation.continuation === 'ask') {
    return [
      {
        level: 'info',
        code: 'runtime.continuation.human-decision-required',
        message: 'Committed continuation requires a Human Decision',
      },
    ];
  }
  return [];
}
