import type {
  PlanningArtifactSnapshot,
  SpecificationArtifact,
  SpecificationChange,
  SpecificationValidation,
} from './types.js';

export const PLANNING_ARTIFACTS = [
  { id: 'proposal', kind: 'proposal' },
  { id: 'specs', kind: 'delta-specs' },
  { id: 'design', kind: 'design' },
  { id: 'tasks', kind: 'tasks' },
] as const;

export function assertPlanningArtifacts(
  schemaName: string | undefined,
  artifacts: readonly Pick<SpecificationArtifact, 'id' | 'kind'>[],
): void {
  const required = PLANNING_ARTIFACTS;
  if (
    artifacts.length !== required.length ||
    required.some(
      ({ id, kind }) => !artifacts.some((artifact) => artifact.id === id && artifact.kind === kind),
    )
  ) {
    throw new Error(
      `Specification planning requires exactly four planning artifacts for ${schemaName ?? 'spec-driven'}`,
    );
  }
}

const SHA256_DIGEST = /^sha256:[a-f0-9]{64}$/u;

export function isSpecificationArtifactSatisfied(artifact: SpecificationArtifact): boolean {
  return (
    (artifact.status === 'ready' || artifact.status === 'skipped') &&
    typeof artifact.digest === 'string' &&
    SHA256_DIGEST.test(artifact.digest)
  );
}

export function normalizePlanningArtifacts(
  change: SpecificationChange,
  schemaName = change.schemaName,
): PlanningArtifactSnapshot[] {
  const planning = change.artifacts.filter((artifact) => artifact.kind !== 'verification');
  assertPlanningArtifacts(schemaName, planning);
  return planning
    .map((artifact) => {
      const { kind } = artifact;
      if (
        kind === 'verification' ||
        !isSpecificationArtifactSatisfied(artifact) ||
        (artifact.status === 'skipped' && kind !== 'delta-specs')
      ) {
        throw new Error(`Specification planning artifact is not satisfied: ${kind}`);
      }
      return { id: artifact.id, kind, digest: artifact.digest! };
    })
    .sort((left, right) => left.id.localeCompare(right.id));
}

export function assertSpecificationValidationConsistency(
  validation: SpecificationValidation,
): void {
  if (validation.valid && validation.diagnostics.some(({ severity }) => severity === 'error')) {
    throw new Error('Valid Specification validation contains an error diagnostic');
  }
}
