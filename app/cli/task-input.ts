import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { actualText as text, parseTaskInput, TaskInputError } from './task-correction.js';
import type { RunStatusView } from '../../domains/runtime/types.js';

export async function readJsonFile(file: string): Promise<unknown> {
  // TextDecoder accepts a UTF-8 BOM and rejects damaged bytes instead of substituting U+FFFD.
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readFile(file)));
}

const strings = z.array(text).min(1);
const repositoryRoles = z.array(
  z.strictObject({
    repositoryId: text,
    role: z.enum(['implementation', 'requirements', 'reference']),
  }),
);

function taskFileSchema(status: RunStatusView, kind: 'shape' | 'candidate' | 'explicit') {
  const lifecycle = status.changeLifecycle;
  if (lifecycle?.protocol !== 'tasks-v1') throw new Error('Expected a tasks-v1 Run');
  const runId = z.literal(status.state.runId).optional();
  const isolation = z.enum(['current', 'branch', 'worktree']);
  if (kind === 'shape')
    return z.strictObject({
      runId,
      isolation: status.state.trigger?.facts.plannedIsolation ? isolation.optional() : isolation,
      repositories:
        (status.state.trigger?.facts.repositoryIds as string[] | undefined)?.length === 1
          ? repositoryRoles.optional()
          : repositoryRoles,
      constraints: z.array(text),
      requireIndependentReview: z.boolean().optional(),
    });
  if (kind === 'candidate') {
    const count = lifecycle.tasks?.reduce((n, t) => n + t.acceptanceCriteria.length, 0) ?? 0;
    const covers = z.array(z.int().positive().max(count)).min(1);
    return z.strictObject({
      runId: z.literal(status.state.runId),
      expectedRevision: z.literal(lifecycle.revision),
      implementationRunnerId: lifecycle.scope?.requireIndependentReview ? text : text.optional(),
      summary: text.optional(),
      checks: z
        .array(
          z.strictObject({
            name: text.max(512),
            result: z.enum(['passed', 'failed', 'unknown', 'not-run', 'timeout']),
            note: text.optional(),
            covers: covers.optional(),
            reuseReason: text.optional(),
          }),
        )
        .default([]),
    });
  }
  return z.strictObject({
    runId,
    expectedRevision: z.int().nonnegative(),
    candidate: z.preprocess(
      (raw) => raw ?? {},
      z.strictObject({
        implementationRunnerId: lifecycle.scope?.requireIndependentReview ? text : text.optional(),
        summary: text.optional(),
        taskIds: strings,
        // Older explicit reports may include commit hints. They never define review scope.
        commits: z.array(z.strictObject({ repositoryId: text, head: text })).optional(),
        checks: z
          .array(
            z.strictObject({
              name: text,
              result: z.enum(['passed', 'failed', 'unknown', 'not-run', 'timeout']),
              note: text.optional(),
              acceptanceIds: z.array(text).default([]),
              reuseReason: text.optional(),
            }),
          )
          .default([]),
      }),
    ),
  });
}

export function taskInputSchema(status: RunStatusView, kind: 'shape' | 'candidate') {
  return z.toJSONSchema(taskFileSchema(status, kind), { io: 'input' });
}

// Collect structural errors before dispatch. Runtime owns authorization, checks and replay.
export function taskInput(status: RunStatusView, kind: 'shape' | 'candidate', value: unknown) {
  const explicit =
    kind === 'candidate' && value && typeof value === 'object' && 'candidate' in value;
  const schema = taskFileSchema(status, explicit ? 'explicit' : kind);
  try {
    if (kind === 'shape' && value && typeof value === 'object' && 'writeScopes' in value)
      throw new TaskInputError([
        {
          path: 'repositories',
          message:
            'Remove legacy writeScopes. Copy the current repositories template and assign implementation, requirements or reference to each repository.',
        },
      ]);
    return { ...parseTaskInput(schema, value), runId: status.state.runId };
  } catch (error) {
    // Valid repeats must still reach Runtime's replay checks. Never suggest rebinding a stale file.
    if (value && typeof value === 'object') {
      if ('runId' in value && value.runId !== status.state.runId)
        throw new Error('Stale runId. Inspect the original Run.', { cause: error });
      if (
        'expectedRevision' in value &&
        typeof value.expectedRevision === 'number' &&
        value.expectedRevision !== status.changeLifecycle?.revision
      )
        throw new Error('Stale expectedRevision. Inspect the current Run.', { cause: error });
    }
    if (
      status.changeLifecycle?.phase !== (kind === 'shape' ? 'shape' : 'build') ||
      (status.changeLifecycle.status !== 'running' &&
        !(
          kind === 'shape' &&
          status.changeLifecycle.status === 'waiting' &&
          status.changeLifecycle.waitCondition?.kind === 'human-decision'
        )) ||
      status.state.reconciliationRequired
    )
      throw new Error('Inactive task. Inspect the current Run before submitting.', {
        cause: error,
      });
    throw error;
  }
}
