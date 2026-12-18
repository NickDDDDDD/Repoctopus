import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { Context } from '@deepseek-ai/cordis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';

import { bootApp, AppBootError } from '../app/boot/boot.js';
import { compileComposition } from '../app/boot/composition.js';
import { PLUGIN_CONTRACT_VERSION, type BuiltinPluginRegistration } from '../app/boot/descriptor.js';
import { createRepoctopusBuiltinCatalog } from '../plugins/builtin-catalog.js';
import { normalizePlanningArtifacts } from '../domains/specification/artifacts.js';
import { OpenSpecProvider } from '../platform/specification/openspec-provider.js';
import { GitSpecificationCheckoutManager } from '../platform/git/specification-checkout.js';
import {
  OpenSpecProcess,
  type SpecificationProcessPort,
} from '../platform/specification/openspec-process.js';
import { Specification, type SpecificationRoot } from '../services/specification.js';
import { createPlanningSnapshot } from '../domains/specification/planning-approval.js';
import { assertSpecificationPlanningManifest } from '../domains/specification/planning-manifest.js';
import { SpecificationChangeMissingError } from '../domains/specification/types.js';
import {
  createEvidenceNodeInputSnapshot,
  evidenceInputDigest,
} from '../domains/evidence/input-snapshot.js';
import { DEFAULT_EVIDENCE_INPUT_POLICY } from '../domains/evidence/input-policy.js';
import { collectEvidenceInputFiles } from '../platform/git/evidence-input-snapshot.js';
import { removeTemporaryDirectory, temporaryDirectory } from './helpers/fixtures.js';

const productRoot = path.resolve(import.meta.dirname, '..');
const execFileAsync = promisify(execFile);
const cleanup: string[] = [];
afterEach(async () => Promise.all(cleanup.splice(0).map(removeTemporaryDirectory)));

async function write(relative: string, contents: string, root: string): Promise<void> {
  const file = path.join(root, ...relative.split('/'));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, contents);
}

async function commitFixture(root: string, message: string): Promise<void> {
  try {
    await execFileAsync('git', ['rev-parse', '--git-dir'], { cwd: root });
  } catch {
    await execFileAsync('git', ['init', '--initial-branch=main'], { cwd: root });
    await execFileAsync('git', ['config', 'user.name', 'Repoctopus Test'], { cwd: root });
    await execFileAsync('git', ['config', 'user.email', 'repoctopus@example.invalid'], {
      cwd: root,
    });
  }
  await execFileAsync('git', ['add', '.'], { cwd: root });
  await execFileAsync('git', ['commit', '-m', message], { cwd: root });
}

interface OpenSpecFixture {
  workspace: string;
  process: OpenSpecProcess;
  specificationRoot: SpecificationRoot;
}

async function openSpecFixture(valid = true): Promise<OpenSpecFixture> {
  const root = await temporaryDirectory('repoctopus-specification-');
  const data = await temporaryDirectory('repoctopus-openspec-data-');
  const config = await temporaryDirectory('repoctopus-openspec-config-');
  cleanup.push(root);
  cleanup.push(data);
  cleanup.push(config);
  await write('openspec/config.yaml', 'schema: spec-driven\n', root);
  await mkdir(path.join(root, 'openspec', 'changes', 'archive'), { recursive: true });
  await write('openspec/changes/sample/.openspec.yaml', 'schema: spec-driven\n', root);
  await write('.openspec-store/store.yaml', 'version: 1\nid: specification-test\n', root);
  await write(
    'openspec/stores/registry.yaml',
    stringify({
      version: 1,
      stores: {
        'specification-test': { backend: { type: 'git', local_path: root } },
      },
    }),
    data,
  );
  await write(
    'openspec/config.json',
    JSON.stringify({ defaultStore: 'must-not-override-explicit-store' }),
    config,
  );
  await write(
    'openspec/specs/demo/spec.md',
    `# Demo Specification

## Purpose
Define the stable demo behavior used to verify Specification Provider lifecycle operations.

## Requirements

### Requirement: Existing behavior
The system MUST preserve existing behavior.

#### Scenario: Existing action
- **WHEN** the existing action runs
- **THEN** it succeeds
`,
    root,
  );
  await write(
    'openspec/changes/sample/proposal.md',
    `# Change: sample

## Why
The fixture needs another behavior.

## What Changes
- Add another behavior.

## Capabilities
- \`demo\`: extend the demo capability.

## Impact
- Test fixture only.
`,
    root,
  );
  await write(
    'openspec/changes/sample/design.md',
    `# Design

## Context
The fixture extends one capability.

## Goals / Non-Goals

**Goals:**
- Add one requirement.

**Non-Goals:**
- Change runtime behavior.

## Decisions
Use the official OpenSpec lifecycle.
`,
    root,
  );
  await write(
    'openspec/changes/sample/tasks.md',
    '# Tasks\n\n- [x] 1.1 Complete fixture.\n  **Acceptance:** The fixture behavior is observable\n  **Requirements:** demo#existing-behavior\n',
    root,
  );
  await write(
    'openspec/changes/sample/specs/demo/spec.md',
    valid
      ? `# Spec Delta

## ADDED Requirements

### Requirement: Added behavior
The system MUST add behavior.

#### Scenario: Added action
- **WHEN** the new action runs
- **THEN** it succeeds
`
      : '# Spec Delta\n\n## ADDED Requirements\n\nMissing requirement structure.\n',
    root,
  );
  await commitFixture(root, 'fixture');
  return {
    workspace: root,
    process: new OpenSpecProcess(undefined, 60_000, 16 * 1024 * 1024, {
      XDG_DATA_HOME: data,
      XDG_CONFIG_HOME: config,
      OPENSPEC_NO_UPDATE_CHECK: '1',
      OPENSPEC_TELEMETRY: '0',
    }),
    specificationRoot: {
      schemaVersion: 1,
      kind: 'SpecificationRoot',
      storeId: 'specification-test',
      repositoryId: 'workspace',
    },
  };
}

