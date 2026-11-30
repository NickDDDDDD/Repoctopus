import type { OpenClarification } from './open-clarification.js';
import type { PlanningArtifactSnapshot, PlanningReviewDocument } from '../specification/types.js';

export interface OpenReviewReference {
  documentBaseline?: Pick<PlanningReviewDocument, 'path' | 'digest'>[];
  clarification?: OpenClarification;
}

function documentLink(document: PlanningReviewDocument): string {
  const target = encodeURI(document.absolutePath.replaceAll('\\', '/'))
    .replaceAll('#', '%23')
    .replaceAll('?', '%3F')
    .replaceAll('(', '%28')
    .replaceAll(')', '%29');
  const label = document.path.replace(/[\\[\]]/gu, '\\$&');
  return `[${label}](${target})`;
}

export function presentPlanningReview(
  phase: 'open' | 'design',
  artifacts: readonly PlanningArtifactSnapshot[],
  current: readonly PlanningReviewDocument[],
  open?: OpenReviewReference,
) {
  const baseline =
    open?.documentBaseline &&
    new Map(open.documentBaseline.map((file) => [file.path, file.digest]));
  const documents = current.map((document) => {
    const previous = baseline?.get(document.path);
    const changeSinceOpen =
      phase === 'open'
        ? null
        : !baseline
          ? 'unknown'
          : !previous
            ? 'added'
            : previous === document.digest
              ? 'unchanged'
              : 'changed';
    return { ...document, changeSinceOpen };
  });
  const removedSinceOpen =
    phase === 'design' && baseline
      ? [...baseline.keys()].filter((path) => !current.some((file) => file.path === path))
      : [];
  const review = documents.map((document) => {
    const change = document.changeSinceOpen
      ? ` (${document.changeSinceOpen} since approved Open)`
      : '';
    return `${document.kind}${change}: ${documentLink(document)} — ${document.summary}`;
  });
  for (const artifact of artifacts) {
    if (!documents.some((file) => file.artifactId === artifact.id))
      review.push(`${artifact.kind}: skipped by the Provider; no document.`);
  }
  for (const path of removedSinceOpen) review.push(`Removed since approved Open: ${path}`);
  const clarification = phase === 'open' ? (open?.clarification ?? null) : null;
  if (phase === 'open') {
    if (clarification?.mode === 'confirmed-answers')
      for (const { question, answer } of clarification.answers)
        review.push(`Confirmed question: ${question} Answer: ${answer}`);
    else if (clarification?.mode === 'no-questions')
      for (const { reference, finding } of clarification.facts)
        review.push(`No further question: ${reference} — ${finding}`);
    else review.push('This historical Open outcome did not record clarification evidence.');
  }
  return {
    materials: { documents, removedSinceOpen, ...(phase === 'open' ? { clarification } : {}) },
    review,
  };
}
