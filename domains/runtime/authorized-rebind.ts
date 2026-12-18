import { createHash } from 'node:crypto';
import type { ProjectReconciliation } from '../project/types.js';
import { canonicalJson } from '../workflow-contract/canonical.js';

function digest(value: unknown): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(canonicalJson(value)).digest('hex')}`;
}

export function projectReconciliationDigest(
  reconciliation: ProjectReconciliation,
): `sha256:${string}` {
  return digest(reconciliation);
}
