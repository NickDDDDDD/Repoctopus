import { z } from 'zod';
import type { ParsedArguments } from './arguments.js';
import { failureEnvelope } from './envelope.js';

// Only local input validation may offer a retry. Never classify a router error by its message.
export class TaskInputError extends Error {
  constructor(
    readonly fields: { path: string; message: string; code?: string; allowed?: unknown[] }[],
  ) {
    super(fields.map(({ path, message }) => path + ': ' + message).join('; '));
  }
}

const filled =
  /^(?!\s*<(?:actual-[a-z-]+|check-name|covering-check-name|target-branch|commit-message|observed-remote-oid|passed)>\s*$)/u;
const replaceHint = 'Replace the placeholder with an actual value';

// Guard the template-only strings also used in existing decision and delivery formats.
export function rejectPlaceholders(fields: Record<string, unknown>) {
  const errors = Object.entries(fields)
    .filter(([, value]) => typeof value === 'string' && !filled.test(value))
    .map(([path]) => ({ path, message: replaceHint }));
  if (errors.length) throw new TaskInputError(errors);
}

export const actualText = z.string().regex(/\S/u, 'required').regex(filled, replaceHint);

export function parseTaskInput<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  throw new TaskInputError(
    result.error.issues.map((issue) => ({
      path:
        issue.path
          .map((key, i) =>
            typeof key === 'number' ? '[' + key + ']' : (i ? '.' : '') + String(key),
          )
          .join('') || '$',
      code: issue.code,
      message: issue.message,
      ...(issue.code === 'invalid_value' ? { allowed: issue.values } : {}),
    })),
  );
}

export function correctionEnvelope(parsed: ParsedArguments, error: TaskInputError) {
  const runId = String(parsed.flags.get('run'));
  const argv = ['repoctopus', ...parsed.command];
  for (const [name, value] of parsed.flags) {
    if (
      ![
        'workspace',
        'run',
        'runner',
        'shape-file',
        'candidate-file',
        'task-result',
        'host-capabilities',
        'skill-reference-host',
        'language',
        'auto',
        'json',
        'response-file',
        'evidence-attempt',
        'intent',
        'policy',
      ].includes(name)
    )
      continue;
    argv.push('--' + name);
    if (value !== true) argv.push(value);
  }
  const instruction =
    'Correct the listed fields in the same file. Preserve valid entries and bindings. Resubmit once without claiming again.';
  return {
    ...failureEnvelope(parsed.command.join(' '), error),
    runId,
    result: {
      status: 'needs-correction',
      errors: error.fields,
      hostStep: { kind: 'correct', instruction, argv },
    },
    nextActions: [instruction],
  };
}
