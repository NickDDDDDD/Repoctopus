import type { RuntimeDiagnostic } from '../../domains/runtime/types.js';
import type { WorkExecutionRecovery } from '../../domains/work-execution/types.js';

type Correction = NonNullable<WorkExecutionRecovery['outcomeCorrection']>;

export function outcomeCorrectionActions(correction: Correction): string[] {
  return [
    'Correct the rejected submission on the same invocation using a new submission ID. Preserve its actual result, findings and delegation receipts where applicable. For layer corrections, inspect the packet and read each required Skill with --layer-index <index> before submitting its result.layer.digest.',
    ...(correction.readArgv ? [correction.readArgv.join(' ')] : []),
    ...(correction.submitArgv ? [correction.submitArgv.join(' ')] : []),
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
