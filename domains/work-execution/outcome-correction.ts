import type { WorkExecutionCheckpoint, WorkExecutionRecovery } from './types.js';

export function currentOutcomeCorrection(
  runId: string,
  current: WorkExecutionCheckpoint,
): WorkExecutionRecovery['outcomeCorrection'] {
  const invocation = current.hostInvocation;
  const latest = current.rejectedSubmissions?.at(-1);
  if (
    current.status !== 'invoking' ||
    current.continuation !== 'awaiting-correction' ||
    !invocation ||
    !latest ||
    latest.outcome.invocationId !== invocation.invocationId ||
    latest.outcome.hostId !== invocation.host.id ||
    latest.outcome.packetDigest !== invocation.packet.packetDigest ||
    latest.outcome.packetDigest !== current.packet.packetDigest
  )
    return undefined;
  const correction = {
    submissionId: latest.submissionId,
    reasonCode: latest.rejection.reasonCode,
    diagnostic: latest.rejection.diagnostic,
  };
  const executor = invocation.executor;
  if (
    !executor ||
    executor.source !== 'cli' ||
    invocation.host.id !== `external:${executor.source}:${executor.runnerId}`
  )
    return correction;
  const next = ['repoctopus', 'run', 'next', '--run', runId, '--runner', executor.runnerId];
  return {
    ...correction,
    readArgv: [...next, '--details', '--json'],
    submitArgv: [...next, '--task-result', 'result.json', '--auto', '--json'],
  };
}
