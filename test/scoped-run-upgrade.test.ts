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
  // Reconstruct the actual pre-handoff catalog (80675e2a). Never mix today's
  // Git-only delivery, lifecycle and guide refresh descriptors into a historical source.
  const baseline = structuredClone(target);
  // Published snapshots predate the implementation-independent contract digest.
  for (const plugin of baseline.plugins) delete plugin.contractDigest;
  for (const [id, codeDigest, descriptorDigest] of [
    // These plugins also changed after v1.2.0. Pin the original identities from the tagged catalog.
    // The legacy source predates batched archive probes. Its Git identities
    // must not be inherited from the currently installed providers.
    [
      'execution-workspace-git',
      'sha256:3cac63dca885215aee1721df5bcb986cecd56083d6352bee3cab920d3d9eca72',
      'sha256:f3f94596574838980dc235dd793c0f4113efb58e8e7d09bc22678d9cc5b72989',
    ],
    [
      'project-git',
      'sha256:02b6746cf24b12ce345f909f557daa04a070d61c678c09fddbb3d9aa1f6b1c54',
      'sha256:2e571d806b59bc6788431c85489f6da1de130bb43e3d9ddbaa8e9e35014d6b6b',
    ],
    // The registry includes the DSH adoption manifest, even for a CLI-only Run.
    [
      'skill-registry',
      'sha256:3af72da4067fc7ea68ad3fbde64b6f1c42fa4a15368a955d80dc6be2a16a517f',
      'sha256:6e26f6de5ec24b7a7660f93f0fb7f7d5472ecf0dc597743caa7e309c5ea86a36',
    ],
    [
      'action-manual',
      'sha256:1272b63d738fe89a81f05856b266e5fa2d9c5c6f7acd47dc65a4b5cf5eded5df',
      'sha256:fce7a13eeb9c91ccfc0811f191959e04581522499495b97e097d10bf52a74571',
    ],
    [
      'action-work-contributors',
      'sha256:c859197d8c1cf28951720f41da832a853d5a79a6f1aaf6aa1bc576c0f96ef9ab',
      'sha256:c40f1ccbda2989bf687a620cb7add3a01b0e98dccae027759146caf117059db7',
    ],
    [
      'evidence-coordinator',
      'sha256:f0e4b5c1e02f9fcf5be8382f3bd8aab58cad866d49d15026d10b76062096a67e',
      'sha256:0653fdcb2cf76951bce5608b52dd3a62851ec9fbf9ef7a4cc20b7379342872d2',
    ],
    [
      'run-store-file',
      'sha256:864c5b3640b831d7f9f4623778717523e034cd6fab54ef362474e0f4aee9421e',
      'sha256:f6912a9888f305334565a6a74ae73b2c0a1857a67a3dce4a226d85b8aabf6e81',
    ],
    [
      'specification-command',
      'sha256:1d3e2ddb3e5a8d9d4ba7d01a9835447ec95da509c2efdad0ea18f45a27cb4c8e',
      'sha256:3f1d6744dae51eed7b9a7f2dfda5fe8a6075f2ea8db69675d48c310114fd7b47',
    ],
    [
      'specification-planning',
      'sha256:17dafc7f38ed43a5d710fd0fd3689079e3e26c2d2f2622a3d1fbcc6c55d4dd04',
      'sha256:bfd042d250c7b216a38862f9873325fc99f8e95cfe8247cad9e31b06f19bf9f0',
    ],
    [
      'work-execution-authority',
      'sha256:97b513f23f01f7fc898e254f23256476d88b179558a20ceb1a672f81fc35290c',
      'sha256:0b3419e1f1edbb58667739150f1e2042d2d33ef74736d5a32c9944398fbd1e7d',
    ],
    [
      'workflow-run-command',
      'sha256:9d90d6d08ed1b67a458641f601b0b5d2c6d96d4c74435a17bc0671d954bc30b3',
      'sha256:5b23b872ec8e834ff69c01d742b1f74de856ef3d4ce0f5d830d3f264bbae6a87',
    ],
    [
      'action-dispatcher',
      'sha256:a12c4b50d623b1182cf30377563676c1e51df9c614cec811a216d5fca5c6ec8a',
      'sha256:e8ba3bcd6a5aa7e57dbe8d87bb6d911ac50fed49f3769388d665bdefce93aa32',
    ],
    [
      'action-store-file',
      'sha256:aaa73ecb266cab0c44726a697b76f0fbf24522267ad13b1dd6e44f827fca4fed',
      'sha256:d15a77d80c984ddab1370f4b33ca13a845d9f83b2f1e7b93f5fb0b0b93f383e1',
    ],
    [
      'managed-work-executor',
      'sha256:d7d9ae5b1f05be253fa1fe633a5858a066513b78547c846abcd61b6d3dec71fe',
      'sha256:3ef416cfe770b046c9e198223278764f1847360fe65908b1c0f386b0cc32ad8d',
    ],
    [
      'specification-openspec',
      'sha256:518b408be2694f6111188c144a1fd15b6a8d08ed8c7fb83a386c72a2982daedb',
      'sha256:d441a9cb28c4154c1307f5d9225ca58b7eb1bf1f4542b9f15749ec002443c0c5',
    ],
    [
      'work-context-assembler',
      'sha256:a8f88582bb7f2ff5387014cf0d5b4a42775be94774d45efcc43953eeea50efec',
      'sha256:8008682e55e6636d5890c271a5e0013516a43ef3e6ee4b91a57a8724f156cf77',
    ],
    [
      'work-dispatcher',
      'sha256:8562934ba62d07a3c9baa096ab0a4586905527b34afbc0e7d7ea88740a460303',
      'sha256:63e4a78054bee0ce9ec2f4b423c620fe17656660554a0cea01baa3a3e38472c8',
    ],
    [
      'delivery-file',
      'sha256:96005ce053da1f1a4ed45e736a229ff3a6490bb354643843399a9939a3584ae2',
      'sha256:ab4068e2b0aed352ba1e78ae17a5e8ffb92bbea160ade6cd2bc216212c61aa61',
    ],
    [
      'lifecycle-definition-builtin',
      'sha256:70ae2beaae779762fa0a4a5ba02ada34ffb105ce746e77c17f7e9fee97f629b0',
      'sha256:059bbef82d8676992cb8fbdcc9f738065bfbb65b2e5ad8730a71b316aadcd76d',
    ],
    [
      'lifecycle-extension-builtin',
      'sha256:c1335bb8857efcfca3c9fd3d84a3de6e6b0394f2590e9b43df87b83a1309e5bd',
      'sha256:439dea1c035ba11ce0cd7e9ebf5cab988a0b1f5c5bb9fadda598c4c66eac24fa',
    ],
    [
      'lifecycle-validator-builtin',
      'sha256:f50912f9c57d85c43c9c2373b227a60dd44a6849bc35540070df468484155bc4',
      'sha256:5ef9ef744c25ea2936c17a5e2ff65d2ef30efbf315ff8e79c104e5da24f4f4fe',
    ],
    [
      'observation-delivery',
      'sha256:63ca70755ca394e960690f496dbd45cdc022dbc1291de8a43011787d95aaea61',
      'sha256:98bde106d20941e465458ec141890582c5cfcba0328394c05a5bc3acf32322b0',
    ],
    [
      'project-onboarding',
      'sha256:ef66d78dfd37c27f18623ee4ddd967f2b3dd81c4b9c1a089247acc87658ab13d',
      'sha256:2fd25391fdb8f6faddc5fdb37220e0fd428dec920ecdbade6462c51b0693beae',
    ],
    [
      'project-onboarding-command',
      'sha256:b226cbf9b5ade3bd20ee20b26e36726baad6d71ef7bc7f2f43c39f5a4b77e1ee',
      'sha256:c3c3de4880d9c2bbc09a0cb37ca4cf2cadd804cb8f28c91ee14ed28c49a42db0',
    ],
    [
      'skill-provider-lifecycle',
      'sha256:34f98679e6f7a0d12b6b51b45e3d0441c8864875f43c2404449613df392bcd67',
      'sha256:e742da8ad3d8577edb531b40338bfe6c10932a9203fcd8e0d290624cc920f268',
    ],
    [
      'workflow-runs',
      'sha256:b53716f4ab3eff05ad9fb5ddcf62ddba88e762cb62b47a90495338735dcd58da',
      'sha256:03b9c9d8da1187b117c7e576bc914481143423199e5079dbc5be2caac428ae32',
    ],
  ] as const) {
    Object.assign(baseline.plugins.find((p) => p.id === id)!, { codeDigest, descriptorDigest });
  }
  const source = structuredClone(baseline);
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
  const main = structuredClone(baseline);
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
  const mixed = structuredClone(state);
  const command = (catalog: typeof target) =>
    catalog.plugins.find((p) => p.id === 'project-onboarding-command')!;
  Object.assign(command(mixed.composition), command(target));
  expect(planRunUpgrade(mixed, target).kind).toBe('blocked');
  const different = structuredClone(target);
  different.plugins.find((p) => p.id === 'team-skill-composition')!.configDigest =
    'sha256:unreviewed';
  expect(planRunUpgrade(state, different).kind).toBe('blocked');
});
