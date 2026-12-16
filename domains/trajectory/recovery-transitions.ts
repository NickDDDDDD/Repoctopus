import { CHANGE_RUN_STATUSES } from '../change-lifecycle/transition.js';

// Persisted transition IDs shared by the recovery writer and both dashboards.
export const RECOVERY_TRANSITIONS = {
  verify: 'recovery.to-verify',
  archive: 'recovery.to-archive',
  end: 'run.manually-ended',
} as const;
export const MANUALLY_ENDED = 'manually_ended';
export const OBSERVED_RUN_STATUSES = [...CHANGE_RUN_STATUSES, MANUALLY_ENDED] as const;
export type ObservedRunStatus = (typeof OBSERVED_RUN_STATUSES)[number];

export function isObservedRunStatus(value: unknown): value is ObservedRunStatus {
  return OBSERVED_RUN_STATUSES.includes(value as ObservedRunStatus);
}

export function isRecoveryHandoff(transitionId: unknown, phase: unknown): boolean {
  return (
    (phase === 'verify' || phase === 'archive') && transitionId === RECOVERY_TRANSITIONS[phase]
  );
}
