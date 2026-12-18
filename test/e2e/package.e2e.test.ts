import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { OpenSpecProcess } from '../../platform/specification/openspec-process.js';
import { OpenSpecStoreRegistration } from '../../platform/specification/openspec-store-registration.js';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createGitRepository,
  createOpenSpecStoreEnvironment,
  removeTemporaryDirectory,
  temporaryDirectory,
} from '../helpers/fixtures.js';
import { runCli } from './cli.js';
import type { ProjectDetectionDraft } from '../../domains/project-configuration/detection.js';

const execFileAsync = promisify(execFile);
const repositoryRoot = path.resolve(import.meta.dirname, '..', '..');
const cleanup: string[] = [];
afterEach(async () => Promise.all(cleanup.splice(0).map(removeTemporaryDirectory)));

const specificationFixtureId = 'package-contract-fixture';

async function createSpecificationFixture(workspace: string): Promise<void> {
  const openspecRoot = path.join(workspace, 'openspec');
  const changeRoot = path.join(openspecRoot, 'changes', specificationFixtureId);
  const capabilityRoot = path.join(changeRoot, 'specs', 'package-contract');
  await mkdir(capabilityRoot, { recursive: true });
  await Promise.all([
    writeFile(path.join(openspecRoot, 'config.yaml'), 'schema: spec-driven\n'),
    writeFile(
      path.join(changeRoot, '.openspec.yaml'),
      'schema: spec-driven\ncreated: 2026-10-22\n',
    ),
    writeFile(
      path.join(changeRoot, 'proposal.md'),
      `# Proposal

## Why

Verify the installed package against a self-contained OpenSpec change.

## What Changes

- Add a package contract fixture.

## Capabilities

### New Capabilities

- \`package-contract\`: Verify that the packaged Specification Provider can inspect and validate each workspace-owned change.

## Impact

- Test fixtures only.
`,
    ),
    writeFile(
      path.join(changeRoot, 'design.md'),
      `# Design

## Context

The package test must not depend on a repository change that may later be archived.

## Decisions

Use a change owned by the temporary test workspace.
`,
    ),
    writeFile(
      path.join(changeRoot, 'tasks.md'),
      `# Tasks

- [ ] 1.1 Validate the installed package.
  **Acceptance:** The installed package validates its workspace-owned OpenSpec change
  **Requirements:** package-contract#installed-package-exposes-the-specification-provider
`,
    ),
    writeFile(
      path.join(capabilityRoot, 'spec.md'),
      `# Spec Delta

## ADDED Requirements

### Requirement: Installed package exposes the Specification Provider

The installed package MUST inspect and validate a workspace-owned OpenSpec change.

#### Scenario: Package contract fixture is inspected

- **WHEN** the package test inspects its fixture
- **THEN** the Specification Provider returns the fixture identity
`,
    ),
  ]);
}

async function npm(args: string[], cwd: string) {
  const npmCli = process.env.npm_execpath;
  if (!npmCli) throw new Error('npm_execpath is unavailable');
  return execFileAsync(process.execPath, [npmCli, ...args], {
    cwd,
    maxBuffer: 16 * 1024 * 1024,
  });
}

