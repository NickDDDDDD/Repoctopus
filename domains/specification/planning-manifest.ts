import { createHash } from 'node:crypto';

import { canonicalJson } from '../workflow-contract/canonical.js';
import type {
  PlanningSpecificationRoot,
  SpecificationChange,
  SpecificationPlanningManifest,
  SpecificationSchemaInstructions,
} from './types.js';
import { assertPlanningArtifacts, normalizePlanningArtifacts } from './artifacts.js';

function sha256(value: unknown): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(canonicalJson(value)).digest('hex')}`;
}

export function createSpecificationPlanningManifest(input: {
  change: SpecificationChange;
  specificationRoot: PlanningSpecificationRoot;
  schema: SpecificationSchemaInstructions;
}): SpecificationPlanningManifest {
  if (canonicalJson(input.change.provider) !== canonicalJson(input.schema.provider)) {
    throw new Error('Planning manifest Provider and schema identities do not match');
  }
  if (
    input.change.schemaName !== undefined &&
    input.change.schemaName !== input.schema.schemaName
  ) {
    throw new Error('Planning manifest change and instructions resolved to different schemas');
  }
  normalizePlanningArtifacts(input.change, input.schema.schemaName);
  assertPlanningArtifacts(input.schema.schemaName, input.schema.artifacts);
  const artifacts = input.change.artifacts.filter((artifact) => artifact.kind !== 'verification');
  const change = structuredClone(input.change);
  change.artifacts = [...artifacts].sort((left, right) => left.kind.localeCompare(right.kind));
  change.affectedCapabilities = [...new Set(change.affectedCapabilities)].sort();
  change.retiredCapabilities = [...new Set(change.retiredCapabilities)].sort();
  const stable = {
    schemaVersion: 1 as const,
    kind: 'SpecificationPlanningManifest' as const,
    change,
    specificationRoot: structuredClone(input.specificationRoot),
    schema: structuredClone(input.schema),
  };
  // Package versions and authoring text are not part of the approved change.
  const { id, protocolVersion } = change.provider;
  const semanticDigest = sha256({
    change: { ...change, provider: { id, protocolVersion } },
    specificationRoot: stable.specificationRoot,
    schemaName: stable.schema.schemaName,
    artifacts: stable.schema.artifacts.map(({ id, kind }) => ({ id, kind })),
  });
  return { ...stable, semanticDigest };
}

export function assertSpecificationPlanningManifest(manifest: SpecificationPlanningManifest): void {
  const expected = createSpecificationPlanningManifest(manifest);
  if (
    manifest.semanticDigest !== expected.semanticDigest ||
    canonicalJson(manifest) !== canonicalJson(expected)
  ) {
    throw new Error('Specification planning manifest semantic digest is invalid');
  }
}
