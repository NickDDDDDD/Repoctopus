import { taskInputSchema } from './task-input.js';
import type { RunStatusView } from '../../domains/runtime/types.js';
import { candidateTemplate, shapeTemplate, type ShapeContext } from './task-templates.js';

// Present one action from the existing recovery decision. Never manufacture Host credentials or an approval.
export function hostStep(
  status: RunStatusView,
  details = false,
  shapeContext: ShapeContext = 'resume',
) {
  const lifecycle = status.changeLifecycle;
  if (!lifecycle) return undefined;
  const c = status.continuation;
  const runId = status.state.runId;
  const step = (
    kind: string,
    argv: readonly string[] | null = null,
    requiredInputs: string[] = [],
  ) => ({ kind, argv, requiredInputs });
  if (lifecycle.protocol !== 'tasks-v1' || lifecycle.legacyHandoff)
    return {
      ...step('read-only'),
      instruction: 'Historical Run. Use Repoctopus 1.3.0 to finish it.',
    };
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
          instruction:
            'Local Archive is complete. Report this Run and archive ID now. No run status or run next is needed. Unless delivery was requested, skip Git and remote probes. Permission alone does not request delivery.',
          archive: lifecycle.localArchive,
          gitDelivery: {
            status: 'separate',
            default: 'keep',
            workspaceTarget: status.state.trigger?.facts.targetBranch,
            protectedBranches: status.state.trigger?.facts.protectedBranches,
            instruction:
              'Keep local by default. For explicitly requested delivery only, act within authorized scope and report actual results per repository. Preserve unrelated edits. If a required target is unavailable, report it separately. Never push a protected branch or repeat Archive.',
            repositories: lifecycle
              .scope!.binding.repositories.filter((repo) =>
                lifecycle.candidate!.commits.some((c) => c.repositoryId === repo.repositoryId),
              )
              .map((repo) => ({
                repositoryId: repo.repositoryId,
                branch: repo.branch,
                base:
                  lifecycle.implementationBases?.find((c) => c.repositoryId === repo.repositoryId)
                    ?.head ?? repo.head,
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
      : step('done');
  if (status.state.reconciliationRequired) return step('reconcile');
  if (c?.continuation === 'reobserve' && c.reason !== 'open-gate-pending')
    return { ...step('reobserve'), reason: c.reason };
  if (c?.planningPresentation)
    return step('present', c.planningPresentation.retryArgv ?? c.planningPresentation.terminalArgv);
  if (c?.workspaceCorrection) return step('repair-workspace');
  if (c?.continuation === 'awaiting-correction')
    return {
      ...step('correct', c.outcomeCorrection?.submitArgv ?? null),
      instruction: c.outcomeCorrection?.diagnostic,
    };
  const execution = status.state.workExecution;
  if (c?.continuation === 'reconcile') return step('reconcile');
  if (lifecycle.status === 'waiting' && lifecycle.waitCondition?.kind === 'human-decision')
    return step('decision', c?.humanDecision?.readArgv ?? command('decision'));
  if (lifecycle.protocol === 'tasks-v1' && lifecycle.status === 'running') {
    if (lifecycle.phase === 'shape')
      return {
        ...step('shape', command('next', '--shape-file', 'shape.json', '--auto'), [
          'isolation',
          ...((status.state.trigger?.facts.repositoryIds as string[] | undefined)?.length === 1
            ? []
            : ['repositories']),
          'constraints',
        ]),
        ...(details ? { inputSchema: taskInputSchema(status, 'shape') } : {}),
        ...shapeTemplate(status, shapeContext),
      };
    if (lifecycle.phase === 'build') {
      return {
        ...step('candidate', command('next', '--candidate-file', 'candidate.json', '--auto'), [
          ...(lifecycle.scope?.requireIndependentReview ? ['implementationRunnerId'] : []),
        ]),
        ...(details ? { inputSchema: taskInputSchema(status, 'candidate') } : {}),
        ...candidateTemplate(status),
      };
    }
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
        'Archive the accepted OpenSpec change locally now. Keep reviewed HEADs unchanged. Do not commit even tasks.md before Archive. This command does not commit, push or merge.',
    };
  const work = lifecycle.currentWork?.kind;
  const next = command('next', '--auto');
  const retry = c?.reason === 'work-failed' || c?.reason === 'host-not-executed';
  const attempt = (c?.attempt ?? 1) + (retry ? 1 : 0);
  if (c?.reason === 'validator-pending' || c?.reason === 'outcome-processing-error')
    return step('advance', next);
  if (
    work &&
    c?.continuation === 'execute' &&
    (retry || ['work-unclaimed', 'checkpoint-superseded', 'claim-redelivery'].includes(c.reason))
  ) {
    const claim = command(
      'next',
      '--auto',
      '--runner',
      '<runner>',
      '--host-capabilities',
      '<host-capabilities>',
    );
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
  return lifecycle.nextActions.length ? step('advance', command('next')) : step('wait');
}
