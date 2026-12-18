import { readOnce, invalidateTaskReads } from '../../services/task-observation.js';
import { applyLocalArchive } from './local-archive.js';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { access, readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';

import type { Context } from '@deepseek-ai/cordis';
import { parse as parseYaml } from 'yaml';

import { canonicalJson } from '../../domains/workflow-contract/canonical.js';
import { PLANNING_ARTIFACTS } from '../../domains/specification/artifacts.js';
import { assertLocalPreset } from './openspec-schema.js';
import { listOpenSpecStores } from './openspec-store-registration.js';
import { provePublishedArchive } from './prove-published-archive.js';
import type { SpecificationFileIdentity } from '../../domains/specification/closure-journal.js';
import {
  SPECIFICATION_API_VERSION,
  SpecificationChangeMissingError,
  type ArchiveRecoveryEvidence,
  type SpecificationArtifact,
  type PlanningArtifactSnapshot,
  type PlanningReviewDocument,
  type PlanningSnapshot,
  type SpecificationChange,
  type SpecificationClosurePlan,
  type SpecificationClosureResult,
  type SpecificationDiagnostic,
  type SpecificationProviderIdentity,
  type SpecificationSchemaInstructions,
  type SpecificationPlanningContext,
  type SpecificationValidation,
  type SpecificationTaskSet,
  type CompleteSpecificationTaskInput,
  type CompleteSpecificationTaskResult,
  type SpecificationFollowUpChange,
  type SpecificationFollowUpChangeInput,
  type SpecificationPhaseContext,
  type SpecificationEvidenceProjection,
} from '../../domains/specification/types.js';
import {
  completeSpecificationTaskDocument,
  parseSpecificationTasks,
  TASK_METADATA_FORMAT,
} from '../../domains/specification/tasks.js';
import {
  analyzeSpecificationClosure,
  parseRequirementIdentities,
  resolveTaskRequirementIdentities,
  type CapabilityPlanningInput,
  type RequirementIdentity,
} from '../../domains/specification/requirements.js';
import { createSpecificationPlanningManifest } from '../../domains/specification/planning-manifest.js';
import { createSpecificationPlanningGuidance } from '../../domains/specification/planning-guidance.js';
import { atomicWriteJson, atomicWriteText } from '../filesystem/atomic-write.js';
import { GitSpecificationCheckoutManager } from '../git/specification-checkout.js';
import { execute } from '../process/execute.js';
import {
  Specification,
  createSpecificationPhaseContext,
  specificationPhaseArtifacts,
  type PrepareSpecificationClosureInput,
  type CreateSpecificationChangeInput,
  type SpecificationLifecycleAction,
  type SpecificationRoot,
  type SpecificationWorkspace,
} from '../../services/specification.js';
import {
  installedOpenSpecVersion,
  OpenSpecProcess,
  type SpecificationProcessPort,
} from './openspec-process.js';
import { FileSpecificationClosureJournalStore } from './file-closure-journal-store.js';
import { readFileRaceSafe } from '../filesystem/race-safe-read.js';
import { IsolatedSpecificationClosureTransaction } from './isolated-closure-transaction.js';

import {
  completeCapabilityPurpose,
  discoverCapabilitySpecs,
  previewCanonicalSpecs,
} from './openspec-preview.js';

class PlanningDocumentError extends Error {
  constructor(
    readonly artifactId: 'tasks' | 'specs',
    message: string,
  ) {
    super(message);
  }
}

function readRequirements(workspace: string, file: string, id: string, source: string) {
  try {
    return parseRequirementIdentities(id, source);
  } catch (error) {
    const location = path.relative(workspace, file).split(path.sep).join('/');
    throw new PlanningDocumentError(
      'specs',
      `${location}: ${error instanceof Error ? error.message : String(error)}. Use a distinct, identifiable title for each requirement.`,
    );
  }
}

interface OpenSpecProviderConfig {
  workspaceRoot: string;
  specificationRoot: SpecificationRoot;
  process?: SpecificationProcessPort;
}

interface ContextResult {
  root?: {
    path?: unknown;
    source?: unknown;
    store_id?: unknown;
  } | null;
  status?: unknown;
}

interface ShowResult {
  id?: unknown;
  title?: unknown;
  deltas?: Array<{ spec?: unknown; operation?: unknown }>;
}

interface StatusResult {
  schemaName?: string;
  preset?: string;
  isPlanningComplete?: unknown;
  artifactPaths?: Record<string, { existingOutputPaths?: unknown }>;
  artifacts?: Array<{ id?: unknown; status?: unknown }>;
}

interface ValidationResult {
  items?: Array<{ id?: unknown; valid?: unknown; issues?: unknown }>;
}

interface InstructionsResult {
  context?: unknown;
  rules?: unknown[];
  artifactId?: unknown;
  schemaName?: unknown;
  instruction?: unknown;
  template?: unknown;
}

interface ArchiveResult {
  archive?: {
    archivedAs?: unknown;
    path?: unknown;
  };
}

const IDENTITY: SpecificationProviderIdentity = {
  id: 'openspec',
  version: installedOpenSpecVersion(),
  protocolVersion: SPECIFICATION_API_VERSION,
};

function sha256(value: unknown): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(canonicalJson(value)).digest('hex')}`;
}

function parseJson<T>(stdout: string, command: string): T {
  try {
    return JSON.parse(stdout) as T;
  } catch (cause) {
    throw new Error(`OpenSpec ${command} returned invalid JSON`, { cause });
  }
}

function artifactKind(id: string): SpecificationArtifact['kind'] | undefined {
  if (id === 'proposal') return 'proposal';
  if (id === 'design') return 'design';
  if (id === 'specs') return 'delta-specs';
  if (id === 'tasks') return 'tasks';
  if (id === 'verification') return 'verification';
  return undefined;
}

// Review prose independently of line endings and redundant blank lines. Preserve
// indentation, paragraph boundaries, Markdown hard breaks and fenced examples.
function planningTextDigest(text: string) {
  const lines: string[] = [];
  let fence: string | undefined;
  for (const line of text.replace(/\r\n?/gu, '\n').split('\n')) {
    if (fence) {
      lines.push(line);
      const end = line.trim();
      if (end.length >= fence.length && [...end].every((c) => c === fence![0])) fence = undefined;
      continue;
    }
    fence = /^ {0,3}([\x60]{3,}|~{3,})/u.exec(line)?.[1];
    if (!line.trim()) {
      if (lines.at(-1)) lines.push('');
    } else lines.push(line);
  }
  if (!fence && lines.at(-1) === '') lines.pop();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

async function artifactDigest(
  workspace: string,
  value: unknown,
): Promise<`sha256:${string}` | undefined> {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const files = await Promise.all(
    value.map(async (candidate) => {
      if (typeof candidate !== 'string')
        throw new Error('OpenSpec returned an invalid artifact path');
      const absolute = path.resolve(workspace, candidate);
      const relative = path.relative(workspace, absolute);
      if (
        relative === '' ||
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
      ) {
        throw new Error('OpenSpec artifact path escapes the workspace');
      }
      return {
        path: relative.split(path.sep).join('/'),
        digest: planningTextDigest(await readFile(absolute, 'utf8')),
      };
    }),
  );
  return sha256(files.sort((left, right) => left.path.localeCompare(right.path)));
}

async function readOfficialFile(workspace: string, file: string) {
  const absolute = path.resolve(workspace, file);
  const relative = path.relative(workspace, absolute).split(path.sep).join('/');
  if (!relative || relative.startsWith('../') || path.isAbsolute(relative)) {
    throw new Error('OpenSpec Evidence artifact path escapes workspace');
  }
  const captured = await readFileRaceSafe(absolute, 4 * 1024 * 1024, { bigint: true });
  const realRelative = path.relative(await realpath(workspace), captured.realPath);
  if (
    realRelative === '..' ||
    realRelative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(realRelative)
  ) {
    throw new Error('OpenSpec Evidence artifact resolves outside workspace');
  }
  const rawDigest = `sha256:${createHash('sha256').update(captured.bytes).digest('hex')}` as const;
  return { absolute, relative, rawDigest, contents: captured.bytes.toString('utf8') };
}

function reviewSummary(kind: PlanningArtifactSnapshot['kind'], contents: string): string {
  // Prefer a requirement title or a decision over generic document/section headings.
  const body = contents
    .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/u, '')
    .replace(/<!--[\s\S]*?-->/gu, '');
  const section =
    kind === 'design'
      ? /^(?:##\s+(?:Decisions|设计决策|决策)\s*)$([\s\S]*?)(?=^##\s|(?![\s\S]))/imu.exec(body)?.[1]
      : undefined;
  const lines = (section?.trim() || body).split(/\r?\n/u).map((line) => line.trim());
  const summary = lines
    .filter((line) => line && (!line.startsWith('#') || /^### Requirement:/iu.test(line)))
    .slice(0, section?.trim() ? undefined : 2)
    .map((line) => line.replace(/^(?:### Requirement:\s*|-\s*(?:\[[ x]\]\s*)?)/iu, ''))
    .join(' ');
  const preview = summary || lines.find(Boolean) || '';
  if (kind === 'design' && preview.length > 320) return preview.slice(0, 319) + '…';
  return preview.slice(0, 320);
}

function diagnostics(value: unknown): SpecificationDiagnostic[] {
  if (!Array.isArray(value)) return [];
  return value.map((issue, index) => {
    const record = issue && typeof issue === 'object' ? (issue as Record<string, unknown>) : {};
    const level = typeof record.level === 'string' ? record.level.toLowerCase() : null;
    const artifactId = typeof record.path === 'string' ? record.path : undefined;
    if (level !== 'info' && level !== 'warning' && level !== 'error') {
      return {
        code: 'openspec.diagnostic-level-invalid',
        severity: 'error',
        message: `OpenSpec returned an unsupported diagnostic level at issue ${index + 1}`,
        ...(artifactId ? { artifactId } : {}),
      };
    }
    return {
      code: typeof record.code === 'string' ? record.code : `openspec.issue.${index + 1}`,
      severity: level,
      message:
        typeof record.message === 'string'
          ? record.message
          : typeof record.path === 'string'
            ? `OpenSpec validation failed at ${record.path}`
            : 'OpenSpec validation failed',
      ...(artifactId ? { artifactId } : {}),
    };
  });
}

function proposalCapabilityDescriptions(source: string): Map<string, string> {
  const descriptions = new Map<string, string>();
  let inCapabilities = false;
  let acceptsNewCapabilities = false;
  for (const line of source.split(/\r?\n/u)) {
    const heading = /^(#{2,3})\s+(.+?)\s*$/u.exec(line);
    if (heading?.[1] === '##') {
      inCapabilities = heading[2]?.trim().toLowerCase() === 'capabilities';
      // Older official templates put capability entries directly below the H2.
      acceptsNewCapabilities = inCapabilities;
      continue;
    }
    if (!inCapabilities) continue;
    if (heading?.[1] === '###') {
      acceptsNewCapabilities = heading[2]?.trim().toLowerCase() === 'new capabilities';
      continue;
    }
    if (!acceptsNewCapabilities) continue;
    const entry = /^\s*-\s+`([^`]+)`:\s+(.+?)\s*$/u.exec(line);
    if (entry?.[1] && entry[2]) descriptions.set(entry[1], entry[2]);
  }
  return descriptions;
}

