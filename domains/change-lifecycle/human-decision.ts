import { createHash } from 'node:crypto';

import type { SpecificationApprovalDecision } from '../specification/types.js';
import type { ExecutionIsolation } from './build-protocol.js';

export const HUMAN_DECISION_RESPONSE_MAX_BYTES = 64 * 1024;
export type LifecycleDecisionKind =
  | 'specification-shape'
  | 'specification-open'
  | 'specification-design'
  | 'workspace-intent-revision'
  | 'build-plan-risk'
  | 'verify-repair-stagnation';
export interface HumanDecisionInteraction {
  channel: 'native' | 'conversation';
  authorization: 'user-response' | 'delegated';
  referenceDigest: `sha256:${string}`;
}
export interface LifecycleDecisionProvenance {
  decision: SpecificationApprovalDecision;
  actorId: string;
  source: 'ide' | 'cli';
  isolation?: ExecutionIsolation;
  interaction?: HumanDecisionInteraction;
}
export interface LifecycleHumanDecisionResponse {
  apiVersion: 'repoctopus/v1alpha1';
  kind: 'LifecycleHumanDecisionResponse';
  runId: string;
  phase: 'shape' | 'open' | 'design' | 'build' | 'verify';
  decisionKind: LifecycleDecisionKind;
  requestId: string;
  proposalHash: `sha256:${string}`;
  decision: SpecificationApprovalDecision;
  isolation?: ExecutionIsolation;
  comment?: string;
  interaction: {
    channel: 'native' | 'conversation';
    authorization: 'user-response' | 'delegated';
    reference: string;
  };
}

export const HUMAN_DECISION_HOST_INSTRUCTIONS = [
  'In the CLI JSON envelope, the view is result. Use result.presentation.messageMarkdown, result.presentation.codearts and result.presentation.choiceArgv directly.',
  "Read the current decision materials and present the question, allowed choices, consequences and conditional inputs in the user's language.",
  'In the actual user-visible Open or Design approval message, render every presentation.review item. Include a clickable link to EACH current document (or its complete contents), including all capability deltas and unchanged files, with its content summary. Show the Open confirmed answers or checked facts, or the Design changes since approved Open. Short replies, native option limits and delegated decisions still require this review; post the materials in the same turn before the question or delegated submission.',
  'For planning approvals forward presentation.messageMarkdown verbatim in ordinary user-visible chat before invoking a native question tool. Keep every Markdown link intact. For a CodeArts planning review, use presentation.codearts.presentArgv before asking. Proceed when its status is opened; that records the IDE action only. If opening fails, keep the request pending or use interactive run decide to display the complete documents. An editor launch never approves a request.',
  'Use the Host native user-question tool when available; otherwise present conversation options and wait for an actual user reply.',
  'No answer, a preselected option, silence, or a Work Outcome is not approval. Submit only an actual reply or explicit delegation covering this exact proposal.',
  'After a real reply, match presentation.choiceArgv by the actual decision and any selected isolation. Pass its argv as separate arguments in the Workspace. Replace <actual-reply-reference> with a short, non-sensitive native reply reference or the exact brief option text. For a conversation reply set --channel conversation. Never select a recommended or default response. The CLI records the local actor and cannot attest to a click. Existing response-file clients and explicitly delegated decisions can use responseTemplate.',
  'If requiresSubmission is true, collect its required inputs even when shared planning authority is already accepted; a shared approval does not select this Run isolation.',
  'If the result is unknown, query the original request before retrying. After acceptance use the returned next argv; do not edit phase or approval files.',
  'Use interactive terminal run decide only when no real user interaction context is available.',
] as const;

