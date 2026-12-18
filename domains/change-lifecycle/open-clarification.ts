export type OpenClarification = { schemaVersion: 1; kind: 'open-clarification' } & (
  | { mode: 'confirmed-answers'; answers: { question: string; answer: string }[] }
  | { mode: 'no-questions'; facts: { reference: string; finding: string }[] }
);
