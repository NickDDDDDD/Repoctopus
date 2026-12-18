import { evidenceNodeInputFixture, evidenceDependencyFixture } from './helpers/evidence-inputs.js';
import { describe, expect, it } from 'vitest';

import {
  createVerificationInput,
  assertVerificationInput,
  rebaseVerificationInput,
} from '../domains/change-lifecycle/verification-input.js';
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
  it('rejects missing protocols, changed semantic facts and detached dependency records before rebase', () => {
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
      expect(() => rebaseVerificationInput(value as typeof input, 20)).toThrow();
    }
    expect(() => assertVerificationInput(rebaseVerificationInput(input, 20))).not.toThrow();
    // Git audit coordinates are excluded from the semantic authorization identity.
    expect(() =>
      assertVerificationInput({
        ...input,
        repositories: input.repositories.map((repo) => ({ ...repo, commit: 'f'.repeat(40) })),
      }),
    ).not.toThrow();
  });
  it('invalidates the input when policy or control-plane content changes', () => {
    const original = create();
    const repository = fingerprint.manifest.repositories[0]!;
    const changedPolicy = create({
      fingerprint: {
        ...fingerprint,
        digest: 'fingerprint-policy',
        manifest: {
          ...fingerprint.manifest,
          repositories: [{ ...repository, inputPolicyDigest: digest('3') }],
        },
      },
    });
    const changedControlPlane = create({
      fingerprint: {
        ...fingerprint,
        digest: 'fingerprint-control-plane',
        manifest: {
          ...fingerprint.manifest,
          repositories: [
            {
              ...repository,
              controlPlane: { ...repository.controlPlane, digest: digest('4') },
            },
          ],
        },
      },
    });

    expect(changedPolicy.digest).not.toBe(original.digest);
    expect(changedControlPlane.digest).not.toBe(original.digest);
  });

  it('rejects incomplete repository input policy fingerprints', () => {
    const repository = fingerprint.manifest.repositories[0]!;
    expect(() =>
      create({
        fingerprint: {
          ...fingerprint,
          manifest: {
            ...fingerprint.manifest,
            repositories: [{ ...repository, inputPolicyDigest: 'sha256:invalid' }],
          },
        },
      }),
    ).toThrow(/input policy fingerprint is incomplete/u);
  });

  it('freezes Task, repository, configuration, composition, Skill, and Evidence identities', () => {
    const input = create();
    expect(input).toMatchObject({
      schemaVersion: 4,
      taskRevisions: [{ taskId: '1.1', taskRevision: tasks[0]!.taskRevision }],
      acceptanceCriteria: [
        { taskId: '1.1', text: 'The implementation works', requirementRefs: ['runtime#works'] },
      ],
      acceptanceCoverage: [
        { acceptanceId: tasks[0]!.acceptanceCriteria[0]!.acceptanceId, nodeIds: ['test'] },
      ],
      repositories: [
        {
          repositoryId: 'workspace',
          commit: 'a'.repeat(40),
          tree: 'b'.repeat(40),
          inputPolicyDigest: digest('1'),
          controlPlaneInputDigest: digest('2'),
        },
      ],
      projectConfigDigest: digest('c'),
      compositionDigest: digest('o'),
      skills: [{ name: 'tdd', provider: 'matt-builtins' }],
      evidenceProfile: { id: 'verify', fingerprintDigest: 'fingerprint-1' },
    });
    expect(input.digest).toMatch(/^sha256:[a-f0-9]{64}$/u);
    expect(create().digest).toBe(input.digest);
  });

  it('fails closed when any required verification identity is missing or mismatched', () => {
    const pending = parseSpecificationTasks('verify-input', '- [ ] 1.1 Build it.\n').tasks;
    expect(() => create({ tasks: pending })).toThrow(/every approved Task/u);
    expect(() =>
      create({
        fingerprint: { ...fingerprint, manifest: { ...fingerprint.manifest, repositories: [] } },
      }),
    ).toThrow(/repository fingerprint/u);
    expect(() => create({ skills: [] })).toThrow(/bound Skills/u);
    expect(() => create({ plan: { ...plan, nodes: [], order: [] } })).toThrow(/has no nodes/u);
    expect(() =>
      create({
        plan: {
          ...plan,
          nodes: plan.nodes.map((node) => ({ ...node, covers: [] })),
        },
      }),
    ).toThrow(/does not cover Acceptance/u);
    expect(() =>
      create({
        plan: {
          ...plan,
          nodes: plan.nodes.map((node) => ({ ...node, covers: ['task:9.9'] })),
        },
      }),
    ).toThrow(/unknown Acceptance selector/u);
    expect(() =>
      create({
        plan: {
          ...plan,
          nodes: plan.nodes.map((node) => ({ ...node, required: false, covers: ['*'] })),
        },
      }),
    ).toThrow(/does not cover Acceptance/u);
    expect(() =>
      create({
        fingerprint: {
          ...fingerprint,
          manifest: { ...fingerprint.manifest, profileId: 'other' },
        },
      }),
    ).toThrow(/do not match/u);
  });
});
