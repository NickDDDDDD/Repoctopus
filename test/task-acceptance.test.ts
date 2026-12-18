import { expect, it } from 'vitest';
import {
  assertCandidateChecks,
  assertTaskReviewer,
} from '../domains/change-lifecycle/task-acceptance.js';
import { assertVerificationReview } from '../domains/change-lifecycle/verification-review.js';
import { parseSpecificationTasks } from '../domains/specification/tasks.js';

const { tasks } = parseSpecificationTasks(
  'sample',
  '- [ ] 1.1 A\n  **Acceptance:** A works.\n- [ ] 1.2 B\n  **Acceptance:** B works.\n',
);
const checks = tasks.map(({ taskId, acceptanceCriteria }) => ({
  name: 'check-' + taskId,
  result: 'passed' as const,
  note: 'observed ' + taskId,
  acceptanceIds: acceptanceCriteria.map((c) => c.acceptanceId),
}));
const first = checks[0]!;
const candidate = {
  checks,
  commits: [{ repositoryId: 'app', head: 'a'.repeat(40) }],
  taskIds: ['1.1', '1.2'],
};

it('delegates missing, partial and unsuccessful observations to the reviewer', () => {
  for (const result of ['failed', 'not-run', 'unknown', 'timeout'] as const)
    assertCandidateChecks(tasks, {
      ...candidate,
      checks: [{ ...first, result, acceptanceIds: [] }],
    });
  assertCandidateChecks(tasks, { ...candidate, checks: [] });
  assertCandidateChecks(tasks, { ...candidate, checks: [first] });
});
it('checks require valid structure and actual references, not unique labels', () => {
  expect(() => assertCandidateChecks(tasks, candidate)).not.toThrow();
  for (const invalid of [
    [...checks, { ...first, name: '' }],
    [...checks, { ...first, name: 'other', acceptanceIds: ['unknown'] }],
    [{ ...first, note: '' }, ...checks.slice(1)],
    [
      { ...first, acceptanceIds: [...first.acceptanceIds, ...first.acceptanceIds] },
      ...checks.slice(1),
    ],
    [{ ...first, result: 'skipped' }, ...checks.slice(1)],
  ])
    expect(() =>
      assertCandidateChecks(tasks, { ...candidate, checks: invalid as typeof checks }, false),
    ).toThrow();
});

it('binds every review entry to a real covering check and lists all missing criteria', () => {
  const entries = checks.map((c) => ({
    acceptanceId: c.acceptanceIds[0]!,
    status: 'passed',
    evidenceRef: c.name,
  }));
  const ids = entries.map((e) => e.acceptanceId);
  const review = { schemaVersion: 1, kind: 'verification-review', inputDigest: 'digest', entries };
  expect(() => assertVerificationReview(review, 'digest', ids, checks)).not.toThrow();
  for (const evidenceRef of ['invented', checks[1]!.name])
    expect(() =>
      assertVerificationReview(
        { ...review, entries: [{ ...entries[0], evidenceRef }, entries[1]] },
        'digest',
        ids,
        checks,
      ),
    ).toThrow(/evidenceRef/);
  expect(() => assertVerificationReview({ ...review, entries: [] }, 'digest', ids, checks)).toThrow(
    ids.join(', '),
  );
});

it('lets Verify assess repeated labels, changed observations and reuse explanations', () => {
  const repeat = {
    ...first,
    result: 'failed' as const,
    reuseReason: 'Previously run against a different candidate',
  };
  expect(() =>
    assertCandidateChecks(tasks, { ...candidate, checks: [first, repeat] }),
  ).not.toThrow();
  expect(() =>
    assertCandidateChecks(tasks, { ...candidate, checks: [{ ...first, reuseReason: ' ' }] }),
  ).toThrow(/reuseReason/);
});

it('allows the same runner by default and refuses an absent or identical independent runner', () => {
  const declared = { ...candidate, implementationRunnerId: 'builder' };
  expect(() => assertTaskReviewer(false, declared, 'builder')).not.toThrow();
  expect(() => assertTaskReviewer(true, declared, 'reviewer')).not.toThrow();
  expect(() => assertTaskReviewer(true, declared, 'builder')).toThrow(/independent/);
  expect(() => assertTaskReviewer(true, declared)).toThrow(/independent/);
  expect(() => assertTaskReviewer(true, candidate, 'reviewer')).toThrow(/independent/);
});
