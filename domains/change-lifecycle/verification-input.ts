import { createHash } from 'node:crypto';

import type { SkillUsageSnapshot } from '../skill/types.js';
import type {
  SpecificationAcceptanceCriterion,
  SpecificationTask,
} from '../specification/types.js';
import { canonicalJson } from '../workflow-contract/canonical.js';
import { approvedAcceptanceSet } from './acceptance-coverage.js';
import {
  createEvidenceDependencyRecord,
  assertEvidenceDependencyRecord,
  evidenceDependencySetDigest,
  type EvidenceDependencyRecord,
} from '../evidence/dependencies.js';
import { evidenceInputDigest } from '../evidence/input-snapshot.js';

export interface VerificationInput {
  schemaVersion: 4;
  candidateDigest?: `sha256:${string}`;
  runId: string;
  checkEpoch: number;
  taskRevisions: readonly { taskId: string; taskRevision: `sha256:${string}` }[];
  acceptanceCriteria: readonly SpecificationAcceptanceCriterion[];
  acceptanceSetHash: `sha256:${string}`;
  acceptanceCoverage: readonly {
    acceptanceId: `acceptance-${string}`;
    nodeIds: readonly string[];
  }[];
  repositories: readonly {
    repositoryId: string;
    commit: string;
    tree: string;
    dirtyFilesDigest: `sha256:${string}`;
    inputPolicyDigest: `sha256:${string}`;
    controlPlaneInputDigest: `sha256:${string}`;
  }[];
  projectConfigDigest: `sha256:${string}`;
  compositionDigest: string;
  skills: readonly SkillUsageSnapshot[];
  evidenceProfile: {
    id: string;
    planDigest: `sha256:${string}`;
    fingerprintDigest: string;
  };
  digest: `sha256:${string}`;
  dependencies: EvidenceDependencyRecord;
}

// A verifier decision binds approved work, not a synthetic machine test plan.
export type HostReviewInput = Pick<
  VerificationInput,
  | 'runId'
  | 'checkEpoch'
  | 'taskRevisions'
  | 'acceptanceCriteria'
  | 'acceptanceSetHash'
  | 'projectConfigDigest'
  | 'compositionDigest'
  | 'digest'
> & {
  schemaVersion: 'host-review-v1';
  candidateDigest: VerificationInput['digest'];
};
export type VerificationBinding = VerificationInput | HostReviewInput;

export function createHostReviewInput(input: {
  runId: string;
  checkEpoch: number;
  tasks: readonly SpecificationTask[];
  candidateDigest: VerificationInput['digest'];
  projectConfigDigest: VerificationInput['projectConfigDigest'];
  compositionDigest: string;
}): HostReviewInput {
  const { tasks, ...binding } = input;
  const facts = {
    ...binding,
    schemaVersion: 'host-review-v1' as const,
    taskRevisions: tasks.map(({ taskId, taskRevision }) => ({ taskId, taskRevision })),
    ...approvedAcceptanceSet(tasks),
  };
  return { ...facts, digest: sha256(facts) };
}

export function assertVerificationBinding(input: VerificationBinding) {
  if (input.schemaVersion !== 'host-review-v1') return assertVerificationInput(input);
  const { digest, ...facts } = input;
  if (!facts.candidateDigest || !facts.acceptanceCriteria.length || digest !== sha256(facts))
    throw new Error('Invalid host review binding');
}

function sha256(value: unknown): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(canonicalJson(value)).digest('hex')}`;
}

function verificationDependencies(fingerprintDigest: string) {
  return [
    {
      partition: 'implementation-content' as const,
      identity: evidenceInputDigest(fingerprintDigest),
    },
  ];
}

/** Validates persisted semantics independently of mutable Git audit provenance. */
export function assertVerificationInput(value: unknown): asserts value is VerificationInput {
  if (!value || typeof value !== 'object') throw new Error('Verification Input is required');
  const input = value as VerificationInput;
  if (input.schemaVersion !== 4) throw new Error('Unsupported Verification Input schemaVersion');
  if (
    !input.runId?.trim() ||
    !Number.isSafeInteger(input.checkEpoch) ||
    input.checkEpoch < 0 ||
    !Array.isArray(input.taskRevisions) ||
    !Array.isArray(input.acceptanceCriteria) ||
    !Array.isArray(input.acceptanceCoverage) ||
    !Array.isArray(input.repositories) ||
    !Array.isArray(input.skills) ||
    !input.evidenceProfile?.id ||
    !input.evidenceProfile.fingerprintDigest
  )
    throw new Error('Invalid Verification Input facts');
  assertEvidenceDependencyRecord(input.dependencies, 'verification-input', input.digest);
  const expected = verificationDependencies(input.evidenceProfile.fingerprintDigest);
  if (
    canonicalJson(input.dependencies) !==
    canonicalJson(
      createEvidenceDependencyRecord({
        subjectKind: 'verification-input',
        subjectId: input.digest,
        dependencies: expected,
      }),
    )
  )
    throw new Error('Verification Input dependencies do not match its frozen inputs');
  const { digest, dependencies: _dependencies, repositories: _provenance, ...semantic } = input;
  void _dependencies;
  void _provenance;
  if (
    digest !== sha256({ ...semantic, dependencySetDigest: evidenceDependencySetDigest(expected) })
  )
    throw new Error('Verification Input identity does not match its facts and dependencies');
}
