import { VerifyRepairUnavailableError } from './verify-repair.js';

export interface VerificationReview {
  schemaVersion: 1;
  kind: 'verification-review';
  inputDigest: string;
  entries: readonly { acceptanceId: string; status: 'passed'; evidenceRef: string }[];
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
  for (const entry of value.entries) {
    if (
      !record(entry, ['acceptanceId', 'status', 'evidenceRef']) ||
      typeof entry.acceptanceId !== 'string'
    )
      throw new Error('Verify entries require acceptanceId, status and evidenceRef');
    const id = entry.acceptanceId;
    if (!remaining.delete(id)) {
      if (ids.includes(id)) throw new Error(`Verify duplicate acceptanceId: ${id}`);
      throw new Error('Verify entry is outside the approved acceptance criteria');
    }
    if (entry.status !== 'passed')
      throw new Error(
        `Verify requires a passed result for ${id}. Report failures or unknowns as blockers.`,
      );
    if (
      typeof entry.evidenceRef !== 'string' ||
      !entry.evidenceRef.trim() ||
      entry.evidenceRef.length > 512
    )
      throw new Error(`Verify requires a nonempty evidenceRef (max 512 characters) for ${id}`);
  }
  if (remaining.size)
    throw new Error(
      `Verify missing acceptanceId: ${[...remaining].slice(0, 8).join(', ')}. Complete the review on the same invocation.`,
    );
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
