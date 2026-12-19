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
import { canonicalJson } from '../../domains/workflow-contract/canonical.js';

const report = z.strictObject({
  action: z.string().min(1),
  status: z.enum(['succeeded', 'failed', 'unknown']),
  summary: actualText.trim(),
  entries: z
    .array(
      z.strictObject({
        criterion: z.int().positive(),
        status: z.enum(['passed', 'failed']),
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
  return { criteria: criteriaForReview(input.tasks) };
}

// Publish only constraints for this action. Cross-entry coverage and authority
// are still checked against the persisted packet when accepting the result.
function reportSchema(
  action: string,
  review: ReturnType<typeof reviewInput> | undefined,
  mcp: boolean,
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
    ...(review
      ? {
          else: {
            if: { properties: { status: { const: 'failed' } } },
            then: {
              properties: {
                entries: {
                  minItems: 1,
                  maxItems: review.criteria.length,
                  items: {
                    required: ['reason'],
                    properties: {
                      criterion: { maximum: review.criteria.length },
                      status: { const: 'failed' },
                      evidenceRef: false,
                    },
                  },
                },
              },
            },
            else: { properties: { entries: false } },
          },
        }
      : {}),
  };
}

export function taskResultStep(
  claim: ExternalWorkClaimResult,
  runner: string | undefined,
  details = false,
) {
  if (!claim.executionAcquired) return undefined;
  return resultStep(claim.packet, claim.invocation.invocationId, runner, details);
}

export function resultStep(
  packet: WorkExecutionPacket,
  action: string,
  runner: string | undefined,
  details: boolean,
) {
  const review = packet.work.kind === 'evidence.verify' ? reviewInput(packet) : undefined;
  const mcp = packet.hostRequirement.capabilities.some((cap) => cap.startsWith('mcp:'));
  return {
    kind: 'outcome',
    ...(details
      ? {
          inputSchema: reportSchema(action, review, mcp),
        }
      : {}),
    instruction:
      'Keep action unchanged. Apply the supplied Skill guidance. Report actual status and summary in result.json.' +
      (mcp ? ' List actual mcpCalls or [] if none.' : '') +
      (review
        ? ' Review result.context.layers, including team instructions, before submitting. Check the net changes against reviewScope and candidate.commits. Distinguish upstream sync from unauthorized changes. Reuse applicable checks for this candidate, run missing checks now and inspect results. Explain each pass in reason. On failure list only affected criteria with status failed and reason. Omit entries for a global failure or unknown outcome.'
        : ' Review only.'),
    argv: [
      'repoctopus',
      'run',
      'next',
      '--run',
      packet.claim.runId,
      ...(runner === undefined ? [] : ['--runner', runner]),
      '--task-result',
      'result.json',
      '--auto',
      '--json',
    ],
    requiredInputs: ['status', 'summary', ...(mcp ? ['mcpCalls'] : [])],
    ...(review
      ? {
          criteria: review.criteria.map(({ taskId, text }, i) => ({ number: i + 1, taskId, text })),
        }
      : {}),
    ...(review ? { requiredOnSuccess: ['entries'] } : {}),
    resultTemplate: {
      action,
      status: '<succeeded|failed|unknown>',
      summary: review
        ? '<verdict, checks run or reused and why, limitations, team-required details>'
        : '<actual-summary>',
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
    work.kind !== 'evidence.verify' ||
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
  const { packet, identity } = await activeTask(router, view, executor, action);
  const review = reviewInput(packet);
  const input = parseTaskInput(
    report.extend({
      action: z.literal(identity.invocationId),
      mcpCalls: packet.hostRequirement.capabilities.some((c) => c.startsWith('mcp:'))
        ? report.shape.mcpCalls.unwrap()
        : report.shape.mcpCalls,
      entries: report.shape.entries.unwrap().min(1).max(review.criteria.length).optional(),
    }),
    raw,
  );
  const outcome: ExternalWorkExecutionOutcome = {
    schemaVersion: 3,
    ...identity,
    submissionId: 'task-' + createHash('sha256').update(canonicalJson(input)).digest('hex'),
    status: input.status,
    summary: input.summary,
    consumedLayerDigests: [],
    ...(input.mcpCalls ? { mcpCalls: input.mcpCalls } : {}),
  };
  const entries = input.entries ?? [];
  const reject = (path: string, message: string): never => {
    throw new TaskInputError([{ path, message }]);
  };
  const seen = new Set<number>();
  const reviewed = entries.map((entry, i) => {
    const item = review.criteria[entry.criterion - 1];
    const path = 'entries[' + i + ']';
    if (!item || seen.has(entry.criterion))
      return reject(path + '.criterion', 'Use a listed criterion only once.');
    seen.add(entry.criterion);
    return { ...entry, ...item, path };
  });
  if (input.status === 'succeeded') {
    if (seen.size !== review.criteria.length)
      reject(
        'entries',
        'Review every criterion. Missing: ' +
          review.criteria.flatMap((_, i) => (seen.has(i + 1) ? [] : [i + 1])).join(', '),
      );
    outcome.result = {
      schemaVersion: 1,
      kind: 'verification-review',
      inputDigest: packet.work.inputDigest,
      entries: reviewed.map(({ acceptanceId, status, reason, evidenceRef, path }) => {
        if (status !== 'passed' || !!reason === !!evidenceRef)
          return reject(path, 'Use passed with exactly one reason or evidenceRef.');
        return reason
          ? { acceptanceId, status, reason }
          : { acceptanceId, status, evidenceRef: evidenceRef! };
      }),
    };
  } else if (input.status === 'failed' && reviewed.length) {
    const ids = new Set<string>();
    for (const entry of reviewed) {
      if (entry.status !== 'failed' || !entry.reason || entry.evidenceRef)
        reject(entry.path, 'List only failed criteria with a reason.');
      ids.add(entry.taskId);
    }
    const taskIds = [...ids];
    if (taskIds.length > 1024)
      reject('entries', 'Split feedback or omit entries for a global failure.');
    outcome.findings = Array.from({ length: Math.ceil(taskIds.length / 64) }, (_, i) => ({
      kind: 'implementation_failure' as const,
      code: 'review-failed',
      summary: input.summary.slice(0, 512),
      taskIds: taskIds.slice(i * 64, i * 64 + 64),
    }));
    outcome.summary = [
      input.summary,
      ...reviewed.map((e) => e.taskId + ' (' + e.criterion + '): ' + e.reason),
    ].join('\n');
  } else if (entries.length) reject('entries', 'Omit entries when the result is unknown.');
  return outcome;
}
