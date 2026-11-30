import { describe, expect, it } from 'vitest';
import { presentPlanningReview } from '../domains/change-lifecycle/planning-review.js';
import type {
  PlanningArtifactSnapshot,
  PlanningReviewDocument,
} from '../domains/specification/types.js';

const digest = (digit: string) => `sha256:${digit.repeat(64)}` as const;
const directory = '/Workspace for review/changes/sample';
const artifact = (kind: PlanningArtifactSnapshot['kind']): PlanningArtifactSnapshot => ({
  id: kind,
  kind,
  digest: digest('a'),
});
const doc = (
  kind: PlanningArtifactSnapshot['kind'],
  path: string,
  digit: string,
): PlanningReviewDocument => ({
  kind,
  artifactId: kind,
  path,
  absolutePath: directory + '/' + path,
  summary: `Contents of ${path}`,
  digest: digest(digit),
});

describe('planning approval presentation', () => {
  it('links every current delta and distinguishes per-document changes from the approved Open baseline', () => {
    const current = [
      doc('proposal', 'proposal.md', '1'),
      doc('design', 'design.md', '2'),
      doc('tasks', 'tasks.md', '3'),
      doc('delta-specs', 'specs/inventory/spec.md', '4'),
      doc('delta-specs', 'specs/pricing/spec.md', '5'),
      doc('delta-specs', 'specs/billing/spec.md', '6'),
    ];
    const open = current.slice(0, 5).map(({ path, digest }) => ({ path, digest }));
    open[4]!.digest = digest('b');
    open.push({ path: 'specs/retired/spec.md', digest: digest('7') });
    const review = presentPlanningReview(
      'design',
      ['proposal', 'design', 'tasks', 'delta-specs'].map((k) =>
        artifact(k as PlanningArtifactSnapshot['kind']),
      ),
      current,
      { documentBaseline: open },
    );
    expect(review.materials.documents.map((item) => item.changeSinceOpen)).toEqual([
      'unchanged',
      'unchanged',
      'unchanged',
      'unchanged',
      'changed',
      'added',
    ]);
    expect(review.materials.removedSinceOpen).toEqual(['specs/retired/spec.md']);
    for (const file of current) {
      expect(review.review).toContainEqual(
        expect.stringContaining(`[${file.path}](${encodeURI(file.absolutePath)})`),
      );
      expect(review.review).toContainEqual(expect.stringContaining(file.summary));
    }
  });
  it('keeps a confirmed business answer in the approval card and labels an official skip', () => {
    const clarification = {
      schemaVersion: 1,
      kind: 'open-clarification',
      mode: 'confirmed-answers',
      answers: [
        { question: 'How are conflicting events handled?', answer: 'Reject conflicting events.' },
      ],
    } as const;
    const presented = presentPlanningReview('open', [artifact('delta-specs')], [], {
      clarification: { ...clarification, answers: [...clarification.answers] },
    });
    expect(presented.review).toContainEqual(
      expect.stringContaining(
        'How are conflicting events handled? Answer: Reject conflicting events.',
      ),
    );
    expect(presented.review).toContainEqual(expect.stringContaining('delta-specs: skipped'));
  });
});
