import { unresolvedArchivePublication } from '../../services/authorized-archive.js';
import deliverySchema from '../../docs/schemas/delivery-intent.schema.json' with { type: 'json' };
import { taskInputSchema } from './task-input.js';
import type { RunStatusView } from '../../domains/runtime/types.js';
import { archiveTemplate, candidateTemplate, shapeTemplate } from './task-templates.js';

// Present one action from the existing recovery decision. Never manufacture Host credentials or an approval.
export function hostStep(status: RunStatusView, details = false) {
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
    ['completed', 'failed', 'manually_ended', 'migration_required'].includes(lifecycle.status) ||
    c?.continuation === 'done'
  )
    return lifecycle.localArchive?.status === 'archived'
      ? {
          ...step('done'),
          archive: lifecycle.localArchive,
          gitDelivery: {
            status: 'separate',
            default: 'keep',
            workspaceTarget: status.state.trigger?.facts.targetBranch,
            protectedBranches: status.state.trigger?.facts.protectedBranches,
            instruction:
              'Archived locally. Preserve unrelated edits. Only with separate authorization, review and stage this change, commit, push or open a PR. Check actual results per repository before reporting delivery. Never push a protected branch.',
            repositories: lifecycle.scope!.binding.repositories.map((repo) => ({
              repositoryId: repo.repositoryId,
              branch: repo.branch,
              base: repo.head,
              candidate: lifecycle.candidate!.commits.find(
                (c) => c.repositoryId === repo.repositoryId,
              )!.head,
              workspace:
                repo.repositoryId ===
                (
                  status.state.trigger?.facts.specificationRoot as
                    | { repositoryId?: string }
                    | undefined
                )?.repositoryId,
            })),
          },
        }
      : lifecycle.publicationReceipt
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
  if (unresolvedArchivePublication(status))
    return {
      ...step('archive-publish', command('archive-publish')),
      reason: 'external-result-unknown',
    };
  if (c?.continuation === 'reconcile' && !publishReady) return step('reconcile');
  if (lifecycle.status === 'waiting' && lifecycle.waitCondition?.kind === 'human-decision')
    return step('decision', c?.humanDecision?.readArgv ?? command('decision'));
  if (lifecycle.protocol === 'tasks-v1' && lifecycle.status === 'running') {
    if (lifecycle.phase === 'shape')
      return {
        ...step('shape', command('next', '--shape-file', 'shape.json', '--auto'), [
          'isolation',
          'writeScopes',
          'constraints',
        ]),
        ...(details ? { inputSchema: taskInputSchema(status, 'shape') } : {}),
        ...shapeTemplate(status),
      };
    if (lifecycle.phase === 'build')
      return {
        ...step('candidate', command('next', '--candidate-file', 'candidate.json', '--auto'), [
          ...(lifecycle.scope?.requireIndependentReview ? ['implementationRunnerId'] : []),
        ]),
        ...(details ? { inputSchema: taskInputSchema(status, 'candidate') } : {}),
        ...candidateTemplate(status),
      };
    if (
      lifecycle.phase === 'verify' &&
      execution?.workId === lifecycle.currentWork?.workId &&
      execution?.checkEpoch === lifecycle.checkEpoch &&
      execution.actionOutcome?.status === 'failed' &&
      execution.hostOutcome?.status === 'failed' &&
      ['outcome', 'validated'].includes(execution.status)
    )
      return step('advance', command('next', '--auto'));
  }
  if (lifecycle.blocker?.code === 'verification-input-pending') return step('configure-verify');
  if (
    c?.reason === 'host-active' ||
    c?.reason === 'retry-policy-blocked' ||
    lifecycle.status === 'blocked'
  )
    return step('wait');
  if (lifecycle.nextActions.some((a) => a.id === 'archive.local'))
    return {
      ...step('archive', command('archive')),
      instruction:
        'Archive the accepted OpenSpec change locally. This command does not commit, push or merge.',
    };
  if (
    c?.reason === 'publication-checkpoint-stale' ||
    lifecycle.nextActions.some((a) => a.id === 'archive.prepare')
  )
    return {
      ...step(
        'archive-prepare',
        lifecycle.protocol === 'tasks-v1'
          ? command(
              'archive-prepare',
              '--evidence-attempt',
              lifecycle.evidence.latestAttemptId ?? '<evidence-attempt>',
              '--intent',
              'intent.json',
            )
          : null,
        ['intent', ...(!lifecycle.evidence?.latestAttemptId ? ['evidence-attempt'] : [])],
      ),
      evidenceAttempt: lifecycle.evidence?.latestAttemptId ?? null,
      ...(lifecycle.protocol === 'tasks-v1'
        ? {
            resultTemplate: archiveTemplate(status),
            ...(lifecycle.candidate && !lifecycle.currentWork
              ? {
                  authorizedArgv: command(
                    'archive',
                    '--intent',
                    'intent.json',
                    '--confirm-publish',
                    String(lifecycle.revision),
                  ),
                }
              : {}),
            ...(details ? { inputSchema: deliverySchema } : {}),
            instruction:
              'Confirm authorized repositories and branches. Fill the observed remote OID, commit messages and any split reason in intent.json. After explicit authorization use authorizedArgv once to close and publish. Otherwise argv only prepares.',
          }
        : {}),
    };
  if (publishReady)
    return step(
      'archive-publish',
      command('archive-publish', '--work-attempt', String(execution.attempt)),
    );
  const work = lifecycle.currentWork?.kind;
  const next = lifecycle.protocol === 'tasks-v1' ? command('next', '--auto') : command('next');
  const retry = c?.reason === 'work-failed' || c?.reason === 'host-not-executed';
  const attempt = (c?.attempt ?? 1) + (retry ? 1 : 0);
  if (c?.reason === 'validator-pending' || c?.reason === 'outcome-processing-error')
    return step('advance', next);
  if (
    work &&
    c?.continuation === 'execute' &&
    (retry || ['work-unclaimed', 'checkpoint-superseded', 'claim-redelivery'].includes(c.reason))
  ) {
    const claim =
      lifecycle.protocol === 'tasks-v1'
        ? command(
            'next',
            '--auto',
            '--runner',
            '<runner>',
            '--host-capabilities',
            '<host-capabilities>',
          )
        : null;
    return {
      ...step('claim', claim, ['runner', 'host-capabilities']),
      work,
      attempt,
      ...(claim
        ? {
            instruction:
              'Supply the actual runner and capabilities. Only execute when executionAcquired is true. Read the returned context and required Skills.',
            capabilities: lifecycle.currentWork!.capabilities,
            requireIndependentReview:
              work === 'evidence.verify' && !!lifecycle.scope?.requireIndependentReview,
          }
        : {}),
    };
  }
  if (work === 'evidence.verify') return step('advance', next);
  if (archive) return step('wait');
  return lifecycle.nextActions.length ? step('advance', command('next')) : step('wait');
}