function specificationPurpose(source: string): string | null {
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  const start = lines.findIndex((line) => /^##\s+Purpose\s*$/iu.test(line));
  if (start < 0) return null;
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^##\s+/u.test(line)) break;
    body.push(line);
  }
  const purpose = body.join('\n').trim();
  return purpose || null;
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
    return false;
  }
}

async function readJsonFile<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, 'utf8')) as T;
}

async function tree(root: string, prefix = ''): Promise<Map<string, string>> {
  const output = new Map<string, string>();
  if (!(await exists(root))) return output;
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) {
      for (const [file, digest] of await tree(absolute, relative)) output.set(file, digest);
    } else if (entry.isFile()) {
      output.set(
        relative,
        createHash('sha256')
          .update(await readFile(absolute))
          .digest('hex'),
      );
    }
  }
  return output;
}

async function normalizedTextTree(root: string, prefix = ''): Promise<Map<string, string>> {
  const output = new Map<string, string>();
  if (!(await exists(root))) return output;
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) {
      for (const [file, digest] of await normalizedTextTree(absolute, relative)) {
        output.set(file, digest);
      }
    } else if (entry.isFile()) {
      output.set(
        relative,
        createHash('sha256')
          .update((await readFile(absolute, 'utf8')).replaceAll('\r\n', '\n'))
          .digest('hex'),
      );
    }
  }
  return output;
}

async function closureTreeDigest(workspace: string, changeId: string) {
  const files = await normalizedTextTree(path.join(workspace, 'openspec', 'changes', changeId));
  return sha256(
    [...files.entries()]
      .map(([file, digest]) => ({ file, digest }))
      .sort((a, b) => a.file.localeCompare(b.file)),
  );
}

type ArchiveScope = Pick<
  SpecificationClosurePlan,
  'changeId' | 'affectedCapabilities' | 'retiredCapabilities' | 'allowedPathPrefixes'
>;

function archiveScope(change: SpecificationChange): ArchiveScope {
  return {
    changeId: change.changeId,
    affectedCapabilities: change.affectedCapabilities,
    retiredCapabilities: change.retiredCapabilities,
    allowedPathPrefixes: [
      ...change.affectedCapabilities.map((id) => 'openspec/specs/' + id + '/'),
      'openspec/changes/' + change.changeId + '/',
      'openspec/changes/archive/',
    ].sort(),
  };
}

export class OpenSpecProvider extends Specification {
  private readonly workspace: string;
  private readonly specificationRoot: SpecificationRoot;
  private readonly process: SpecificationProcessPort;
  private readonly pendingRootChecks = new Map<AbortSignal | undefined, Promise<void>>();

  constructor(context: Context, config: OpenSpecProviderConfig) {
    super(context);
    this.workspace = realpathSync.native(config.workspaceRoot);
    this.specificationRoot = structuredClone(config.specificationRoot);
    this.process = config.process ?? new OpenSpecProcess();
  }

  identity(): SpecificationProviderIdentity {
    return structuredClone(IDENTITY);
  }

  override root(): SpecificationRoot {
    return structuredClone(this.specificationRoot);
  }

  override async verifyRoot(signal?: AbortSignal): Promise<SpecificationRoot> {
    await this.assertRoot(this.workspace, signal);
    return this.root();
  }

  override async activeChanges(signal?: AbortSignal): Promise<readonly string[]> {
    await this.assertRoot(this.workspace, signal);
    const result = await this.process.execute(
      ['list', '--json', '--store', this.specificationRoot.storeId],
      { cwd: this.workspace, ...(signal ? { signal } : {}) },
    );
    if (result.exitCode !== 0) throw new Error('OpenSpec could not list active changes');
    const { changes } = parseJson<{ changes?: Array<{ name?: string }> }>(result.stdout, 'list');
    if (!Array.isArray(changes)) throw new Error('OpenSpec returned an invalid change list');
    return changes.map(({ name }) => {
      if (typeof name !== 'string' || !name) throw new Error('OpenSpec returned an invalid change');
      return name;
    });
  }

  private async assertRoot(workspace: string, signal?: AbortSignal): Promise<void> {
    // Share only concurrent probes of the same checkout and cancellation scope.
    // A successful or failed probe is discarded before any caller resumes.
    if (workspace !== this.workspace) return this.checkRoot(workspace, signal);
    const active = this.pendingRootChecks.get(signal);
    if (active) return active;
    const pending = readOnce(
      JSON.stringify(['root', workspace, this.specificationRoot]),
      signal,
      () => this.checkRoot(workspace, signal),
    ).finally(() => {
      this.pendingRootChecks.delete(signal);
    });
    this.pendingRootChecks.set(signal, pending);
    return pending;
  }

  private async checkRoot(workspace: string, signal?: AbortSignal): Promise<void> {
    // OpenSpec 2 prefers the enclosing checkout over the registry, even with --store.
    // Check both facts independently so a duplicate Store id cannot grant write access.
    const { storeId } = this.specificationRoot;
    const [result, stores] = await Promise.all([
      this.process.execute(['context', '--json', '--store', storeId], {
        cwd: workspace,
        ...(signal ? { signal } : {}),
      }),
      listOpenSpecStores(this.process, workspace, signal),
    ]);
    const parsed = parseJson<ContextResult>(result.stdout, 'context');
    if (result.exitCode !== 0 || !parsed.root) {
      const status = Array.isArray(parsed.status)
        ? parsed.status
            .map((entry) =>
              entry && typeof entry === 'object' && 'message' in entry
                ? String((entry as { message: unknown }).message)
                : '',
            )
            .filter(Boolean)
            .join('; ')
        : '';
      throw new Error(
        `OpenSpec Store ${this.specificationRoot.storeId} is unavailable: ${status || result.stderr.trim() || 'context resolution failed'}`,
      );
    }
    if (parsed.root.store_id !== this.specificationRoot.storeId) {
      throw new Error(
        `OpenSpec Store identity mismatch: expected ${this.specificationRoot.storeId}`,
      );
    }
    if (typeof parsed.root.path !== 'string') {
      throw new Error(`OpenSpec Store ${this.specificationRoot.storeId} returned no root path`);
    }
    const registration = stores.find((store) => store.id === storeId);
    const registeredRoot =
      registration && path.isAbsolute(registration.root)
        ? await realpath(registration.root).catch(() => null)
        : null;
    if (!registeredRoot)
      throw new Error(`OpenSpec Store ${storeId} is unavailable: missing registration or checkout`);
    if (
      registeredRoot !== workspace ||
      !path.isAbsolute(parsed.root.path) ||
      (await realpath(parsed.root.path)) !== workspace
    ) {
      throw new Error(
        `OpenSpec Store ${this.specificationRoot.storeId} is registered to a different checkout`,
      );
    }
  }

  private async json<T>(workspace: string, args: string[], signal?: AbortSignal): Promise<T> {
    if (workspace === this.workspace && ['status', 'instructions', 'show'].includes(args[0]!)) {
      return readOnce(
        'spec-document:' + JSON.stringify([workspace, this.specificationRoot, ...args]),
        signal,
        () => this.executeJson<T>(workspace, args, signal),
      );
    }
    return this.executeJson<T>(workspace, args, signal);
  }

