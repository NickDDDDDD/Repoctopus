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
  const identity = [
    '--run',
    runId,
    '--invocation-id',
    invocation.invocationId,
    '--host-id',
    invocation.host.id,
    '--packet-digest',
    current.packet.packetDigest,
  ];
  return {
    ...correction,
    readArgv: [
      'repoctopus',
      'run',
      'work-content',
      ...identity,
      '--runner',
      executor.runnerId,
      ...(invocation.skillReferenceHost
        ? ['--skill-reference-host', invocation.skillReferenceHost]
        : []),
      '--json',
    ],
    submitArgv: [
      'repoctopus',
      'run',
      'work-outcome',
      ...identity,
      '--submission-id',
      '<new-submission-id>',
      '--status',
      '<actual-status>',
      '--summary',
      '<actual-summary>',
      ...(latest.outcome.result ? ['--result-file', '<corrected-result-file>'] : []),
      '--consumed-layers',
      '<actually-consumed-skill-layer-digests>',
      '--json',
    ],
  };
}
