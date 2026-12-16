import { describe, expect, it } from 'vitest';
import {
  assertVerificationReview,
  assertAttributableFailure,
} from '../domains/change-lifecycle/verification-review.js';

const digest = 'sha256:' + '1'.repeat(64);
const entries = ['a', 'b'].map((acceptanceId) => ({
  acceptanceId,
  status: 'passed',
  evidenceRef: 'check:' + acceptanceId,
}));
const review = { schemaVersion: 1, kind: 'verification-review', inputDigest: digest, entries };
describe('final integration review', () => {
  it('requires the exact set and accepts evidence shared by distinct behaviors', () => {
    expect(() => assertVerificationReview(review, digest, ['b', 'a'])).not.toThrow();
  });
  it.each([
    [{ ...review, inputDigest: 'old' }, /stale inputDigest/],
    [{ ...review, entries: entries.slice(0, 1) }, /missing.*b/],
    [{ ...review, entries: [entries[0], entries[0]] }, /duplicate.*a/],
    [
      { ...review, entries: [{ ...entries[0], evidenceRef: ' ' }, entries[1]] },
      /evidenceRef.*for a/,
    ],
  ] as const)('identifies the correction for the same Verify invocation %#', (invalid, reason) => {
    expect(() => assertVerificationReview(invalid, digest, ['a', 'b'])).toThrow(reason);
  });

  it.each([
    undefined,
    { ...review, inputDigest: 'old' },
    { ...review, entries: entries.slice(1) },
    { ...review, entries: [entries[0], entries[0]] },
    { ...review, entries: [...entries, { ...entries[0], acceptanceId: 'x' }] },
    ...['unknown', 'failed'].map((status) => ({
      ...review,
      entries: entries.map((e) => ({ ...e, status })),
    })),
    { ...review, entries: entries.map((e) => ({ ...e, evidenceRef: ' ' })) },
  ])('rejects an incomplete or stale review %#', (value) => {
    expect(() => assertVerificationReview(value, digest, ['a', 'b'])).toThrow(/Verify/);
  });
  it('blocks an unlocalized global failure while allowing an individually scoped check', () => {
    const failed = [{ nodeId: 'global', required: true, status: 'failed' }];
    const local = { nodeId: 'local', required: true, status: 'failed' };
    expect(() =>
      assertAttributableFailure(2, [local, ...failed], [{ id: 'global', covers: ['*'] }]),
    ).toThrow(/global/);
    expect(() =>
      assertAttributableFailure(
        2,
        [local, { nodeId: 'global', required: true, status: 'blocked' }],
        [{ id: 'global', covers: ['*'] }],
      ),
    ).not.toThrow();
    expect(() => assertAttributableFailure(4, failed, [{ id: 'global', covers: ['*'] }])).toThrow(
      /global/,
    );
    expect(() =>
      assertAttributableFailure(4, failed, [{ id: 'global', covers: ['task:a'] }]),
    ).not.toThrow();
    expect(() =>
      assertAttributableFailure(1, failed, [{ id: 'global', covers: ['*'] }]),
    ).not.toThrow();
  });
});