  private async executeJson<T>(
    workspace: string,
    args: string[],
    signal?: AbortSignal,
  ): Promise<T> {
    const primaryRoot = workspace === this.workspace;
    if (primaryRoot) await this.assertRoot(workspace, signal);
    const result = await this.process.execute(
      [...args, ...(primaryRoot ? ['--store', this.specificationRoot.storeId] : []), '--json'],
      {
        cwd: workspace,
        ...(signal ? { signal } : {}),
      },
    );
    if (result.exitCode !== 0) {
      const change =
        args[0] === 'show'
          ? args[1]
          : args.includes('--change')
            ? args[args.indexOf('--change') + 1]
            : undefined;
      if (change) {
        let findings: unknown;
        try {
          const payload = parseJson<{ status?: unknown }>(result.stdout, args[0]!);
          findings = payload.status;
        } catch {
          // A subprocess or transport error has no authoritative specification finding.
        }
        if (
          Array.isArray(findings) &&
          findings.some((finding: { code?: unknown; severity?: unknown; message?: unknown }) => {
            const { code, severity, message } = finding ?? {};
            return (
              severity === 'error' &&
              typeof message === 'string' &&
              ((code === 'change_error' &&
                (message.startsWith(`Change '${change}' not found`) ||
                  message.startsWith('No changes exist'))) ||
                (code === 'show_error' && message.startsWith(`Change "${change}" not found at `)))
            );
          })
        ) {
          throw new SpecificationChangeMissingError(change);
        }
      }
      const diagnostic = result.stderr.trim() || result.stdout.trim() || 'no diagnostic';
      throw new Error(`OpenSpec ${args.join(' ')} failed: ${diagnostic}`);
    }
    return parseJson<T>(result.stdout, args.join(' '));
  }

  async inspect(changeId: string, signal?: AbortSignal): Promise<SpecificationChange> {
    return this.inspectAt(this.workspace, changeId, signal);
  }

  override createChange(input: CreateSpecificationChangeInput) {
    return this.createChangeAt(this.workspace, input);
  }

