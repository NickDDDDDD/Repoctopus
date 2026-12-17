import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { RunStatusView } from '../../domains/runtime/types.js';

export async function readJsonFile(file: string): Promise<unknown> {
  // TextDecoder accepts a UTF-8 BOM and rejects damaged bytes instead of substituting U+FFFD.
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readFile(file)));
}

const text = z.string().regex(/\S/u, 'required');
const strings = z.array(text).min(1);

// Collect structural errors before dispatch. Runtime owns authorization, checks and replay.
export function taskInput(status: RunStatusView, kind: 'shape' | 'candidate', value: unknown) {
  const lifecycle = status.changeLifecycle;
  if (lifecycle?.protocol !== 'tasks-v1') throw new Error('Expected a tasks-v1 Run');
  const runId = z.literal(status.state.runId).optional();
  const isolation = z.enum(['current', 'branch', 'worktree']);
  const schema =
    kind === 'shape'
      ? z.strictObject({
          runId,
          isolation: status.state.trigger?.facts.plannedIsolation
            ? isolation.optional()
            : isolation,
          writeScopes: z.array(z.strictObject({ repositoryId: text, paths: strings })),
          constraints: z.array(text),
          requireIndependentReview: z.boolean().optional(),
        })
      : value && typeof value === 'object' && 'checks' in value
        ? z.strictObject({
            runId: z.literal(status.state.runId),
            expectedRevision: z.int().nonnegative(),
            implementationRunnerId: lifecycle.scope?.requireIndependentReview
              ? text
              : text.optional(),
            checks: z
              .array(
                z.strictObject({
                  name: text,
                  result: z.enum(['passed', 'failed', 'unknown']),
                  note: text,
                  covers: z.array(z.int().positive()).min(1).optional(),
                  reuseReason: text.optional(),
                }),
              )
              .min(1),
          })
        : z.strictObject({
            runId,
            expectedRevision: z.int().nonnegative(),
            candidate: z.preprocess(
              (raw) => raw ?? {},
              z.strictObject({
                implementationRunnerId: lifecycle.scope?.requireIndependentReview
                  ? text
                  : text.optional(),
                taskIds: strings,
                commits: z.array(z.strictObject({ repositoryId: text, head: text })).min(1),
                checks: z
                  .array(
                    z.strictObject({
                      name: text,
                      result: z.enum(['passed', 'failed', 'unknown']),
                      note: text,
                      acceptanceIds: strings,
                      reuseReason: text.optional(),
                    }),
                  )
                  .min(1),
              }),
            ),
          });
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error(
      result.error.issues
        .map((issue) => (issue.path.join('.') || kind) + ': ' + issue.message)
        .join('; '),
    );
  }
  return { ...result.data, runId: status.state.runId };
}
