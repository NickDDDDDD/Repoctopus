import { bootProjectComposition } from '../app/boot/bootstrap.js';
import { BUILTIN_CHANGE_LIFECYCLE_DEFINITION } from '../domains/change-lifecycle/definition.js';
import { temporaryDirectory, removeTemporaryDirectory } from './helpers/fixtures.js';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { compositionIdentity } from '../app/boot/composition.js';
import { compileProjectComposition } from '../app/boot/project-composition.js';
import { loadProjectConfig } from '../platform/project-configuration/file-config.js';
import { createRepoctopusBuiltinCatalog } from '../plugins/builtin-catalog.js';
import type { CompositionIdentitySnapshot } from '../domains/composition/types.js';
import type { RunState } from '../domains/engine/types.js';
import { planRunUpgrade, executionOrigin } from '../domains/runtime/run-upgrade.js';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../domains/workflow-contract/canonical.js';
import {
  reviewedHandoffSkills,
  upgradeBoundInstructions,
  reviewedDesignContributors,
} from '../domains/runtime/design-upgrade.js';
import {
  lifecycleContributorSnapshot,
  type LifecycleContributorSnapshot,
} from '../domains/change-lifecycle/contributors.js';
import { prepareChangeLifecycleDefinition } from '../domains/change-lifecycle/definition.js';
import { DESIGN_TARGET } from '../domains/runtime/upgrade-targets.js';

it('only upgrades the reviewed lifecycle definition, preserving the exact other contributors', async () => {
  const old = JSON.parse(
    await readFile(
      path.join(import.meta.dirname, 'fixtures/run-upgrades/0.1.10-contributors.json'),
      'utf8',
    ),
  ) as LifecycleContributorSnapshot;
  const digest = prepareChangeLifecycleDefinition().snapshot.digest;
  const next = lifecycleContributorSnapshot(
    old.contributors.map((c) =>
      c.kind === 'work' ? c : { ...c, codeDigest: digest, configDigest: digest },
    ),
  );
  expect(reviewedDesignContributors(old, next)).toBe(true);
  const tampered = structuredClone(old);
  tampered.contributors[0]!.version = 'unknown';
  expect(reviewedDesignContributors(tampered, next)).toBe(false);
  expect(
    reviewedDesignContributors(old, lifecycleContributorSnapshot(next.contributors.slice(1))),
  ).toBe(false);
});

it('accepts the installed default Skill composition for reviewed historical Runs only', async () => {
  const workspace = await temporaryDirectory();
  try {
    await writeFile(
      path.join(workspace, 'repoctopus.yaml'),
      `apiVersion: repoctopus/v1alpha1
kind: RepoctopusWorkspace
workspace:
  id: example
  repositoryId: example
repositories:
  - id: example
    path: .
composition:
  plugins: []
`,
    );
    const app = await bootProjectComposition(root, workspace);
    try {
      const source = 'sha256:aa6a83f9c18d40a19ba0b06e213d8d5abad45f3ae86c2e0bd62202a76da5ec8e';
      const {
        effectiveComposition: { digest: target },
        catalog,
      } = await app.context.teamSkillComposition.resolveComposition(
        BUILTIN_CHANGE_LIFECYCLE_DEFINITION,
      );
      expect(
        reviewedHandoffSkills(
          'sha256:fd7037ed9e5cf9ca652467843e8047a085d79f75bd391cff64fb98c3036389cb',
          target,
        ),
      ).toBe(true);
      expect(reviewedHandoffSkills(source, target)).toBe(true);
      expect(reviewedHandoffSkills(source, target + '0')).toBe(false);
      expect(reviewedHandoffSkills(source + '0', target)).toBe(false);
      const verify = catalog.get('repoctopus-verify-change')!.snapshot;
      const archive = catalog.get('repoctopus-archive-change')!.snapshot;
      const previous = [
        {
          ...verify,
          contentDigest:
            'sha256:ca19195c8d9b32eee8d2ef15c4d37fbca588e5ff6d1a7b9d0c3b6df8db8f991e' as const,
        },
        {
          ...archive,
          contentDigest:
            'sha256:b28acb2df6b221e86ad336b0be48fdc1d54c2680d34a67afebf674959c783b77' as const,
        },
      ];
      expect(upgradeBoundInstructions(source, previous, target, catalog)).toEqual([
        verify,
        archive,
      ]);
      expect(upgradeBoundInstructions(source, previous, target + '0', catalog)).toBeUndefined();
      for (const change of [
        { provider: 'custom' },
        { contentDigest: 'sha256:unreviewed' as const },
        { resourceManifestDigest: 'sha256:other' as const },
      ]) {
        expect(
          upgradeBoundInstructions(source, [{ ...previous[0]!, ...change }], target, catalog),
        ).toBeUndefined();
      }
    } finally {
      await app.close();
    }
  } finally {
    await removeTemporaryDirectory(workspace);
  }
});

const root = path.resolve(import.meta.dirname, '..');
const sample = JSON.parse(
  await readFile(path.join(import.meta.dirname, 'fixtures/run-upgrades/1.0.1.json'), 'utf8'),
) as {
  source: string;
  composition: CompositionIdentitySnapshot;
  frames: Array<RunState & { changeLifecycle: { wait?: string; completions: string[] } }>;
};
const current = compositionIdentity(
  compileProjectComposition(
    root,
    root,
    await loadProjectConfig(root),
    await createRepoctopusBuiltinCatalog(root),
  ),
);