  private async createChangeAt(workspace: string, input: CreateSpecificationChangeInput) {
    const { changeId, localPreset, signal } = input;
    const schema = 'spec-driven';
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(changeId))
      throw new Error('Invalid OpenSpec change id');
    if (localPreset !== undefined) await assertLocalPreset(workspace, localPreset, schema);
    if (workspace === this.workspace) await this.assertRoot(workspace, signal);
    else {
      const { root } = await this.json<ContextResult>(workspace, ['context'], signal);
      if (typeof root?.path !== 'string' || (await realpath(root.path)) !== workspace)
        throw new Error('OpenSpec resolved a different checkout');
    }
    if (await exists(path.join(workspace, 'openspec', 'changes', changeId))) {
      throw new Error(`OpenSpec change already exists: ${changeId}`);
    }
    const selection = localPreset ? ['--preset', localPreset] : ['--schema', schema];
    await this.json(workspace, ['new', 'change', changeId, ...selection], signal);
    // Creation changes documents, not the Store selected for this command.
    invalidateTaskReads('spec-document:');
    const planning = await this.planningContextAt(workspace, changeId, signal);
    if (planning.schemaName !== schema) throw new Error(`Expected OpenSpec schema ${schema}`);
    return planning;
  }

  override lifecycleActions(changeId: string, hook: string, signal?: AbortSignal) {
    return this.lifecycleActionsAt(this.workspace, changeId, hook, signal);
  }

  private async lifecycleActionsAt(
    workspace: string,
    changeId: string,
    hook: string,
    signal?: AbortSignal,
  ) {
    const { preset } = await this.json<StatusResult>(
      workspace,
      ['status', '--change', changeId],
      signal,
    );
    const result = await this.json<{
      actions: SpecificationLifecycleAction[];
      presets?: { name: string; actions?: SpecificationLifecycleAction[]; error?: unknown }[];
    }>(workspace, ['lifecycle', 'actions', '--at', hook], signal);
    const selected = result.presets?.find(({ name }) => name === preset);
    if (selected?.error) throw new Error(`Invalid OpenSpec lifecycle actions for preset ${preset}`);
    return [...(selected?.actions ?? []), ...result.actions].map(({ id, mode, instructions }) => ({
      id,
      mode,
      instructions,
    }));
  }

  override async tasks(changeId: string, signal?: AbortSignal): Promise<SpecificationTaskSet> {
    return this.tasksAt(this.workspace, changeId, signal);
  }

  override async completeTask(
    input: CompleteSpecificationTaskInput,
  ): Promise<CompleteSpecificationTaskResult> {
    return this.completeTaskAt(this.workspace, input);
  }

  private async completeTaskAt(
    workspace: string,
    input: CompleteSpecificationTaskInput,
  ): Promise<CompleteSpecificationTaskResult> {
    const status = await this.json<StatusResult>(
      workspace,
      ['status', '--change', input.changeId],
      input.signal,
    );
    const paths = status.artifactPaths?.tasks?.existingOutputPaths;
    if (!Array.isArray(paths) || paths.length !== 1 || typeof paths[0] !== 'string') {
      throw new Error('OpenSpec Tasks must resolve to exactly one official document');
    }
    const absolute = path.resolve(workspace, paths[0]);
    const relative = path.relative(workspace, absolute);
    if (
      relative === '' ||
      relative === '..' ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative)
    ) {
      throw new Error('OpenSpec Tasks path escapes the workspace');
    }
    const original = await readFile(absolute, 'utf8');
    const completed = completeSpecificationTaskDocument({
      changeId: input.changeId,
      taskId: input.taskId,
      taskRevision: input.taskRevision,
      ...(input.workId ? { workId: input.workId } : {}),
      document: original,
    });
    if (completed.updated) {
      await atomicWriteText(absolute, completed.document, {
        containedRoot: workspace,
        beforeCommit: async () => {
          if ((await readFile(absolute, 'utf8')) !== original) {
            throw new Error('OpenSpec Tasks changed while projecting completion');
          }
        },
      });
    }
    if (input.workId) {
      const receiptFile = this.taskReceiptFile(workspace, input.changeId);
      const current = (await exists(receiptFile))
        ? await readJsonFile<{
            schemaVersion: 1;
            receipts: Array<{
              taskId: string;
              taskRevision: `sha256:${string}`;
              workId: string;
            }>;
          }>(receiptFile)
        : { schemaVersion: 1 as const, receipts: [] };
      const receipts = [
        ...current.receipts.filter((receipt) => receipt.taskId !== input.taskId),
        { taskId: input.taskId, taskRevision: input.taskRevision, workId: input.workId },
      ].sort((left, right) => left.taskId.localeCompare(right.taskId));
      await atomicWriteJson(receiptFile, { schemaVersion: 1, receipts });
    }
    return {
      schemaVersion: 1,
      changeId: input.changeId,
      taskId: input.taskId,
      taskRevision: input.taskRevision,
      updated: completed.updated,
      tasks: completed.tasks,
    };
  }

  private async tasksAt(
    workspace: string,
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationTaskSet> {
    const id = changeId.trim();
    if (!id) throw new Error('Specification change id is required');
    const status = await this.json<StatusResult>(workspace, ['status', '--change', id], signal);
    return this.taskSetFromPaths(workspace, id, status.artifactPaths?.tasks?.existingOutputPaths);
  }

  override async reviewDocuments(
    changeId: string,
    artifacts: readonly PlanningArtifactSnapshot[],
  ): Promise<PlanningReviewDocument[]> {
    const workspace = this.workspace;
    const status = await this.json<StatusResult>(workspace, ['status', '--change', changeId]);
    const documents: PlanningReviewDocument[] = [];
    for (const artifact of artifacts) {
      const outputs = status.artifactPaths?.[artifact.id]?.existingOutputPaths;
      if (!Array.isArray(outputs) || outputs.some((file) => typeof file !== 'string'))
        throw new Error(`Missing official review paths for ${artifact.kind}`);
      if (
        !outputs.length &&
        status.artifacts?.some((item) => item.id === artifact.id && item.status === 'skipped')
      ) {
        const observed = await this.inspect(changeId);
        if (
          observed.artifacts.some(
            (item) =>
              item.id === artifact.id &&
              item.status === 'skipped' &&
              item.digest === artifact.digest,
          )
        )
          continue;
      }
      if (!outputs.length || (artifact.kind === 'tasks' && outputs.length !== 1))
        throw new Error(`Review documents drifted for ${artifact.kind}`);
      const files = (
        await Promise.all((outputs as string[]).map((file) => readOfficialFile(workspace, file)))
      ).sort((a, b) => a.relative.localeCompare(b.relative));
      const tasks =
        artifact.kind === 'tasks'
          ? await this.taskSetFromContents(workspace, changeId, files[0]!.contents)
          : undefined;
      const digest =
        tasks?.digest ??
        sha256(
          files.map((file) => ({ path: file.relative, digest: planningTextDigest(file.contents) })),
        );
      if (digest !== artifact.digest)
        throw new Error(
          `Review documents drifted for ${artifact.kind}; refresh the current decision`,
        );
      for (const file of files)
        documents.push({
          artifactId: artifact.id,
          kind: artifact.kind,
          path: file.relative,
          absolutePath: file.absolute,
          digest: file.rawDigest,
          summary: tasks
            ? tasks.tasks
                .slice(0, 2)
                .map((task) => `${task.taskId} ${task.title}`)
                .join(' · ')
                .slice(0, 320)
            : reviewSummary(artifact.kind, file.contents),
        });
    }
    return documents;
  }

  override evidenceProjection(
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationEvidenceProjection> {
    return this.evidenceProjectionAt(this.workspace, changeId, signal);
  }

  override provePublishedArchive(
    changeId: string,
    base: string,
    head: string,
    remote: string,
    branch: string,
    evidence: ArchiveRecoveryEvidence,
  ) {
    return provePublishedArchive(
      this.workspace,
      changeId,
      base,
      head,
      remote,
      branch,
      (cwd) => this.json<ArchiveResult>(cwd, ['archive', changeId, '--yes']),
      evidence,
    );
  }

  override closureExecutionStarted(changeId: string): Promise<boolean> {
    return new FileSpecificationClosureJournalStore(this.workspace).hasExecution(changeId);
  }

  private async evidenceProjectionAt(
    workspace: string,
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationEvidenceProjection> {
    // A configured machine check includes the official template digests. Resolve
    // them against exactly the status used to select its input files.
    const observed = this.json<StatusResult>(workspace, ['status', '--change', changeId], signal);
    const [status, schema] = await Promise.all([
      observed,
      this.planningInstructionsAt(workspace, changeId, signal, observed),
    ]);
    let tasks: SpecificationTaskSet | undefined;
    const files: SpecificationEvidenceProjection['files'][number][] = [];
    for (const [artifactId, artifact] of Object.entries(status.artifactPaths ?? {}).sort()) {
      if (!artifactKind(artifactId) || artifactId === 'verification') continue;
      const paths = artifact.existingOutputPaths;
      if (!Array.isArray(paths) || paths.some((file) => typeof file !== 'string')) {
        throw new Error('OpenSpec Evidence projection requires official artifact paths');
      }
      for (const file of paths as string[]) {
        const { relative, rawDigest, contents } = await readOfficialFile(workspace, file);
        if (artifactId === 'tasks') {
          if (tasks || paths.length !== 1)
            throw new Error('OpenSpec Tasks must have exactly one official document');
          tasks = await this.taskSetFromContents(workspace, changeId, contents);
        }
        // Completion is a separate Runtime fact, not part of the approved task semantics.
        files.push({
          path: relative,
          artifactId,
          rawDigest,
          semanticDigest: artifactId === 'tasks' ? tasks!.digest : rawDigest,
        });
      }
    }
    if (!tasks) throw new Error('OpenSpec Evidence projection requires official Tasks');
    if (new Set(files.map((file) => file.path)).size !== files.length) {
      throw new Error('OpenSpec Evidence projection contains duplicate official paths');
    }
    const stable = {
      schemaVersion: 1 as const,
      changeId,
      provider: this.identity(),
      root: this.root(),
      schemaDigest: schema.digest,
      policy: 'official-planning/v1' as const,
      files: files.sort((a, b) => a.path.localeCompare(b.path)),
      tasks,
    };
    return { ...stable, digest: sha256(stable) };
  }

  private async taskSetFromPaths(
    workspace: string,
    changeId: string,
    paths: unknown,
  ): Promise<SpecificationTaskSet> {
    if (Array.isArray(paths) && !paths.length) {
      throw new PlanningDocumentError(
        'tasks',
        `openspec/changes/${changeId}/tasks.md is missing. ${TASK_METADATA_FORMAT}`,
      );
    }
    if (!Array.isArray(paths) || paths.length !== 1 || typeof paths[0] !== 'string') {
      throw new Error('OpenSpec Tasks must resolve to exactly one official document');
    }
    const absolute = path.resolve(workspace, paths[0]);
    const relative = path.relative(workspace, absolute);
    if (
      relative === '' ||
      relative === '..' ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative)
    ) {
      throw new Error('OpenSpec Tasks path escapes the workspace');
    }
    return this.taskSetFromContents(workspace, changeId, await readFile(absolute, 'utf8'));
  }

  private async taskSetFromContents(
    workspace: string,
    changeId: string,
    contents: string,
  ): Promise<SpecificationTaskSet> {
    const requirements = await this.requirementAuthorityAt(workspace, changeId);
    let tasks: SpecificationTaskSet;
    try {
      tasks = resolveTaskRequirementIdentities(
        parseSpecificationTasks(changeId, contents),
        requirements,
      );
    } catch (error) {
      throw new PlanningDocumentError(
        'tasks',
        `openspec/changes/${changeId}/tasks.md: ${error instanceof Error ? error.message : String(error)}. ${TASK_METADATA_FORMAT}`,
      );
    }
    const receiptFile = this.taskReceiptFile(workspace, changeId);
    if (!(await exists(receiptFile))) return tasks;
    const saved = await readJsonFile<{
      schemaVersion: 1;
      receipts: Array<{
        taskId: string;
        taskRevision: `sha256:${string}`;
        workId: string;
      }>;
    }>(receiptFile);
    if (saved.schemaVersion !== 1 || !Array.isArray(saved.receipts)) {
      throw new Error('Specification Task completion Receipt store is invalid');
    }
    return {
      ...tasks,
      tasks: tasks.tasks.map((task) => {
        const receipt = saved.receipts.find(
          (candidate) =>
            candidate.taskId === task.taskId && candidate.taskRevision === task.taskRevision,
        );
        return task.status === 'completed' && receipt
          ? { ...task, completion: { source: 'runtime-work' as const, workId: receipt.workId } }
          : task;
      }),
    };
  }

  private async requirementAuthorityAt(
    workspace: string,
    changeId: string,
  ): Promise<RequirementIdentity[]> {
    const byIdentity = new Map<string, RequirementIdentity>();
    const roots = [
      path.join(workspace, 'openspec', 'specs'),
      path.join(workspace, 'openspec', 'changes', changeId, 'specs'),
    ];
    for (const root of roots) {
      for (const { id, specFile } of await discoverCapabilitySpecs(root)) {
        for (const requirement of readRequirements(
          workspace,
          specFile,
          id,
          await readFile(specFile, 'utf8'),
        )) {
          byIdentity.set(requirement.identity, requirement);
        }
      }
    }
    return [...byIdentity.values()].sort((left, right) =>
      left.identity.localeCompare(right.identity),
    );
  }

  private async closurePreflightAt(workspace: string, changeId: string) {
    const changeRoot = path.join(workspace, 'openspec', 'changes', changeId);
    const deltaRoot = path.join(changeRoot, 'specs');
    const proposal = await readFile(path.join(changeRoot, 'proposal.md'), 'utf8');
    const descriptions = proposalCapabilityDescriptions(proposal);
    const capabilities: CapabilityPlanningInput[] = [];
    for (const { id, specFile } of await discoverCapabilitySpecs(deltaRoot)) {
      const source = await readFile(specFile, 'utf8');
      capabilities.push({
        capabilityId: id,
        existed: await exists(path.join(workspace, 'openspec', 'specs', id, 'spec.md')),
        purpose: specificationPurpose(source) ?? descriptions.get(id)?.trim() ?? null,
        requirements: readRequirements(workspace, specFile, id, source),
      });
    }
    const analysis = analyzeSpecificationClosure(capabilities);
    // Reuse the existing preflight key. Only affected canonical specs can
    // change a merge preview while the authored proposal stays identical.
    const existing = capabilities
      .filter((c) => c.existed)
      .map((c) => path.join(workspace, 'openspec', 'specs', c.capabilityId, 'spec.md'));
    if (!existing.length) return analysis;
    const canonical = await artifactDigest(workspace, existing);
    return { ...analysis, digest: sha256({ analysis: analysis.digest, canonical }) };
  }

  private taskReceiptFile(workspace: string, changeId: string): string {
    const name = createHash('sha256').update(changeId).digest('hex');
    return path.join(workspace, '.repoctopus', 'specification-task-receipts', `${name}.json`);
  }

  override planningManifest(changeId: string, signal?: AbortSignal) {
    return this.manifestAt(this.workspace, changeId, signal);
  }

  override async observePlanning(
    changeId: string,
    signal?: AbortSignal,
  ): Promise<[ReturnType<typeof createSpecificationPlanningManifest>, SpecificationValidation]> {
    const id = changeId.trim();
    if (!id) throw new Error('Specification change id is required');
    const status = this.json<StatusResult>(this.workspace, ['status', '--change', id], signal);
    return Promise.all([
      this.manifestAt(this.workspace, id, signal, status),
      this.validateAt(this.workspace, id, { strict: true, ...(signal ? { signal } : {}) }, status),
    ]);
  }
  private async manifestAt(
    workspace: string,
    changeId: string,
    signal?: AbortSignal,
    sharedStatus?: Promise<StatusResult>,
  ) {
    const id = changeId.trim();
    if (!id) throw new Error('Specification change id is required');
    // One observation per manifest. Approval and write preflights each get a fresh status.
    const status =
      sharedStatus ?? this.json<StatusResult>(workspace, ['status', '--change', id], signal);
    const [change, schema] = await Promise.all([
      this.inspectAt(workspace, id, signal, status),
      this.planningInstructionsAt(workspace, id, signal, status),
    ]);
    return createSpecificationPlanningManifest({ change, specificationRoot: this.root(), schema });
  }

  override async planningInstructions(
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationSchemaInstructions> {
    return this.planningInstructionsAt(this.workspace, changeId, signal);
  }

  override async planningContext(
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationPlanningContext> {
    return this.planningContextAt(this.workspace, changeId, signal);
  }

  override async phaseContext(
    phase: SpecificationPhaseContext['phase'],
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationPhaseContext> {
    return this.phaseContextAt(this.workspace, phase, changeId, signal);
  }

  private async phaseContextAt(
    workspace: string,
    phase: SpecificationPhaseContext['phase'],
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationPhaseContext> {
    try {
      const planning = await this.planningContextAt(workspace, changeId, signal);
      return createSpecificationPhaseContext({
        phase,
        provider: this.identity(),
        artifacts: specificationPhaseArtifacts(phase, planning.artifacts, planning.schemaName),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (
        !(error instanceof SpecificationChangeMissingError && ['open', 'design'].includes(phase)) &&
        !(phase === 'open' && /change .* not found|no changes exist/iu.test(message))
      ) {
        throw error;
      }
      const bootstrapArtifacts = PLANNING_ARTIFACTS;
      return createSpecificationPhaseContext({
        phase,
        provider: this.identity(),
        artifacts: bootstrapArtifacts.map(({ id: artifactId, kind }) => {
          const instruction =
            `Bootstrap ${artifactId} for the named change through the configured OpenSpec Store. ` +
            'Use spec-driven by default. Follow the artifacts and completion rules of the explicitly selected OpenSpec schema.';
          const template = `Use the official ${artifactId} template resolved by the configured OpenSpec schema when materializing this new change.`;
          return {
            id: artifactId,
            kind,
            instruction,
            template,
          };
        }),
      });
    }
  }

  private async planningInstructionsAt(
    workspace: string,
    changeId: string,
    signal?: AbortSignal,
    sharedStatus?: Promise<StatusResult>,
  ): Promise<SpecificationSchemaInstructions> {
    // Authoring guidance is not an approval input. Only bind the artifact contract.
    const status = await (sharedStatus ??
      this.json<StatusResult>(workspace, ['status', '--change', changeId], signal));
    if (!status.schemaName) throw new Error('OpenSpec returned no schema name');
    const stable = {
      schemaVersion: 1 as const,
      schemaName: status.schemaName,
      provider: this.identity(),
      artifacts: PLANNING_ARTIFACTS.map(({ id, kind }) => ({ id, kind })),
    };
    return { ...stable, digest: sha256(stable) };
  }

  private async planningContextAt(
    workspace: string,
    changeId: string,
    signal?: AbortSignal,
    sharedStatus?: Promise<StatusResult>,
  ): Promise<SpecificationPlanningContext> {
    const id = changeId.trim();
    if (!id) throw new Error('Specification change id is required');
    const definitions = PLANNING_ARTIFACTS;
    const [status, results] = await Promise.all([
      sharedStatus ?? this.json<StatusResult>(workspace, ['status', '--change', id], signal),
      Promise.all(
        definitions.map(({ id: artifactId }) =>
          this.json<InstructionsResult>(
            workspace,
            ['instructions', artifactId, '--change', id],
            signal,
          ),
        ),
      ),
    ]);
    const artifacts = results.map((result, index) => {
      const { id: expectedId, kind } = definitions[index]!;
      if (
        result.artifactId !== expectedId ||
        typeof result.schemaName !== 'string' ||
        !result.schemaName.trim() ||
        result.schemaName !== status.schemaName ||
        typeof result.instruction !== 'string' ||
        !result.instruction.trim() ||
        typeof result.template !== 'string' ||
        !result.template.trim()
      ) {
        throw new Error(`OpenSpec returned invalid official instructions for ${expectedId}`);
      }
      const instruction = [
        result.instruction,
        result.context,
        ...(Array.isArray(result.rules) ? result.rules : []),
      ]
        .filter((value) => typeof value === 'string' && value.trim())
        .join('\n\n');
      return {
        id: expectedId,
        kind,
        instruction,
        template: result.template,
      };
    });
    if (!status.schemaName) throw new Error('OpenSpec returned no schema name');
    const stable = {
      schemaVersion: 1 as const,
      schemaName: status.schemaName,
      provider: this.identity(),
      artifacts,
    };
    return { ...stable, digest: sha256(stable) };
  }

  // A reply authorizes the Shape already shown. Recheck the Store and inputs,
  // but do not ask the CLI to render the same plan again.
  override async canReuseProposal(snapshot: PlanningSnapshot, signal?: AbortSignal) {
    const root = this.root();
    if (
      snapshot.specificationRoot.storeId !== root.storeId ||
      snapshot.specificationRoot.repositoryId !== root.repositoryId ||
      canonicalJson(snapshot.provider) !== canonicalJson(this.identity())
    )
      return false;
    await this.assertRoot(this.workspace, signal);
    if (!(await this.matchesApprovedPlan(snapshot, signal))) return false;
    if (await exists(path.join(this.workspace, 'openspec', 'schemas', 'spec-driven'))) return false;
    const config = path.join(this.workspace, 'openspec', 'config.yaml');
    if (await exists(config)) {
      const settings = parseYaml(await readFile(config, 'utf8')) as {
        schema?: string;
        presets?: unknown;
      } | null;
      if (settings?.presets || (settings?.schema && settings.schema !== 'spec-driven'))
        return false;
    }
    const preflight = await this.closurePreflightAt(this.workspace, snapshot.changeId);
    if (!preflight.valid) return false;
    signal?.throwIfAborted();
    return (
      snapshot.validationDigest ===
      sha256({
        changeId: snapshot.changeId,
        strict: true,
        valid: true,
        diagnostics: [],
        closurePreflightDigest: preflight.digest,
      })
    );
  }

  // Reuse the approved interpretation only while its local inputs still match.
  // Custom layouts and drift fall back to the official status/show path.
  override async matchesApprovedPlan(snapshot: PlanningSnapshot, signal?: AbortSignal) {
    const id = snapshot.changeId;
    if (
      snapshot.schema.schemaName !== 'spec-driven' ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(id) ||
      snapshot.artifacts.length !== 4
    )
      return false;
    const workspace = this.workspace;
    const root = path.join(workspace, 'openspec', 'changes', id);
    signal?.throwIfAborted();
    try {
      const metadataFile = path.join(root, '.openspec.yaml');
      const metadata: unknown = (await exists(metadataFile))
        ? parseYaml(await readFile(metadataFile, 'utf8'))
        : null;
      const metadataDigest = metadata == null ? null : sha256(metadata);
      const artifacts = await Promise.all(
        ['design', 'proposal', 'specs', 'tasks'].map(async (artifactId) => {
          const files =
            artifactId === 'specs'
              ? (await discoverCapabilitySpecs(path.join(root, 'specs'))).map((s) => s.specFile)
              : [path.join(root, artifactId + '.md')];
          const digest =
            artifactId === 'tasks'
              ? (await this.taskSetFromPaths(workspace, id, files)).digest
              : await artifactDigest(workspace, files);
          return { id: artifactId, kind: artifactKind(artifactId), status: 'ready', digest };
        }),
      );
      return (
        artifacts.every(
          (a) => a.digest && snapshot.artifacts.some((b) => a.id === b.id && a.digest === b.digest),
        ) && sha256({ id, artifacts, metadataDigest }) === snapshot.changeDigest
      );
    } catch {
      signal?.throwIfAborted();
      return false;
    }
  }

  private async inspectAt(
    workspace: string,
    changeId: string,
    signal?: AbortSignal,
    sharedStatus?: Promise<StatusResult>,
  ): Promise<SpecificationChange> {
    const id = changeId.trim();
    if (!id) throw new Error('Specification change id is required');
    const [shown, status] = await Promise.all([
      this.json<ShowResult>(
        workspace,
        ['show', id, '--type', 'change', '--no-interactive'],
        signal,
      ),
      sharedStatus ?? this.json<StatusResult>(workspace, ['status', '--change', id], signal),
    ]);
    const metadataFile = path.join(workspace, 'openspec', 'changes', id, '.openspec.yaml');
    const metadata = (await exists(metadataFile))
      ? (parseYaml(await readFile(metadataFile, 'utf8')) as unknown)
      : null;
    const metadataDigest = metadata === null ? null : sha256(metadata);
    const officialStatuses = new Map<string, string>();
    for (const entry of status.artifacts ?? []) {
      if (typeof entry.id !== 'string' || typeof entry.status !== 'string') {
        throw new Error('OpenSpec returned an invalid artifact status');
      }
      if (officialStatuses.has(entry.id)) {
        throw new Error(`OpenSpec returned duplicate artifact status: ${entry.id}`);
      }
      if (!['ready', 'blocked', 'done', 'skipped'].includes(entry.status)) {
        throw new Error(`OpenSpec returned an unsupported artifact status: ${entry.status}`);
      }
      officialStatuses.set(entry.id, entry.status);
    }
    const artifactIds = new Set([
      ...Object.keys(status.artifactPaths ?? {}),
      ...officialStatuses.keys(),
    ]);
    const artifacts = (
      await Promise.all(
        [...artifactIds].map(async (artifactId): Promise<SpecificationArtifact | undefined> => {
          const kind = artifactKind(artifactId);
          if (!kind) return undefined;
          const outputs = status.artifactPaths?.[artifactId]?.existingOutputPaths;
          if (officialStatuses.get(artifactId) === 'skipped') {
            if (Array.isArray(outputs) && outputs.length > 0) {
              throw new Error(`OpenSpec skipped artifact has output paths: ${artifactId}`);
            }
            return {
              id: artifactId,
              kind,
              status: 'skipped',
              digest: sha256({
                schemaVersion: 1,
                provider: this.identity(),
                changeId: id,
                artifactId,
                kind,
                status: 'skipped',
                metadataDigest,
              }),
            };
          }
          const digest =
            kind === 'tasks'
              ? Array.isArray(outputs) && outputs.length === 0
                ? null
                : await this.taskSetFromPaths(workspace, id, outputs).then(
                    (set) => set.digest,
                    (error: unknown) => {
                      // The malformed document still has an identity for repair. Only a
                      // strict, valid task projection may pass the approval gate.
                      if (!(error instanceof PlanningDocumentError)) throw error;
                      return artifactDigest(workspace, outputs);
                    },
                  )
              : await artifactDigest(workspace, outputs);
          return {
            id: artifactId,
            kind,
            status: digest ? 'ready' : 'missing',
            ...(digest ? { digest } : {}),
          };
        }),
      )
    )
      .filter((artifact): artifact is SpecificationArtifact => artifact !== undefined)
      .sort((left, right) => left.id.localeCompare(right.id));
    const affectedCapabilities = [
      ...new Set(
        (shown.deltas ?? [])
          .map((delta) => delta.spec)
          .filter((spec): spec is string => typeof spec === 'string' && spec.length > 0),
      ),
    ].sort();
    const retirementEnabled =
      metadata !== null &&
      typeof metadata === 'object' &&
      (metadata as Record<string, unknown>).retire_capabilities === true;
    const operations = new Map<string, string[]>();
    for (const delta of shown.deltas ?? []) {
      if (typeof delta.spec !== 'string' || typeof delta.operation !== 'string') continue;
      operations.set(delta.spec, [...(operations.get(delta.spec) ?? []), delta.operation]);
    }
    const retiredCapabilities = retirementEnabled
      ? [...operations.entries()]
          .filter(([, capabilityOperations]) =>
            capabilityOperations.every((operation) => operation === 'REMOVED'),
          )
          .map(([capability]) => capability)
          .sort()
      : [];
    const semantic = {
      id: typeof shown.id === 'string' ? shown.id : id,
      title: typeof shown.title === 'string' ? shown.title : id,
      planningComplete: status.isPlanningComplete === true,
      artifacts,
      affectedCapabilities,
      retiredCapabilities,
      metadataDigest,
    };
    return {
      apiVersion: SPECIFICATION_API_VERSION,
      kind: 'SpecificationChange',
      ...(status.schemaName ? { schemaName: status.schemaName } : {}),
      changeId: semantic.id,
      title: semantic.title,
      provider: this.identity(),
      changeDigest: sha256({ id: semantic.id, artifacts, metadataDigest }),
      planningComplete: semantic.planningComplete,
      artifacts,
      affectedCapabilities,
      retiredCapabilities,
    };
  }

  async validate(
    changeId: string,
    options: { strict?: boolean; signal?: AbortSignal } = {},
  ): Promise<SpecificationValidation> {
    return this.validateAt(this.workspace, changeId, options);
  }

  private async validateAt(
    workspace: string,
    changeId: string,
    options: { strict?: boolean; signal?: AbortSignal } = {},
    sharedStatus?: Promise<StatusResult>,
  ): Promise<SpecificationValidation> {
    const args = ['validate', changeId, '--type', 'change', '--no-interactive'];
    if (options.strict !== false) args.push('--strict');
    const primaryRoot = workspace === this.workspace;
    if (primaryRoot) await this.assertRoot(workspace, options.signal);
    const result = await this.process.execute(
      [...args, ...(primaryRoot ? ['--store', this.specificationRoot.storeId] : []), '--json'],
      {
        cwd: workspace,
        ...(options.signal ? { signal: options.signal } : {}),
      },
    );
    const parsed = parseJson<ValidationResult>(result.stdout, args.join(' '));
    const item = parsed.items?.find((candidate) => candidate.id === changeId) ?? parsed.items?.[0];
    const findings = diagnostics(item?.issues);
    let valid = result.exitCode === 0 && item?.valid === true;
    let closurePreflightDigest: `sha256:${string}` | null = null;
    if (valid && findings.some(({ severity }) => severity === 'error')) {
      valid = false;
      findings.push({
        code: 'openspec.validation-contract-conflict',
        severity: 'error',
        message: 'OpenSpec reported a valid result containing an error diagnostic',
      });
    }
    if (valid && options.strict !== false) {
      try {
        const preflight = await this.closurePreflightAt(workspace, changeId);
        closurePreflightDigest = preflight.digest;
        const changeRoot = `openspec/changes/${changeId}`;
        for (const message of preflight.diagnostics) {
          findings.push({
            code: 'repoctopus.closure-preflight-invalid',
            severity: 'error',
            artifactId: 'specs',
            message: `${changeRoot}/specs: ${message}. Check the capability's spec.md and its description in ${changeRoot}/proposal.md.`,
          });
        }
        if (preflight.valid)
          findings.push(
            ...(await previewCanonicalSpecs(
              workspace,
              changeId,
              preflight.newCapabilityPurposes,
              preflight.retiredCapabilities,
            )),
          );
        const taskPath = `${changeRoot}/tasks.md`;
        const tasks = sharedStatus
          ? await this.taskSetFromPaths(
              workspace,
              changeId,
              (await sharedStatus).artifactPaths?.tasks?.existingOutputPaths,
            )
          : await this.tasksAt(workspace, changeId, options.signal);
        for (const task of tasks.tasks) {
          if (!task.acceptanceCriteria.length)
            findings.push({
              code: 'repoctopus.task-acceptance-missing',
              severity: 'error',
              artifactId: 'tasks',
              message: `${taskPath}: Task ${task.taskId} requires at least one explicit Acceptance criterion. ${TASK_METADATA_FORMAT}`,
            });
        }
      } catch (error) {
        if (!(error instanceof PlanningDocumentError)) throw error;
        findings.push({
          code:
            error.artifactId === 'tasks'
              ? 'repoctopus.task-document-invalid'
              : 'repoctopus.requirement-identity-invalid',
          severity: 'error',
          artifactId: error.artifactId,
          message: error.message,
        });
      }
      valid = !findings.some(({ severity }) => severity === 'error');
    }
    if (!valid && findings.length === 0) {
      findings.push({
        code: 'openspec.validation-failed',
        severity: 'error',
        message: result.stderr.trim() || 'OpenSpec strict validation failed',
      });
    }
    const semantic = {
      changeId,
      strict: options.strict !== false,
      valid,
      diagnostics: findings,
      closurePreflightDigest,
    };
    return {
      apiVersion: SPECIFICATION_API_VERSION,
      kind: 'SpecificationValidation',
      changeId,
      provider: this.identity(),
      strict: semantic.strict,
      valid,
      validationDigest: sha256(semantic),
      diagnostics: findings,
    };
  }

  async prepareClosure(input: PrepareSpecificationClosureInput): Promise<SpecificationClosurePlan> {
    return this.prepareClosureAt(this.workspace, input);
  }

  override async archiveLocal(input: Parameters<NonNullable<Specification['archiveLocal']>>[0]) {
    const { approval, changeId, signal } = input;
    if (
      changeId !== approval.changeId ||
      approval.specificationRoot.repositoryId !== this.root().repositoryId
    )
      throw new Error('Local Archive approval mismatch');
    return applyLocalArchive({
      ...input,
      workspace: this.workspace,
      capabilities: approval.affectedCapabilities,
      stage: async (directory) => {
        // Validate the exact staged copy that will be archived. Local recovery is
        // owned by applyLocalArchive and never depends on a publication journal.
        await this.assertRoot(this.workspace, signal);
        const change = await this.inspectForArchive(directory, changeId, signal, approval);
        return this.applyOfficialArchive(directory, archiveScope(change), signal);
      },
    });
  }

  override async closeReviewed(
    input: PrepareSpecificationClosureInput,
    approval: PlanningSnapshot,
  ) {
    if (
      !input.expectedSourceOid ||
      input.changeId !== approval.changeId ||
      (await this.closureExecutionStarted(input.changeId))
    )
      throw new Error('Reviewed closure requires a new, bound execution');
    const plan = await this.prepareClosureAt(this.workspace, input, approval);
    return this.closeAt(this.workspace, plan, input.signal, approval);
  }

  private async inspectForArchive(
    workspace: string,
    changeId: string,
    signal?: AbortSignal,
    approval?: PlanningSnapshot,
  ) {
    const status = this.json<StatusResult>(workspace, ['status', '--change', changeId], signal);
    const [change, validation] = await Promise.all([
      this.inspectAt(workspace, changeId, signal, status),
      this.validateAt(
        workspace,
        changeId,
        { strict: true, ...(signal ? { signal: signal } : {}) },
        status,
      ),
    ]);
    if (approval) {
      const manifest = createSpecificationPlanningManifest({
        change,
        specificationRoot: this.root(),
        schema: { ...approval.schema, provider: change.provider },
      });
      if (manifest.semanticDigest !== approval.planningManifestDigest)
        throw new Error('Reviewed OpenSpec inputs changed. Return to Shape before Archive.');
    }
    if (!validation.valid) {
      throw new Error(`Specification change is not valid: ${changeId}`);
    }
    return change;
  }

  private async prepareClosureAt(
    workspace: string,
    input: PrepareSpecificationClosureInput,
    approval?: PlanningSnapshot,
  ): Promise<SpecificationClosurePlan> {
    const frozen = await new FileSpecificationClosureJournalStore(workspace).planForChange(
      input.changeId,
    );
    if (frozen) {
      if (approval) throw new Error('Resume the frozen Specification closure');
      if (
        frozen.mergeFactsDigest !== input.mergeFactsDigest ||
        frozen.targetBaselineDigest !== input.targetBaselineDigest ||
        (input.expectedSourceOid !== undefined && frozen.sourceOid !== input.expectedSourceOid)
      )
        throw new Error(
          'Specification closure has an existing frozen execution; reconcile its original plan',
        );
      return frozen;
    }
    const change = await this.inspectForArchive(workspace, input.changeId, input.signal, approval);
    await this.newCapabilityPurposesAt(workspace, change.changeId, change.affectedCapabilities);
    const closureChangeDigest = await closureTreeDigest(workspace, change.changeId);
    const base = {
      sourceOid:
        input.expectedSourceOid ??
        (await execute('git', ['rev-parse', 'HEAD'], { cwd: workspace })).stdout.trim(),
      apiVersion: SPECIFICATION_API_VERSION,
      kind: 'SpecificationClosurePlan' as const,
      provider: this.identity(),
      changeDigest: closureChangeDigest,
      mergeFactsDigest: input.mergeFactsDigest,
      targetBaselineDigest: input.targetBaselineDigest,
      ...archiveScope(change),
    };
    return { ...base, planDigest: sha256(base) };
  }

  private async newCapabilityPurposesAt(
    workspace: string,
    changeId: string,
    affectedCapabilities: readonly string[],
  ): Promise<Map<string, string>> {
    const changeRoot = path.join(workspace, 'openspec', 'changes', changeId);
    return this.newCapabilityPurposesFromChangeAt(
      workspace,
      changeRoot,
      affectedCapabilities,
      async (capability) =>
        exists(path.join(workspace, 'openspec', 'specs', capability, 'spec.md')),
    );
  }

  private async newCapabilityPurposesFromChangeAt(
    workspace: string,
    changeRoot: string,
    affectedCapabilities: readonly string[],
    capabilityExisted: (capability: string) => boolean | Promise<boolean>,
  ): Promise<Map<string, string>> {
    const proposal = await readFile(path.join(changeRoot, 'proposal.md'), 'utf8');
    const descriptions = proposalCapabilityDescriptions(proposal);
    const purposes = new Map<string, string>();
    for (const capability of affectedCapabilities) {
      if (await capabilityExisted(capability)) continue;
      const deltaSpec = path.join(changeRoot, 'specs', capability, 'spec.md');
      const explicitPurpose = (await exists(deltaSpec))
        ? specificationPurpose(await readFile(deltaSpec, 'utf8'))
        : null;
      const purpose = explicitPurpose ?? descriptions.get(capability)?.trim();
      if (!purpose) {
        throw new Error(
          `New capability ${capability} requires a Proposal capability description before Archive`,
        );
      }
      purposes.set(capability, purpose);
    }
    return purposes;
  }

  private async completeNewCapabilityPurposesAt(
    workspace: string,
    changeId: string,
    purposes: ReadonlyMap<string, string>,
  ): Promise<void> {
    for (const [capability, purpose] of purposes) {
      const file = path.join(workspace, 'openspec', 'specs', capability, 'spec.md');
      const source = await readFile(file, 'utf8');
      const completed = completeCapabilityPurpose(source, changeId, purpose);
      if (completed === source) continue;
      await atomicWriteText(file, completed, {
        containedRoot: workspace,
      });
    }
  }

  private async assertArchivedSpecificationsAt(
    workspace: string,
    capabilities: readonly string[],
    signal?: AbortSignal,
  ): Promise<void> {
    const storeArgs =
      workspace === this.workspace ? ['--store', this.specificationRoot.storeId] : [];
    for (const capability of capabilities) {
      const args = [
        'validate',
        capability,
        '--type',
        'spec',
        '--no-interactive',
        '--strict',
        ...storeArgs,
        '--json',
      ];
      const result = await this.process.execute(args, {
        cwd: workspace,
        ...(signal ? { signal } : {}),
      });
      const parsed = parseJson<ValidationResult>(result.stdout, args.join(' '));
      const item =
        parsed.items?.find((candidate) => candidate.id === capability) ?? parsed.items?.[0];
      if (result.exitCode !== 0 || item?.valid !== true) {
        const findings = diagnostics(item?.issues);
        throw new Error(
          `Archived Specification is not valid: ${capability}${
            findings.length > 0 ? ` (${findings.map((finding) => finding.message).join('; ')})` : ''
          }`,
        );
      }
    }
  }

  private async assertClosurePostconditionsAt(input: {
    workspace: string;
    plan: ArchiveScope;
    archiveId: string;
    changedFiles: readonly string[];
    purposes: ReadonlyMap<string, string>;
    signal?: AbortSignal;
  }): Promise<void> {
    if (await exists(path.join(input.workspace, 'openspec', 'changes', input.plan.changeId))) {
      throw new Error('Archived Specification still contains the active Change');
    }
    const archiveRoot = path.join(input.workspace, 'openspec', 'changes', 'archive');
    const matchingArchives = (await readdir(archiveRoot, { withFileTypes: true })).filter(
      (entry) => entry.isDirectory() && entry.name === input.archiveId,
    );
    if (matchingArchives.length !== 1) {
      throw new Error('Archived Specification must contain exactly one expected archive');
    }
    for (const [capability, purpose] of input.purposes) {
      const source = await readFile(
        path.join(input.workspace, 'openspec', 'specs', capability, 'spec.md'),
        'utf8',
      );
      if (!source.includes('## Purpose') || !source.includes(purpose)) {
        throw new Error(`Archived Specification Purpose was not synchronized: ${capability}`);
      }
    }
    for (const capability of input.plan.retiredCapabilities) {
      if (await exists(path.join(input.workspace, 'openspec', 'specs', capability, 'spec.md'))) {
        throw new Error(`Archived Specification capability was not retired: ${capability}`);
      }
    }
    const activeCapabilities = input.plan.affectedCapabilities.filter(
      (capability) => !input.plan.retiredCapabilities.includes(capability),
    );
    await this.assertArchivedSpecificationsAt(input.workspace, activeCapabilities, input.signal);

    const outside = input.changedFiles.filter(
      (file) =>
        !input.plan.allowedPathPrefixes.some((prefix) =>
          file.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`),
        ),
    );
    if (outside.length > 0) {
      throw new Error(
        `Archived Specification changed paths outside the closure plan: ${outside.join(', ')}`,
      );
    }
  }

  async close(
    plan: SpecificationClosurePlan,
    signal?: AbortSignal,
  ): Promise<SpecificationClosureResult> {
    return this.closeAt(this.workspace, plan, signal);
  }

  override openFollowUp(
    input: SpecificationFollowUpChangeInput,
  ): Promise<SpecificationFollowUpChange> {
    return this.openFollowUpAt(this.workspace, input);
  }

  private async openFollowUpAt(
    workspace: string,
    input: SpecificationFollowUpChangeInput,
  ): Promise<SpecificationFollowUpChange> {
    if (
      !/^[a-z0-9][a-z0-9-]*$/u.test(input.changeId) ||
      !input.originalChangeId.trim() ||
      !/^sha256:[a-f0-9]{64}$/u.test(input.publicationReceiptDigest) ||
      !input.rationale.trim() ||
      input.affectedMergeRequests.length === 0
    ) {
      throw new Error('Follow-up Specification Change input is invalid');
    }
    const active = path.join(workspace, 'openspec', 'changes', input.changeId);
    if (await exists(active))
      throw new Error(`Follow-up Specification Change already exists: ${input.changeId}`);
    await this.json<unknown>(
      workspace,
      ['new', 'change', input.changeId, '--schema', 'spec-driven'],
      input.signal,
    );
    const references = input.affectedMergeRequests
      .map(
        (mergeRequest) =>
          `- ${mergeRequest.provider}:${mergeRequest.repositoryId}#${mergeRequest.number} (${mergeRequest.url})`,
      )
      .join('\n');
    const proposal = `# Proposal

## Why

已完成 Change \`${input.originalChangeId}\` 的发布后语义审查确认需要规格修正。原 Publication Receipt：\`${input.publicationReceiptDigest}\`。

${input.rationale}

受影响的 Merge Request：

${references}

## What Changes

- 重新评估上述远端变更对已接受行为契约的影响。
- 通过本普通 OpenSpec Change 更新必要的 Delta Specs、Design 和 Tasks。
- 不修改原归档 Change、Closure Receipt 或已完成 Run。

## Capabilities

### Modified Capabilities

- 待 Design 阶段根据审查证据确定。

## Impact

本 Change 从标准 Open 阶段进入 Design 审批；在规格影响范围获批前不得开始 Build。
`;
    await atomicWriteText(path.join(active, 'proposal.md'), proposal, { containedRoot: workspace });
    return {
      apiVersion: SPECIFICATION_API_VERSION,
      kind: 'SpecificationFollowUpChange',
      changeId: input.changeId,
      originalChangeId: input.originalChangeId,
      publicationReceiptDigest: input.publicationReceiptDigest,
      status: 'opened',
      lifecycleEntry: 'open',
      proposalDigest: sha256(proposal),
    };
  }

  private async closeAt(
    workspace: string,
    plan: SpecificationClosurePlan,
    signal?: AbortSignal,
    reviewed?: PlanningSnapshot,
  ): Promise<SpecificationClosureResult> {
    const journals = new FileSpecificationClosureJournalStore(workspace);
    const priorReceipt = await journals.loadReceipt(plan.planDigest);
    if (priorReceipt) {
      const priorCheckout = await new GitSpecificationCheckoutManager(workspace).find(
        priorReceipt.candidate.checkoutId,
      );
      if (!priorCheckout) return priorReceipt;
    }
    if (!reviewed) {
      const current = await this.prepareClosureAt(workspace, {
        changeId: plan.changeId,
        mergeFactsDigest: plan.mergeFactsDigest,
        targetBaselineDigest: plan.targetBaselineDigest,
        expectedSourceOid: plan.sourceOid,
        ...(signal ? { signal } : {}),
      });
      if (current.planDigest !== plan.planDigest) {
        throw new Error('Specification closure plan drifted before execution');
      }
    }
    const status = await execute('git', ['status', '--porcelain=v1', '--', 'openspec'], {
      cwd: workspace,
      ...(signal ? { signal } : {}),
    });
    if (status.stdout.trim()) {
      throw new Error('Specification closure requires a clean OpenSpec working tree');
    }
    const checkouts = new GitSpecificationCheckoutManager(workspace);
    const transaction = new IsolatedSpecificationClosureTransaction(
      journals,
      checkouts,
      (checkoutRoot, closurePlan, transactionSignal) =>
        this.executeOfficialClosureAt(checkoutRoot, closurePlan, transactionSignal, reviewed),
      undefined,
      (checkoutRoot, closurePlan, before, changedFiles, transactionSignal) =>
        this.recoverOfficialClosureAt(
          checkoutRoot,
          closurePlan,
          before,
          changedFiles,
          transactionSignal,
        ),
    );
    const execution = await transaction.execute(plan, signal);
    const currentHead = (
      await execute('git', ['rev-parse', 'HEAD'], {
        cwd: workspace,
        ...(signal ? { signal } : {}),
      })
    ).stdout.trim();
    if (currentHead !== execution.checkout.head) {
      throw new Error('Specification closure source HEAD changed after isolated validation');
    }
    return execution.result;
  }

  private async executeOfficialClosureAt(
    workspace: string,
    plan: SpecificationClosurePlan,
    signal?: AbortSignal,
    reviewed?: PlanningSnapshot,
  ): Promise<Omit<SpecificationClosureResult, 'candidate'>> {
    if (reviewed) {
      // The isolated checkout is created at the exact reviewed source OID. Validate
      // its file projection before allowing the official archive to mutate it.
      if ((await closureTreeDigest(workspace, plan.changeId)) !== plan.changeDigest)
        throw new Error('Specification closure plan drifted inside the isolated checkout');
    } else {
      const current = await this.prepareClosureAt(workspace, {
        changeId: plan.changeId,
        mergeFactsDigest: plan.mergeFactsDigest,
        targetBaselineDigest: plan.targetBaselineDigest,
        expectedSourceOid: plan.sourceOid,
        ...(signal ? { signal } : {}),
      });
      if (current.planDigest !== plan.planDigest) {
        const drift = (Object.keys(plan) as Array<keyof SpecificationClosurePlan>).filter(
          (field) => canonicalJson(current[field]) !== canonicalJson(plan[field]),
        );
        throw new Error(
          `Specification closure plan drifted inside the isolated checkout: ${drift.join(', ')}`,
        );
      }
    }
    const { archiveId, changedFiles } = await this.applyOfficialArchive(workspace, plan, signal);
    const result: Omit<SpecificationClosureResult, 'candidate'> = {
      apiVersion: SPECIFICATION_API_VERSION,
      kind: 'SpecificationClosureResult',
      changeId: plan.changeId,
      provider: this.identity(),
      planDigest: plan.planDigest,
      closureId: sha256({ planDigest: plan.planDigest, archiveId }),
      status: 'closed',
      archiveId,
      changedFiles,
    };
    return result;
  }

  private async applyOfficialArchive(workspace: string, plan: ArchiveScope, signal?: AbortSignal) {
    const newCapabilityPurposes = await this.newCapabilityPurposesAt(
      workspace,
      plan.changeId,
      plan.affectedCapabilities,
    );
    const openspecRoot = path.join(workspace, 'openspec');
    const before = await tree(openspecRoot);
    const archived = await this.json<ArchiveResult>(
      workspace,
      ['archive', plan.changeId, '--yes'],
      signal,
    );
    await this.completeNewCapabilityPurposesAt(workspace, plan.changeId, newCapabilityPurposes);
    const after = await tree(openspecRoot);
    const changedFiles = [...new Set([...before.keys(), ...after.keys()])]
      .filter((file) => before.get(file) !== after.get(file))
      .map((file) => `openspec/${file}`)
      .sort();
    const archiveId =
      typeof archived.archive?.archivedAs === 'string'
        ? archived.archive.archivedAs
        : typeof archived.archive?.path === 'string'
          ? path.basename(archived.archive.path)
          : '';
    await this.assertClosurePostconditionsAt({
      workspace,
      plan,
      archiveId,
      changedFiles,
      purposes: newCapabilityPurposes,
      ...(signal ? { signal } : {}),
    });
    return { archiveId, changedFiles };
  }

  private async recoverOfficialClosureAt(
    workspace: string,
    plan: SpecificationClosurePlan,
    before: readonly SpecificationFileIdentity[],
    changedFiles: readonly string[],
    signal?: AbortSignal,
  ): Promise<Omit<SpecificationClosureResult, 'candidate'>> {
    const archiveRoot = path.join(workspace, 'openspec', 'changes', 'archive');
    const candidates = (await readdir(archiveRoot, { withFileTypes: true }))
      .filter(
        (entry) =>
          entry.isDirectory() &&
          changedFiles.some((file) => file.startsWith(`openspec/changes/archive/${entry.name}/`)),
      )
      .map((entry) => entry.name);
    if (candidates.length !== 1) {
      throw new Error('Interrupted Specification closure does not have one recoverable archive');
    }
    const archiveId = candidates[0]!;
    const beforePaths = new Set(before.map((file) => file.path));
    const purposes = await this.newCapabilityPurposesFromChangeAt(
      workspace,
      path.join(archiveRoot, archiveId),
      plan.affectedCapabilities,
      (capability) => beforePaths.has(`openspec/specs/${capability}/spec.md`),
    );
    await this.assertClosurePostconditionsAt({
      workspace,
      plan,
      archiveId,
      changedFiles,
      purposes,
      ...(signal ? { signal } : {}),
    });
    return {
      apiVersion: SPECIFICATION_API_VERSION,
      kind: 'SpecificationClosureResult',
      changeId: plan.changeId,
      provider: this.identity(),
      planDigest: plan.planDigest,
      closureId: sha256({ planDigest: plan.planDigest, archiveId }),
      status: 'closed',
      archiveId,
      changedFiles: [...changedFiles].sort(),
    };
  }

  override atWorkspace(workspaceRoot: string): SpecificationWorkspace {
    const workspace = realpathSync.native(workspaceRoot);
    return {
      identity: () => this.identity(),
      createChange: (input) => this.createChangeAt(workspace, input),
      lifecycleActions: (changeId, hook, signal) =>
        this.lifecycleActionsAt(workspace, changeId, hook, signal),
      root: () => this.root(),
      verifyRoot: async (signal) => {
        await this.assertRoot(workspace, signal);
        return this.root();
      },
      planningInstructions: (changeId, signal) =>
        this.planningInstructionsAt(workspace, changeId, signal),
      planningContext: (changeId, signal) => this.planningContextAt(workspace, changeId, signal),
      phaseContext: (phase, changeId, signal) =>
        this.phaseContextAt(workspace, phase, changeId, signal),
      planningGuidance: async (changeId, signal) =>
        createSpecificationPlanningGuidance(
          await this.planningInstructionsAt(workspace, changeId, signal),
        ),
      planningManifest: (changeId, signal) => this.manifestAt(workspace, changeId, signal),
      tasks: (changeId, signal) => this.tasksAt(workspace, changeId, signal),
      evidenceProjection: (changeId, signal) =>
        this.evidenceProjectionAt(workspace, changeId, signal),
      closureExecutionStarted: (changeId) =>
        new FileSpecificationClosureJournalStore(workspace).hasExecution(changeId),
      completeTask: (input) => this.completeTaskAt(workspace, input),
      inspect: (changeId, signal) => this.inspectAt(workspace, changeId, signal),
      validate: (changeId, options) => this.validateAt(workspace, changeId, options),
      prepareClosure: (input) => this.prepareClosureAt(workspace, input),
      close: (plan, signal) => this.closeAt(workspace, plan, signal),
      openFollowUp: (input) => this.openFollowUpAt(workspace, input),
    };
  }
}