describe('Specification authority', () => {
  it('binds reviewed closure to the actual approved files without requesting authoring instructions', async () => {
    const { workspace, process, specificationRoot } = await openSpecFixture();
    const context = new Context();
    await context.plugin(OpenSpecProvider, {
      workspaceRoot: workspace,
      process,
      specificationRoot,
    });
    try {
      const spec = context.specification;
      const manifest = await spec.planningManifest('sample');
      const validation = await spec.validate('sample', { strict: true });
      const approval = createPlanningSnapshot({
        ...manifest,
        buildStrategyDigest: `sha256:${'3'.repeat(64)}`,
        validation,
        changeBranch: {
          repositoryId: 'workspace',
          sourceBranch: 'spec/sample',
          targetBranch: 'main',
          remoteIdentity: 'example.org/team/workspace',
          remoteOid: 'a'.repeat(40),
        },
      });
      const file = path.join(workspace, 'openspec/changes/sample/design.md');
      const original = await readFile(file, 'utf8');
      await writeFile(file, original.replace(/\r?\n/gu, '\r\n') + '\r\n\r\n');
      const calls = vi.spyOn(process, 'execute');
      expect(await spec.matchesApprovedPlan!(approval)).toBe(true);
      const canonical = path.join(workspace, 'openspec/specs/demo/spec.md');
      const before = await readFile(canonical, 'utf8');
      await writeFile(
        canonical,
        before.replace('preserve existing behavior', 'change existing behavior'),
      );
      expect(await spec.canReuseProposal!(approval)).toBe(false);
      await writeFile(canonical, before);
      expect(await spec.canReuseProposal!(approval)).toBe(true);
      expect(
        await spec.canReuseProposal!({ ...approval, validationDigest: `sha256:${'0'.repeat(64)}` }),
      ).toBe(false);
      calls.mockClear();
      await writeFile(file, original + '\nChanged after Verify.\n');
      expect(await spec.matchesApprovedPlan!(approval)).toBe(false);
      expect(calls).not.toHaveBeenCalled();
      expect(await spec.canReuseProposal!(approval)).toBe(false);
      expect(calls.mock.calls.map(([args]) => args[0]).sort()).toEqual(['context', 'store']);
      calls.mockClear();
      await expect(
        spec.closeReviewed!(
          {
            changeId: 'sample',
            mergeFactsDigest: ('sha256:' + '1'.repeat(64)) as `sha256:${string}`,
            targetBaselineDigest: ('sha256:' + '2'.repeat(64)) as `sha256:${string}`,
            expectedSourceOid: 'a'.repeat(40),
          },
          approval,
        ),
      ).rejects.toThrow(/Reviewed OpenSpec inputs changed/);
      const commands = calls.mock.calls.map(([args]) => args[0]);
      expect(commands.sort()).toEqual(['context', 'show', 'status', 'store', 'validate']);
      expect(await spec.closureExecutionStarted('sample')).toBe(false);
    } finally {
      await context.fiber.dispose();
    }
  }, 30000);
  it('uses spec-driven for new changes and reads linked local preset guidance and lifecycle instructions only on request', async () => {
    const { workspace, process, specificationRoot } = await openSpecFixture();
    const context = new Context();
    await context.plugin(OpenSpecProvider, {
      workspaceRoot: workspace,
      specificationRoot,
      process,
    });
    const provider = context.specification;
    try {
      await write(
        'openspec/config.yaml',
        stringify({ schema: 'spec-driven', presets: [{ path: './team', use: ['review'] }] }),
        workspace,
      );
      await write(
        'openspec/team/presets/review.yaml',
        stringify({
          schema: 'spec-driven',
          rules: { proposal: ['Include the regression case'] },
          lifecycle: {
            actions: { review: { instructions: 'Run the team check' } },
            triggers: [{ on: 'change.apply.before', action: 'review', mode: 'auto' }],
          },
        }),
        workspace,
      );
      await expect(provider.createChange({ changeId: 'sample' })).rejects.toThrow(/already exists/);
      expect(await readdir(path.join(workspace, 'openspec'))).not.toContain('schemas');
      const full = await provider.createChange({ changeId: 'default-full' });
      expect(full.artifacts).toHaveLength(4);
      expect(full.artifacts[0]!.instruction).not.toContain('Include the regression case');
      await expect(
        provider.lifecycleActions!('default-full', 'change.apply.before'),
      ).resolves.toEqual([]);
      const linked = await provider.createChange({
        changeId: 'custom-full',
        localPreset: 'review',
      });
      expect(linked.artifacts[0]!.instruction).toContain('Include the regression case');
      await expect(
        provider.lifecycleActions!('custom-full', 'change.apply.before'),
      ).resolves.toEqual([{ id: 'review', mode: 'auto', instructions: 'Run the team check' }]);
      await expect(
        provider.createChange({ changeId: 'bad-preset', localPreset: 'unlinked' }),
      ).rejects.toThrow(/linked local/);
      await write(
        'openspec/config.yaml',
        stringify({
          presets: [
            { repo: 'https://invalid.example/preset.git', sha: 'a'.repeat(40), use: ['remote'] },
          ],
        }),
        workspace,
      );
      await expect(
        provider.createChange({ changeId: 'never-download', localPreset: 'remote' }),
      ).rejects.toThrow(/linked local/);
    } finally {
      await context.fiber.dispose();
    }
  }, 30000);
  it('resolves every current document including multiple deltas and refuses changed bytes', async () => {
    const fixture = await openSpecFixture();
    const context = new Context();
    await context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    try {
      const first = 'openspec/changes/sample/specs/demo/spec.md';
      const second = 'openspec/changes/sample/specs/another/spec.md';
      await write(
        'openspec/changes/sample/design.md',
        '# Design\n## Context\nBackground.\n## Decisions\n- Validate before dispatch.\n- Reuse the receipt.\n- Preserve authorization.\n## Risks / Trade-offs\nRetries.\n',
        fixture.workspace,
      );
      await write(
        second,
        (await readFile(path.join(fixture.workspace, first), 'utf8')).replaceAll(
          'Added behavior',
          'Second capability',
        ),
        fixture.workspace,
      );
      const change = await context.specification.inspect('sample');
      const artifacts = normalizePlanningArtifacts(change);
      const documents = await context.specification.reviewDocuments('sample', artifacts);
      expect(documents).toHaveLength(5);
      expect(documents.find((item) => item.kind === 'design')?.summary).toBe(
        'Validate before dispatch. Reuse the receipt. Preserve authorization.',
      );
      expect(documents).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: second,
            absolutePath: path.join(fixture.workspace, second),
            summary: expect.stringContaining('Second capability') as unknown,
          }),
          expect.objectContaining({
            path: first,
            summary: expect.stringContaining('Added behavior') as unknown,
          }),
        ]),
      );
      const task = documents.find((file) => file.kind === 'tasks')!;
      const original = await readFile(task.absolutePath, 'utf8');
      await write(
        task.path,
        original.replace('# Tasks', '# Tasks\n\nIncidental status note.'),
        fixture.workspace,
      );
      const revised = (await context.specification.reviewDocuments('sample', artifacts)).find(
        (file) => file.kind === 'tasks',
      )!;
      expect(revised.digest).not.toBe(task.digest);
      expect(revised.summary).toBe(task.summary);
      await write(second, 'Changed since this snapshot.', fixture.workspace);
      await expect(context.specification.reviewDocuments('sample', artifacts)).rejects.toThrow(
        /drift/i,
      );
    } finally {
      await context.fiber.dispose();
    }
  });
  it('normalizes only official Tasks when checkbox dependencies are ignored, and binds include to real bytes', async () => {
    const fixture = await openSpecFixture();
    const context = new Context();
    await context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    try {
      const tasksPath = 'openspec/changes/sample/tasks.md';
      await write('ordinary-notes.md', '- [ ] ordinary checkbox\n', fixture.workspace);
      const calls = vi.spyOn(fixture.process, 'execute');
      const snapshots = async () => {
        calls.mockClear();
        const projection = await context.specification.evidenceProjection('sample');
        const commands = calls.mock.calls.map(([args]) => args[0]);
        expect(commands.filter((cmd) => cmd === 'status')).toHaveLength(1);
        expect(commands.filter((cmd) => cmd === 'instructions')).toHaveLength(0);
        const files = await collectEvidenceInputFiles({
          root: fixture.workspace,
          files: [tasksPath, 'ordinary-notes.md'],
        });
        return Object.fromEntries(
          (['ignore', 'include'] as const).map((taskCheckboxes) => [
            taskCheckboxes,
            createEvidenceNodeInputSnapshot({
              node: {
                id: 'check',
                type: 'command',
                repository: 'workspace',
                repositoryPath: fixture.workspace,
                dependsOn: [],
                required: true,
                executable: process.execPath,
                args: [],
                timeoutMs: 5000,
                cache: false,
                cacheTtlMs: 1000,
                zeroTests: 'ignore',
              },
              policy: { ...DEFAULT_EVIDENCE_INPUT_POLICY, taskCheckboxes },
              repositories: [{ repositoryId: 'workspace', files }],
              projection,
              executionIdentity: {},
              environmentDigest: evidenceInputDigest([]),
              derivedFrom: [],
              outputs: [],
            }).fingerprint,
          ]),
        );
      };
      const first = await snapshots();
      const original = await readFile(path.join(fixture.workspace, tasksPath), 'utf8');
      await write(tasksPath, original.replace('[x]', '[ ]'), fixture.workspace);
      const toggled = await snapshots();
      expect(toggled.ignore).toBe(first.ignore);
      expect(toggled.include).not.toBe(first.include);
      await write('ordinary-notes.md', '- [x] ordinary checkbox\n', fixture.workspace);
      expect((await snapshots()).ignore).not.toBe(toggled.ignore);
    } finally {
      await context.fiber.dispose();
    }
  }, 60_000);

  it('ignores undeclared implementation notes instead of inventing a fifth OpenSpec artifact', async () => {
    const process: SpecificationProcessPort = {
      execute(args) {
        if (args[0] === 'store')
          return Promise.resolve({
            exitCode: 0,
            stdout: JSON.stringify({ stores: [{ id: 'repoctopus-test', root: productRoot }] }),
            stderr: '',
          });
        if (args[0] === 'context') {
          return Promise.resolve({
            exitCode: 0,
            stdout: JSON.stringify({
              root: { path: productRoot, source: 'store', store_id: 'repoctopus-test' },
              members: [],
              status: [],
            }),
            stderr: '',
          });
        }
        expect(args).toContain('--store');
        expect(args).toContain('repoctopus-test');
        if (args[0] === 'show') {
          return Promise.resolve({
            exitCode: 0,
            stdout: JSON.stringify({ id: 'sample', title: 'Sample', deltas: [] }),
            stderr: '',
          });
        }
        if (args[0] === 'status') {
          return Promise.resolve({
            exitCode: 0,
            stdout: JSON.stringify({
              isPlanningComplete: true,
              artifactPaths: {
                proposal: { existingOutputPaths: ['README.md'] },
                'implementation-notes': { existingOutputPaths: ['implementation-notes.md'] },
                verification: { existingOutputPaths: ['package.json'] },
              },
            }),
            stderr: '',
          });
        }
        return Promise.reject(new Error(`Unexpected OpenSpec command: ${args.join(' ')}`));
      },
    };
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: productRoot,
      specificationRoot: {
        schemaVersion: 1,
        kind: 'SpecificationRoot',
        storeId: 'repoctopus-test',
        repositoryId: 'workspace',
      },
      process,
    });
    await fiber;

    const inspected = await context.specification.inspect('sample');
    expect(inspected.artifacts.map((artifact) => artifact.id)).toEqual([
      'proposal',
      'verification',
    ]);
    await context.fiber.dispose();
  });

  it('maps the official OpenSpec lifecycle to stable inspect, validate, and idempotent close results', async () => {
    const fixture = await openSpecFixture();
    const workspace = fixture.workspace;
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    await fiber;

    const inspected = await context.specification.inspect('sample');
    const instructions = await context.specification.planningInstructions('sample');
    const planningContext = await context.specification.planningContext('sample');
    expect(context.specification.root()).toEqual({
      schemaVersion: 1,
      kind: 'SpecificationRoot',
      storeId: 'specification-test',
      repositoryId: 'workspace',
    });
    expect(inspected).toMatchObject({
      apiVersion: 'repoctopus.specification/v1alpha1',
      changeId: 'sample',
      provider: { id: 'openspec', version: '2.4.1' },
      planningComplete: true,
      affectedCapabilities: ['demo'],
    });
    expect(planningContext.artifacts).toHaveLength(4);
    expect(typeof planningContext.artifacts[0]?.instruction).toBe('string');
    expect(typeof planningContext.artifacts[0]?.template).toBe('string');
    expect(inspected.artifacts.map((artifact) => artifact.kind)).toEqual([
      'design',
      'proposal',
      'delta-specs',
      'tasks',
    ]);
    expect(inspected.artifacts.every((artifact) => artifact.digest?.startsWith('sha256:'))).toBe(
      true,
    );
    expect(instructions).toMatchObject({
      schemaName: 'spec-driven',
      provider: { id: 'openspec', version: '2.4.1' },
    });
    expect(instructions.artifacts.map((artifact) => artifact.kind)).toEqual([
      'proposal',
      'delta-specs',
      'design',
      'tasks',
    ]);
    expect(instructions.digest).toMatch(/^sha256:[a-f0-9]{64}$/u);
    const manifest = await context.specification.planningManifest('sample');
    expect(manifest).toMatchObject({
      kind: 'SpecificationPlanningManifest',
      change: {
        changeId: 'sample',
        provider: { id: 'openspec', version: '2.4.1' },
        affectedCapabilities: ['demo'],
      },
      specificationRoot: { storeId: 'specification-test', repositoryId: 'workspace' },
      schema: { schemaName: 'spec-driven' },
    });
    expect(manifest.change.artifacts.map((artifact) => artifact.kind)).toEqual([
      'delta-specs',
      'design',
      'proposal',
      'tasks',
    ]);
    expect(manifest.semanticDigest).toMatch(/^sha256:[a-f0-9]{64}$/u);
    expect(await context.specification.planningManifest('sample')).toEqual(manifest);
    expect(() => assertSpecificationPlanningManifest(manifest)).not.toThrow();
    expect(JSON.stringify(manifest)).not.toContain(workspace);
    expect(JSON.stringify(manifest)).not.toContain('openspec/changes');
    const metadataFile = path.join(workspace, 'openspec', 'changes', 'sample', '.openspec.yaml');
    await writeFile(metadataFile, '# formatting noise\nschema: spec-driven\n');
    expect((await context.specification.planningManifest('sample')).semanticDigest).toBe(
      manifest.semanticDigest,
    );
    await writeFile(metadataFile, 'schema: spec-driven\nretire_capabilities: true\n');
    expect((await context.specification.planningManifest('sample')).semanticDigest).not.toBe(
      manifest.semanticDigest,
    );
    await writeFile(metadataFile, 'schema: spec-driven\n');
    const filesBeforeGuidance = (await readdir(workspace, { recursive: true })).sort();
    const guidance = await context.specification.planningGuidance('sample');
    expect(guidance.artifacts.map((artifact) => artifact.artifactKind)).toEqual([
      'proposal',
      'delta-specs',
      'design',
      'tasks',
    ]);
    expect(
      guidance.artifacts.find((artifact) => artifact.artifactKind === 'design')?.rules,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'planning.synthesize-known-context' }),
      ]),
    );
    expect(guidance.artifacts.find((artifact) => artifact.artifactKind === 'tasks')?.rules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'tasks.tracer-bullet-slices' }),
        expect.objectContaining({ id: 'tasks.verifiable-acceptance' }),
        expect.objectContaining({ id: 'tasks.expand-contract-wide-refactors' }),
      ]),
    );
    expect(guidance.outputContract).toEqual({
      artifactKinds: ['proposal', 'delta-specs', 'design', 'tasks'],
      allowAdditionalPlanningArtifacts: false,
      trackerPublish: false,
    });
    const buildProtocol = await context.specification.phaseContext('build', 'sample');
    expect(buildProtocol.allowedOperations).toEqual([
      'inspect-change',
      'read-tasks',
      'complete-task-from-receipt',
    ]);
    expect(buildProtocol.artifacts.map((artifact) => artifact.id)).toEqual(['tasks']);
    expect(typeof buildProtocol.artifacts[0]?.instruction).toBe('string');
    expect(typeof buildProtocol.artifacts[0]?.template).toBe('string');
    const archiveProtocol = await context.specification.phaseContext('archive', 'sample');
    expect(archiveProtocol.artifacts.map((artifact) => artifact.id)).toEqual([
      'proposal',
      'specs',
      'design',
      'tasks',
    ]);
    expect((await readdir(workspace, { recursive: true })).sort()).toEqual(filesBeforeGuidance);
    expect(filesBeforeGuidance.some((file) => /(?:ticket|tracker)/iu.test(file))).toBe(false);
    const tasksFile = path.join(workspace, 'openspec', 'changes', 'sample', 'tasks.md');
    const originalTasks = await readFile(tasksFile, 'utf8');
    await writeFile(tasksFile, originalTasks.replace('- [x]', '- [ ]').replaceAll('\n', '\r\n'));
    expect((await context.specification.planningManifest('sample')).semanticDigest).toBe(
      manifest.semanticDigest,
    );
    const pendingTasks = await context.specification.tasks('sample');
    const firstCompletion = await context.specification.completeTask({
      changeId: 'sample',
      taskId: '1.1',
      taskRevision: pendingTasks.tasks[0]!.taskRevision,
      workId: 'build:1.1:runtime-receipt',
    });
    const replayCompletion = await context.specification.completeTask({
      changeId: 'sample',
      taskId: '1.1',
      taskRevision: pendingTasks.tasks[0]!.taskRevision,
      workId: 'build:1.1:runtime-receipt',
    });
    expect(firstCompletion).toMatchObject({ updated: true, taskId: '1.1' });
    expect(replayCompletion).toMatchObject({ updated: false, taskId: '1.1' });
    expect(await readFile(tasksFile, 'utf8')).toContain('- [x] 1.1 Complete fixture.');
    expect((await context.specification.tasks('sample')).tasks[0]?.completion).toEqual({
      source: 'runtime-work',
      workId: 'build:1.1:runtime-receipt',
    });
    await writeFile(
      tasksFile,
      originalTasks.replace('Complete fixture', 'Complete fixture safely'),
    );
    expect((await context.specification.planningManifest('sample')).semanticDigest).not.toBe(
      manifest.semanticDigest,
    );
    await writeFile(tasksFile, originalTasks);
    expect(await context.specification.validate('sample', { strict: true })).toMatchObject({
      valid: true,
      strict: true,
      diagnostics: [],
    });

    const plan = await context.specification.prepareClosure({
      changeId: 'sample',
      mergeFactsDigest: `sha256:${'a'.repeat(64)}`,
      targetBaselineDigest: `sha256:${'b'.repeat(64)}`,
    });
    const first = await context.specification.close(plan);
    const replay = await context.specification.close(plan);
    expect(replay).toEqual(first);
    expect(first.status).toBe('closed');
    expect(first.archiveId).toMatch(/^\d{4}-\d{2}-\d{2}-sample$/u);
    expect(first.changedFiles).toEqual(
      expect.arrayContaining([
        'openspec/specs/demo/spec.md',
        expect.stringMatching(/^openspec\/changes\/archive\/.+\/proposal\.md$/u),
      ]),
    );
    const archiveCheckout = await new GitSpecificationCheckoutManager(workspace).find(
      first.candidate.checkoutId,
    );
    expect(archiveCheckout).not.toBeNull();
    expect(
      await readFile(
        path.join(archiveCheckout!.root, 'openspec', 'specs', 'demo', 'spec.md'),
        'utf8',
      ),
    ).toContain('Added behavior');
    expect(
      await readFile(path.join(workspace, 'openspec', 'specs', 'demo', 'spec.md'), 'utf8'),
    ).not.toContain('Added behavior');
    expect(
      JSON.parse(
        await readFile(
          path.join(
            workspace,
            '.repoctopus',
            'specification',
            'closure-journals',
            `${plan.planDigest.slice('sha256:'.length)}.json`,
          ),
          'utf8',
        ),
      ),
    ).toMatchObject({ state: 'committed', resultClosureId: first.closureId });
    expect(
      await readdir(path.join(workspace, '.repoctopus', 'archive-checkouts')).catch(() => []),
    ).toEqual([first.candidate.checkoutId]);
    await context.fiber.dispose();
  }, 60_000);

  it('keeps a failed official archive candidate out of the developer working tree', async () => {
    const fixture = await openSpecFixture();
    const faultingProcess: SpecificationProcessPort = {
      async execute(args, options) {
        const result = await fixture.process.execute(args, options);
        if (args[0] === 'archive' && result.exitCode === 0) {
          await rm(path.join(options.cwd, 'openspec', 'specs', 'demo', 'spec.md'), {
            force: true,
          });
        }
        return result;
      },
    };
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: faultingProcess,
    });
    await fiber;
    const plan = await context.specification.prepareClosure({
      changeId: 'sample',
      mergeFactsDigest: `sha256:${'e'.repeat(64)}`,
      targetBaselineDigest: `sha256:${'f'.repeat(64)}`,
    });

    await expect(context.specification.close(plan)).rejects.toThrow(
      /Archived Specification is not valid/u,
    );
    expect(
      (
        await execFileAsync('git', ['status', '--porcelain=v1', '--', 'openspec'], {
          cwd: fixture.workspace,
        })
      ).stdout,
    ).toBe('');
    expect(
      JSON.parse(
        await readFile(
          path.join(
            fixture.workspace,
            '.repoctopus',
            'specification',
            'closure-journals',
            `${plan.planDigest.slice('sha256:'.length)}.json`,
          ),
          'utf8',
        ),
      ),
    ).toMatchObject({ state: 'applying', resultClosureId: null });
    expect(
      await readdir(path.join(fixture.workspace, '.repoctopus', 'archive-checkouts')),
    ).toHaveLength(1);
    await context.fiber.dispose();
  }, 30_000);

  it('replaces the OpenSpec archive placeholder with the Proposal purpose for a new capability', async () => {
    const fixture = await openSpecFixture();
    await write(
      'openspec/changes/add-fresh-capability/proposal.md',
      `# Change: add-fresh-capability

## Why
The fixture needs a fresh capability.

## What Changes
- Add the fresh capability.

## Capabilities

### New Capabilities
- \`fresh-capability\`: Define the fresh behavior owned by this capability.

## Impact
- Test fixture only.
`,
      fixture.workspace,
    );
    await write(
      'openspec/changes/add-fresh-capability/design.md',
      `# Design

## Context
The fixture creates one capability.

## Goals / Non-Goals

**Goals:**
- Add one requirement.

**Non-Goals:**
- Change another capability.

## Decisions
Use the official OpenSpec archive lifecycle.
`,
      fixture.workspace,
    );
    await write(
      'openspec/changes/add-fresh-capability/tasks.md',
      '# Tasks\n\n- [x] 1.1 Complete the fresh capability.\n  **Acceptance:** The fresh capability behavior is observable\n  **Requirements:** fresh-capability#fresh-behavior\n',
      fixture.workspace,
    );
    await write(
      'openspec/changes/add-fresh-capability/specs/fresh-capability/spec.md',
      `# Fresh capability delta

## ADDED Requirements

### Requirement: Fresh behavior
The system MUST provide fresh behavior.

#### Scenario: Fresh action
- **WHEN** the fresh action runs
- **THEN** it succeeds
`,
      fixture.workspace,
    );
    await commitFixture(fixture.workspace, 'add fresh capability');
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    await fiber;
    const plan = await context.specification.prepareClosure({
      changeId: 'add-fresh-capability',
      mergeFactsDigest: `sha256:${'c'.repeat(64)}`,
      targetBaselineDigest: `sha256:${'d'.repeat(64)}`,
    });

    const result = await context.specification.close(plan);
    const archiveCheckout = await new GitSpecificationCheckoutManager(fixture.workspace).find(
      result.candidate.checkoutId,
    );
    expect(archiveCheckout).not.toBeNull();
    expect(
      await readFile(
        path.join(archiveCheckout!.root, 'openspec', 'specs', 'fresh-capability', 'spec.md'),
        'utf8',
      ),
    ).toContain(
      '## Purpose\n\nDefine the fresh behavior owned by this capability.\n\n## Requirements',
    );
    await context.fiber.dispose();
  }, 30_000);

  it('validates a strictly empty Store after explicitly retiring the final capability', async () => {
    const fixture = await openSpecFixture();
    await rm(path.join(fixture.workspace, 'openspec', 'changes', 'sample'), { recursive: true });
    await write(
      'openspec/changes/retire-demo/.openspec.yaml',
      'schema: spec-driven\nretire_capabilities: true\n',
      fixture.workspace,
    );
    await write(
      'openspec/changes/retire-demo/proposal.md',
      `# Change: retire-demo

## Why
The demo capability is no longer part of the product.

## What Changes
- Remove the demo capability.

## Capabilities
- \`demo\`: retire the demo behavior.

## Impact
- Test fixture only.
`,
      fixture.workspace,
    );
    await write(
      'openspec/changes/retire-demo/design.md',
      `# Design

## Context
The fixture retires one capability.

## Goals / Non-Goals

**Goals:**
- Remove the capability specification.

**Non-Goals:**
- Add replacement behavior.

## Decisions
Use the official OpenSpec retirement metadata.
`,
      fixture.workspace,
    );
    await write(
      'openspec/changes/retire-demo/tasks.md',
      '# Tasks\n\n- [x] 1.1 Remove the demo implementation.\n  **Acceptance:** The retired behavior is absent\n  **Requirements:** demo#existing-behavior\n',
      fixture.workspace,
    );
    await write(
      'openspec/changes/retire-demo/specs/demo/spec.md',
      `# Demo retirement

## REMOVED Requirements

### Requirement: Existing behavior

**Reason**: The demo capability is retired.

**Migration**: No replacement is required.
`,
      fixture.workspace,
    );
    await commitFixture(fixture.workspace, 'add capability retirement');
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    await fiber;

    expect(await context.specification.inspect('retire-demo')).toMatchObject({
      affectedCapabilities: ['demo'],
      retiredCapabilities: ['demo'],
    });
    const plan = await context.specification.prepareClosure({
      changeId: 'retire-demo',
      mergeFactsDigest: `sha256:${'7'.repeat(64)}`,
      targetBaselineDigest: `sha256:${'8'.repeat(64)}`,
    });
    expect(plan.retiredCapabilities).toEqual(['demo']);
    const result = await context.specification.close(plan);
    const archiveCheckout = await new GitSpecificationCheckoutManager(fixture.workspace).find(
      result.candidate.checkoutId,
    );
    expect(archiveCheckout).not.toBeNull();
    await expect(
      readFile(path.join(archiveCheckout!.root, 'openspec', 'specs', 'demo', 'spec.md'), 'utf8'),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(
      readFile(path.join(fixture.workspace, 'openspec', 'specs', 'demo', 'spec.md'), 'utf8'),
    ).resolves.toContain('Existing behavior');
    await context.fiber.dispose();
  }, 30_000);

  it('reports normalized Requirement identity collisions as draft findings', async () => {
    const fixture = await openSpecFixture();
    const file = path.join(fixture.workspace, 'openspec/changes/sample/specs/demo/spec.md');
    await writeFile(
      file,
      (await readFile(file, 'utf8')) +
        '\n### Requirement: Added behavior!\nThe system MUST expose an observable behavior.\n\n#### Scenario: Add it\n- **WHEN** selected\n- **THEN** it is visible\n',
    );
    const context = new Context();
    await context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    try {
      const result = await context.specification.validate('sample', { strict: true });
      expect(result.valid).toBe(false);
      expect(result.diagnostics.map((d) => d.message).join('\n')).toMatch(
        /specs\/demo\/spec\.md.*duplicated/isu,
      );
    } finally {
      await context.fiber.dispose();
    }
  });

  it('validates the actual merge of an existing capability before any Archive writes', async () => {
    const fixture = await openSpecFixture();
    const file = path.join(fixture.workspace, 'openspec/changes/sample/specs/demo/spec.md');
    const baseline = path.join(fixture.workspace, 'openspec/specs/demo/spec.md');
    const original = await readFile(baseline, 'utf8');
    const source = (await readFile(file, 'utf8')).replace(
      'ADDED Requirements',
      'MODIFIED Requirements',
    );
    await writeFile(file, source);
    const context = new Context();
    await context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    try {
      const result = await context.specification.validate('sample', { strict: true });
      expect(result.valid).toBe(false);
      expect(result.diagnostics).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'openspec.prospective-spec-invalid',
            message: expect.stringMatching(/specs\/demo\/spec\.md.*Added behavior/isu) as unknown,
          }),
        ]),
      );
      expect(await readFile(baseline, 'utf8')).toBe(original);
      expect(await readFile(file, 'utf8')).toBe(source);
    } finally {
      await context.fiber.dispose();
    }
  });

  it('returns normalized diagnostics for an invalid delta instead of treating process failure as success', async () => {
    const fixture = await openSpecFixture(false);
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    await fiber;
    const result = await context.specification.validate('sample', { strict: true });
    expect(result.valid).toBe(false);
    expect(result.diagnostics).not.toHaveLength(0);
    await context.fiber.dispose();
  });

  it('distinguishes an explicitly missing Change in the available OpenSpec Store', async () => {
    const fixture = await openSpecFixture();
    const context = new Context();
    await context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    try {
      await expect(context.specification.planningManifest('missing-change')).rejects.toBeInstanceOf(
        SpecificationChangeMissingError,
      );
      const design = await context.specification.phaseContext('design', 'missing-change');
      expect(design.artifacts.map(({ id }) => id)).toEqual([
        'proposal',
        'specs',
        'design',
        'tasks',
      ]);
    } finally {
      await context.fiber.dispose();
    }
  });

  it('preserves the official skipped artifact and INFO diagnostic for skip_specs changes', async () => {
    const fixture = await openSpecFixture();
    await writeFile(
      path.join(fixture.workspace, 'openspec', 'changes', 'sample', '.openspec.yaml'),
      'schema: spec-driven\nskip_specs: true\n',
    );
    await rm(path.join(fixture.workspace, 'openspec', 'changes', 'sample', 'specs'), {
      recursive: true,
      force: true,
    });
    await commitFixture(fixture.workspace, 'skip delta specs');
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    await fiber;

    const inspected = await context.specification.inspect('sample');
    const skipped = inspected.artifacts.find(({ kind }) => kind === 'delta-specs');
    expect(skipped).toMatchObject({
      id: 'specs',
      kind: 'delta-specs',
      status: 'skipped',
    });
    expect(skipped?.digest).toMatch(/^sha256:[a-f0-9]{64}$/u);
    const validation = await context.specification.validate('sample', { strict: true });
    expect(validation.valid).toBe(true);
    const skipDiagnostic = validation.diagnostics.find(({ message }) =>
      message.includes('skip_specs'),
    );
    expect(skipDiagnostic?.severity).toBe('info');
    const manifest = await context.specification.planningManifest('sample');
    expect(() => assertSpecificationPlanningManifest(manifest)).not.toThrow();
    await context.fiber.dispose();
  }, 30_000);

  it('normalizes OpenSpec diagnostic levels and rejects valid results containing errors', async () => {
    const issueSets = [
      [{ level: 'INFO', code: 'info', message: 'informational' }],
      [{ level: 'WARNING', code: 'warning', message: 'warning' }],
      [{ level: 'ERROR', code: 'error', message: 'error' }],
      [{ level: 'NOTICE', code: 'notice', message: 'unknown' }],
    ];
    let selected = 0;
    const process: SpecificationProcessPort = {
      execute(args) {
        if (args[0] === 'store')
          return Promise.resolve({
            exitCode: 0,
            stdout: JSON.stringify({ stores: [{ id: 'repoctopus-test', root: productRoot }] }),
            stderr: '',
          });
        if (args[0] === 'context') {
          return Promise.resolve({
            exitCode: 0,
            stdout: JSON.stringify({
              root: { path: productRoot, source: 'store', store_id: 'repoctopus-test' },
              status: [],
            }),
            stderr: '',
          });
        }
        if (args[0] === 'validate') {
          return Promise.resolve({
            exitCode: 0,
            stdout: JSON.stringify({
              items: [{ id: 'sample', valid: true, issues: issueSets[selected] }],
            }),
            stderr: '',
          });
        }
        return Promise.reject(new Error(`Unexpected OpenSpec command: ${args.join(' ')}`));
      },
    };
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: productRoot,
      specificationRoot: {
        schemaVersion: 1,
        kind: 'SpecificationRoot',
        storeId: 'repoctopus-test',
        repositoryId: 'workspace',
      },
      process,
    });
    await fiber;

    const info = await context.specification.validate('sample', { strict: false });
    expect(info).toMatchObject({ valid: true, diagnostics: [{ severity: 'info' }] });
    selected = 1;
    const warning = await context.specification.validate('sample', { strict: false });
    expect(warning).toMatchObject({ valid: true, diagnostics: [{ severity: 'warning' }] });
    selected = 2;
    const error = await context.specification.validate('sample', { strict: false });
    expect(error.valid).toBe(false);
    expect(error.diagnostics.map(({ code }) => code)).toEqual([
      'error',
      'openspec.validation-contract-conflict',
    ]);
    selected = 3;
    const unknown = await context.specification.validate('sample', { strict: false });
    expect(unknown.valid).toBe(false);
    expect(unknown.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'openspec.diagnostic-level-invalid',
          severity: 'error',
        }),
      ]),
    );
    await context.fiber.dispose();
  });

  it('gives the Host a copyable Tasks correction for nested Acceptance and Requirements bullets', async () => {
    const fixture = await openSpecFixture();
    const file = path.join(fixture.workspace, 'openspec', 'changes', 'sample', 'tasks.md');
    await writeFile(
      file,
      '- [ ] 1.1 Complete the fixture.\n  - **Acceptance:** The behavior is visible\n  - **Requirements:** demo#existing-behavior\n',
    );
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    await fiber;
    try {
      const invalid = await context.specification.validate('sample', { strict: true });
      expect(invalid.diagnostics.map((item) => item.code)).toEqual([
        'repoctopus.task-acceptance-missing',
      ]);
      expect(invalid.diagnostics[0]?.message).toContain('without a sub-list bullet');
      expect(invalid.diagnostics[0]?.message).toContain('\n  **Acceptance:**');
      await writeFile(
        file,
        '- [ ] 1.1 Complete the fixture.\n  **Acceptance:** The behavior is visible\n  **Requirements:** demo#existing-behavior\n',
      );
      expect((await context.specification.validate('sample', { strict: true })).valid).toBe(true);
    } finally {
      await context.fiber.dispose();
    }
  });
  it('accepts OpenSpec inline verification without custom metadata or guessed requirement mappings', async () => {
    const fixture = await openSpecFixture();
    await writeFile(
      path.join(fixture.workspace, 'openspec', 'changes', 'sample', 'tasks.md'),
      '# Tasks\n\n- [ ] 1.1 Complete and verify the fixture.\n',
    );
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    await fiber;

    const result = await context.specification.validate('sample', { strict: true });
    expect(result.valid).toBe(true);
    const parsed = await context.specification.tasks('sample');
    expect(parsed.tasks[0]).toMatchObject({
      acceptanceCriteria: [{ text: 'Complete and verify the fixture.' }],
      requirementRefs: [],
    });
    await context.fiber.dispose();
  });

  it('does not relabel unrelated Task projection failures as missing Acceptance', async () => {
    const fixture = await openSpecFixture();
    await writeFile(
      path.join(fixture.workspace, 'openspec', 'changes', 'sample', 'tasks.md'),
      [
        '# Tasks',
        '',
        '- [ ] 1.1 First task.',
        '  **Acceptance:** First behavior is observable',
        '- [ ] 1.1 Duplicate task.',
        '  **Acceptance:** Second behavior is observable',
        '',
      ].join('\n'),
    );
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    await fiber;

    expect(await context.specification.validate('sample', { strict: true })).toMatchObject({
      valid: false,
      diagnostics: [
        {
          code: 'repoctopus.task-document-invalid',
          message: expect.stringContaining('Task id is duplicated: 1.1') as unknown,
        },
      ],
    });
    await context.fiber.dispose();
  });

  it('shares only live Store checks within one cancellation scope and rejects later drift', async () => {
    const fixture = await openSpecFixture();
    const context = new Context();
    await context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    const probe = vi.spyOn(fixture.process, 'execute');
    try {
      const { signal } = new AbortController();
      const verify = () => context.specification.verifyRoot(signal);
      await Promise.all([
        verify(),
        verify(),
        context.specification.verifyRoot(new AbortController().signal),
      ]);
      const calls = () => probe.mock.calls.filter(([argv]) => argv[0] === 'context').length;
      expect(calls()).toBe(2);
      await verify();
      expect(calls()).toBe(3);
      const metadata = '.openspec-store/store.yaml';
      await write(metadata, 'version: 1\nid: other-store\n', fixture.workspace);
      await expect(verify()).rejects.toThrow(/metadata id/);
      await write(metadata, 'version: 1\nid: specification-test\n', fixture.workspace);
      await verify();
      expect(calls()).toBe(5);
    } finally {
      probe.mockRestore();
      await context.fiber.dispose();
    }
  });

  it('fails closed for an unregistered Store instead of falling back to nearest or default roots', async () => {
    const fixture = await openSpecFixture();
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: {
        ...fixture.specificationRoot,
        storeId: 'not-registered',
      },
      process: fixture.process,
    });
    await fiber;

    await expect(context.specification.inspect('sample')).rejects.toThrow(
      /Store not-registered is unavailable.*Unknown store/u,
    );
    await context.fiber.dispose();
  });

  it('fails closed when registry and Store metadata identify different stores', async () => {
    const fixture = await openSpecFixture();
    await write(
      '.openspec-store/store.yaml',
      'version: 1\nid: different-store\n',
      fixture.workspace,
    );
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: fixture.workspace,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    await fiber;

    await expect(context.specification.inspect('sample')).rejects.toThrow(
      /Store specification-test is unavailable.*metadata id/u,
    );
    await context.fiber.dispose();
  });

  it('fails closed when the local registry points the Store id at another checkout', async () => {
    const fixture = await openSpecFixture();
    const wrongCheckout = path.join(fixture.workspace, 'wrong-checkout');
    await mkdir(wrongCheckout);
    await write(
      '.openspec-store/store.yaml',
      'version: 1\nid: specification-test\n',
      wrongCheckout,
    );
    await write('openspec/config.yaml', 'schema: spec-driven\n', wrongCheckout);
    await mkdir(path.join(wrongCheckout, 'openspec', 'changes', 'archive'), { recursive: true });
    await mkdir(path.join(wrongCheckout, 'openspec', 'specs'));
    const context = new Context();
    const fiber = context.plugin(OpenSpecProvider, {
      workspaceRoot: wrongCheckout,
      specificationRoot: fixture.specificationRoot,
      process: fixture.process,
    });
    await fiber;

    await expect(context.specification.inspect('sample')).rejects.toThrow(
      /registered to a different checkout/u,
    );
    await expect(
      context.specification.createChange({
        changeId: 'no-cross-write',
      }),
    ).rejects.toThrow(/different checkout/);
    for (const checkout of [wrongCheckout, fixture.workspace]) {
      expect(await readdir(path.join(checkout, 'openspec'))).not.toContain('schemas');
      expect(await readdir(path.join(checkout, 'openspec', 'changes'))).not.toContain(
        'no-cross-write',
      );
    }
    await context.fiber.dispose();
  });

  it('fails App Boot with zero or multiple authorities and starts with one authority', async () => {
    const fixture = await openSpecFixture();
    const workspace = fixture.workspace;
    const builtin = await createRepoctopusBuiltinCatalog(productRoot);
    const zero = compileComposition(
      { id: 'zero-spec', kind: 'project', plugins: [], requiredServices: ['specification'] },
      builtin,
    );
    await expect(bootApp({ composition: zero, catalog: builtin })).rejects.toBeInstanceOf(
      AppBootError,
    );

    const one = compileComposition(
      {
        id: 'one-spec',
        kind: 'project',
        plugins: [
          {
            id: 'specification-openspec',
            config: {
              workspaceRoot: workspace,
              specificationRoot: fixture.specificationRoot,
              process: fixture.process,
            },
          },
        ],
        requiredServices: ['specification'],
      },
      builtin,
    );
    const running = await bootApp({ composition: one, catalog: builtin });
    expect(running.context.specification.identity().id).toBe('openspec');
    await running.close();

    class DuplicateSpecification extends Specification {
      identity() {
        return {
          id: 'duplicate',
          version: '1.0.0',
          protocolVersion: 'repoctopus.specification/v1alpha1' as const,
        };
      }
      inspect(): never {
        throw new Error('unused');
      }
      validate(): never {
        throw new Error('unused');
      }
      prepareClosure(): never {
        throw new Error('unused');
      }
      close(): never {
        throw new Error('unused');
      }
    }
    const duplicate: BuiltinPluginRegistration = {
      descriptor: {
        id: 'specification-duplicate',
        version: '1.0.0',
        contractVersion: PLUGIN_CONTRACT_VERSION,
        configSchemaVersion: '1',
        kind: 'service-provider',
        source: 'builtin',
        codeDigest: `sha256:${'d'.repeat(64)}`,
        compositions: ['project'],
        authorities: ['specification-authority'],
        permissions: [],
        stateSchemas: {},
      },
      plugin: DuplicateSpecification,
    };
    const duplicateCatalog = new Map(builtin).set('specification-duplicate', duplicate);
    await expect(
      Promise.resolve().then(() =>
        compileComposition(
          {
            id: 'multiple-spec',
            kind: 'project',
            plugins: [
              {
                id: 'specification-openspec',
                config: {
                  workspaceRoot: workspace,
                  specificationRoot: fixture.specificationRoot,
                  process: fixture.process,
                },
              },
              { id: 'specification-duplicate' },
            ],
            requiredServices: ['specification'],
          },
          duplicateCatalog,
        ),
      ),
    ).rejects.toThrow('Authority specification-authority has multiple owners');
  });
});
