import { isProtectedBranch } from '../../domains/delivery/branch-policy.js';
import type { GitPreference } from './preferences.js';
import { taskInputSchema } from './task-input.js';
import type { RunStatusView } from '../../domains/runtime/types.js';
import { candidateTemplate, shapeTemplate, type ShapeContext } from './task-templates.js';

// Present one action from the existing recovery decision. Never manufacture Host credentials or an approval.
export function hostStep(
  status: RunStatusView,
  details = false,
  shapeContext: ShapeContext = 'resume',
  delivery?: GitPreference,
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
      instruction: 'Historical Run. Check run status for the original CLI version and recovery guidance.',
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
            'Local Archive is complete. Follow gitDelivery once. In chat report Run and archive IDs, changes per repository (files, purpose and known line counts), actual commit and push status and remaining local edits. Mark unavailable counts unknown. No run status or run next is needed. For manual delivery skip Git and remote probes unless explicitly requested.',
          archive: lifecycle.localArchive,
          gitDelivery: gitDelivery(status, delivery),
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
        'Archive the accepted OpenSpec change locally. If relevant work changed since Verify, recheck affected criteria before proceeding. This command does not commit, push or merge.',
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

function gitDelivery(status: RunStatusView, preference?: GitPreference) {
  const { state, changeLifecycle: lifecycle } = status;
  const scope = lifecycle!.scope!;
  const facts = state.trigger?.facts;
  const workspace = (facts?.specificationRoot as { repositoryId?: string } | undefined)
    ?.repositoryId;
  const target = (facts?.targetBranch as { targetBranch?: string } | undefined)?.targetBranch;
  const protectedBranches = (facts?.protectedBranches as readonly string[] | undefined) ?? [];
  const policy = preference ?? 'manual';
  return {
    status: 'separate',
    default: policy,
    replay: preference === undefined,
    workspaceTarget: facts?.targetBranch,
    protectedBranches,
    instruction:
      preference === undefined
        ? 'Read only. Never replay Git delivery from status or repeated Archive. If explicitly asked to resume, check actual outcomes first.'
        : 'Current user instructions override preferences within approved scope. For each eligible repo, manual leaves edits local, commit includes only reviewed edits and archive files, push also publishes only authorized commits to the same development branch. Check staged scope and destination first. Preserve unrelated work. Stop on ambiguity. Never push protected branches, force push, merge or open a PR by preference. Report actual results separately.',
    repositories: scope.binding.repositories.flatMap(({ repositoryId, branch, head }) => {
      const role = scope.repositories.find((r) => r.repositoryId === repositoryId)?.role;
      if (!role || role === 'reference') return [];
      const eligible =
        branch && target && branch !== target && !isProtectedBranch(branch, protectedBranches);
      return [
        {
          repositoryId,
          branch,
          role,
          workspace: repositoryId === workspace,
          base:
            lifecycle!.implementationBases?.find((c) => c.repositoryId === repositoryId)?.head ??
            head,
          action: eligible ? policy : 'manual',
        },
      ];
    }),
  };
}
