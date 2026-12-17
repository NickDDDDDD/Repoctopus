import { createHash } from 'node:crypto';
import { z } from 'zod';
import { actualText, parseTaskInput, TaskInputError } from './task-correction.js';
import type { WorkExecutorIdentity } from '../../domains/action/types.js';
import type { RunStatusView } from '../../domains/runtime/types.js';
import type { CommandRouter } from '../../services/command-router.js';
import type { ExternalWorkClaimResult } from '../../services/managed-work-executor.js';
import type {
  ExternalWorkExecutionOutcome,
  WorkExecutionPacket,
} from '../../domains/work-execution/types.js';
import type { SpecificationTask } from '../../domains/specification/types.js';
import {
  criteriaForReview,
  type TaskCandidate,
} from '../../domains/change-lifecycle/task-acceptance.js';
import { assertVerificationReview } from '../../domains/change-lifecycle/verification-review.js';
import { canonicalJson } from '../../domains/workflow-contract/canonical.js';

const report = z.strictObject({
  action: z.string().min(1),
  status: z.enum(['succeeded', 'failed', 'unknown']),
  summary: actualText.trim(),
  skillsRead: z.boolean(),
  entries: z
    .array(
      z.strictObject({
        criterion: z.int().positive(),
        status: actualText,
        reason: actualText.optional(),
        evidenceRef: actualText.optional(),
      }),
    )
    .optional(),
  mcpCalls: z.array(actualText.trim()).optional(),
});

function reviewInput(packet: WorkExecutionPacket) {
  const input = JSON.parse(
    packet.context.layers.find((layer) => layer.kind === 'change-inputs')?.content ?? '{}',
  ) as {
    tasks: SpecificationTask[];
    candidate: TaskCandidate;
  };
  if (!input.tasks?.length || !input.candidate)
    throw new Error('Verify requires the approved tasks and candidate');
  return { criteria: criteriaForReview(input.tasks), checks: input.candidate.checks };
}

// Publish only constraints for this action. Cross-entry coverage and authority
// are still checked against the persisted packet when accepting the result.
function reportSchema(
  action: string,
  review: ReturnType<typeof reviewInput> | undefined,
  mcp: boolean,
  requiresSkills: boolean,
) {
  const schema = z.toJSONSchema(report, { io: 'input' });
  return {
    ...schema,
    properties: {
      ...schema.properties,
      action: { const: action },
      ...(!review ? { entries: false } : {}),
    },
    required: [...(schema.required ?? []), ...(mcp ? ['mcpCalls'] : [])],
    if: { properties: { status: { const: 'succeeded' } } },
    then: {
      properties: {
        ...(requiresSkills ? { skillsRead: { const: true } } : {}),
        ...(review
          ? {
              entries: {
                minItems: review.criteria.length,
                maxItems: review.criteria.length,
                items: {
                  oneOf: [{ required: ['reason'] }, { required: ['evidenceRef'] }],
                  properties: {
                    criterion: { maximum: review.criteria.length },
                    status: { const: 'passed' },
                    reason: { type: 'string', minLength: 1 },
                  },
                },
              },
            }
          : {}),
      },
      ...(review ? { required: ['entries'] } : {}),
    },
  };
}

export function taskResultStep(claim: ExternalWorkClaimResult, runner: string, details = false) {
  if (!claim.executionAcquired) return undefined;
  return resultStep(claim.packet, claim.invocation.invocationId, runner, details);
}

export function resultStep(
  packet: WorkExecutionPacket,
  action: string,
  runner: string,
  details: boolean,
) {
  const review = packet.work.kind === 'evidence.verify' ? reviewInput(packet) : undefined;
  const mcp = packet.hostRequirement.capabilities.some((cap) => cap.startsWith('mcp:'));
  return {
    kind: 'outcome',
    ...(details
      ? {
          inputSchema: reportSchema(
            action,
            review,
            mcp,
            packet.context.layers.some(
              (l) => l.kind === 'action-skill' || l.kind === 'augmentation-skill',
            ),
          ),
        }
      : {}),
    instruction:
      'Keep action unchanged. Read all required Skills before setting skillsRead to true. Report actual status and summary in result.json.' +
      (mcp ? ' List actual mcpCalls or [] if none.' : '') +
      (review
        ? ' Judge each criterion against code, observations and relevant checks. Explain why it passes in reason. Address any failed or missing checks. For failed or unknown outcomes omit entries and explain the blocker.'
        : ' Review only. Wait for authorization before archive-publish.'),
    argv: [
      'repoctopus',
      'run',
      'next',
      '--run',
      packet.claim.runId,
      '--runner',
      runner,
      '--task-result',
      'result.json',
      '--auto',
      '--json',
    ],
    requiredInputs: [
      'status',
      'summary',
      'skillsRead',
      ...(review ? ['entries'] : []),
      ...(mcp ? ['mcpCalls'] : []),
    ],
    ...(review
      ? {
          criteria: review.criteria.map(({ taskId, text }, i) => ({ number: i + 1, taskId, text })),
        }
      : {}),
    resultTemplate: {
      action,
      status: '<succeeded|failed|unknown>',
      summary: '<actual-summary>',
      skillsRead: false,
      ...(mcp ? { mcpCalls: ['<actual-call-or-remove-entry>'] } : {}),
      ...(review
        ? {
            entries: review.criteria.map((_, i) => ({
              criterion: i + 1,
              status: '<passed>',
              reason: '<actual-reason>',
            })),
          }
        : {}),
    },
  };
}