function object(value: unknown, fields: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${label} must be an object`);
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record))
    if (!fields.includes(key)) throw new Error(`${label} has unknown field: ${key}`);
  return record;
}
function text(value: unknown, max: number, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new Error(`${label} must be nonempty and at most ${max} characters`);
  return value;
}

export function requiresDecisionIsolation(kind: LifecycleDecisionKind): boolean {
  return kind === 'specification-open' || kind === 'workspace-intent-revision';
}

const decisionCopy = {
  'specification-shape': {
    question:
      'Approve the proposed change, implementation approach, acceptance criteria, isolation and write scope?',
    approve: 'Allow the agent to execute the approved Tasks in Build.',
    revise: 'Revise Shape and review it again before starting Build.',
    reject: 'Decline this proposal and stop this approval path.',
  },
  'specification-open': {
    question: 'Does the Open proposal describe the change you want?',
    approve: 'Accept this scope and continue to Design after selecting how to isolate the work.',
    revise: 'Keep this Change in Open and revise its proposal or requirements.',
    reject: 'Decline this proposal and stop this approval path.',
  },
  'specification-design': {
    question: 'Approve the Design and its recommended execution and testing strategy?',
    approve: 'Accept the design and strategy and proceed to Build.',
    revise: 'Keep the Change in Design and adjust the design or strategy for another review.',
    reject: 'Decline this design and stop this approval path.',
  },
  'workspace-intent-revision': {
    question: 'Change where this Run performs work?',
    approve: 'Apply the selected checkout isolation to this Run.',
    revise: 'Keep this Run waiting so you can review the checkout choice again.',
    reject: 'Decline the offered checkout. This Run stays paused.',
  },
  'build-plan-risk': {
    question: 'Proceed with this Build Plan and its stated risks?',
    approve: 'Allow execution of these work packages in the proposed order and scope.',
    revise: 'Return the plan for adjustment before any of these packages run.',
    reject: 'Decline this plan and require a new plan before implementation.',
  },
  'verify-repair-stagnation': {
    question: 'Approve a Build repair for the failed Verify checks?',
    approve: 'Allow one repair cycle for the affected packages, followed by Verify.',
    revise: '',
    reject: '',
  },
} satisfies Record<
  LifecycleDecisionKind,
  Record<'question' | SpecificationApprovalDecision, string>
>;

export const executionIsolationOptions = [
  {
    id: 'current',
    label: 'Current checkout',
    consequence: 'Use the branch and checkout already open.',
  },
  {
    id: 'branch',
    label: 'Separate branch',
    consequence: 'Use a Change branch in the same folder.',
  },
  {
    id: 'worktree',
    label: 'Separate worktree',
    consequence: 'Use a separate checkout folder for this Change.',
  },
] as const;

export function presentLifecycleDecision(
  kind: LifecycleDecisionKind,
  choices: readonly string[],
  isolationOnly = false,
  plannedIsolation?: ExecutionIsolation,
  hotfix = false,
) {
  const copy = decisionCopy[kind];
  const labels = {
    approve: isolationOnly
      ? 'Choose checkout'
      : kind === 'verify-repair-stagnation'
        ? 'Approve one repair'
        : 'Approve',
    revise: 'Request changes',
    reject: 'Reject',
  };
  return {
    question: isolationOnly ? 'Choose the checkout isolation for this Run.' : copy.question,
    options: (Object.keys(labels) as SpecificationApprovalDecision[])
      .filter((id) => choices.includes(id) && (!isolationOnly || id === 'approve'))
      .map((id) => ({
        id,
        label: labels[id],
        consequence: isolationOnly
          ? 'Use the existing approval with the selected isolation.'
          : id === 'approve' && kind === 'specification-open' && plannedIsolation
            ? `Accept this scope with ${plannedIsolation} isolation and continue to ${hotfix ? 'Build in Hotfix mode' : 'Design'}.`
            : copy[id],
      })),
    isolationOptions:
      requiresDecisionIsolation(kind) && choices.includes('approve') && !plannedIsolation
        ? executionIsolationOptions
        : [],
    pauseWithoutSubmission:
      kind === 'verify-repair-stagnation'
        ? 'Leave this Run paused while you inspect the failed checks.'
        : null,
  };
}

export const REPLY_REFERENCE_PLACEHOLDER = '<actual-reply-reference>';

export function decisionChoiceArgv(
  identity: {
    runId: string;
    phase: string;
    decisionKind: LifecycleDecisionKind;
    requestId: string;
    proposalHash: string;
  },
  presentation: ReturnType<typeof presentLifecycleDecision>,
  plannedIsolation?: ExecutionIsolation,
) {
  return presentation.options.flatMap(({ id: decision }) => {
    const isolations =
      decision === 'approve' && presentation.isolationOptions.length
        ? presentation.isolationOptions.map((option) => option.id)
        : [decision === 'approve' ? plannedIsolation : undefined];
    return isolations.map((isolation) => ({
      decision,
      ...(isolation ? { isolation } : {}),
      argv: [
        'repoctopus',
        'run',
        'decide',
        '--run',
        identity.runId,
        '--phase',
        identity.phase,
        '--decision-kind',
        identity.decisionKind,
        '--request-id',
        identity.requestId,
        '--proposal-hash',
        identity.proposalHash,
        '--choice',
        decision,
        ...(isolation ? ['--isolation', isolation] : []),
        '--channel',
        'native',
        '--interaction-ref',
        REPLY_REFERENCE_PLACEHOLDER,
        '--json',
      ],
    }));
  });
}

export function parseLifecycleHumanDecisionResponse(
  value: unknown,
): LifecycleHumanDecisionResponse {
  const item = object(
    value,
    [
      'apiVersion',
      'kind',
      'runId',
      'phase',
      'decisionKind',
      'requestId',
      'proposalHash',
      'decision',
      'isolation',
      'comment',
      'interaction',
    ],
    'Human Decision response',
  );
  if (item.apiVersion !== 'repoctopus/v1alpha1' || item.kind !== 'LifecycleHumanDecisionResponse')
    throw new Error('Unsupported Human Decision response version or kind');
  const phases = {
    'specification-shape': 'shape',
    'specification-open': 'open',
    'specification-design': 'design',
    'workspace-intent-revision': 'open',
    'build-plan-risk': 'build',
    'verify-repair-stagnation': 'verify',
  } as const;
  if (
    typeof item.decisionKind !== 'string' ||
    !Object.hasOwn(phases, item.decisionKind) ||
    phases[item.decisionKind as LifecycleDecisionKind] !== item.phase
  )
    throw new Error('Human Decision phase and decisionKind do not match');
  if (typeof item.decision !== 'string' || !['approve', 'revise', 'reject'].includes(item.decision))
    throw new Error('Human Decision requires an explicit allowed decision');
  const decisionKind = item.decisionKind as LifecycleDecisionKind;
  if (decisionKind === 'verify-repair-stagnation' && item.decision !== 'approve')
    throw new Error(
      'Verify repair accepts approval of one repair; leave it pending to stay paused',
    );
  if (item.decision === 'approve' && requiresDecisionIsolation(decisionKind)) {
    if (
      typeof item.isolation !== 'string' ||
      !['current', 'branch', 'worktree'].includes(item.isolation)
    )
      throw new Error('This approval requires current, branch, or worktree isolation');
  } else if (Object.hasOwn(item, 'isolation'))
    throw new Error('Isolation is not applicable to this decision');
  const proposalHash = text(item.proposalHash, 71, 'proposalHash');
  if (!/^sha256:[a-f0-9]{64}$/u.test(proposalHash))
    throw new Error('proposalHash must be a SHA-256 digest');
  const interaction = object(
    item.interaction,
    ['channel', 'authorization', 'reference'],
    'Human Decision interaction',
  );
  if (
    typeof interaction.channel !== 'string' ||
    !['native', 'conversation'].includes(interaction.channel) ||
    typeof interaction.authorization !== 'string' ||
    !['user-response', 'delegated'].includes(interaction.authorization)
  )
    throw new Error(
      'Human Decision requires a real user response or explicit delegation through a supported channel',
    );
  text(interaction.reference, 512, 'interaction.reference');
  text(item.runId, 512, 'runId');
  text(item.requestId, 512, 'requestId');
  if (
    item.comment !== undefined &&
    (typeof item.comment !== 'string' || item.comment.length > 4096)
  )
    throw new Error('Human Decision comment must be at most 4096 characters');
  return structuredClone(item) as unknown as LifecycleHumanDecisionResponse;
}

export function decisionInteraction(
  response: LifecycleHumanDecisionResponse,
): HumanDecisionInteraction {
  return {
    channel: response.interaction.channel,
    authorization: response.interaction.authorization,
    referenceDigest: `sha256:${createHash('sha256').update(response.interaction.reference).digest('hex')}`,
  };
}

export function decisionCommands(runId: string, requestId?: string, proposalHash?: string) {
  return {
    read: [
      'repoctopus',
      'run',
      'decision',
      '--run',
      runId,
      ...(requestId && proposalHash
        ? ['--request-id', requestId, '--proposal-hash', proposalHash]
        : []),
      '--json',
    ],
    submit: [
      'repoctopus',
      'run',
      'decide',
      '--run',
      runId,
      '--response-file',
      '<response.json>',
      '--json',
    ],
    next: ['repoctopus', 'run', 'next', '--run', runId, '--json'],
    terminal: ['repoctopus', 'run', 'decide', '--run', runId],
  };
}
