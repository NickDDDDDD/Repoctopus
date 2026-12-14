import { access, constants, lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';

import type {
  CheckoutConflict,
  DetectedCommand,
  DetectedRepository,
  DetectedService,
  DetectionSource,
  DetectionUnresolvedItem,
  ProjectDetectionDraft,
  OpenSpecRepositoryBinding,
} from '../../domains/project-configuration/detection.js';
import { hashProjectConfig } from '../../domains/project-configuration/config.js';
import { reconcileProjectConfig } from '../../domains/project-configuration/reconcile.js';
import type { SharedProjectConfig } from '../../domains/project-configuration/types.js';
import { projectDetectionDraftId } from '../../domains/project-configuration/detection.js';
import { atomicWriteJson } from '../filesystem/atomic-write.js';
import type { RepositorySnapshot } from '../../domains/project/types.js';
import {
  inspectRepository,
  repositoryCheckoutIdentity,
  scanRepositoryCheckouts,
} from '../git/probe.js';
import {
  OpenSpecStoreRegistration,
  type OpenSpecStoreRegistrationPort,
} from '../specification/openspec-store-registration.js';
import { loadProjectConfig } from './file-config.js';
import { planWorkspaceEntrySkills } from './workspace-entry-skills.js';

const MAX_DETECTION_FILE_BYTES = 1024 * 1024;

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+|-+$/gu, '') || 'repository'
  );
}

