import { describe, expect, it } from 'vitest';
import { parseOpenClarification } from '../domains/change-lifecycle/open-clarification.js';

describe('Open clarification evidence', () => {
  const base = { schemaVersion: 1, kind: 'open-clarification' };
  it.each([
    {
      ...base,
      mode: 'no-questions',
      facts: [
        { reference: 'src/parser.ts', finding: 'Only the first byte-order mark is stripped.' },
      ],
    },
    {
      ...base,
      mode: 'confirmed-answers',
      answers: [
        {
          question: 'How should duplicate events with conflicting payloads be handled?',
          answer: 'Reject them.',
        },
      ],
    },
  ])('preserves actual decision material', (result) => {
    expect(parseOpenClarification(result)).toEqual(result);
  });
  it.each([
    undefined,
    {},
    { ...base, mode: 'no-questions', facts: [] },
    { ...base, mode: 'no-questions', facts: [{ reference: ' ', finding: 'done' }] },
    { ...base, mode: 'confirmed-answers', answers: [{ question: 'What happens?' }] },
  ])('rejects absent or incomplete evidence', (result) => {
    expect(() => parseOpenClarification(result)).toThrow(/Open clarification/i);
  });
});