async function packageUnderTest(
  root: string,
): Promise<{ archive: string; packagedPaths: string[] }> {
  const candidate = process.env.REPOCTOPUS_PACKAGE_CANDIDATE;
  if (candidate) {
    const archive = path.resolve(candidate);
    const { stdout } = await execFileAsync('tar', ['-tzf', archive], { cwd: root });
    const packagedPaths = stdout
      .trim()
      .split(/\r?\n/u)
      .map((file) => file.replace(/^package\//u, ''));
    return { archive, packagedPaths };
  }

  const packDirectory = path.join(root, 'pack');
  await mkdir(packDirectory);
  const packed = await npm(['pack', '--json', '--pack-destination', packDirectory], repositoryRoot);
  const archives = JSON.parse(packed.stdout) as Array<{
    filename: string;
    files: Array<{ path: string }>;
  }>;
  return {
    archive: path.join(packDirectory, archives[0]!.filename),
    packagedPaths: archives[0]!.files.map((file) => file.path.replaceAll('\\', '/')),
  };
}

// Windows CI also installs production dependencies and launches multiple cold CLI processes.
const packageTimeout = process.platform === 'win32' ? 300_000 : 120_000;

describe('published package', () => {
  it(
    'installs with production dependencies and runs the JSON protocol',
    async () => {
      const root = await temporaryDirectory('repoctopus-package-');
      cleanup.push(root);
      const installation = path.join(root, 'installation');
      const { archive, packagedPaths } = await packageUnderTest(root);
      expect(packagedPaths).toContain('docs/schemas/project-config.schema.json');
      expect(packagedPaths).not.toContain('docs/schemas/delivery-intent.schema.json');
      expect(packagedPaths).toContain('docs/examples/repoctopus.gitignore');
      expect(packagedPaths).toContain('docs/telemetry-reference.md');
      expect(packagedPaths).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^docs\/(?:comet|superpowers)\//u)]),
      );
      expect(packagedPaths).not.toEqual(
        expect.arrayContaining([
          expect.stringMatching(/(^|\/)test\//u),
          expect.stringMatching(/(^|\/)openspec\//u),
          expect.stringMatching(/(^|\/)\.repoctopus\//u),
          expect.stringMatching(/(^|\/)\.codex(?:\/|$)/u),
          expect.stringMatching(/(^|\/)\.agents(?:\/|$)/u),
          'AGENTS.md',
          'skills-lock.json',
        ]),
      );
      await npm(['init', '-y'], root);
      await npm(
        ['install', '--ignore-scripts', '--omit=dev', '--prefix', installation, archive],
        root,
      );

      const installedPackage = path.join(installation, 'node_modules', 'repoctopus');
      const resolveDependency = createRequire(path.join(installedPackage, 'package.json')).resolve;
      const entry = path.join(installedPackage, 'bin', 'repoctopus.js');
      for (const version of ['22.19.0', '23.0.0']) {
        await expect(
          execFileAsync(process.execPath, [
            '--input-type=module',
            '-e',
            `Object.defineProperty(process.versions,'node',{value:'${version}'}); await import(${JSON.stringify(pathToFileURL(entry).href)})`,
          ]),
        ).rejects.toMatchObject({
          code: 1,
          stderr: expect.stringContaining('Upgrade Node.js') as unknown,
        });
      }
      const openSpecEntry = path.resolve(
        path.dirname(resolveDependency('@fission-ai/openspec')),
        '../bin/openspec.js',
      );
      const openspec = new OpenSpecProcess(openSpecEntry, undefined, undefined, {
        XDG_DATA_HOME: path.join(root, 'store-data'),
        XDG_CONFIG_HOME: path.join(root, 'store-config'),
        OPENSPEC_NO_UPDATE_CHECK: '1',
        OPENSPEC_TELEMETRY: '0',
        OPENSPEC_NO_AUTO_CONFIG: '1',
      });
      const registration = new OpenSpecStoreRegistration(openspec);
      const storeId = 'package-archive';
      const store = await createGitRepository(root, '独立 Store');
      const expected = await registration.inspect({ storeId, workspace: store });
      await registration.prepareRoot({ expected, allowRecovery: false });
      await registration.ensureRegistered({ storeId, workspace: store });
      const other = await createGitRepository(root, 'other');
      await expect(registration.inspect({ storeId, workspace: other })).resolves.toMatchObject({
        disposition: 'conflicting-registration',
      });
      await cp(path.join(repositoryRoot, 'openspec/specs'), path.join(store, 'openspec/specs'), {
        recursive: true,
      });
      const validated = await openspec.execute(
        ['validate', '--specs', '--strict', '--json', '--store', storeId],
        { cwd: store },
      );
      expect(validated.exitCode, validated.stdout).toBe(0);
      expect(
        (JSON.parse(validated.stdout) as { items: unknown[] }).items.length,
      ).toBeGreaterThanOrEqual(15);
      await createSpecificationFixture(store);
      const archived = await openspec.execute(
        ['archive', specificationFixtureId, '--yes', '--json', '--store', storeId],
        { cwd: store },
      );
      expect(archived.exitCode, archived.stdout).toBe(0);
      expect(
        await readFile(path.join(store, 'openspec/specs/package-contract/spec.md'), 'utf8'),
      ).toContain('Installed package exposes');
      expect(existsSync(path.join(other, 'openspec'))).toBe(false);
      expect(packagedPaths).not.toContain('platform/specification/templates/quick-fix/schema.yaml');
      const cordisProvenance = JSON.parse(
        await readFile(path.join(installedPackage, 'third_party', 'cordis-upstream.json'), 'utf8'),
      ) as { packages: Array<{ name: string; version: string }> };
      for (const { name, version } of cordisProvenance.packages) {
        const directories = resolveDependency.paths(name) ?? [];
        const dependency = directories
          .map((directory) => path.join(directory, name))
          .find(existsSync);
        if (!dependency) throw new Error(`Installed CLI cannot resolve ${name}`);
        expect(
          (await lstat(dependency)).isDirectory(),
          `${name} must install as a regular directory`,
        ).toBe(true);
        const metadata = JSON.parse(
          await readFile(resolveDependency(`${name}/package.json`), 'utf8'),
        ) as {
          version: string;
        };
        expect(metadata.version).toBe(version);
      }

      const project = path.join(root, 'project');
      const workspace = path.join(project, 'workspace');
      await createGitRepository(project, 'service');
      await createGitRepository(project, 'workspace');
      await createSpecificationFixture(workspace);
      const environment = await createOpenSpecStoreEnvironment(root, workspace, 'package-e2e');
      await writeFile(
        path.join(workspace, 'repoctopus.yaml'),
        JSON.stringify({
          apiVersion: 'repoctopus/v1alpha1',
          kind: 'RepoctopusWorkspace',
          workspace: { id: 'package-e2e', repositoryId: 'workspace' },
          repositories: [
            { id: 'workspace', path: '.' },
            { id: 'service', path: '../service' },
          ],
          profiles: [
            {
              id: 'verify',
              nodes: [
                {
                  id: 'build',
                  type: 'command',
                  repository: 'service',
                  executable: process.execPath,
                  args: ['-e', "process.stdout.write('package verified')"],
                  cache: false,
                },
              ],
            },
          ],
          specificationProvider: {
            id: 'specification-openspec',
            store: { id: 'package-e2e', repositoryId: 'workspace' },
          },
        }),
      );
      const installedMetadata = JSON.parse(
        await readFile(path.join(installedPackage, 'package.json'), 'utf8'),
      ) as { version: string };
      const version = await execFileAsync(
        process.execPath,
        [path.join(installedPackage, 'bin', 'repoctopus.js'), '--version'],
        { cwd: workspace },
      );
      expect(version.stdout.trim()).toBe(installedMetadata.version);
      const inspectedSpecification = await runCli<{
        changeId: string;
        provider: { id: string; version: string };
      }>({
        packageRoot: installedPackage,
        cwd: workspace,
        args: ['spec', 'inspect', '--workspace', workspace, '--change', specificationFixtureId],
        environment,
      });
      expect(inspectedSpecification.result).toMatchObject({
        changeId: specificationFixtureId,
        provider: { id: 'openspec', version: '2.4.1' },
      });
      const workspaceAlias = path.join(root, 'workspace-alias');
      await symlink(workspace, workspaceAlias, process.platform === 'win32' ? 'junction' : 'dir');
      expect(await realpath(workspaceAlias)).toBe(await realpath(workspace));
      const inspectedThroughAlias = await runCli({
        packageRoot: installedPackage,
        cwd: workspaceAlias,
        args: [
          'spec',
          'inspect',
          '--workspace',
          workspaceAlias,
          '--change',
          specificationFixtureId,
        ],
        environment,
      });
      expect(inspectedThroughAlias.result).toMatchObject({
        changeId: specificationFixtureId,
        provider: { id: 'openspec', version: '2.4.1' },
      });
      const validatedSpecification = await runCli<{ valid: boolean; strict: boolean }>({
        packageRoot: installedPackage,
        cwd: workspace,
        args: [
          'spec',
          'validate',
          '--workspace',
          workspaceAlias,
          '--change',
          specificationFixtureId,
        ],
        environment,
      });
      expect(validatedSpecification.result).toMatchObject({ valid: true, strict: true });
      // A Windows npm installation may be reached through a DOS short path,
      // including when the runner's TEMP directory already uses one.
      const packagePathForOnboarding =
        process.platform === 'win32'
          ? (
              await execFileAsync(
                'cmd.exe',
                ['/d', '/c', 'for %I in ("%REPOCTOPUS_TEST_PACKAGE_ROOT%") do @echo %~sI'],
                {
                  cwd: root,
                  env: { ...process.env, REPOCTOPUS_TEST_PACKAGE_ROOT: installedPackage },
                  windowsVerbatimArguments: true,
                },
              )
            ).stdout.trim()
          : installedPackage;
      expect(await realpath(packagePathForOnboarding)).toBe(await realpath(installedPackage));
      const envelope = await runCli({
        packageRoot: packagePathForOnboarding,
        cwd: workspace,
        args: ['project', 'detect', '--scan-root', project, '--workspace', workspace],
      });
      expect(envelope).toMatchObject({ protocolVersion: 1, ok: true, command: 'project detect' });
      expect(JSON.stringify(envelope)).toContain('service');
      const skillCatalog = await runCli<{
        apiVersion: string;
        complete: boolean;
        skills: Array<{ name: string }>;
      }>({
        packageRoot: installedPackage,
        cwd: workspace,
        args: ['skill', 'list', '--workspace', workspace, '--audience', 'user'],
      });
      expect(skillCatalog.ok).toBe(true);
      expect(skillCatalog.command).toBe('skill list');
      expect(skillCatalog.result?.apiVersion).toBe('repoctopus.skill/v1alpha1');
      expect(skillCatalog.result?.complete).toBe(true);
      expect(skillCatalog.result?.skills.map((skill) => skill.name)).toEqual(
        expect.arrayContaining(['tdd', 'repoctopus-dignos']),
      );
      expect(skillCatalog.result?.skills.map((skill) => skill.name)).not.toContain('dignos');
      const loadedSkill = await runCli<{ skill: { name: string; provider: string } }>({
        packageRoot: installedPackage,
        cwd: workspace,
        args: ['skill', 'get', '--workspace', workspace, '--audience', 'user', '--name', 'tdd'],
      });
      expect(loadedSkill.ok).toBe(true);
      expect(loadedSkill.command).toBe('skill get');
      expect(loadedSkill.result?.skill).toMatchObject({
        name: 'tdd',
        provider: 'matt-builtins',
      });
      const projectedSkills = await runCli<{ target: string; managedFiles: number }>({
        packageRoot: installedPackage,
        cwd: workspace,
        args: ['skill', 'project', '--workspace', workspace, '--target', 'opencode'],
      });
      expect(projectedSkills.ok).toBe(true);
      expect(projectedSkills.command).toBe('skill project');
      expect(projectedSkills.result?.target).toBe('opencode');
      expect(projectedSkills.result?.managedFiles).toBeGreaterThan(0);
      expect(
        await readFile(path.join(workspace, '.opencode', 'skills', 'tdd', 'SKILL.md'), 'utf8'),
      ).toContain('repoctopus/provider: matt-builtins');
      const started = await runCli({
        packageRoot: installedPackage,
        cwd: workspace,
        args: [
          'evidence',
          'run',
          '--workspace',
          workspace,
          '--profile',
          'verify',
          '--attempt',
          'package-e2e-attempt',
        ],
      });
      expect(started).toMatchObject({
        ok: true,
        result: { bundle: { outcome: 'passed' }, gate: { status: 'satisfied' } },
      });
      const inspected = await runCli({
        packageRoot: installedPackage,
        cwd: workspace,
        args: ['evidence', 'inspect', '--workspace', workspace, '--attempt', 'package-e2e-attempt'],
      });
      expect(inspected).toMatchObject({
        ok: true,
        result: {
          bundle: { outcome: 'passed' },
          journal: [{ type: 'node.intent' }, { type: 'node.completed' }],
        },
      });
      // Diagnose the production installation through its public entry point. npm
      // intentionally does not distribute the product's development lockfile.
      expect(
        await readFile(path.join(installedPackage, 'dist/dashboard/renderer/index.html'), 'utf8'),
      ).toContain('Repoctopus');
      for (const absent of [
        'package-lock.json',
        'scripts/prepare-desktop.mjs',
        'dist/desktop/main.js',
        'node_modules/electron/package.json',
      ]) {
        await expect(readFile(path.join(installedPackage, absent))).rejects.toMatchObject({
          code: 'ENOENT',
        });
      }
      const diagnosticRunId = 'package-doctor-run';
      await runCli({
        packageRoot: installedPackage,
        cwd: workspace,
        environment,
        args: ['run', 'start', '--workspace', workspace, '--run', diagnosticRunId],
      });
      const runFiles = ['run.json', 'checkpoint.json', 'trajectory.jsonl'].map((file) =>
        path.join(workspace, '.repoctopus', 'runs', diagnosticRunId, file),
      );
      const originalRunBytes = await Promise.all(runFiles.map((file) => readFile(file)));
      const expectRunUnchanged = async () => {
        expect(await Promise.all(runFiles.map((file) => readFile(file)))).toEqual(originalRunBytes);
      };
      const diagnose = () =>
        runCli<{ healthy: boolean }>({
          packageRoot: installedPackage,
          cwd: project,
          environment,
          args: ['doctor', '--workspace', workspace, '--run', diagnosticRunId],
        });
      expect((await diagnose()).result?.healthy).toBe(true);
      await expectRunUnchanged();
      const protectedFile = path.join(installedPackage, 'third_party/cordis/src/context.ts');
      const originalResource = await readFile(protectedFile);
      try {
        await writeFile(
          protectedFile,
          Buffer.concat([originalResource, Buffer.from('\n// damaged resource\n')]),
        );
        let damaged: { code?: number; stderr?: string } | undefined;
        try {
          await diagnose();
        } catch (error) {
          damaged = error as typeof damaged;
        }
        expect(damaged?.code).toBe(1);
        const rejected = JSON.parse(damaged?.stderr ?? '{}') as {
          ok: boolean;
          command: string;
          diagnostics: Array<{ message: string }>;
        };
        expect(rejected).toMatchObject({ protocolVersion: 1, ok: false, command: 'doctor' });
        expect(rejected.diagnostics[0]?.message).toContain('Cordis snapshot digest mismatch');
        await expectRunUnchanged();
      } finally {
        await writeFile(protectedFile, originalResource);
      }
      expect((await diagnose()).result?.healthy).toBe(true);
      await expectRunUnchanged();
      let failure: { code?: number; stderr?: string } | undefined;
      try {
        await execFileAsync(
          process.execPath,
          [path.join(installedPackage, 'bin', 'repoctopus.js'), 'run', 'status', '--json'],
          { cwd: workspace },
        );
      } catch (error) {
        failure = error as { code?: number; stderr?: string };
      }
      expect(failure?.code).toBe(1);
      expect(JSON.parse(failure?.stderr ?? '{}')).toMatchObject({
        protocolVersion: 1,
        ok: false,
        command: 'run status',
        diagnostics: [{ code: 'cli.command-failed' }],
      });
      expect(
        await readFile(path.join(installedPackage, 'third_party', 'comet', 'LICENSE'), 'utf8'),
      ).toContain('MIT License');
      const textFiles = packagedPaths.filter((file) => /\.(?:js|json|md|ts|yaml|yml)$/u.test(file));
      const packagedText = (
        await Promise.all(
          textFiles.map(async (file) => {
            try {
              return await readFile(path.join(installedPackage, file), 'utf8');
            } catch {
              return '';
            }
          }),
        )
      ).join('\n');
      expect(packagedText).not.toMatch(/agent-lab/iu);
      expect(packagedText).not.toMatch(/C:\\Users\\User|\/Users\/[^/\s]+\//u);
      expect(await readdir(path.join(installedPackage, 'docs', 'schemas'))).toContain(
        'project-config.schema.json',
      );
      const onboardingRoot = path.join(root, 'onboarding');
      const newWorkspace = await createGitRepository(onboardingRoot, 'workspace');
      const newWeb = await createGitRepository(onboardingRoot, 'web');
      await writeFile(
        path.join(newWeb, 'package.json'),
        JSON.stringify({ scripts: { build: 'node --version' } }),
      );
      const originalReadme = await readFile(path.join(newWorkspace, 'README.md'));
      const detected = await runCli<{ draft: ProjectDetectionDraft; file: string }>({
        packageRoot: packagePathForOnboarding,
        cwd: newWorkspace,
        environment,
        args: [
          'project',
          'detect',
          '--workspace',
          newWorkspace,
          '--scan-root',
          onboardingRoot,
          '--store',
          'package-guide-preview',
        ],
      });
      const candidateFile = path.join(newWorkspace, '.repoctopus/drafts/guide-candidate.json');
      await writeFile(candidateFile, JSON.stringify(detected.result!.draft.candidateConfig));
      const prepared = await runCli<{ file: string }>({
        packageRoot: packagePathForOnboarding,
        cwd: newWorkspace,
        environment,
        args: [
          'project',
          'prepare',
          '--workspace',
          newWorkspace,
          '--draft',
          detected.result!.file,
          '--candidate',
          candidateFile,
        ],
      });
      await expect(
        runCli({
          packageRoot: installedPackage,
          cwd: newWorkspace,
          environment,
          args: [
            'project',
            'review',
            '--workspace',
            newWorkspace,
            '--request',
            prepared.result!.file,
          ],
        }),
      ).rejects.toThrow(/interactive terminal/u);
      expect(await readFile(path.join(newWorkspace, 'README.md'))).toEqual(originalReadme);
      await expect(readFile(path.join(newWorkspace, 'AGENTS.md'))).rejects.toMatchObject({
        code: 'ENOENT',
      });
      await expect(
        readFile(path.join(newWorkspace, 'docs/repoctopus/workspace-guide.md')),
      ).rejects.toMatchObject({ code: 'ENOENT' });
      await writeFile(
        path.join(environment.XDG_DATA_HOME!, 'openspec', 'stores', 'registry.yaml'),
        JSON.stringify({
          version: 1,
          stores: {
            'package-e2e': {
              backend: { type: 'git', local_path: path.join(root, 'missing-store') },
            },
          },
        }),
      );
      await expect(
        runCli({
          packageRoot: installedPackage,
          cwd: workspaceAlias,
          args: [
            'spec',
            'inspect',
            '--workspace',
            workspaceAlias,
            '--change',
            specificationFixtureId,
          ],
          environment,
        }),
      ).rejects.toThrow(/OpenSpec Store package-e2e is unavailable/u);
    },
    packageTimeout,
  );
});
