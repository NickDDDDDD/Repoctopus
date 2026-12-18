import { evidenceNodeInputFixture, evidenceDependencyFixture } from './helpers/evidence-inputs.js';
import { describe, expect, it } from 'vitest';

import { createVerificationInput } from './helpers/historical-verification.js';
import { assertVerificationInput } from '../domains/change-lifecycle/verification-input.js';
import type { EvidenceFingerprint } from '../domains/evidence/fingerprint.js';
import type { EvidenceExecutionPlan } from '../domains/feedback/profile.js';
import type { SkillUsageSnapshot } from '../domains/skill/types.js';
import { parseSpecificationTasks } from '../domains/specification/tasks.js';

const digest = (character: string) => `sha256:${character.repeat(64)}` as const;
const tasks = parseSpecificationTasks(
  'verify-input',
  '- [x] 1.1 Build it.\n  **Acceptance:** The implementation works\n  **Requirements:** runtime#works\n',
).tasks;
const skill: SkillUsageSnapshot = {
  schemaVersion: 1,
  name: 'tdd',
  provider: 'matt-builtins',
  invocation: { modelInvocable: true, userInvocable: true },
  contentDigest: digest('s'),
  resourceManifestDigest: digest('r'),
};
const plan: EvidenceExecutionPlan = {
  schemaVersion: 1,
  profileId: 'verify',
  configDigest: digest('p'),
  nodes: [
    {
      id: 'test',
      type: 'command',
      repository: 'workspace',
      repositoryPath: '.',
      required: true,
      covers: ['*'],
      dependsOn: [],
      executable: 'npm',
      args: ['test'],
      cwd: '.',
      timeoutMs: 60_000,
      cache: false,
      zeroTests: 'blocking',
    },
  ],
  order: ['test'],
};
const fingerprint: EvidenceFingerprint = {
  algorithm: 'sha256',
  digest: 'fingerprint-1',
  manifest: {
    schemaVersion: 3,
    profileId: 'verify',
    sharedConfigDigest: 'shared-1',
    localConfigDigest: null,
    repositories: [
      {
        repositoryId: 'workspace',
        head: 'a'.repeat(40),
        tree: 'b'.repeat(40),
        dirtyFiles: [],
        inputPolicyDigest: digest('1'),
        controlPlane: { digest: digest('2'), files: [] },
      },
    ],
    tools: {},
    adapters: {},
    nodeInputs: [evidenceNodeInputFixture()],
    planningProjection: null,
    inputArtifactDigests: [],
  },
};

function create(overrides: Partial<Parameters<typeof createVerificationInput>[0]> = {}) {
  return createVerificationInput({
    runId: 'run-1',
    checkEpoch: 1,
    tasks,
    fingerprint,
    plan,
    projectConfigDigest: digest('c'),
    compositionDigest: digest('o'),
    skills: [skill],
    ...overrides,
  });
}

describe('Verification input', () => {
  it('rejects missing protocols, changed semantic facts and detached dependency records for historical records', () => {
    const input = create();
    const cases = [
      { ...input, schemaVersion: undefined },
      { ...input, dependencies: undefined },
      { ...input, projectConfigDigest: digest('a') },
      { ...input, evidenceProfile: { ...input.evidenceProfile, fingerprintDigest: 'other' } },
      { ...input, dependencies: evidenceDependencyFixture('verification-input', input.digest) },
    ];
    for (const value of cases) {
      expect(() => assertVerificationInput(value)).toThrow();
    }
    // Git audit coordinates are excluded from the semantic authorization identity.
    expect(() =>
      assertVerificationInput({
        ...input,
        repositories: input.repositories.map((repo) => ({ ...repo, commit: 'f'.repeat(40) })),
      }),
    ).not.toThrow();
  });
});
