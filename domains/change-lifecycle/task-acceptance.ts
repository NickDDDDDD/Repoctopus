import type { SpecificationTask } from '../specification/types.js';
import { approvedAcceptanceSet } from './acceptance-coverage.js';

export interface TaskCandidate {
  summary?: string;
  checks: readonly CandidateCheck[];
  implementationRunnerId?: string;
  commits: readonly { repositoryId: string; head: string }[];
  taskIds: readonly string[];
}

export interface CandidateCheck {
  name: string;
  result: 'passed' | 'failed' | 'unknown' | 'not-run' | 'timeout';
  note: string;
  acceptanceIds: readonly string[];
  reuseReason?: string;
}

// Numbers are positions in the approved revision, never durable evidence identities.
export interface CandidateReport {
  summary?: string;
  implementationRunnerId?: string;
  checks?: readonly (Omit<CandidateCheck, 'acceptanceIds'> & { covers?: readonly number[] })[];
}

export function criteriaForReview(tasks: readonly SpecificationTask[]) {
  return tasks.flatMap((task) =>
    task.acceptanceCriteria.map(({ acceptanceId, text }) => ({
      taskId: task.taskId,
      acceptanceId,
      text,
    })),
  );
}

export function candidateFromReport(
  tasks: readonly SpecificationTask[],
  report: CandidateReport,
  commits: TaskCandidate['commits'],
): TaskCandidate {
  const criteria = criteriaForReview(tasks);
  return {
    commits,
    ...(report.summary ? { summary: report.summary } : {}),
    taskIds: tasks.map((task) => task.taskId),
    ...(report.implementationRunnerId !== undefined
      ? { implementationRunnerId: report.implementationRunnerId }
      : {}),
    checks: (report.checks ?? []).map(({ covers, ...check }) => {
      const positions = covers ?? [];
      if (
        (covers && !positions.length) ||
        positions.some((n) => !Number.isSafeInteger(n) || !criteria[n - 1])
      )
        throw new Error('Use covers to identify approved criteria by number');
      return { ...check, acceptanceIds: positions.map((n) => criteria[n - 1]!.acceptanceId) };
    }),
  };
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
  policy: 'report' | 'legacy-handoff' = 'report',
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
  const strict = policy === 'legacy-handoff';
  if (!Array.isArray(candidate.checks) || (strict && !checks.length))
    errors.push('Provide candidate.checks');
  if (candidate.summary !== undefined && !text(candidate.summary))
    errors.push('Provide an actual candidate summary');
  for (const [index, check] of checks.entries()) {
    const path = 'candidate.checks[' + index + ']';
    if (!text(check?.name) || check.name.length > 512 || names.has(check.name)) {
      errors.push(path + ' requires a unique check name (max 512 characters)');
      continue;
    }
    names.add(check.name);
    if (
      !['passed', 'failed', 'unknown', 'not-run', 'timeout'].includes(check.result) ||
      !text(check.note)
    )
      errors.push(path + ' requires a known result and an observation in note');
    if (strict && check.result !== 'passed')
      errors.push(path + ' requires a passed result for legacy handoff');
    if (
      !Array.isArray(check.acceptanceIds) ||
      (strict && !check.acceptanceIds.length) ||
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
        check.result !== 'passed' ||
        prior?.result !== 'passed' ||
        prior.note !== check.note ||
        prior.acceptanceIds.length !== check.acceptanceIds.length ||
        prior.acceptanceIds.some((id) => !check.acceptanceIds.includes(id))
      )
        errors.push(path + ' requires an unchanged eligible check and reuseReason');
    }
    check.acceptanceIds.forEach((id: string) => missing.delete(id));
  }
  if (strict && missing.size) errors.push('Missing acceptanceIds ' + [...missing].join(', '));
  if (errors.length) throw new Error(errors.join('. '));
}
