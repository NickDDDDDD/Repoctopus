// Construct v4 records only for standalone evidence and history reader tests.
import type { VerificationInput } from '../../domains/change-lifecycle/verification-input.js';
import { createHash } from 'node:crypto';

import type { EvidenceFingerprint } from '../../domains/evidence/fingerprint.js';
import type { EvidenceExecutionPlan } from '../../domains/feedback/profile.js';
import type { SkillUsageSnapshot } from '../../domains/skill/types.js';
import type { SpecificationTask } from '../../domains/specification/types.js';
import { canonicalJson } from '../../domains/workflow-contract/canonical.js';
import { resolveAcceptanceCoverage } from '../../domains/change-lifecycle/acceptance-coverage.js';
import {
  createEvidenceDependencyRecord,
  evidenceDependencySetDigest,
} from '../../domains/evidence/dependencies.js';
import { evidenceInputDigest } from '../../domains/evidence/input-snapshot.js';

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

export function createVerificationInput(input: {
  runId: string;
  checkEpoch: number;
  candidateDigest?: `sha256:${string}`;
  tasks: readonly SpecificationTask[];
  fingerprint: EvidenceFingerprint;
  plan: EvidenceExecutionPlan;
  projectConfigDigest: `sha256:${string}`;
  compositionDigest: string;
  skills: readonly SkillUsageSnapshot[];
}): VerificationInput {
  const acceptance = resolveAcceptanceCoverage(input.tasks, input.plan);
  const stable = {
    schemaVersion: 4 as const,
    ...(input.candidateDigest ? { candidateDigest: input.candidateDigest } : {}),
    runId: input.runId,
    checkEpoch: input.checkEpoch,
    taskRevisions: input.tasks
      .map(({ taskId, taskRevision }) => ({ taskId, taskRevision }))
      .sort((left, right) => left.taskId.localeCompare(right.taskId)),
    ...acceptance,
    repositories: input.fingerprint.manifest.repositories
      .map((repository) => {
        if (!repository.repositoryId.trim() || !repository.head.trim() || !repository.tree.trim()) {
          throw new Error('Verification repository fingerprint is incomplete');
        }
        if (
          !/^sha256:[a-f0-9]{64}$/u.test(repository.inputPolicyDigest) ||
          !/^sha256:[a-f0-9]{64}$/u.test(repository.controlPlane.digest)
        ) {
          throw new Error('Verification repository input policy fingerprint is incomplete');
        }
        return {
          repositoryId: repository.repositoryId,
          commit: repository.head,
          tree: repository.tree,
          dirtyFilesDigest: sha256(repository.dirtyFiles),
          inputPolicyDigest: repository.inputPolicyDigest,
          controlPlaneInputDigest: repository.controlPlane.digest,
        };
      })
      .sort((left, right) => left.repositoryId.localeCompare(right.repositoryId)),
    projectConfigDigest: input.projectConfigDigest,
    compositionDigest: input.compositionDigest,
    skills: [...input.skills].sort((left, right) =>
      `${left.provider}\0${left.name}`.localeCompare(`${right.provider}\0${right.name}`),
    ),
    evidenceProfile: {
      id: input.plan.profileId,
      planDigest: sha256(input.plan),
      fingerprintDigest: input.fingerprint.digest,
    },
  };
  const { repositories: _provenance, ...semantic } = stable;
  void _provenance;
  const dependencies = verificationDependencies(input.fingerprint.digest);
  const digest = sha256({
    ...semantic,
    dependencySetDigest: evidenceDependencySetDigest(dependencies),
  });
  return {
    ...stable,
    digest,
    dependencies: createEvidenceDependencyRecord({
      subjectKind: 'verification-input',
      subjectId: digest,
      dependencies,
    }),
  };
}
