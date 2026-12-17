import { VerifyRepairUnavailableError } from './verify-repair.js';

export interface VerificationReview {
  schemaVersion: 1;
  kind: 'verification-review';
  inputDigest: string;
  entries: readonly ({ acceptanceId: string; status: 'passed' } & (
    | { reason: string }
    | { evidenceRef: string }
  ))[];
}

function record(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

// The packet binds the invocation. The digest separately binds the candidate being reviewed.
export function assertVerificationReview(
  value: unknown,
  digest: string,
  ids: readonly string[],
  checks?: readonly { name: string; result?: string; acceptanceIds: readonly string[] }[],
  policy: 'review' | 'legacy-handoff' = 'review',
): asserts value is VerificationReview {
  const remaining = new Set(ids);
  if (
    !record(value, ['schemaVersion', 'kind', 'inputDigest', 'entries']) ||
    value.schemaVersion !== 1 ||
    value.kind !== 'verification-review' ||
    !Array.isArray(value.entries) ||
    !remaining.size ||
    remaining.size !== ids.length
  )
    throw new Error(
      'Verify requires a verification-review for the current inputDigest with exactly one entry per approved acceptanceId',
    );
  if (value.inputDigest !== digest)
    throw new Error(
      'Verify received a stale inputDigest. Review the current change-inputs before resubmitting.',
    );
  const errors: string[] = [];
  for (const entry of value.entries) {
    if (
      (!record(entry, ['acceptanceId', 'status', 'evidenceRef']) &&
        !(policy === 'review' && checks && record(entry, ['acceptanceId', 'status', 'reason']))) ||
      typeof entry.acceptanceId !== 'string'
    ) {
      errors.push('Verify entries require acceptanceId, status and reason or evidenceRef');
      continue;
    }
    const id = entry.acceptanceId;
    if (!remaining.delete(id)) {
      errors.push(
        ids.includes(id)
          ? `Verify duplicate acceptanceId: ${id}`
          : 'Verify entry is outside the approved acceptance criteria',
      );
      continue;
    }
    if (entry.status !== 'passed')
      errors.push(
        `Verify requires a passed result for ${id}. Report failures or unknowns as blockers.`,
      );
    if ('reason' in entry) {
      if (
        typeof entry.reason !== 'string' ||
        !entry.reason.trim() ||
        entry.reason.trim() === '<actual-reason>'
      )
        errors.push('Verify requires a reason for ' + id);
      continue;
    }
    if (
      typeof entry.evidenceRef !== 'string' ||
      !entry.evidenceRef.trim() ||
      entry.evidenceRef.length > 512
    )
      errors.push(`Verify requires a nonempty evidenceRef (max 512 characters) for ${id}`);
    else if (
      checks &&
      !checks.some(
        (c) =>
          c.name === entry.evidenceRef &&
          (!c.result || c.result === 'passed') &&
          c.acceptanceIds.includes(id),
      )
    )
      errors.push(`Verify evidenceRef must name a candidate check covering ${id}`);
  }
  if (remaining.size)
    errors.push(
      `Verify missing acceptanceId: ${[...remaining].join(', ')}. Complete the review on the same invocation.`,
    );
  if (errors.length) throw new Error(errors.join(' '));
}

// A wildcard describes a gate on the entire candidate, not fault ownership.
export function assertAttributableFailure(
  packages: number,
  checks: readonly { nodeId: string; required: boolean; status: string }[],
  nodes: readonly { id: string; covers?: readonly string[] }[],
) {
  if (packages < 2) return;
  const global = new Set(nodes.filter((n) => n.covers?.includes('*')).map((n) => n.id));
  const failure = checks.find((c) => c.required && c.status === 'failed' && global.has(c.nodeId));
  if (failure) {
    throw new VerifyRepairUnavailableError(
      `global check ${failure.nodeId} failed. Inspect the failed Attempt, fix its input or localize coverage with task selectors, then resume this Run. Completed packages are preserved.`,
    );
  }
}
