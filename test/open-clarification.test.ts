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
    'openspec/changes/catalog/specs/items/spec.md:12',
    'C:\\repo\\openspec\\changes\\catalog\\design.md#Decision',
    'proposal.md',
    './specs/items/spec.md',
  ])('does not use a current draft as independent evidence: %s', (reference) => {
    const value = {
      ...base,
      mode: 'no-questions',
      facts: [{ reference, finding: 'Draft records the filter.' }],
    };
    expect(() => parseOpenClarification(value, 'catalog')).toThrow(/independent source/u);
  });
  it.each([
    'Original user request, paragraph 2',
    'PRD: catalog export §3',
    'src/catalog.mjs:8',
    'docs/design.md#catalog',
    'openspec/specs/catalog/spec.md',
    'openspec/changes/older-change/proposal.md',
  ])('preserves independent authorities: %s', (reference) => {
    const value = {
      ...base,
      mode: 'no-questions',
      facts: [{ reference, finding: 'Export only records with status active.' }],
    };
    expect(parseOpenClarification(value, 'catalog')).toEqual(value);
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
