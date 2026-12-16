import type { RunStatusView } from '../../domains/runtime/types.js';

// Present one action from the existing recovery decision. Never manufacture Host credentials or an approval.
export function hostStep(status: RunStatusView) {
  const lifecycle = status.changeLifecycle;
  if (!lifecycle) return undefined;
  const c = status.continuation;
  const runId = status.state.runId;
  const step = (
    kind: string,
    argv: readonly string[] | null = null,
    requiredInputs: string[] = [],
  ) => ({ kind, argv, requiredInputs });
  const command = (name: string, ...args: string[]) => [
    'repoctopus',
    'run',
    name,
    '--run',
    runId,
    ...args,
    '--json',
  ];
  if (
    ['completed', 'failed', 'migration_required'].includes(lifecycle.status) ||
    c?.continuation === 'done'
  )
    return lifecycle.publicationReceipt
      ? {
          ...step('done'),
          branchHandoff: lifecycle.publicationReceipt.items,
          review: 'Check or create MRs manually. Merge status is managed by the team.',
        }
      : step('done');
  if (status.state.reconciliationRequired) return step('reconcile');
  if (c?.continuation === 'reobserve' && c.reason !== 'open-gate-pending')
    return { ...step('reobserve'), reason: c.reason };
  if (c?.planningPresentation)
    return step('present', c.planningPresentation.retryArgv ?? c.planningPresentation.terminalArgv);
  if (c?.workspaceCorrection) return step('repair-workspace');
  if (c?.continuation === 'awaiting-correction')
    return step('correct', c.outcomeCorrection?.readArgv ?? null, ['submission-id', 'outcome']);
  const execution = status.state.workExecution;
  const archive =
    lifecycle.currentWork?.kind === 'specification.close' ||
    lifecycle.currentWork?.kind === 'delivery.publish';
  const publishReady =
    archive &&
    execution &&
    execution.workId === lifecycle.currentWork?.workId &&
    execution.checkEpoch === lifecycle.checkEpoch &&
    execution.actionOutcome?.status === 'succeeded' &&
    execution.hostOutcome?.status === 'succeeded' &&
    execution.hostOutcome.invocationId === execution.hostInvocation?.invocationId &&
    execution.receiptId &&
    (execution.status === 'outcome' ||
      execution.status === 'validated' ||
      (execution.status === 'unknown' &&
        execution.unknownKind === 'external-side-effect' &&
        c?.reason === 'external-result-unknown'));
  if (c?.continuation === 'reconcile' && !publishReady) return step('reconcile');
  if (lifecycle.status === 'waiting' && lifecycle.waitCondition?.kind === 'human-decision')
    return step('decision', c?.humanDecision?.readArgv ?? command('decision'));
  if (lifecycle.protocol === 'tasks-v1' && lifecycle.status === 'running') {
    if (lifecycle.phase === 'shape')
      return step('shape', command('next', '--shape-file', '<shape.json>'), [
        'isolation',
        'writeScopes',
        'constraints',
        ...(lifecycle.mode === 'hotfix' ? ['specBehaviorChanged'] : []),
      ]);
    if (lifecycle.phase === 'build')
      return step('candidate', command('next', '--candidate-file', '<candidate.json>'), [
        'expectedRevision',
        'candidate.taskIds',
        'candidate.commits',
      ]);
  }
  if (lifecycle.blocker?.code === 'verification-input-pending') return step('configure-verify');
  if (
    c?.reason === 'host-active' ||
    c?.reason === 'retry-policy-blocked' ||
    lifecycle.status === 'blocked'
  )
    return step('wait');
  if (
    c?.reason === 'publication-checkpoint-stale' ||
    lifecycle.nextActions.some((a) => a.id === 'archive.prepare')
  )
    return {
      ...step('archive-prepare', null, [
        'intent',
        ...(!lifecycle.evidence?.latestAttemptId ? ['evidence-attempt'] : []),
      ]),
      evidenceAttempt: lifecycle.evidence?.latestAttemptId ?? null,
    };
  if (publishReady)
    return step(
      'archive-publish',
      command('archive-publish', '--work-attempt', String(execution.attempt)),
    );
  const work = lifecycle.currentWork?.kind;
  const retry = c?.reason === 'work-failed' || c?.reason === 'host-not-executed';
  const attempt = (c?.attempt ?? 1) + (retry ? 1 : 0);
  if (c?.reason === 'validator-pending' || c?.reason === 'outcome-processing-error')
    return step('advance', command('next'));
  if (
    work &&
    c?.continuation === 'execute' &&
    (retry || ['work-unclaimed', 'checkpoint-superseded', 'claim-redelivery'].includes(c.reason))
  ) {
    return { ...step('claim', null, ['runner', 'host-capabilities']), work, attempt };
  }
  if (work === 'evidence.verify') return step('advance', command('next'));
  if (archive) return step('wait');
  return lifecycle.nextActions.length ? step('advance', command('next')) : step('wait');
}
