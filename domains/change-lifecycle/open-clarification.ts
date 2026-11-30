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

/** A draft can record a choice, but cannot establish its independent authority. */
function isCurrentDraft(reference: string, changeId: string): boolean {
  const normalized = reference.trim().replaceAll('\\', '/').toLowerCase();
  const prefix = '/changes/' + changeId.toLowerCase() + '/';
  const full = '/' + normalized;
  const index = full.indexOf(prefix);
  const artifact = index < 0 ? normalized.replace(/^\.\//u, '') : full.slice(index + prefix.length);
  // A basename-only citation is ambiguous in Open Work. A repository-qualified
  // baseline such as docs/design.md or openspec/specs/catalog/spec.md remains usable.
  return /^(?:(?:proposal|design|tasks|spec)\.md|specs\/(?:[^/\s]+\/)+spec\.md)(?:$|[:#?\s)`>])/u.test(
    artifact,
  );
}

export function parseOpenClarification(value: unknown, changeId?: string): OpenClarification {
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
  if (result.mode === 'no-questions' && result.answers === undefined) {
    const facts = entries(result.facts).map((row) => ({
      reference: text(row.reference, 'reference'),
      finding: text(row.finding, 'finding'),
    }));
    const draft = changeId && facts.find((fact) => isCurrentDraft(fact.reference, changeId));
    if (draft)
      throw new Error(
        `Open clarification requires an independent source for every no-question fact. ${draft.reference} is a current planning document or an unqualified planning filename. Cite the user's explicit instruction, an external PRD, or existing code/configuration/spec evidence that resolves the choice. If the remaining behavior is unspecified, ask the user and return their confirmed answer in this invocation.`,
      );
    return { ...base, mode: result.mode, facts };
  }
  throw new Error(
    'Open clarification requires confirmed-answers or no-questions with referenced facts',
  );
}
