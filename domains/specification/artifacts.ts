import type {
  PlanningArtifactSnapshot,
  SpecificationArtifact,
  SpecificationChange,
  SpecificationValidation,
} from './types.js';

export interface PlanningMode {
  mode?: 'full' | 'hotfix';
  userSelected?: boolean;
  specBehaviorChanged?: boolean;
}

// Persisted two-artifact Runs keep their original Shape. Creation uses spec-driven only.
export function selectPlanningSchema(input: PlanningMode = {}) {
  if (input.mode === 'hotfix') {
    if (input.userSelected !== true || input.specBehaviorChanged !== false) {
      throw new Error(
        'Hotfix requires explicit user selection and confirmation of no spec-level behavior changes. Reconfirm scope before continuing the historical Run.',
      );
    }
    return 'quick-fix';
  }
  return 'spec-driven';
}

const proposal = { id: 'proposal', kind: 'proposal' } as const;
const tasks = { id: 'tasks', kind: 'tasks' } as const;
const full = [
  proposal,
  { id: 'specs', kind: 'delta-specs' },
  { id: 'design', kind: 'design' },
  tasks,
] as const;
const quickFix = [proposal, tasks] as const;

export function planningArtifactsForSchema(schemaName: string = 'spec-driven') {
  // Preserve four-artifact custom schemas. Only quick-fix opts into two.
  return schemaName === 'quick-fix' ? quickFix : full;
}

export function assertPlanningArtifacts(
  schemaName: string | undefined,
  artifacts: readonly Pick<SpecificationArtifact, 'id' | 'kind'>[],
): void {
  const required = planningArtifactsForSchema(schemaName);
  if (
    artifacts.length !== required.length ||
    required.some(
      ({ id, kind }) => !artifacts.some((artifact) => artifact.id === id && artifact.kind === kind),
    )
  ) {
    throw new Error(
      `Specification planning requires exactly ${required.length === 2 ? 'two' : 'four'} planning artifacts for ${schemaName ?? 'spec-driven'}`,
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
  if (
    schemaName === 'quick-fix' &&
    (change.affectedCapabilities.length || change.retiredCapabilities.length)
  ) {
    throw new Error(
      'quick-fix cannot change capabilities. Reconfirm scope before switching to spec-driven.',
    );
  }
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
