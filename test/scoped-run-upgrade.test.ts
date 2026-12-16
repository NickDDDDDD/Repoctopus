import path from 'node:path';
import { expect, it } from 'vitest';
import { compositionIdentity } from '../app/boot/composition.js';
import { compileProjectComposition } from '../app/boot/project-composition.js';
import { loadProjectConfig } from '../platform/project-configuration/file-config.js';
import { createRepoctopusBuiltinCatalog } from '../plugins/builtin-catalog.js';
import { planRunUpgrade } from '../domains/runtime/run-upgrade.js';
import type { RunState } from '../domains/engine/types.js';

it('resumes the v1.1.0 coordinator only with its original catalog and configuration', async () => {
  const root = path.resolve(import.meta.dirname, '..');
  const target = compositionIdentity(
    compileProjectComposition(
      root,
      root,
      await loadProjectConfig(root),
      await createRepoctopusBuiltinCatalog(root),
    ),
  );
  // Both historical catalogs predate the Workspace guide refresh command.
  const beforeRefresh = structuredClone(target);
  Object.assign(beforeRefresh.plugins.find((p) => p.id === 'project-onboarding-command')!, {
    codeDigest: 'sha256:b226cbf9b5ade3bd20ee20b26e36726baad6d71ef7bc7f2f43c39f5a4b77e1ee',
    descriptorDigest: 'sha256:c3c3de4880d9c2bbc09a0cb37ca4cf2cadd804cb8f28c91ee14ed28c49a42db0',
  });
  const source = structuredClone(beforeRefresh);
  source.compositionDigest = ('sha256:' + '1'.repeat(64)) as `sha256:${string}`;
  // The optional Dignos command added support files to these two catalogs.
  Object.assign(source.plugins.find((p) => p.id === 'project-onboarding')!, {
    codeDigest: 'sha256:844ff521970bae6816853923f2636c6b7eb1f233777e070c0919471858d3a6f2',
    descriptorDigest: 'sha256:6283beca3c3e1b582ecd5720f6fa411640c43ed7ece85b22b81d3ab925db281d',
  });
  Object.assign(source.plugins.find((p) => p.id === 'skill-provider-lifecycle')!, {
    codeDigest: 'sha256:6382400c99978aff4bd0773e3810c70bd57cea238b4cc2bad0eed67f3d3cf85a',
    descriptorDigest: 'sha256:d2bac159224234d111121526b4882f4e7bfde116f012e0e6e4ebc419cfb98d37',
  });
  const previous = structuredClone(source);
  Object.assign(previous.plugins.find((p) => p.id === 'workflow-runs')!, {
    codeDigest: 'sha256:b39fc9b509cc01e266ff380fa3fb4cc25716166a80c7bfa2694d163cf4576a3f',
    descriptorDigest: 'sha256:99973557b9d3653d0688532686503a4ce9a7450fa81c2ca813509517a9e0dc76',
  });
  const main = structuredClone(beforeRefresh);
  Object.assign(main.plugins.find((p) => p.id === 'project-onboarding')!, {
    codeDigest: 'sha256:ef66d78dfd37c27f18623ee4ddd967f2b3dd81c4b9c1a089247acc87658ab13d',
    descriptorDigest: 'sha256:2fd25391fdb8f6faddc5fdb37220e0fd428dec920ecdbade6462c51b0693beae',
  });
  Object.assign(
    main.plugins.find((p) => p.id === 'workflow-runs')!,
    previous.plugins.find((p) => p.id === 'workflow-runs'),
  );
  main.compositionDigest = source.compositionDigest;
  expect(planRunUpgrade({ status: 'running', composition: main } as RunState, target).kind).toBe(
    'compatible',
  );
  expect(
    planRunUpgrade({ status: 'running', composition: previous } as RunState, target).kind,
  ).toBe('compatible');
  // Public v1.1.0 used the original coordinator and its declared predecessor.
  const coordinator = source.plugins.find((p) => p.id === 'workflow-runs')!;
  Object.assign(coordinator, {
    codeDigest: 'sha256:7e145c099aa69f79ec41092f78e1379fcb284c6418ae8380b73c0ebcfc662274',
    descriptorDigest: 'sha256:aac57958d83edd087680eeb16afcbde0ca34a8d366111bd33cd1541d4eb9f2f6',
    compatibleImplementations: [
      {
        codeDigest: 'sha256:5cec3c3022b3f17125739492a4b823b4d22c87d0601f96effe554d99a6274455',
        descriptorDigest: 'sha256:b688e2f1af6be41b4eb522eb2c0e63bd7c411d4ec12d2bd93bf64a41d9395818',
      },
    ],
  });
  const state = { status: 'running', composition: source } as RunState;
  expect(planRunUpgrade(state, target).kind).toBe('compatible');
  for (const field of ['codeDigest', 'descriptorDigest', 'configDigest'] as const) {
    const altered = structuredClone(state);
    altered.composition.plugins.find((p) => p.id === 'workflow-runs')![field] = 'sha256:unreviewed';
    expect(planRunUpgrade(altered, target).kind).toBe('blocked');
  }
  const different = structuredClone(target);
  different.plugins.find((p) => p.id === 'team-skill-composition')!.configDigest =
    'sha256:unreviewed';
  expect(planRunUpgrade(state, different).kind).toBe('blocked');
});
