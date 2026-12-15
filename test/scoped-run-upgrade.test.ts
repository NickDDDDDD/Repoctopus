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
  const source = structuredClone(target);
  source.compositionDigest = ('sha256:' + '1'.repeat(64)) as `sha256:${string}`;
  const previous = structuredClone(source);
  Object.assign(previous.plugins.find((p) => p.id === 'workflow-runs')!, {
    codeDigest: 'sha256:b39fc9b509cc01e266ff380fa3fb4cc25716166a80c7bfa2694d163cf4576a3f',
    descriptorDigest: 'sha256:99973557b9d3653d0688532686503a4ce9a7450fa81c2ca813509517a9e0dc76',
  });
  expect(
    planRunUpgrade({ status: 'running', composition: previous } as RunState, target).kind,
  ).toBe('compatible');
  // v1.1.0 changed the Skill and MCP services. Its coordinator is the only
  // implementation replaced by this upgrade.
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
