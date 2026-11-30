export type OpenClarification = { schemaVersion: 1; kind: 'open-clarification' } & (
  | { mode: 'confirmed-answers'; answers: { question: string; answer: string }[] }
  | { mode: 'no-questions'; facts: { reference: string; finding: string }[] }
);

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Open clarification requires an object');
  return value as Record<string, unknown>;
}

function entries(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 32)
    throw new Error('Open clarification requires 1–32 confirmed answers or checked facts');
  return value.map(record);
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 1024)
    throw new Error(`Open clarification requires 1–1024 characters for ${field}`);
  return value.trim();
}

export function parseOpenClarification(value: unknown): OpenClarification {
  const result = record(value);
  if (result.kind !== 'open-clarification' || result.schemaVersion !== 1)
    throw new Error('Open clarification requires a version 1 open-clarification result');
  const base = { schemaVersion: 1, kind: 'open-clarification' } as const;
  if (result.mode === 'confirmed-answers' && result.facts === undefined)
    return {
      ...base,
      mode: result.mode,
      answers: entries(result.answers).map((row) => ({
        question: text(row.question, 'question'),
        answer: text(row.answer, 'answer'),
      })),
    };
  if (result.mode === 'no-questions' && result.answers === undefined)
    return {
      ...base,
      mode: result.mode,
      facts: entries(result.facts).map((row) => ({
        reference: text(row.reference, 'reference'),
        finding: text(row.finding, 'finding'),
      })),
    };
  throw new Error(
    'Open clarification requires confirmed-answers or no-questions with referenced facts',
  );
}
