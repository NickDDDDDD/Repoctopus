import type { SpecificationTask } from '../specification/types.js';
import { approvedAcceptanceSet } from './acceptance-coverage.js';

export interface TaskCandidate {
  checks: readonly CandidateCheck[];
  implementationRunnerId?: string;
  commits: readonly { repositoryId: string; head: string }[];
  taskIds: readonly string[];
}

export interface CandidateCheck {
  name: string;
  result: 'passed' | 'failed' | 'unknown';
  note: string;
  acceptanceIds: readonly string[];
  reuseReason?: string;
}

export interface TaskRework {
  attemptId?: string;
  reason: string;
  commits: TaskCandidate['commits'];
  reusableChecks: readonly CandidateCheck[];
}

function text(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.trim() === value;
}

export function assertTaskReviewer(required: boolean, candidate: TaskCandidate, runnerId?: string) {
  if (
    required &&
    (!text(candidate.implementationRunnerId) ||
      !text(runnerId) ||
      runnerId === candidate.implementationRunnerId)
  )
    throw new Error(
      'Shape requires an independent Verify runner distinct from implementationRunnerId',
    );
}

// A single check may exercise several criteria. Verify still decides each criterion once.
export function assertCandidateChecks(
  tasks: readonly SpecificationTask[],
  candidate: TaskCandidate,
  reusable: readonly CandidateCheck[] = [],
  independent = false,
) {
  const { acceptanceCriteria } = approvedAcceptanceSet(tasks);
  const approved = new Set<string>(acceptanceCriteria.map((c) => c.acceptanceId));
  const missing = new Set(approved);
  const names = new Set<string>();
  const errors: string[] = [];
  const checks: readonly CandidateCheck[] = Array.isArray(candidate.checks) ? candidate.checks : [];
  if (
    (independent || candidate.implementationRunnerId !== undefined) &&
    !text(candidate.implementationRunnerId)
  )
    errors.push('Provide candidate.implementationRunnerId for independent review');
  if (!checks.length) errors.push('Provide candidate.checks');
  for (const [index, check] of checks.entries()) {
    const path = 'candidate.checks[' + index + ']';
    if (!text(check?.name) || check.name.length > 512 || names.has(check.name)) {
      errors.push(path + ' requires a unique check name (max 512 characters)');
      continue;
    }
    names.add(check.name);
    if (check.result !== 'passed' || !text(check.note))
      errors.push(path + ' requires a passed result and an observation in note');
    if (
      !Array.isArray(check.acceptanceIds) ||
      !check.acceptanceIds.length ||
      new Set(check.acceptanceIds).size !== check.acceptanceIds.length ||
      check.acceptanceIds.some((id: string) => !approved.has(id))
    ) {
      errors.push(path + ' requires unique approved acceptanceIds');
      continue;
    }
    if (check.reuseReason !== undefined) {
      const prior = reusable.find((item) => item.name === check.name);
      if (
        !text(check.reuseReason) ||
        prior?.result !== 'passed' ||
        prior.note !== check.note ||
        prior.acceptanceIds.length !== check.acceptanceIds.length ||
        prior.acceptanceIds.some((id) => !check.acceptanceIds.includes(id))
      )
        errors.push(path + ' requires an unchanged eligible check and reuseReason');
    }
    check.acceptanceIds.forEach((id: string) => missing.delete(id));
  }
  if (missing.size) errors.push('Missing acceptanceIds ' + [...missing].join(', '));
  if (errors.length) throw new Error(errors.join('. '));
}