async function optionalText(file: string): Promise<string | null> {
  try {
    const before = await lstat(file, { bigint: true });
    if (!before.isFile() || before.isSymbolicLink() || before.size > MAX_DETECTION_FILE_BYTES) {
      return null;
    }
    const contents = await readFile(file, 'utf8');
    const after = await lstat(file, { bigint: true });
    if (
      before.ino !== after.ino ||
      before.ctimeNs !== after.ctimeNs ||
      before.size !== after.size
    ) {
      throw new Error(`Detection input changed while reading: ${file}`);
    }
    return contents;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function writable(directory: string): Promise<boolean> {
  try {
    const metadata = await lstat(directory);
    if ((metadata.mode & 0o222) === 0) return false;
    await access(directory, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

async function inspectOpenSpecBinding(input: {
  repositoryId: string;
  absolutePath: string;
  storeId: string;
  workspaceRepositoryId: string;
  skipped: boolean;
}): Promise<OpenSpecRepositoryBinding> {
  const pointerPath = path.join(input.absolutePath, 'openspec', 'config.yaml');
  const pointer = await optionalText(pointerPath);
  const desired = `store: ${input.storeId}\n`;
  if (input.repositoryId === input.workspaceRepositoryId) {
    return {
      repositoryId: input.repositoryId,
      classification: 'workspace-store',
      selection: 'keep',
      configuredStoreId: input.storeId,
      pointerDiff: null,
      diagnostic: null,
    };
  }
  const [hasSpecs, hasChanges, canWrite] = await Promise.all([
    exists(path.join(input.absolutePath, 'openspec', 'specs')),
    exists(path.join(input.absolutePath, 'openspec', 'changes')),
    writable(input.absolutePath),
  ]);
  if (hasSpecs || hasChanges) {
    return {
      repositoryId: input.repositoryId,
      classification: 'local-authority',
      selection: 'blocked',
      configuredStoreId: null,
      pointerDiff: null,
      diagnostic: 'Repository contains local OpenSpec specs or changes',
    };
  }
  let configuredStoreId: string | null = null;
  let localSchema = false;
  if (pointer !== null) {
    try {
      const parsed = parse(pointer) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('OpenSpec config must be an object');
      }
      const record = parsed as Record<string, unknown>;
      if (typeof record.store === 'string' && record.store.trim()) {
        configuredStoreId = record.store.trim();
      } else if (typeof record.schema === 'string' && record.schema.trim()) {
        localSchema = true;
      } else {
        throw new Error('OpenSpec config has no Store pointer or local schema');
      }
    } catch {
      return {
        repositoryId: input.repositoryId,
        classification: 'damaged',
        selection: 'blocked',
        configuredStoreId: null,
        pointerDiff: null,
        diagnostic: 'OpenSpec config cannot be interpreted safely',
      };
    }
  }
  if (localSchema) {
    return {
      repositoryId: input.repositoryId,
      classification: 'local-authority',
      selection: 'blocked',
      configuredStoreId: null,
      pointerDiff: null,
      diagnostic: 'Repository declares a local OpenSpec schema',
    };
  }
  if (!canWrite) {
    return {
      repositoryId: input.repositoryId,
      classification: 'read-only',
      selection: 'blocked',
      configuredStoreId,
      pointerDiff: {
        path: 'openspec/config.yaml',
        before: pointer,
        after: configuredStoreId === input.storeId ? pointer : desired,
      },
      diagnostic: 'Repository is not writable by the current Runner',
    };
  }
  if (configuredStoreId === input.storeId) {
    return {
      repositoryId: input.repositoryId,
      classification: 'same-store',
      selection: input.skipped ? 'skip' : 'keep',
      configuredStoreId,
      pointerDiff: null,
      diagnostic: null,
    };
  }
  if (configuredStoreId !== null) {
    return {
      repositoryId: input.repositoryId,
      classification: 'other-store',
      selection: 'blocked',
      configuredStoreId,
      pointerDiff: null,
      diagnostic: `Repository points to another OpenSpec Store: ${configuredStoreId}`,
    };
  }
  return {
    repositoryId: input.repositoryId,
    classification: 'unconfigured',
    selection: input.skipped ? 'skip' : 'install',
    configuredStoreId: null,
    pointerDiff: input.skipped
      ? null
      : { path: 'openspec/config.yaml', before: null, after: desired },
    diagnostic: null,
  };
}

function source(repositoryId: string, file: string, detail: string): DetectionSource {
  return { repositoryId, file: file.replaceAll('\\', '/'), detail };
}

function nodePackageManager(files: { npm: boolean; pnpm: boolean; yarn: boolean }): {
  executable: string;
  argsFor: (script: string) => string[];
  source: string;
} {
  if (files.pnpm) {
    return { executable: 'pnpm', argsFor: (script) => ['run', script], source: 'pnpm-lock.yaml' };
  }
  if (files.yarn) {
    return { executable: 'yarn', argsFor: (script) => [script], source: 'yarn.lock' };
  }
  return { executable: 'npm', argsFor: (script) => ['run', script], source: 'package.json' };
}

function detectedPort(
  sources: Array<{ file: string; contents: string | null }>,
): { port: number; file: string } | null {
  for (const { file, contents } of sources) {
    if (!contents) continue;
    const match = /(?:--port(?:=|\s+)|\bport\s*[:=]\s*)(\d{2,5})/iu.exec(contents);
    const port = match ? Number(match[1]) : 0;
    if (port >= 1 && port <= 65_535) return { port, file };
  }
  return null;
}

function springPort(
  sources: Array<{ file: string; contents: string | null }>,
): { port: number; file: string } | null {
  for (const { file, contents } of sources) {
    if (!contents) continue;
    const match = /(?:^|\n)\s*server(?:\.port\s*=|:\s*(?:\r?\n\s+)?port:\s*)(\d{2,5})/iu.exec(
      contents,
    );
    const port = match ? Number(match[1]) : 0;
    if (port >= 1 && port <= 65_535) return { port, file };
  }
  return null;
}

async function inspectDetectedRepository(input: {
  id: string;
  name: string;
  absolutePath: string;
  configuredPath: string;
  remoteIdentity: string | null;
  openSpec: OpenSpecRepositoryBinding;
}): Promise<{ repository: DetectedRepository; unresolved: DetectionUnresolvedItem[] }> {
  const read = (file: string) => optionalText(path.join(input.absolutePath, file));
  const [
    packageJson,
    packageLock,
    pnpmLock,
    yarnLock,
    viteTs,
    viteJs,
    pom,
    gradle,
    gradleKts,
    appYaml,
    appYml,
    appProperties,
  ] = await Promise.all([
    read('package.json'),
    read('package-lock.json'),
    read('pnpm-lock.yaml'),
    read('yarn.lock'),
    read('vite.config.ts'),
    read('vite.config.js'),
    read('pom.xml'),
    read('build.gradle'),
    read('build.gradle.kts'),
    read('src/main/resources/application.yaml'),
    read('src/main/resources/application.yml'),
    read('src/main/resources/application.properties'),
  ]);
  const technologies: DetectedRepository['technologies'] = [];
  const commands: DetectedCommand[] = [];
  const services: DetectedService[] = [];
  const unresolved: DetectionUnresolvedItem[] = [];

  if (packageJson) {
    technologies.push('node');
    const parsed = JSON.parse(packageJson) as { scripts?: Record<string, unknown> };
    const scripts = parsed.scripts ?? {};
    const manager = nodePackageManager({
      npm: packageLock !== null,
      pnpm: pnpmLock !== null,
      yarn: yarnLock !== null,
    });
    for (const script of ['typecheck', 'lint', 'test', 'build']) {
      if (typeof scripts[script] !== 'string') continue;
      commands.push({
        id: `${input.id}-${script}`,
        repository: input.id,
        executable: manager.executable,
        args: manager.argsFor(script),
        cwd: '.',
        confidence: 'confirmed',
        sources: [source(input.id, 'package.json', `scripts.${script}`)],
        ...(script === 'test' ? { zeroTests: 'warning' as const } : {}),
      });
    }
    const devScript = typeof scripts.dev === 'string' ? scripts.dev : null;
    if (devScript) {
      const detected = detectedPort([
        { file: 'package.json', contents: devScript },
        { file: 'vite.config.ts', contents: viteTs },
        { file: 'vite.config.js', contents: viteJs },
      ]);
      services.push({
        id: `${input.id}-dev`,
        repository: input.id,
        ...(detected ? { port: detected.port } : {}),
        confidence: detected ? 'confirmed' : 'inferred',
        sources: [
          source(input.id, 'package.json', 'scripts.dev'),
          ...(detected ? [source(input.id, detected.file, `port ${detected.port}`)] : []),
        ],
      });
      if (!detected) {
        unresolved.push({
          code: 'service-port',
          repository: input.id,
          message: 'Development service port needs confirmation',
          source: source(input.id, 'package.json', 'scripts.dev'),
        });
      }
    }
  }

  if (pom) {
    technologies.push('maven');
    commands.push({
      id: `${input.id}-verify`,
      repository: input.id,
      executable: 'mvn',
      args: ['verify'],
      cwd: '.',
      confidence: 'inferred',
      sources: [source(input.id, 'pom.xml', 'Maven project')],
      zeroTests: 'warning',
    });
    const detected = springPort([
      { file: 'src/main/resources/application.yaml', contents: appYaml },
      { file: 'src/main/resources/application.yml', contents: appYml },
      { file: 'src/main/resources/application.properties', contents: appProperties },
    ]);
    const actuator = /spring-boot-starter-actuator/u.test(pom);
    if (/spring-boot/u.test(pom)) {
      services.push({
        id: `${input.id}-service`,
        repository: input.id,
        ...(detected ? { port: detected.port } : {}),
        ...(actuator ? { healthEndpoint: '/actuator/health' } : {}),
        confidence: detected && actuator ? 'confirmed' : 'inferred',
        sources: [
          source(input.id, 'pom.xml', 'Spring Boot dependencies'),
          ...(detected ? [source(input.id, detected.file, `server port ${detected.port}`)] : []),
        ],
      });
      if (!detected) {
        unresolved.push({
          code: 'service-port',
          repository: input.id,
          message: 'Spring service port needs confirmation',
          source: source(input.id, 'pom.xml', 'Spring Boot project'),
        });
      }
      if (!actuator) {
        unresolved.push({
          code: 'health-endpoint',
          repository: input.id,
          message: 'Spring health endpoint needs confirmation',
          source: source(input.id, 'pom.xml', 'No actuator dependency detected'),
        });
      }
    }
  }

  if (gradle || gradleKts) {
    technologies.push('gradle');
    commands.push({
      id: `${input.id}-build`,
      repository: input.id,
      executable: 'gradle',
      args: ['build'],
      cwd: '.',
      confidence: 'inferred',
      sources: [source(input.id, gradle ? 'build.gradle' : 'build.gradle.kts', 'Gradle project')],
      zeroTests: 'warning',
    });
  }

  if (technologies.length === 0) {
    unresolved.push({
      code: 'unknown-build',
      repository: input.id,
      message: 'No supported Node, Maven or Gradle build file was detected',
    });
  }
  for (const command of commands.filter((item) => item.confidence === 'inferred')) {
    const commandSource = command.sources[0];
    unresolved.push({
      code: 'command-review',
      repository: input.id,
      message: `Confirm inferred command: ${command.executable} ${command.args.join(' ')}`,
      ...(commandSource ? { source: commandSource } : {}),
    });
  }
  return {
    repository: {
      id: input.id,
      name: input.name,
      path: input.configuredPath,
      remoteIdentity: input.remoteIdentity,
      technologies,
      commands,
      services,
      openSpec: structuredClone(input.openSpec),
    },
    unresolved,
  };
}

async function optionalExistingConfig(workspace: string): Promise<SharedProjectConfig | null> {
  try {
    return (await loadProjectConfig(workspace)).shared;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function workspaceRelativePath(workspace: string, checkout: string): string {
  return path.relative(workspace, checkout).replaceAll('\\', '/') || '.';
}

async function resolveCheckoutChoices(input: {
  workspace: string;
  paths: readonly string[];
  repositories: readonly RepositorySnapshot[];
}): Promise<Map<string, string>> {
  const choices = new Map<string, string>();
  for (const checkout of input.paths) {
    const resolved = await realpath(path.resolve(input.workspace, checkout)).catch(() => null);
    const repository = input.repositories.find(({ path: candidate }) => candidate === resolved);
    if (!repository) {
      throw new Error(`Checkout is not an eligible Git root in the current scan: ${checkout}`);
    }
    const previous = choices.get(repository.id);
    if (previous !== undefined && previous !== repository.path) {
      throw new Error(
        `Select only one checkout for remote ${repository.remoteIdentity ?? repository.id}: ${previous}, ${repository.path}`,
      );
    }
    choices.set(repository.id, repository.path);
  }
  return choices;
}

export async function detectProjectConfiguration(input: {
  workspace: string;
  scanRoot: string;
  mode?: 'minimal' | 'verify';
  layout?: 'single' | 'multi';
  selectedRepositoryIds?: readonly string[];
  checkoutPaths?: readonly string[];
  storeId?: string;
  skippedPointerRepositoryIds?: readonly string[];
  entryHosts?: readonly string[];
  now?: () => Date;
  specificationAuthority?: OpenSpecStoreRegistrationPort;
}): Promise<{ draft: ProjectDetectionDraft; file: string }> {
  const workspace = await realpath(input.workspace);
  const workspaceRepositorySnapshot = await inspectRepository(workspace);
  if (!workspaceRepositorySnapshot) {
    throw new Error(
      `Workspace must be a Git repository root: ${workspace}. Use the business repository root for single-repository setup, or a separate Git repository alongside the business repositories.`,
    );
  }
  if (input.layout === 'single' && input.checkoutPaths?.length) {
    throw new Error('--checkout requires a multi-repository scan');
  }
  const snapshot =
    input.layout === 'single'
      ? {
          root: workspace,
          repositories: [workspaceRepositorySnapshot],
          groups: [[workspaceRepositorySnapshot]],
        }
      : await scanRepositoryCheckouts(input.scanRoot);
  const current = await optionalExistingConfig(workspace);
  const storeId =
    input.storeId ?? current?.specificationProvider?.store.id ?? slug(path.basename(workspace));
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(storeId)) {
    throw new Error('OpenSpec Store id must be lowercase kebab-case');
  }
  const root = await (input.specificationAuthority ?? new OpenSpecStoreRegistration()).inspect({
    storeId,
    workspace,
  });
  const minimal = input.mode === 'minimal';
  const skipped = new Set(input.skippedPointerRepositoryIds ?? []);
  const existingIds = new Map(
    (minimal ? current?.repositories : undefined)?.map((repository) => [
      path.resolve(workspace, repository.path),
      repository.id,
    ]),
  );
  const usedIds = new Set(existingIds.values());
  const identified = snapshot.repositories.map((repository) => {
    const existing = existingIds.get(repository.path);
    if (existing) return { repository, id: existing };
    const base = slug(repository.name);
    let id = base;
    for (let suffix = 2; usedIds.has(id); suffix += 1) id = `${base}-${suffix}`;
    usedIds.add(id);
    return { repository, id };
  });
  const workspaceRepositoryId = identified.find(
    ({ repository }) => repository.path === workspace,
  )?.id;
  if (!workspaceRepositoryId) {
    throw new Error(
      `Workspace Git root ${workspace} was not uniquely discovered in ${snapshot.root}. Choose a scan root containing the Workspace and its sibling repositories.`,
    );
  }
  const scopedIds =
    input.selectedRepositoryIds ??
    (minimal ? current?.repositories.map(({ id }) => id) : undefined);
  const identifiedByPath = new Map(identified.map((item) => [item.repository.path, item]));
  const selectedIds = new Set(scopedIds);
  for (const id of selectedIds) {
    if (identified.some((item) => item.id === id)) continue;
    const registered = current?.repositories.find((repository) => repository.id === id);
    if (registered) {
      const checkout = path.resolve(workspace, registered.path);
      throw new Error(
        `Registered checkout for ${id} was not found in the current scan: ${checkout}. Restore that directory or select a scope that excludes it.`,
      );
    }
    throw new Error(`Selected repository is not in the current scan: ${id}`);
  }
  const choices = await resolveCheckoutChoices({
    workspace,
    paths: input.checkoutPaths ?? [],
    repositories: snapshot.repositories,
  });
  const checkoutConflicts: CheckoutConflict[] = [];
  const selectedPaths = new Set<string>();
  for (const group of snapshot.groups) {
    const [first] = group;
    if (!first) continue;
    const explicitPath = choices.get(first.id);
    const candidates = group.map((repository) => identifiedByPath.get(repository.path)!);
    const scopedCandidates = candidates.filter(({ id }) => selectedIds.has(id));
    const inScope = !scopedIds || scopedCandidates.length > 0;
    const workspaceCheckout = group.find((repository) => repository.path === workspace);
    const included = inScope || explicitPath !== undefined || workspaceCheckout !== undefined;
    const registered = group.filter((repository) => existingIds.has(repository.path));
    if (included && registered.length > 1) {
      throw new Error(
        `Multiple registered checkouts share the same Git identity: ${registered.map(({ path }) => path).join(', ')}`,
      );
    }
    const existingPath = workspaceCheckout?.path ?? registered[0]?.path;
    if (explicitPath && existingPath && explicitPath !== existingPath) {
      throw new Error(
        `Selected checkout ${explicitPath} conflicts with the registered checkout ${existingPath}`,
      );
    }
    const selectedPath = included
      ? (explicitPath ?? existingPath ?? (group.length === 1 ? first.path : null))
      : null;
    if (
      input.selectedRepositoryIds &&
      (scopedCandidates.length > 1 ||
        (selectedPath &&
          scopedCandidates.some(({ repository }) => repository.path !== selectedPath)))
    ) {
      throw new Error(
        `Repository IDs ${scopedCandidates.map(({ id }) => id).join(', ')} conflict with checkout selection for ${first.remoteIdentity ?? first.path}. Use matching repository IDs and checkout paths.`,
      );
    }
    if (selectedPath) selectedPaths.add(selectedPath);
    if (group.length > 1) {
      checkoutConflicts.push({
        remoteIdentity: first.remoteIdentity,
        candidates: candidates.map(({ id, repository }) => ({
          id,
          path: workspaceRelativePath(workspace, repository.path),
        })),
        resolution: selectedPath ? 'selected' : included ? 'unresolved' : 'excluded',
        selectedPath: selectedPath ? workspaceRelativePath(workspace, selectedPath) : null,
      });
    }
  }
  const selected = identified.filter(({ repository }) => selectedPaths.has(repository.path));
  const inspected = await Promise.all(
    selected.map(async ({ repository, id }) => {
      const openSpec = await inspectOpenSpecBinding({
        repositoryId: id,
        absolutePath: repository.path,
        storeId,
        workspaceRepositoryId,
        skipped: skipped.has(id),
      });
      if (minimal) {
        const detected: DetectedRepository = {
          id,
          name: repository.name,
          path: path.relative(workspace, repository.path).replaceAll('\\', '/') || '.',
          remoteIdentity: repository.remoteIdentity,
          technologies: [],
          commands: [],
          services: [],
          openSpec,
        };
        return { repository: detected, unresolved: [] };
      }
      return inspectDetectedRepository({
        id,
        name: repository.name,
        absolutePath: repository.path,
        configuredPath: path.relative(workspace, repository.path).replaceAll('\\', '/') || '.',
        remoteIdentity: repository.remoteIdentity,
        openSpec,
      });
    }),
  );
  const repositories = await Promise.all(
    inspected.map(async ({ repository }) => ({
      ...repository,
      checkoutIdentity: await repositoryCheckoutIdentity(path.resolve(workspace, repository.path)),
    })),
  );
  const unresolved = inspected.flatMap((item) => item.unresolved);
  const commandNodes = repositories.flatMap((repository) =>
    repository.commands.map((command) => ({
      id: command.id,
      type: 'command' as const,
      repository: command.repository,
      dependsOn: [],
      required: true,
      covers: ['*'],
      executable: command.executable,
      args: command.args,
      cwd: command.cwd,
      timeoutMs: 10 * 60_000,
      cache: false,
      ...(command.zeroTests ? { zeroTests: command.zeroTests } : {}),
    })),
  );
  unresolved.push(
    ...repositories.flatMap((repository) =>
      repository.commands.map((command) => ({
        code: 'acceptance-coverage' as const,
        repository: repository.id,
        message: `Detected command ${command.id} uses workspace-wide Acceptance coverage; confirm or narrow the selector before approval`,
        ...(command.sources[0] ? { source: command.sources[0] } : {}),
      })),
    ),
  );
  const workspaceRepository = repositories.find(
    (repository) => repository.id === workspaceRepositoryId,
  )!;
  const detectedCandidate: SharedProjectConfig | null =
    !checkoutConflicts.some(({ resolution }) => resolution === 'unresolved') &&
    (minimal || commandNodes.length > 0)
      ? {
          apiVersion: 'repoctopus/v1alpha1',
          kind: 'RepoctopusWorkspace',
          workspace: {
            id: (minimal ? current?.workspace.id : undefined) ?? slug(path.basename(workspace)),
            repositoryId: workspaceRepository.id,
          },
          repositories: repositories.map((repository) => ({
            id: repository.id,
            path: repository.path,
          })),
          profiles: minimal
            ? (current?.profiles ?? [
                {
                  id: 'verify',
                  nodes: [
                    {
                      id: 'host-review',
                      type: 'host-review',
                      repository: workspaceRepository.id,
                      covers: ['*'],
                      required: true,
                      dependsOn: [],
                    },
                  ],
                },
              ])
            : [{ id: 'verify', nodes: commandNodes }],
          specificationProvider: {
            id: current?.specificationProvider?.id ?? 'specification-openspec',
            store: { id: storeId, repositoryId: workspaceRepository.id },
          },
        }
      : null;
  const candidateConfig: SharedProjectConfig | null = detectedCandidate
    ? {
        ...current,
        ...detectedCandidate,
      }
    : null;
  const baseConfigDigest = current ? hashProjectConfig(current) : null;
  const reconcile =
    current && candidateConfig ? reconcileProjectConfig(current, candidateConfig) : null;
  const capturedAt = (input.now ?? (() => new Date()))().toISOString();
  const storeBinding = {
    storeId,
    workspaceRepositoryId,
    workspaceRoot: workspace,
    root,
    repositories: repositories.map((repository) => structuredClone(repository.openSpec)),
  };
  const entrySkills = await planWorkspaceEntrySkills(
    workspace,
    input.entryHosts,
    (candidateConfig?.specificationProvider?.id ?? 'specification-openspec') ===
      'specification-openspec',
  );
  const content = {
    entrySkills,
    repositories,
    ...(checkoutConflicts.length > 0 ? { checkoutConflicts } : {}),
    unresolved,
    candidateConfig,
    baseConfigDigest,
    reconcile,
    storeBinding,
  };
  const draftId = projectDetectionDraftId(content);
  const draft: ProjectDetectionDraft = {
    apiVersion: 'repoctopus/v1alpha1',
    kind: 'ProjectDetectionDraft',
    draftId,
    status: 'candidate',
    capturedAt,
    scanRoot: snapshot.root,
    workspace,
    ...content,
  };
  const file = path.join(workspace, '.repoctopus', 'drafts', `project-detect-${draftId}.json`);
  await atomicWriteJson(file, draft, { containedRoot: workspace });
  return { draft, file };
}