it('retains the exact reviewed migration target for the published Design regression', () => {
  const plugins = current.plugins.map((plugin) => {
    const inspected: Partial<typeof plugin> = { ...plugin };
    delete inspected.configDigest;
    return inspected;
  });
  expect(createHash('sha256').update(canonicalJson(plugins)).digest('hex')).toBe(DESIGN_TARGET);
});
it('keeps review, execution and ambiguous publication boundaries from the public CLI', () => {
  expect(sample.source).toBe(
    'sha256:79d6f0fb422c18b5da9b5c1ebf54e3ad55d0b27183d9ec83ff3c970c4ce4d244',
  );
  const frames = sample.frames;
  expect([...new Set(frames.map((f) => f.changeLifecycle.phase))]).toEqual([
    'open',
    'design',
    'build',
    'verify',
    'archive',
  ]);
  expect(
    frames
      .filter((f) => f.changeLifecycle.wait === 'human-decision')
      .map((f) => f.changeLifecycle.phase),
  ).toEqual(['open', 'design']);
  expect(
    frames.some(
      (f) => f.changeLifecycle.completions.length === 1 && f.workExecution?.status === 'invoking',
    ),
  ).toBe(true);
  expect(
    frames.some(
      (f) =>
        f.changeLifecycle.currentWork?.kind === 'delivery.publish' &&
        f.workExecution?.status === 'unknown',
    ),
  ).toBe(true);
  expect(frames.at(-1)?.status).toBe('completed');
});
it('classifies every historical checkpoint against current code without substituting local configuration', () => {
  // Hold the original fixture configuration constant. Real config checks run in Windows E2E.
  const target = structuredClone(current);
  for (const plugin of target.plugins) {
    const original = sample.composition.plugins.find((p) => p.id === plugin.id);
    if (original) plugin.configDigest = original.configDigest;
  }
  for (const frame of sample.frames) {
    const state = { ...frame, composition: sample.composition };
    const before = structuredClone(state);
    expect(planRunUpgrade(state, target).kind, 'revision ' + state.stateVersion).toBe(
      state.status === 'completed' ? 'terminal' : 'compatible',
    );
    expect(executionOrigin(state)).toMatchObject({
      compositionDigest: sample.composition.compositionDigest,
      stateVersion: frame.stateVersion,
      workId: frame.changeLifecycle.currentWork?.workId ?? null,
      workAttempt: frame.workExecution?.attempt ?? null,
    });
    expect(state).toEqual(before);
  }
  const drift = target.plugins.find((p) => p.id === 'workflow-runs')!;
  drift.configDigest = 'sha256:unapproved';
  expect(
    planRunUpgrade({ ...sample.frames[0]!, composition: sample.composition }, target).kind,
  ).toBe('blocked');
});

it('keeps the task identity for an unrelated implementation and rechecks the next operation', () => {
  const frame = sample.frames.find((f) => f.changeLifecycle.phase === 'verify')!;
  const state: RunState = {
    ...frame,
    composition: current,
    changeLifecycle: { ...frame.changeLifecycle, protocol: 'tasks-v1' },
  };
  const changed = (authority: string) => {
    const target = structuredClone(current);
    const plugin = target.plugins.find((p) => p.authorities.includes(authority))!;
    plugin.codeDigest = ('sha256:' + 'd'.repeat(64)) as `sha256:${string}`;
    plugin.descriptorDigest = plugin.codeDigest;
    target.compositionDigest = plugin.codeDigest;
    return { target, plugin };
  };
  const { target, plugin } = changed('delivery-state-write');
  expect(planRunUpgrade(state, target)).toMatchObject({ kind: 'same' });
  expect(
    planRunUpgrade(
      { ...state, changeLifecycle: { ...state.changeLifecycle!, phase: 'archive' } },
      target,
    ).kind,
  ).toBe('blocked');
  expect(
    planRunUpgrade(
      { ...state, workExecution: { ...frame.workExecution!, status: 'unknown' } },
      target,
    ).kind,
  ).toBe('blocked');
  for (const authority of [
    'workflow-transition',
    'specification-authority',
    'evidence-gate',
    'action-adapter:manual',
    'work-execution-state',
    'run-store-write',
  ]) {
    expect(planRunUpgrade(state, changed(authority).target).kind, authority).toBe('blocked');
  }
  for (const patch of [{ configDigest: target.compositionDigest }, { version: '98.0.0' }]) {
    const inactive = structuredClone(target);
    Object.assign(inactive.plugins.find((p) => p.id === plugin.id)!, patch);
    expect(planRunUpgrade(state, inactive).kind).toBe('same');
    expect(
      planRunUpgrade(
        { ...state, changeLifecycle: { ...state.changeLifecycle!, phase: 'archive' } },
        inactive,
      ).kind,
    ).toBe('blocked');
  }
  const reordered = {
    ...current,
    compositionDigest: target.compositionDigest,
    plugins: [...current.plugins].reverse(),
  };
  expect(planRunUpgrade(state, reordered).kind).toBe('same');
  for (const patch of [
    { authorities: ['workflow-transition'] },
    { stateSchemas: { changed: '2' } },
    { contractDigest: target.compositionDigest },
  ]) {
    const drift = structuredClone(target);
    Object.assign(drift.plugins.find((p) => p.id === plugin.id)!, patch);
    expect(planRunUpgrade(state, drift).kind).toBe('blocked');
  }
  const unclassified = structuredClone(current);
  unclassified.compositionDigest = target.compositionDigest;
  expect(planRunUpgrade(state, unclassified).kind).toBe('blocked');
});
