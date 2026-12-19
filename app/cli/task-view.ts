import type { RunStatusView } from '../../domains/runtime/types.js';
import type { WorkExecutionPacket } from '../../domains/work-execution/types.js';
import type { LifecycleHumanDecisionView } from '../../services/lifecycle-human-decisions.js';
import type { workPacketReferenceView } from '../../platform/skill/work-packet-reference.js';
import type { SpecificationTask } from '../../domains/specification/types.js';
import {
  criteriaForReview,
  type TaskCandidate,
} from '../../domains/change-lifecycle/task-acceptance.js';
import { hostStep } from './host-step.js';

export function detailsArgv(runId: string, runner?: string) {
  return [
    'repoctopus',
    'run',
    'next',
    '--run',
    runId,
    '--details',
    ...(runner ? ['--runner', runner] : []),
    '--json',
  ];
}

// Project only the agent path. Status, low-level work commands and legacy Runs keep their views.
export function taskView(view: RunStatusView, step: unknown = hostStep(view)) {
  const { state, changeLifecycle: lifecycle } = view;
  if (lifecycle?.protocol !== 'tasks-v1') return { ...view, hostStep: step };
  const { protocol, phase, status, blocker } = lifecycle;
  const active = state.workExecution?.status === 'invoking';
  return {
    state: { runId: state.runId, status: state.status },
    changeLifecycle: { protocol, phase, status, ...(blocker ? { blocker } : {}) },
    hostStep: step,
    ...(lifecycle.localArchive?.status === 'archived'
      ? {}
      : { detailsArgv: detailsArgv(state.runId, active ? '<runner>' : undefined) }),
  };
}

export function decisionView(decision: LifecycleHumanDecisionView) {
  const {
    status,
    currentRequest,
    requiresSubmission,
    decisionKind,
    requestId,
    presentation,
    commands,
    responseTemplate,
    choices,
    requiredInputs,
    reviewUnavailable,
  } = decision;
  return {
    status,
    currentRequest,
    requiresSubmission,
    decisionKind,
    requestId,
    reviewUnavailable,
    choices,
    requiredInputs,
    presentation: presentation && { ...presentation, choiceArgv: undefined },
    commands: commands && {
      submit: commands.submit.map((arg) => (arg === '<response.json>' ? 'response.json' : arg)),
    },
    responseTemplate: responseTemplate && {
      ...responseTemplate,
      decision: choices?.length ? '<' + choices.join('|') + '>' : responseTemplate.decision,
      ...(requiredInputs?.approve.includes('isolation')
        ? { isolation: '<current|branch|worktree>' }
        : {}),
      ...(responseTemplate.interaction
        ? {
            interaction: {
              channel: '<native|conversation>',
              authorization: '<user-response|delegated>',
              reference: '<actual-reply-reference>',
            },
          }
        : {}),
    },
  };
}

type Packet = WorkExecutionPacket | Awaited<ReturnType<typeof workPacketReferenceView>>;

export function taskContext({ work, context }: Packet, continuingRunner?: string) {
  const { kind, writeScopes, capabilities, sideEffectClass } = work;
  const layers = context.layers
    .filter((l) => l.kind !== 'change-inputs')
    .map((layer) => ({
      kind: layer.kind,
      source: layer.source,
      ...('reference' in layer
        ? { reference: layer.reference }
        : {
            content: layer.content,
            resources: layer.resources?.map(({ path, encoding, content }) => ({
              path,
              encoding,
              content,
            })),
          }),
    }));
  const layer = context.layers.find((l) => l.kind === 'change-inputs');
  const input = JSON.parse(layer && 'content' in layer ? layer.content : '{}') as {
    change?: { changeId: string };
    candidate?: TaskCandidate;
    reviewScope?: unknown;
    tasks?: SpecificationTask[];
    requireIndependentReview?: boolean;
  };
  const common = {
    kind,
    ...(writeScopes?.length ? { writeScopes } : {}),
    capabilities,
    sideEffectClass,
    layers,
    changeId: input.change?.changeId,
  };
  if (kind === 'evidence.verify' && input.candidate) {
    const criteria = criteriaForReview(input.tasks ?? []);
    const { checks, commits, implementationRunnerId, summary } = input.candidate;
    // Only a direct Build → Verify handoff can reuse the report just submitted.
    const continuous =
      !!continuingRunner &&
      !input.requireIndependentReview &&
      (!implementationRunnerId || implementationRunnerId === continuingRunner);
    const linked = new Set<number>();
    const attention = new Set<number>();
    let unlinkedChecks = 0;
    const projected = checks.map(({ acceptanceIds, note, ...check }) => {
      const covers = criteria.flatMap(({ acceptanceId }, i) =>
        acceptanceIds.includes(acceptanceId) ? [i + 1] : [],
      );
      if (!covers.length) unlinkedChecks++;
      for (const number of covers) {
        linked.add(number);
        if (check.result !== 'passed') attention.add(number);
      }
      return { ...check, covers, ...(!continuous || check.result !== 'passed' ? { note } : {}) };
    });
    return {
      ...common,
      requireIndependentReview: input.requireIndependentReview,
      reviewScope: input.reviewScope,
      review: {
        context: continuous ? 'continuation' : 'full',
        missingChecks: criteria.flatMap((_, i) => (linked.has(i + 1) ? [] : [i + 1])),
        needsAttention: [...attention],
        unlinkedChecks,
      },
      candidate: {
        commits,
        ...(!continuous && { summary, implementationRunnerId }),
        checks: projected,
      },
    };
  }
  return common;
}
