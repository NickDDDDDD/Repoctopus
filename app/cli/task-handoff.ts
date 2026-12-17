import { createHash } from 'node:crypto';
import { z } from 'zod';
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
  summary: z.string().trim().min(1),
  skillsRead: z.boolean(),
  entries: z
    .array(
      z.strictObject({
        criterion: z.int().positive(),
        status: z.string(),
        evidenceRef: z.string(),
      }),
    )
    .optional(),
  mcpCalls: z.array(z.string().trim().min(1)).optional(),
});

function reviewInput(packet: WorkExecutionPacket) {
  const input = JSON.parse(
    packet.context.layers.find((layer) => layer.kind === 'change-inputs')?.content ?? '{}',
  ) as {
    tasks: SpecificationTask[];
    candidate: TaskCandidate;
  };
  if (!input.tasks?.length || !input.candidate?.checks.length)
    throw new Error('Verify requires the approved tasks and candidate checks');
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
                  properties: {
                    criterion: { maximum: review.criteria.length },
                    status: { const: 'passed' },
                    evidenceRef: { enum: review.checks.map((check) => check.name) },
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

export function taskResultStep(claim: ExternalWorkClaimResult, runner: string) {
  if (!claim.executionAcquired) return undefined;
  const { packet, invocation } = claim;
  const review = packet.work.kind === 'evidence.verify' ? reviewInput(packet) : undefined;
  const mcp = packet.hostRequirement.capabilities.some((cap) => cap.startsWith('mcp:'));
  return {
    kind: 'outcome',
    inputSchema: reportSchema(
      invocation.invocationId,
      review,
      mcp,
      packet.context.layers.some(
        (l) => l.kind === 'action-skill' || l.kind === 'augmentation-skill',
      ),
    ),
    instruction:
      'Keep action unchanged. Put actual status, summary and Skill acknowledgement in result.json.' +
      (review
        ? ' Mark each verified criterion passed and cite an actual covering check. Report failures or unknowns explicitly.'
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
      action: invocation.invocationId,
      status: '',
      summary: '',
      skillsRead: false,
      ...(mcp ? { mcpCalls: null } : {}),
      ...(review
        ? {
            entries: review.criteria.map(({ acceptanceId }, i) => ({
              criterion: i + 1,
              status: '',
              evidenceRef:
                review.checks.find((c) => c.acceptanceIds.includes(acceptanceId))?.name ?? '',
            })),
          }
        : {}),
    },
  };
}

// Resolve only the invocation that supplied the template. Never attach a late result
// to a newer attempt, or treat delivery of a Skill as acknowledgement of reading it.
export async function taskOutcome(
  router: Pick<CommandRouter, 'execute'>,
  view: RunStatusView,
  executor: WorkExecutorIdentity,
  raw: unknown,
): Promise<ExternalWorkExecutionOutcome> {
  const input = report.parse(raw);
  const { runId, workExecution: checkpoint } = view.state;
  const invocation = checkpoint?.hostInvocation;
  const work = view.changeLifecycle?.currentWork;
  if (
    view.changeLifecycle?.protocol !== 'tasks-v1' ||
    !work ||
    !['evidence.verify', 'specification.close', 'delivery.publish'].includes(work.kind) ||
    !invocation ||
    invocation.invocationId !== input.action ||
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
    invocationId: input.action,
    hostId: invocation.host.id,
    packetDigest: invocation.packet.packetDigest,
  };
  const packet = await router.execute<unknown, WorkExecutionPacket>('run.work.content', {
    ...identity,
    executor,
  });
  const layers = packet.context.layers.filter(
    (layer) => layer.kind === 'action-skill' || layer.kind === 'augmentation-skill',
  );
  const succeeded = input.status === 'succeeded';
  if (succeeded && layers.length && !input.skillsRead)
    throw new Error('Read the required Skills and explicitly confirm skillsRead');
  if (packet.hostRequirement.capabilities.some((c) => c.startsWith('mcp:')) && !input.mcpCalls)
    throw new Error('Report actual mcpCalls, or [] if none');
  const outcome: ExternalWorkExecutionOutcome = {
    schemaVersion: 3,
    ...identity,
    submissionId: 'task-' + createHash('sha256').update(canonicalJson(input)).digest('hex'),
    status: input.status,
    summary: input.summary,
    consumedLayerDigests: input.skillsRead ? [...new Set(layers.map((layer) => layer.digest))] : [],
    ...(input.mcpCalls ? { mcpCalls: input.mcpCalls } : {}),
  };
  if (work.kind === 'evidence.verify' && succeeded) {
    const { criteria, checks } = reviewInput(packet);
    const review: unknown = {
      schemaVersion: 1,
      kind: 'verification-review',
      inputDigest: packet.work.inputDigest,
      entries: input.entries?.map(({ criterion, status, evidenceRef }) => ({
        acceptanceId: criteria[criterion - 1]?.acceptanceId,
        status,
        evidenceRef,
      })),
    };
    assertVerificationReview(
      review,
      packet.work.inputDigest,
      criteria.map((c) => c.acceptanceId),
      checks,
    );
    outcome.result = review;
  } else if (work.kind !== 'evidence.verify' && input.entries)
    throw new Error('Archive results cannot contain Verify entries');
  return outcome;
}