// Resolve only the invocation that supplied the template. Never attach a late result
// to a newer attempt, or treat delivery of a Skill as acknowledgement of reading it.
export async function activeTask(
  router: Pick<CommandRouter, 'execute'>,
  view: RunStatusView,
  executor: WorkExecutorIdentity,
  action?: unknown,
) {
  const { runId, workExecution: checkpoint } = view.state;
  const invocation = checkpoint?.hostInvocation;
  const work = view.changeLifecycle?.currentWork;
  if (
    view.changeLifecycle?.protocol !== 'tasks-v1' ||
    !work ||
    !['evidence.verify', 'specification.close', 'delivery.publish'].includes(work.kind) ||
    !invocation ||
    (action !== undefined && invocation.invocationId !== action) ||
    checkpoint.workId !== work.workId ||
    checkpoint.checkEpoch !== work.checkEpoch ||
    checkpoint.status !== 'invoking' ||
    view.state.reconciliationRequired
  )
    throw new Error(
      'Stale or inactive task result. Resume this Run to inspect the original submission.',
    );
  const identity = {
    runId,
    invocationId: invocation.invocationId,
    hostId: invocation.host.id,
    packetDigest: invocation.packet.packetDigest,
  };
  const packet = await router.execute<unknown, WorkExecutionPacket>('run.work.content', {
    ...identity,
    executor,
  });
  return { packet, identity, work };
}

export async function taskOutcome(
  router: Pick<CommandRouter, 'execute'>,
  view: RunStatusView,
  executor: WorkExecutorIdentity,
  raw: unknown,
): Promise<ExternalWorkExecutionOutcome> {
  const action = raw && typeof raw === 'object' && 'action' in raw ? raw.action : undefined;
  if (typeof action !== 'string' || !action)
    throw new Error('Missing action. Inspect the original task before submitting.');
  const { packet, identity, work } = await activeTask(router, view, executor, action);
  const layers = packet.context.layers.filter(
    (layer) => layer.kind === 'action-skill' || layer.kind === 'augmentation-skill',
  );
  const succeeded =
    !!raw && typeof raw === 'object' && 'status' in raw && raw.status === 'succeeded';
  const review = work.kind === 'evidence.verify' && succeeded ? reviewInput(packet) : undefined;
  const input = parseTaskInput(
    report.extend({
      action: z.literal(identity.invocationId),
      skillsRead: succeeded && layers.length ? z.literal(true) : report.shape.skillsRead,
      mcpCalls: packet.hostRequirement.capabilities.some((c) => c.startsWith('mcp:'))
        ? report.shape.mcpCalls.unwrap()
        : report.shape.mcpCalls,
      entries: review
        ? report.shape.entries.unwrap().length(review.criteria.length)
        : report.shape.entries,
    }),
    raw,
  );
  const outcome: ExternalWorkExecutionOutcome = {
    schemaVersion: 3,
    ...identity,
    submissionId: 'task-' + createHash('sha256').update(canonicalJson(input)).digest('hex'),
    status: input.status,
    summary: input.summary,
    consumedLayerDigests: input.skillsRead ? [...new Set(layers.map((layer) => layer.digest))] : [],
    ...(input.mcpCalls ? { mcpCalls: input.mcpCalls } : {}),
  };
  if (review) {
    const { criteria, checks } = review;
    const verification: unknown = {
      schemaVersion: 1,
      kind: 'verification-review',
      inputDigest: packet.work.inputDigest,
      entries: input.entries?.map(({ criterion, status, ...basis }) => ({
        acceptanceId: criteria[criterion - 1]?.acceptanceId,
        status,
        ...basis,
      })),
    };
    try {
      assertVerificationReview(
        verification,
        packet.work.inputDigest,
        criteria.map((c) => c.acceptanceId),
        checks,
      );
      outcome.result = verification;
    } catch (error) {
      throw new TaskInputError([{ path: 'entries', message: (error as Error).message }]);
    }
  } else if (work.kind !== 'evidence.verify' && input.entries)
    throw new TaskInputError([
      { path: 'entries', message: 'Archive results cannot contain Verify entries' },
    ]);
  return outcome;
}
