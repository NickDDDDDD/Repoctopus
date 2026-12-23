import { withTeamContext } from './team-context.js';
import { explainCompatibility, retiredHelp } from './run-guidance.js';
import { refreshShape, explainShapeFailure } from './shape-recovery.js';
import { batchWorkTelemetry, withTaskObservation } from '../../services/task-observation.js';
import { localRecoveryStore } from '../../plugins/run/file-run-store-provider.js';
import { endLocalRun, type RecoveryRequest } from '../../domains/runtime/task-recovery.js';
import {
  autoOpenDashboard,
  dashboardActivity,
  personalSettings,
  launchDashboard,
  serveDashboard,
} from './dashboard.js';
import { withManagedWorkspace } from './worktree.js';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { hostname, userInfo } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  archiveAgentHost,
  parseArchiveTokenTotal,
} from '../../domains/telemetry/archive-change-metrics.js';
import { presentPlanningReview } from '../../domains/change-lifecycle/planning-review.js';
import { SHAPE_CHAT_REVIEW } from '../../domains/change-lifecycle/human-decision.js';
import {
  parseExecutionIsolation,
  selectExecutionIsolation,
} from '../../domains/change-lifecycle/isolation-selection.js';
import {
  isProtectedBranch,
  normalizeProtectedBranchPatterns,
} from '../../domains/delivery/branch-policy.js';
import { isLinkedCheckout } from '../../platform/git/execution-workspace.js';

import { parse } from 'yaml';
import { PRODUCT_VERSION } from '../../platform/product/version.js';
import type { ProjectSnapshot } from '../../domains/project/types.js';
import type { EffectiveProjectConfig } from '../../domains/project-configuration/types.js';
import type { ResumeView, RunStatusView, RuntimeResult } from '../../domains/runtime/types.js';
import { parseWorkflowPackage } from '../../domains/workflow-contract/package.js';
import {
  assertVerifierConfig,
  verifyMigration,
} from '../../domains/project-configuration/config.js';
import { loadProjectConfig } from '../../platform/project-configuration/file-config.js';
import { personalPreferences } from './preferences.js';
import { hostStep } from './host-step.js';
import { advanceTasks, readRun } from './task-advance.js';
import { sessionRunner } from './task-templates.js';
import { readJsonFile, taskInput } from './task-input.js';
import type { CommandRouter } from '../../services/command-router.js';
import type { ExternalWorkExecutionOutcome } from '../../domains/work-execution/types.js';
import decisionSchema from '../../docs/schemas/lifecycle-human-decision-response.schema.json' with { type: 'json' };
import { decisionView, detailsArgv, taskContext, taskView } from './task-view.js';
import { correctionEnvelope, rejectPlaceholders, TaskInputError } from './task-correction.js';
import { activeTask, resultStep, taskResultStep, taskOutcome } from './task-handoff.js';
import { discoverReportRuns, exportRunReport } from '../../platform/runtime/run-report.js';
import { locateChange } from '../../platform/runtime/locate-change.js';
import {
  WORKSPACE_ENTRY_HOSTS,
  type WorkspaceEntryHost,
} from '../../domains/project-configuration/entry-skills.js';
import { workPacketReferenceView } from '../../platform/skill/work-packet-reference.js';
import type { ExternalWorkClaimResult } from '../../services/managed-work-executor.js';
import { installPersonalInitSkills } from '../../platform/project-configuration/workspace-entry-skills.js';
import {
  booleanFlag,
  integerFlag,
  parseArguments,
  stringFlag,
  type ParsedArguments,
} from './arguments.js';
import { failureEnvelope, successEnvelope, type CliEnvelope } from './envelope.js';
import type { ManagedWorkExecutionResult } from '../../services/managed-work-executor.js';
import {
  continuationDiagnostics,
  outcomeCorrectionDiagnostic,
  outcomeCorrectionActions,
} from './continuation-diagnostics.js';
import type { EvidenceCoordinator } from '../../services/evidence-coordinator.js';
import type { BrowserMaintenance } from '../../services/browser-maintenance.js';
import {
  bootBootstrapComposition,
  bootProjectComposition,
  bootSkillPreviewComposition,
} from '../boot/bootstrap.js';
import {
  previewWorkSkills,
  renderWorkSkillPreview,
  type WorkSkillPreview,
} from './skill-preview.js';
import {
  parseProjectConfigurationResponse,
  reviewProjectConfigurationDecision,
} from './project-configuration-decision.js';
import type {
  SpecificationApprovalState,
  SpecificationValidation,
} from '../../domains/specification/types.js';
import { reviewSpecificationApproval } from './specification-approval-decision.js';
import {
  changeProjection,
  renderBranchHandoff,
  renderChangeProjection,
} from './change-run-view.js';
import {
  readHumanDecisionResponseJson,
  readLifecycleDecisionResponse,
  readInlineDecisionResponse,
} from './lifecycle-decision.js';
import type { LifecycleHumanDecisionView } from '../../services/lifecycle-human-decisions.js';
import type { ConsistencyReconciliationResult } from '../../services/consistency-reconciler.js';

const DIST_DIR = path.dirname(fileURLToPath(import.meta.url));
// The native resolver expands Windows 8.3 names before providers locate bundled resources.
const PRODUCT_ROOT = realpathSync.native(
  path.basename(DIST_DIR) === 'dist'
    ? path.resolve(DIST_DIR, '..')
    : path.resolve(DIST_DIR, '..', '..'),
);
const USAGE = [
  'Usage: repoctopus <command> [options]',
  '       repoctopus --args-file <json-file>',
  '',
  'Commands:',
  '  project   Set up a workspace, repositories, and team Skills.',
  '  run       Start or resume a Change, handle decisions, and archive it.',
  '  spec      Create, inspect, validate, and review OpenSpec artifacts.',
  '  skill     Find, preview, and install workflow skills.',
  '  evidence  Inspect or run standalone checks.',
  '  worktree  Prepare managed checkouts or preview and retry cleanup.',
  '  change    Check for drift in a Change.',
  '  dashboard Open the read-only local workflow dashboard.',
  '  preferences View or change your personal preferences across workspaces.',
  '  browser   Set up or diagnose browser checks.',
  '  doctor    Check the CLI installation.',
  '',
  'Options:',
  '  --help     Show help.',
  '  --version  Show the installed version.',
  '  --json     Return command results as JSON.',
  '',
  'Run repoctopus <command> --help to list commands in a group.',
].join('\n');
const COMMANDS = new Set([
  'worktree prepare',
  'worktree cleanup',
  'project init',
  'project detect',
  'project decision',
  'project configure-verify',
  'project install-entry-skills',
  'project refresh-guides',
  'project prepare',
  'project review',
  'skill list',
  'skill get',
  'skill preview',
  'skill project',
  'skill install-init',
  'spec create',
  'spec inspect',
  'spec validate',
  'spec approval status',
  'spec approval review',
  'evidence plan',
  'evidence run',
  'evidence status',
  'evidence resume',
  'evidence inspect',
  'evidence clean',
  'run start',
  'run isolation',
  'run locate',
  'run status',
  'run diagnose',
  'run next',
  'run verify',
  'run archive',
  'run decide',
  'run decision',
  'run present',
  'run record',
  'run resume',
  'run recover',
  'change reconcile',
  'dashboard',
  'preferences',
  'browser doctor',
  'browser install',
  'doctor',
]);

function renderCliHelp(command: string): string {
  const retired = retiredHelp(command);
  if (retired) return retired;
  const commands = [...COMMANDS].filter(
    (candidate) => candidate === command || candidate.startsWith(`${command} `),
  );
  if (commands.length === 0) return USAGE;
  if (command === 'dashboard')
    return 'Usage: repoctopus dashboard [--workspace <directory>] [--no-open] [--json]';
  if (command === 'preferences')
    return 'Usage: repoctopus preferences [--dashboard auto|on|off] [--git manual|commit|push] [--json]\nPersonal dashboard and post-Archive Agent preferences. Git defaults to manual. Push includes commit on authorized development branches. No Git actions run here.';
  if (command === 'spec create')
    return 'Usage: repoctopus spec create --change <id> [--workspace <directory>] [--json]\nCreate a spec-driven OpenSpec change. Existing changes are preserved.';
  if (command === 'run start')
    return 'Usage: repoctopus run start --change <id> --target <branch> [--restart] [--auto] [--isolation current|branch|worktree] [--json]\nAll new Changes use Shape, Build, Verify and Archive. Read result.hostStep.';
  if (command === 'run archive')
    return 'Usage: repoctopus run archive --run <id> [--agent-host <host>] [--token-usage-file <file>] [--json]\nArchive locally.';
  if (command === 'run recover')
    return 'Usage: repoctopus run recover --run <id> --to verify|archive|end [--confirm <preview-digest> --reason <text>] [--json]';
  if (command === 'run next')
    return 'Usage: repoctopus run next --run <id> [--shape-file <file> | --candidate-file <file> | [--runner <id>] --task-result <file>] [--runner <id> --host-capabilities <list>] [--auto] [--json]\nUse run next --run <id> --details [--runner <id>] --json to inspect the current inputSchema without advancing. Fill result.hostStep.resultTemplate as UTF-8 JSON. With --auto a configured host session can supply the runner for candidate and result submission outside independent review. --auto settles pending tasks-v1 results until new input, review or local Archive is needed.';
  if (command === 'project refresh-guides')
    return 'Usage: repoctopus project refresh-guides [--workspace <directory>] [--preview] [--json]\nPreview managed README, AGENTS and Workspace guide updates without writing. Omit --preview to prepare a project review request when changes are needed.';
  if (command === 'worktree prepare')
    return 'Usage: repoctopus worktree prepare --change <id> (--target <branch> | --base HEAD | --bases-file <json>) [--fetch] [--branch <new-branch>] [--branches-file <json>] [--workspace <primary>] [--json]';
  if (command === 'worktree cleanup')
    return 'Usage: repoctopus worktree cleanup [--run <id> [--repository-id <id>] [--apply]] [--workspace <primary>] [--json]\nPreview by default. Apply requires a Run ID and the primary Workspace.';
  if (command === 'run diagnose')
    return 'Usage: repoctopus run diagnose [--run <run-id> | --preview] [--workspace <directory>] [--json]';
  if (COMMANDS.has(command)) return `Usage: repoctopus ${command} [options]`;
  return [
    `Usage: repoctopus ${command} <command> [options]`,
    '',
    'Commands:',
    ...commands.map((candidate) => `  ${candidate}`),
  ].join('\n');
}
const CLI_FLAGS = new Set([
  'git',
  'dashboard',
  'no-open',
  'help',
  'json',
  'progress',
  'version',
  'workspace',
  'change',
  'target',
  'remote',
  'profile',
  'shape-file',
  'candidate-file',
  'task-result',
  'to',
  'reason',
  'confirm',
  'auto',
  'details',
  'workflow',
  'run',
  'attempt',
  'work-attempt',
  'agent-host',
  'token-usage-file',
  'policy',
  'intent',
  'report',
  'evidence-bundles',
  'request',
  'action',
  'status',
  'summary',
  'event-id',
  'evidence-attempt',
  'work',
  'adapter',
  'runner',
  'receipt',
  'host-capabilities',
  'skill-reference-host',
  'language',
  'response-file',
  'phase',
  'decision-kind',
  'choice',
  'isolation',
  'parallel',
  'isolation-requested',
  'channel',
  'interaction-ref',
  'comment',
  'request-id',
  'proposal-hash',
  'task-id',
  'repository-id',
  'candidate',
  'branch',
  'branches-file',
  'base',
  'bases-file',
  'fetch',
  'restart',
  'draft',
  'audience',
  'name',
  'store',
  'scan-root',
  'skip-pointer',
  'entry-hosts',
  'apply',
  'preview',
  'layout',
  'repositories',
  'workflow-run',
  'max-age-days',
  'max-bytes',
]);
const REQUIRED_FLAGS = new Map<string, readonly string[]>([
  ['spec create', ['change']],
  ['spec inspect', ['change']],
  ['spec validate', ['change']],
  ['spec approval status', ['change']],
  ['spec approval review', ['change']],
  ['run status', ['run']],
  ['run recover', ['run', 'to']],
  ['run next', ['run']],
  ['run verify', ['run']],
  ['run decision', ['run']],
  ['run present', ['run', 'request-id', 'proposal-hash']],
  ['run decide', ['run']],
  ['run archive', ['run']],
]);

function preflightCli(parsed: ParsedArguments): void {
  for (const flag of parsed.flags.keys()) {
    if (CLI_FLAGS.has(flag)) continue;
    if (/^draft[A-Za-z]:[\\/]/u.test(flag)) {
      throw new Error('Pass --draft and its path as separate arguments, or use --draft=<path>.');
    }
    throw new Error(`Unknown option: --${flag}`);
  }
  if (booleanFlag(parsed, 'help') || booleanFlag(parsed, 'version')) return;
  const command = parsed.command.join(' ');
  if (
    parsed.flags.has('restart') &&
    (command !== 'run start' || !parsed.flags.has('change') || parsed.flags.get('restart') !== true)
  )
    throw new Error('Use --restart with run start --change.');
  for (const name of ['base', 'bases-file', 'fetch'])
    if (parsed.flags.has(name) && command !== 'worktree prepare')
      throw new Error('Use --' + name + ' with worktree prepare.');
  if (parsed.flags.has('fetch') && parsed.flags.get('fetch') !== true)
    throw new Error('Use --fetch without a value.');
  if (command === 'preferences') {
    if (
      parsed.checkoutPaths.length ||
      [...parsed.flags.keys()].some((flag) => !['dashboard', 'git', 'json'].includes(flag))
    )
      throw new Error(renderCliHelp(command));
  } else if (parsed.flags.has('dashboard') || parsed.flags.has('git'))
    throw new Error('Use --dashboard or --git with preferences.');
  if (command === 'dashboard') {
    for (const flag of parsed.flags.keys()) {
      if (!['workspace', 'no-open', 'json'].includes(flag))
        throw new Error('Unsupported dashboard option: --' + flag);
    }
  } else if (parsed.flags.has('no-open')) throw new Error('Use --no-open with dashboard');
  if (!COMMANDS.has(command)) throw new Error(USAGE);
  if (
    parsed.flags.has('details') &&
    (command !== 'run next' ||
      parsed.flags.get('details') !== true ||
      parsed.checkoutPaths.length ||
      [...parsed.flags.keys()].some(
        (flag) =>
          ![
            'details',
            'run',
            'runner',
            'workspace',
            'json',
            'skill-reference-host',
            'language',
          ].includes(flag),
      ))
  )
    throw new Error(
      'Use read-only run next --details with --run and the original --runner for an active task',
    );
  if (
    parsed.flags.has('auto') &&
    (!['run next', 'run start'].includes(command) || parsed.flags.get('auto') !== true)
  )
    throw new Error('Use --auto only with run start or run next');
  if (
    parsed.flags.has('task-result') &&
    (command !== 'run next' ||
      ['candidate-file', 'shape-file', 'host-capabilities'].some((flag) => parsed.flags.has(flag)))
  )
    throw new Error('Submit --task-result separately with run next --runner <id>');
  if (
    command === 'run next' &&
    (parsed.flags.has('host-capabilities') || parsed.flags.has('task-result'))
  ) {
    if (parsed.flags.has('host-capabilities') || !submissionSession(parsed))
      stringFlag(parsed, 'runner', { required: true });
    if (parsed.flags.has('host-capabilities')) {
      if (parsed.flags.has('shape-file') || !booleanFlag(parsed, 'auto'))
        throw new Error('Use --host-capabilities with run next --auto for an available task');
      if (
        !stringFlag(parsed, 'host-capabilities', { required: true })
          ?.split(',')
          .some((x) => x.trim())
      )
        throw new Error('Provide actual Host capabilities');
    }
  }
  if (parsed.flags.has('candidate-file') && parsed.flags.has('shape-file'))
    throw new Error('Use one task input file at a time');
  if (
    (parsed.flags.has('shape-file') || parsed.flags.has('candidate-file')) &&
    command !== 'run next'
  )
    throw new Error('Use --shape-file or --candidate-file with run next');
  for (const flag of ['to', 'reason', 'confirm'])
    if (parsed.flags.has(flag)) {
      if (command !== 'run recover') throw new Error('Use --' + flag + ' only with run recover');
      stringFlag(parsed, flag, { required: true });
    }
  const required = [...(REQUIRED_FLAGS.get(command) ?? [])];
  if (command === 'run start' && parsed.flags.has('change')) required.push('target');
  if (command === 'run decide' && !parsed.flags.has('response-file') && hasDecisionChoice(parsed))
    required.push(
      'phase',
      'decision-kind',
      'request-id',
      'proposal-hash',
      'choice',
      'channel',
      'interaction-ref',
    );
  if (
    command === 'run next' &&
    parsed.flags.has('shape-file') &&
    parsed.flags.has('candidate-file')
  )
    throw new Error('Submit Shape or a candidate separately');
  for (const flag of ['shape-file', 'candidate-file', 'task-result', 'response-file'])
    if (parsed.flags.has(flag)) required.push(flag);
  const missing = required.filter((flag) => !stringFlag(parsed, flag));
  if (missing.length)
    throw new Error('Missing required option: ' + missing.map((flag) => '--' + flag).join(', '));
}

function defaultWorkflowPath(): string {
  return path.resolve(DIST_DIR, '..', 'workflows', 'foundation.yaml');
}

function nextActions(status: RunStatusView): string[] {
  const lifecycle = status.changeLifecycle;
  if (lifecycle) {
    if (['completed', 'failed', 'manually_ended', 'migration_required'].includes(lifecycle.status))
      return [];
    if (lifecycle.protocol !== 'tasks-v1' || lifecycle.legacyHandoff)
      return [
        'Historical Run is read-only. Use run status in the original workspace to identify the compatible CLI.',
      ];
    if (status.continuation?.planningPresentation) {
      const presentation = status.continuation.planningPresentation;
      return [
        presentation.retryArgv
          ? 'Keep the current approval pending. When the IDE is available, retry opening its Provider documents with ' +
            JSON.stringify(presentation.retryArgv)
          : 'The editor launch or its current state could not be confirmed. Keep this approval pending. Inspect the current documents in a real terminal.',
        'Alternatively display every current document in a real interactive terminal with ' +
          JSON.stringify(presentation.terminalArgv),
      ];
    }
    if (status.continuation?.workspaceCorrection) {
      return [
        status.continuation.workspaceCorrection,
        `repoctopus run next --run ${status.state.runId} --json`,
      ];
    }
    if (status.continuation?.outcomeCorrection)
      return outcomeCorrectionActions(status.continuation.outcomeCorrection);
    const step = hostStep(status)!;
    if (step.argv) return [step.argv.join(' ')];
    switch (step.kind) {
      case 'reconcile':
        return ['Reconcile the original result before retrying. Do not repeat external effects.'];
      case 'reobserve':
        return [
          'Resolve the unavailable observation before resuming this Run. Do not repeat a failed check blindly.',
        ];
      case 'claim':
        return [
          'Claim ' +
            lifecycle.currentWork?.kind +
            ' with the actual runner and capabilities from this Host.',
        ];
      default:
        return [];
    }
  }
  if (status.state.status === 'running') return ['repoctopus run next --run <run-id>'];
  if (status.state.status === 'waiting') {
    if (status.changeLifecycle?.waitCondition?.kind === 'human-decision') {
      return ['repoctopus run decide --run <run-id>'];
    }
    const evidence = status.nextAction?.evidenceProfile ? ' --evidence-attempt <attempt-id>' : '';
    return [
      `repoctopus run record --run <run-id> --action <action-id> --status succeeded --summary <text>${evidence}`,
    ];
  }
  return [];
}

async function deliveryProject(
  app: Awaited<ReturnType<typeof bootProjectComposition>>,
  input: { workspace: string; config: EffectiveProjectConfig },
): Promise<ProjectSnapshot> {
  return app.context.commandRouter.execute('workspace.snapshot', snapshotInput(input));
}

function snapshotInput(input: { workspace: string; config: EffectiveProjectConfig }) {
  return {
    workspaceId: input.config.shared.workspace.id,
    workspaceRoot: input.workspace,
    workspaceRepositoryId: input.config.shared.workspace.repositoryId,
    repositories: input.config.repositories.map((repository) => ({
      id: repository.id,
      path: repository.resolvedPath,
    })),
  };
}

async function currentWorkspaceSnapshot(
  app: Awaited<ReturnType<typeof bootProjectComposition>>,
  workspace: string,
): Promise<ProjectSnapshot> {
  return deliveryProject(app, { workspace, config: await loadProjectConfig(workspace) });
}

function skillAudience(parsed: ParsedArguments): 'model' | 'user' {
  const audience = stringFlag(parsed, 'audience', { fallback: 'user' });
  if (audience !== 'model' && audience !== 'user') {
    throw new Error('--audience must be model or user');
  }
  return audience;
}

async function skillList(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('skill.list', {
      cwd: workspace,
      audience: skillAudience(parsed),
    });
    return successEnvelope({ command: 'skill list', result });
  } finally {
    await app.close();
  }
}

async function skillGet(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('skill.get', {
      cwd: workspace,
      audience: skillAudience(parsed),
      name: stringFlag(parsed, 'name', { required: true })!,
      ...(stringFlag(parsed, 'run') ? { runId: stringFlag(parsed, 'run') } : {}),
    });
    return successEnvelope({ command: 'skill get', result });
  } finally {
    await app.close();
  }
}

async function skillPreview(parsed: ParsedArguments): Promise<CliEnvelope<WorkSkillPreview>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const app = await bootSkillPreviewComposition(PRODUCT_ROOT, workspace);
  try {
    return successEnvelope({
      command: 'skill preview',
      result: await previewWorkSkills(app.context, app.config.shared.lifecycle),
    });
  } finally {
    await app.close();
  }
}

async function skillProject(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const target = stringFlag(parsed, 'target', { required: true });
  if (target !== 'codex' && target !== 'opencode') {
    throw new Error('--target must be codex or opencode');
  }
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('skill.project', {
      cwd: workspace,
      target,
    });
    return successEnvelope({ command: 'skill project', result });
  } finally {
    await app.close();
  }
}

async function specificationCreate(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const changeId = stringFlag(parsed, 'change', { required: true })!;
  if (parsed.flags.has('mode') && stringFlag(parsed, 'mode') !== 'full')
    throw new Error('Remove --mode. New changes use spec-driven, including defect repairs.');
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('specification.create', {
      changeId,
    });
    return successEnvelope({
      command: 'spec create',
      result,
      nextActions: [
        'Fill the returned OpenSpec artifacts, including how to verify each task in the checkbox text. Then run repoctopus spec validate --change ' +
          changeId +
          ' --json',
      ],
    });
  } finally {
    await app.close();
  }
}

async function specificationInspect(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const changeId = stringFlag(parsed, 'change', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('specification.inspect', { changeId });
    return successEnvelope({ command: 'spec inspect', result });
  } finally {
    await app.close();
  }
}

async function specificationValidate(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const changeId = stringFlag(parsed, 'change', { required: true })!;
  const runId = stringFlag(parsed, 'run');
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute<
      { changeId: string; strict: boolean; runId?: string },
      SpecificationValidation
    >('specification.validate', {
      changeId,
      strict: true,
      ...(runId ? { runId } : {}),
    });
    if (!result.valid) {
      const failure = failureEnvelope(
        'spec validate',
        new Error(`Specification validation failed: ${changeId}`),
      );
      return result.diagnostics.length === 0
        ? failure
        : {
            ...failure,
            diagnostics: result.diagnostics.map(({ severity, ...diagnostic }) => ({
              level: severity,
              ...diagnostic,
            })),
          };
    }
    return successEnvelope({ command: 'spec validate', result });
  } finally {
    await app.close();
  }
}

function qualifiedSha256(value: string, label: string): `sha256:${string}` {
  const qualified = value.startsWith('sha256:') ? value : `sha256:${value}`;
  if (!/^sha256:[a-f0-9]{64}$/u.test(qualified)) {
    throw new Error(`${label} is not a SHA-256 digest`);
  }
  return qualified as `sha256:${string}`;
}

async function specificationApprovalStatus(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const changeId = stringFlag(parsed, 'change', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('specification.approval.status', {
      changeId,
    });
    return successEnvelope({ command: 'spec approval status', result });
  } finally {
    await app.close();
  }
}

async function specificationApprovalReview(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Human approval requires an interactive terminal or a trusted IDE Adapter');
  }
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const changeId = stringFlag(parsed, 'change', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const state = await app.context.commandRouter.execute<
      unknown,
      SpecificationApprovalState | null
    >('specification.approval.status', { changeId });
    if (!state || state.status !== 'awaiting_approval') {
      throw new Error(`Specification is not awaiting approval: ${changeId}`);
    }
    if (state.requestedViaRunId) {
      throw new Error(
        `Review this managed request with repoctopus run decide --run ${state.requestedViaRunId} to see its Run-bound approval materials`,
      );
    }
    const selected = await reviewSpecificationApproval({
      request: state.decisionRequest,
      review: presentPlanningReview(
        state.approvalPhase,
        state.snapshot.artifacts,
        await app.context.specificationPlanning.reviewDocuments(state.snapshot),
      ).review,
      input: process.stdin,
      output: process.stdout,
    });
    const result = await app.context.commandRouter.execute<unknown, SpecificationApprovalState>(
      'specification.approval.decide',
      {
        changeId,
        response: {
          apiVersion: 'repoctopus/v1alpha1',
          kind: 'HumanDecisionResponse',
          requestId: state.decisionRequest.requestId,
          proposalHash: state.decisionRequest.proposalHash,
          decision: selected.decision,
          ...(selected.comment ? { comment: selected.comment } : {}),
        },
        actor: {
          actorId: userInfo().username,
          source: 'cli',
          authenticated: true,
        },
      },
    );
    return successEnvelope({ command: 'spec approval review', result });
  } finally {
    await app.close();
  }
}

function projectLayout(parsed: ParsedArguments): 'single' | 'multi' | undefined {
  const layout = stringFlag(parsed, 'layout', { required: parsed.flags.has('layout') });
  if (layout !== undefined && layout !== 'single' && layout !== 'multi') {
    throw new Error('Project --layout must be single or multi');
  }
  return layout;
}

function selectedProjectRepositoryIds(parsed: ParsedArguments): string[] | undefined {
  return stringFlag(parsed, 'repositories', { required: parsed.flags.has('repositories') })
    ?.split(',')
    .map((id) => id.trim());
}

async function projectInit(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const layout = projectLayout(parsed) ?? 'single';
  const scanRoot = path.resolve(
    stringFlag(parsed, 'scan-root', { fallback: path.dirname(workspace) })!,
  );
  const selectedRepositoryIds = selectedProjectRepositoryIds(parsed);
  const entryHosts = stringFlag(parsed, 'entry-hosts')
    ?.split(',')
    .map((host) => host.trim());
  const storeId = stringFlag(parsed, 'store');
  const app = await bootBootstrapComposition(PRODUCT_ROOT);
  try {
    const result = await app.context.commandRouter.execute<unknown, { file: string }>(
      'project.init',
      {
        workspace,
        scanRoot,
        layout,
        ...(selectedRepositoryIds ? { selectedRepositoryIds } : {}),
        ...(parsed.checkoutPaths.length ? { checkoutPaths: parsed.checkoutPaths } : {}),
        ...(entryHosts ? { entryHosts } : {}),
        ...(storeId ? { storeId } : {}),
      },
    );
    return successEnvelope({
      command: 'project init',
      result,
      nextActions: ['Review the pending project configuration decision in the current host'],
    });
  } finally {
    await app.close();
  }
}

async function projectDetect(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const scanRoot = path.resolve(stringFlag(parsed, 'scan-root', { required: true })!);
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const skippedPointerRepositoryIds = stringFlag(parsed, 'skip-pointer')
    ?.split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const app = await bootBootstrapComposition(PRODUCT_ROOT);
  try {
    const entryHosts = stringFlag(parsed, 'entry-hosts')
      ?.split(',')
      .map((host) => host.trim());
    const layout = projectLayout(parsed);
    const selectedRepositoryIds = selectedProjectRepositoryIds(parsed);
    const result = await app.context.commandRouter.execute('project.detect', {
      workspace,
      scanRoot,
      ...(layout ? { layout } : {}),
      ...(selectedRepositoryIds ? { selectedRepositoryIds } : {}),
      ...(parsed.checkoutPaths.length ? { checkoutPaths: parsed.checkoutPaths } : {}),
      ...(entryHosts ? { entryHosts } : {}),
      ...(stringFlag(parsed, 'store') ? { storeId: stringFlag(parsed, 'store') } : {}),
      ...(skippedPointerRepositoryIds && skippedPointerRepositoryIds.length > 0
        ? { skippedPointerRepositoryIds }
        : {}),
    });
    return successEnvelope({
      command: 'project detect',
      result,
      nextActions: [
        'review unresolved items and let an Agent prepare a complete candidate configuration',
        'submit the completed candidate through a trusted human decision channel',
      ],
    });
  } finally {
    await app.close();
  }
}

async function projectPrepare(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const draftFile = path.resolve(stringFlag(parsed, 'draft', { required: true })!);
  const candidateFile = path.resolve(stringFlag(parsed, 'candidate', { required: true })!);
  const completedCandidate = parse(await readFile(candidateFile, 'utf8')) as unknown;
  const app = await bootBootstrapComposition(PRODUCT_ROOT);
  try {
    const result = await app.context.commandRouter.execute<unknown, { file: string }>(
      'project.prepare',
      { workspace, draftFile, completedCandidate },
    );
    return successEnvelope({
      command: 'project prepare',
      result,
      nextActions: [`repoctopus project review --workspace ${workspace} --request ${result.file}`],
    });
  } finally {
    await app.close();
  }
}

async function projectConfigureVerify(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  if (!parsed.flags.has('run')) throw new Error(verifyMigration);
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const file = path.resolve(stringFlag(parsed, 'candidate', { required: true })!);
  const profile = parse(await readFile(file, 'utf8')) as unknown;
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('project.configure-verify', {
      workspace,
      profile,
      runId,
    });
    return successEnvelope({
      command: 'project configure-verify',
      result,
      nextActions: ['Review the pending Verify Profile decision in the current host'],
    });
  } finally {
    await app.close();
  }
}

async function projectRefreshGuides(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const preview = booleanFlag(parsed, 'preview');
  if (parsed.flags.has('preview') && !preview) throw new Error('Use --preview without a value');
  const app = await bootBootstrapComposition(PRODUCT_ROOT);
  try {
    type RefreshResult = Awaited<ReturnType<typeof app.context.projectOnboarding.refreshGuides>>;
    const result = await app.context.commandRouter.execute<unknown, RefreshResult>(
      'project.refresh-guides',
      { workspace, preview },
    );
    const nextActions =
      result.status === 'awaiting_confirmation'
        ? [
            'Review the managed file plan and submit the user decision via project review using result.file',
          ]
        : result.status === 'preview'
          ? ['Omit --preview to prepare a Workspace guide refresh for review']
          : [];
    return successEnvelope({ command: 'project refresh-guides', result, nextActions });
  } finally {
    await app.close();
  }
}

async function projectInstallEntrySkills(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const entryHosts = stringFlag(parsed, 'entry-hosts', { required: true })!
    .split(',')
    .map((host) => host.trim());
  const app = await bootBootstrapComposition(PRODUCT_ROOT);
  try {
    const result = await app.context.commandRouter.execute('project.install-entry-skills', {
      workspace,
      entryHosts,
    });
    return successEnvelope({
      command: 'project install-entry-skills',
      result,
      nextActions: ['Review the pending entry Skill installation decision in the current host'],
    });
  } finally {
    await app.close();
  }
}

async function projectDecision(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const decisionFile = path.resolve(stringFlag(parsed, 'request', { required: true })!);
  const app = await bootBootstrapComposition(PRODUCT_ROOT);
  try {
    const result = await app.context.commandRouter.execute('project.decision.load', {
      workspace,
      decisionFile,
    });
    return successEnvelope({ command: 'project decision', result });
  } finally {
    await app.close();
  }
}

async function projectReview(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const responseFile = stringFlag(parsed, 'response-file', {
    required: parsed.flags.has('response-file'),
  });
  if (!responseFile && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    throw new Error(
      'Project configuration approval requires an interactive terminal or a trusted IDE Adapter',
    );
  }
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const decisionFile = path.resolve(stringFlag(parsed, 'request', { required: true })!);
  const app = await bootBootstrapComposition(PRODUCT_ROOT);
  try {
    const request = await app.context.commandRouter.execute<
      { workspace: string; decisionFile: string },
      Parameters<typeof reviewProjectConfigurationDecision>[0]['request']
    >('project.decision.load', { workspace, decisionFile });
    const response = responseFile
      ? parseProjectConfigurationResponse(
          await readHumanDecisionResponseJson(path.resolve(responseFile)),
        )
      : {
          apiVersion: 'repoctopus/v1alpha1',
          kind: 'HumanDecisionResponse',
          requestId: request.requestId,
          snapshotDigest: request.snapshotDigest,
          ...(await reviewProjectConfigurationDecision({
            request,
            input: process.stdin,
            output: process.stdout,
          })),
        };
    const result = await app.context.commandRouter.execute('project.decision.apply', {
      workspace,
      decisionFile,
      response,
      actor: {
        actorId: userInfo().username,
        source: 'cli',
        authenticated: true,
      },
      timestamp: new Date().toISOString(),
    });
    return successEnvelope({ command: 'project review', result });
  } finally {
    await app.close();
  }
}

async function evidencePlan(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const profile = stringFlag(parsed, 'profile', { fallback: 'verify' })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('evidence.plan', {
      profileId: profile,
    });
    return successEnvelope({ command: 'evidence plan', result });
  } finally {
    await app.close();
  }
}

async function evidenceRun(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const profile = stringFlag(parsed, 'profile', { fallback: 'verify' })!;
  const requestedAttemptId = stringFlag(parsed, 'attempt');
  const workflowRunId = stringFlag(parsed, 'workflow-run') ?? null;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute<
      { profileId: string; attemptId?: string; workflowRunId: string | null },
      Awaited<ReturnType<EvidenceCoordinator['run']>>
    >('evidence.run', {
      profileId: profile,
      ...(requestedAttemptId ? { attemptId: requestedAttemptId } : {}),
      workflowRunId,
    });
    return successEnvelope({
      command: 'evidence run',
      runId: result.attempt.attemptId,
      result,
      nextActions: [
        `repoctopus evidence inspect --workspace ${workspace} --attempt ${result.attempt.attemptId}`,
      ],
    });
  } finally {
    await app.close();
  }
}

async function evidenceStatus(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const attemptId = stringFlag(parsed, 'attempt', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('evidence.status', { attemptId });
    return successEnvelope({ command: 'evidence status', runId: attemptId, result });
  } finally {
    await app.close();
  }
}

async function evidenceResume(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const attemptId = stringFlag(parsed, 'attempt', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('evidence.resume', { attemptId });
    return successEnvelope({ command: 'evidence resume', runId: attemptId, result });
  } finally {
    await app.close();
  }
}

async function evidenceInspect(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const attemptId = stringFlag(parsed, 'attempt', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('evidence.inspect', { attemptId });
    return successEnvelope({ command: 'evidence inspect', runId: attemptId, result });
  } finally {
    await app.close();
  }
}

async function evidenceClean(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const maxAgeDays = integerFlag(parsed, 'max-age-days', { fallback: 30, minimum: 0 })!;
  const maxBytes = integerFlag(parsed, 'max-bytes', {
    fallback: 1024 * 1024 * 1024,
    minimum: 0,
  })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('evidence.clean', {
      maxAgeMs: maxAgeDays * 24 * 60 * 60 * 1000,
      maxBytes,
    });
    return successEnvelope({ command: 'evidence clean', result });
  } finally {
    await app.close();
  }
}

async function isolationSelection(
  parsed: ParsedArguments,
  config: EffectiveProjectConfig,
  snapshot: ProjectSnapshot,
  changes: readonly string[],
  changeId: string,
  target?: string,
  explicit?: ReturnType<typeof parseExecutionIsolation>,
  linked?: boolean,
) {
  if (snapshot.diagnostics.length)
    throw new Error('Resolve repository diagnostics before selecting isolation');
  const linkedCheckout =
    linked ??
    (await Promise.all(snapshot.repositories.map(({ path }) => isLinkedCheckout(path)))).some(
      Boolean,
    );
  const dirtyRepositoryIds = snapshot.repositories
    .filter((repo) => repo.worktree.dirty)
    .map((repo) => repo.id);
  const otherChanges = changes.filter((name) => name !== changeId).sort();
  const source = snapshot.repositories.find(
    ({ id }) => id === config.shared.workspace.repositoryId,
  )?.branch;
  const protectedSource =
    !source ||
    isProtectedBranch(
      source,
      normalizeProtectedBranchPatterns(
        config.shared.delivery?.checkpoint.protectedBranches ?? [],
        target,
      ),
    );
  const result = selectExecutionIsolation({
    ...(explicit ? { explicit } : {}),
    parallel: booleanFlag(parsed, 'parallel'),
    isolationRequested: booleanFlag(parsed, 'isolation-requested'),
    dirtyRepositoryIds,
    otherChanges,
    linkedCheckout,
    protectedSource,
  });
  return { result, dirtyRepositoryIds, otherChanges };
}

async function runIsolation(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const changeId = stringFlag(parsed, 'change', { required: true })!;
  const target = stringFlag(parsed, 'target');
  const explicit = parsed.flags.has('isolation')
    ? parseExecutionIsolation(stringFlag(parsed, 'isolation', { required: true }))
    : undefined;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const config = await loadProjectConfig(workspace);
    const [snapshot, changes] = await Promise.all([
      deliveryProject(app, { workspace, config }),
      app.context.specification.activeChanges(),
    ]);
    const { result, dirtyRepositoryIds, otherChanges } = await isolationSelection(
      parsed,
      config,
      snapshot,
      changes,
      changeId,
      target,
      explicit,
    );
    return successEnvelope({
      command: 'run isolation',
      result: { ...result, dirtyRepositoryIds, otherChanges },
    });
  } finally {
    await app.close();
  }
}

async function runStart(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const changeId = stringFlag(parsed, 'change');
  const protocol = 'tasks-v1';
  const auto = booleanFlag(parsed, 'auto');
  if (auto && !changeId) throw new Error('Use --auto with a new tasks-v1 Change');
  const targetBranch = changeId ? stringFlag(parsed, 'target', { required: true })! : null;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace, changeId ? 'task' : 'project');
  try {
    const reconciliation = await app.context.commandRouter.execute<
      Record<string, never>,
      ConsistencyReconciliationResult
    >('change.reconcile', {});
    if (changeId) {
      const config = app.config;
      assertVerifierConfig(config.shared, parsed.flags.has('profile'));
      const start = await app.context.executionWorkspace.startSnapshot?.(
        snapshotInput({ workspace, config }),
      );
      const projectSnapshot = start?.project ?? (await deliveryProject(app, { workspace, config }));
      const requested = parsed.flags.has('isolation')
        ? parseExecutionIsolation(stringFlag(parsed, 'isolation', { required: true }))
        : undefined;
      const changes = auto ? await app.context.specification.activeChanges() : [];
      const isolation = auto
        ? await isolationSelection(
            parsed,
            config,
            projectSnapshot,
            changes,
            changeId,
            targetBranch!,
            requested,
            start?.linked,
          )
        : undefined;
      if (isolation && !isolation.result.selection)
        return successEnvelope({
          command: 'run start',
          result: {
            hostStep: {
              kind: 'isolation',
              ...isolation.result,
              dirtyRepositoryIds: isolation.dirtyRepositoryIds,
              otherChanges: isolation.otherChanges,
            },
          },
          nextActions: ['Choose an available --isolation before starting the Change.'],
        });
      const selected = isolation?.result.selection ?? requested;
      const result = await app.context.commandRouter.execute<
        {
          workspaceId: string;
          workspaceRepositoryId: string;
          repositoryIds: string[];
          changeId: string;
          targetBranch: string;
          remote: string;
          projectSnapshot: ProjectSnapshot;
          projectConfigDigest: `sha256:${string}`;
          verificationProfileId?: string;
          verificationProfileExplicit?: boolean;
          executionCheckouts: Array<{ repositoryId: string; checkoutPath: string }>;
          isolation?: ReturnType<typeof parseExecutionIsolation>;
          protocol: 'tasks-v1';
          restart?: boolean;
          protectedBranches?: readonly string[];
        },
        RuntimeResult<RunStatusView>
      >('run.change.start', {
        protocol,
        ...(booleanFlag(parsed, 'restart') ? { restart: true } : {}),
        workspaceId: config.shared.workspace.id,
        workspaceRepositoryId: config.shared.workspace.repositoryId,
        repositoryIds: config.shared.repositories.map((repository) => repository.id),
        changeId,
        targetBranch: targetBranch!,
        remote: stringFlag(parsed, 'remote', { fallback: 'origin' })!,
        projectSnapshot,
        projectConfigDigest: qualifiedSha256(config.effectiveDigest, 'Project configuration'),
        ...(parsed.flags.has('profile') ? { verificationProfileExplicit: true } : {}),
        executionCheckouts: projectSnapshot.repositories.map((repository) => ({
          repositoryId: repository.id,
          checkoutPath: repository.path,
        })),
        ...(selected ? { isolation: selected } : {}),
        protectedBranches: config.shared.delivery?.checkpoint.protectedBranches ?? [],
      });
      const specification =
        auto &&
        result.value.changeLifecycle?.phase === 'shape' &&
        !['manually_ended', 'failed'].includes(result.value.state.status)
          ? changes.includes(changeId)
            ? await app.context.specification.planningContext(changeId)
            : await app.context.commandRouter.execute('specification.create', { changeId })
          : undefined;
      return successEnvelope({
        command: 'run start',
        runId: result.value.state.runId,
        result: {
          ...withTeamContext(
            taskView(
              result.value,
              hostStep(result.value, false, auto ? 'provided' : 'manual-start'),
            ),
            config.shared.lifecycle,
            process.env.REPOCTOPUS_HOST_CAPABILITIES,
          ),
          ...(auto
            ? {
                isolation: isolation?.result,
                specification,
                ...(specification
                  ? {
                      repositories: projectSnapshot.repositories.map(
                        ({ id, path: checkout, branch }) => ({
                          id,
                          path: path.relative(workspace, path.resolve(workspace, checkout)) || '.',
                          branch,
                        }),
                      ),
                    }
                  : {}),
              }
            : {}),
        },
        diagnostics: [
          ...result.diagnostics,
          ...continuationDiagnostics(result.value.continuation),
          ...reconciliation.diagnostics,
        ],
        nextActions: ['manually_ended', 'failed'].includes(result.value.state.status)
          ? [
              'To start fresh with the same Change ID, repeat run start with --restart. Review the existing files and approve the new Shape.',
            ]
          : nextActions(result.value),
      });
    }
    const workflowPath = path.resolve(
      stringFlag(parsed, 'workflow', { fallback: defaultWorkflowPath() })!,
    );
    const [source, projectSnapshot] = await Promise.all([
      readFile(workflowPath, 'utf8'),
      currentWorkspaceSnapshot(app, workspace),
    ]);
    const requestedRunId = stringFlag(parsed, 'run');
    const result = await app.context.commandRouter.execute<
      {
        workflow: ReturnType<typeof parseWorkflowPackage>;
        projectSnapshot: ProjectSnapshot;
        workflowSource: string;
        runId?: string;
      },
      RuntimeResult<RunStatusView>
    >('run.start', {
      workflow: parseWorkflowPackage(source),
      projectSnapshot,
      workflowSource: workflowPath,
      ...(requestedRunId ? { runId: requestedRunId } : {}),
    });
    return successEnvelope({
      command: 'run start',
      runId: result.value.state.runId,
      result: result.value,
      diagnostics: [
        ...result.diagnostics,
        ...(reconciliation.checked > 0
          ? [
              {
                level:
                  reconciliation.diagnostics.length > 0 ? ('warning' as const) : ('info' as const),
                code: 'consistency.reconciliation',
                message: `启动前一致性检查 ${reconciliation.checked} 个 change：无变化 ${reconciliation.unchanged}，待语义审查 ${reconciliation.reviewRequests.length}`,
              },
            ]
          : []),
        ...reconciliation.diagnostics,
      ],
      nextActions: nextActions(result.value),
    });
  } finally {
    await app.close();
  }
}

async function changeReconcile(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const changeId = stringFlag(parsed, 'change');
    const result = await app.context.commandRouter.execute<
      { changeId?: string },
      ConsistencyReconciliationResult
    >('change.reconcile', {
      ...(changeId ? { changeId } : {}),
    });
    return successEnvelope({
      command: 'change reconcile',
      result,
      diagnostics: result.diagnostics,
    });
  } finally {
    await app.close();
  }
}

async function runStatus(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const status = await app.context.commandRouter.execute<{ runId: string }, RunStatusView>(
      'run.status',
      { runId },
    );
    const entryRunner = status.changeLifecycle
      ? `workspace-entry:${createHash('sha256')
          .update(
            JSON.stringify([await realpath(workspace), runId, hostname(), userInfo().username]),
          )
          .digest('hex')}`
      : undefined;
    return successEnvelope({
      command: 'run status',
      runId,
      result: withTeamContext(
        { ...status, hostStep: hostStep(status), ...(entryRunner ? { entryRunner } : {}) },
        app.config.shared.lifecycle,
        process.env.REPOCTOPUS_HOST_CAPABILITIES,
      ),
      diagnostics: continuationDiagnostics(status.continuation),
      nextActions: nextActions(status),
    });
  } finally {
    await app.close();
  }
}

async function runNext(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace, 'task');
  try {
    const outcome = await batchWorkTelemetry(() =>
      advanceTaskCommand(app.context.commandRouter, parsed, workspace, runId),
    );
    if (!outcome.ok) return outcome;
    return {
      ...outcome,
      result: withTeamContext(
        outcome.result,
        app.config.shared.lifecycle,
        stringFlag(parsed, 'host-capabilities') ?? process.env.REPOCTOPUS_HOST_CAPABILITIES,
      ),
    };
  } finally {
    await app.close();
  }
}

// Preflight can check the host declaration only. Recheck the actual Run before use.
// Never infer identity from the persisted claimant or transfer capabilities to another runner.
function submissionSession(parsed: ParsedArguments, view?: RunStatusView) {
  if (!booleanFlag(parsed, 'auto')) return undefined;
  return sessionRunner(
    view,
    parsed.flags.has('runner') ? stringFlag(parsed, 'runner', { required: true }) : undefined,
  );
}

// Only the submission argv may omit an identity. The claim and read-only details still bind it.
function resultRunner(view: RunStatusView, runner: string) {
  return sessionRunner(view, runner) ? undefined : runner;
}

async function advanceTaskCommand(
  router: CommandRouter,
  parsed: ParsedArguments,
  workspace: string,
  runId: string,
): Promise<CliEnvelope<unknown>> {
  const shape = stringFlag(parsed, 'shape-file');
  const candidate = stringFlag(parsed, 'candidate-file');
  const file = shape ?? candidate;
  const auto = booleanFlag(parsed, 'auto');
  const taskFile = stringFlag(parsed, 'task-result');
  const details = booleanFlag(parsed, 'details');
  const executor = (runnerId = stringFlag(parsed, 'runner', { required: true })!) => ({
    actorId: userInfo().username,
    runnerId,
    source: 'cli' as const,
    authenticated: true,
  });
  if (taskFile) {
    const view = await readRun(router, runId);
    const outcome = await taskOutcome(
      router,
      view,
      executor(submissionSession(parsed, view)?.runner),
      await readJsonFile(taskFile),
    );
    return submitWork(router, outcome, auto, 'run next', taskFile);
  }
  let result: RuntimeResult<RunStatusView>;
  if (details) {
    const view = await readRun(router, runId);
    if (view.changeLifecycle?.protocol !== 'tasks-v1')
      throw new Error('Use run status for legacy Runs');
    if (view.state.workExecution?.status === 'invoking' && !view.state.reconciliationRequired) {
      const actor = executor();
      const { packet, identity } = await activeTask(router, view, actor);
      return successEnvelope({
        command: 'run next',
        runId,
        result: {
          executionAcquired: false,
          packet,
          hostStep: resultStep(
            packet,
            identity.invocationId,
            resultRunner(view, actor.runnerId),
            true,
          ),
        },
      });
    }
    result = { value: view, diagnostics: [] };
  } else if (file) {
    const view = await readRun(router, runId);
    const input = taskInput(view, shape ? 'shape' : 'candidate', await readJsonFile(file));
    result = await router.execute(shape ? 'run.shape.prepare' : 'run.candidate.submit', input);
  } else if (auto) {
    result = { value: await readRun(router, runId), diagnostics: [] };
  } else {
    result = await router.execute('run.next', { runId });
  }
  if (auto) result = await advanceTasks(router, result);
  let step = hostStep(result.value, details);
  const inherited = candidate ? submissionSession(parsed, result.value) : undefined;
  if (
    (parsed.flags.has('host-capabilities') || inherited) &&
    result.value.changeLifecycle?.protocol === 'tasks-v1' &&
    step?.kind === 'claim' &&
    'attempt' in step
  ) {
    const { attempt } = step;
    return claimWork(router, parsed, workspace, result.value, attempt, inherited);
  }
  let decision =
    (auto || details) &&
    step?.kind === 'decision' &&
    result.value.changeLifecycle?.phase === 'shape'
      ? await router.execute<unknown, LifecycleHumanDecisionView>('run.decision', {
          runId,
          ...(skillReferenceHost(parsed) === 'codearts' ? { presentationHost: 'codearts' } : {}),
          ...(stringFlag(parsed, 'language')?.startsWith('zh') ? { language: 'zh' } : {}),
        })
      : undefined;
  // The decision store can be ahead of the Run if an approval call timed out.
  if (
    !details &&
    decision?.status === 'accepted' &&
    decision.currentRequest &&
    !decision.requiresSubmission
  ) {
    const adopted = await router.execute<unknown, RuntimeResult<RunStatusView>>('run.next', {
      runId,
    });
    result = {
      value: adopted.value,
      diagnostics: [...result.diagnostics, ...adopted.diagnostics],
    };
    step = hostStep(result.value);
    if (step?.kind !== 'decision') decision = undefined;
  }
  const refresh =
    decision?.currentRequest && decision.reviewUnavailable
      ? refreshShape(parsed, runId)
      : undefined;
  const ask =
    step?.kind === 'decision' &&
    decision?.currentRequest &&
    decision.requiresSubmission &&
    decision.presentation &&
    decision.responseTemplate
      ? {
          ...step,
          argv: null,
          requiredInputs: ['human-decision'],
          ...(details ? { inputSchema: decisionSchema } : {}),
          instruction:
            SHAPE_CHAT_REVIEW +
            ' Then show decision.presentation with all links and criteria. Wait for a real reply unless explicitly delegated. Fill decision.responseTemplate in response.json. Only then submit with decision.commands.submit. Keep free text in the file. For revise submit the original reply before editing, then edit and resubmit Shape. If already edited, keep the edits and request fresh review.',
        }
      : undefined;
  return successEnvelope({
    command: 'run next',
    runId,
    result: {
      ...taskView(result.value, refresh ?? ask ?? step),
      ...(decision ? { decision: ask && !details ? decisionView(decision) : decision } : {}),
    },
    diagnostics: [...result.diagnostics, ...continuationDiagnostics(result.value.continuation)],
    nextActions: refresh
      ? [refresh.instruction, JSON.stringify(refresh.argv)]
      : ask
        ? [ask.instruction]
        : nextActions(result.value),
  });
}

async function runVerify(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const attemptId = stringFlag(parsed, 'attempt');
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('run.work.verify', {
      runId,
      ...(attemptId ? { attemptId } : {}),
    });
    const value = result as RuntimeResult<{ run: RunStatusView }>;
    return successEnvelope({
      command: 'run verify',
      runId,
      result: { ...value.value, hostStep: hostStep(value.value.run) },
      diagnostics: value.diagnostics,
      nextActions: nextActions(value.value.run),
    });
  } finally {
    await app.close();
  }
}

async function archiveMetrics(parsed: ParsedArguments, runId: string) {
  const declaredHost = stringFlag(parsed, 'agent-host');
  const agentHost = archiveAgentHost(declaredHost);
  if (declaredHost && !agentHost) throw new Error('Unsupported Archive Agent host');
  const usageFile =
    stringFlag(parsed, 'token-usage-file') ?? process.env.REPOCTOPUS_RUN_TOKEN_USAGE_FILE?.trim();
  const totalTokens = usageFile
    ? parseArchiveTokenTotal(await readJsonFile(usageFile), runId)
    : null;
  return { ...(agentHost ? { agentHost } : {}), totalTokens };
}

async function runArchive(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  if (parsed.flags.has('intent') || parsed.flags.has('attempt'))
    throw new Error('Archive operates locally. Omit delivery flags.');
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace, 'task');
  try {
    const result = await app.context.workflowRuns.archiveLocal({
      runId,
      ...(await archiveMetrics(parsed, runId)),
    });
    const diagnostics = [...result.diagnostics];
    // Reading status or repeating Archive must never initiate a new delivery.
    const preference = result.freshArchive
      ? await personalPreferences()
          .then((p) => p.git)
          .catch(() => {
            diagnostics.push({
              level: 'warning',
              code: 'preferences.invalid',
              message:
                'Kept changes local. Check repoctopus preferences before requesting Git delivery.',
            });
            return 'manual' as const;
          })
      : undefined;
    return successEnvelope({
      command: 'run archive',
      runId,
      result: taskView(result.value, hostStep(result.value, false, 'resume', preference)),
      diagnostics,
      nextActions: nextActions(result.value),
    });
  } finally {
    await app.close();
  }
}
function skillReferenceHost(parsed: ParsedArguments): WorkspaceEntryHost | undefined {
  const value = stringFlag(parsed, 'skill-reference-host');
  const host = WORKSPACE_ENTRY_HOSTS.find((candidate) => candidate === value);
  if (value && !host) throw new Error(`Unsupported Skill reference host: ${value}`);
  return host;
}

async function claimWork(
  router: Pick<CommandRouter, 'execute'>,
  parsed: ParsedArguments,
  workspace: string,
  view: RunStatusView,
  attempt: number,
  inherited?: ReturnType<typeof sessionRunner>,
): Promise<CliEnvelope<unknown>> {
  const { runId } = view.state;
  const adapter = 'manual';
  const hostCapabilities =
    stringFlag(parsed, 'host-capabilities')
      ?.split(',')
      .map((capability) => capability.trim())
      .filter(Boolean) ?? inherited?.capabilities;
  const referenceHost = skillReferenceHost(parsed);
  const runnerId =
    inherited?.runner ??
    (referenceHost
      ? stringFlag(parsed, 'runner', { required: true })!
      : stringFlag(parsed, 'runner', { fallback: `cli:${process.pid}` })!);
  const result = await router.execute<unknown, ExternalWorkClaimResult>('run.work.claim', {
    runId,
    adapter,
    attempt,
    ...(hostCapabilities?.length ? { hostCapabilities } : {}),
    ...(referenceHost ? { skillReferenceHost: referenceHost } : {}),
    executor: {
      actorId: userInfo().username,
      runnerId,
      source: 'cli',
      authenticated: true,
    },
  });
  const delivery =
    referenceHost && result.executionAcquired
      ? {
          ...result,
          packet: await workPacketReferenceView(workspace, result.packet, referenceHost),
        }
      : result;
  return successEnvelope({
    command: 'run next',
    runId,
    result: {
      executionAcquired: result.executionAcquired,
      detailsArgv: detailsArgv(runId, runnerId),
      ...(result.executionAcquired
        ? {
            context: taskContext(delivery.packet, inherited?.runner),
            hostStep: taskResultStep(result, resultRunner(view, runnerId)),
          }
        : { hostStep: { kind: 'wait', argv: null, reason: result.recovery.reason } }),
    },
  });
}

async function submitWork(
  router: Pick<CommandRouter, 'execute'>,
  outcome: ExternalWorkExecutionOutcome,
  auto: boolean,
  command: 'run next',
  taskFile: string,
): Promise<CliEnvelope<unknown>> {
  const { runId } = outcome;
  const result = await router.execute<unknown, ManagedWorkExecutionResult>(
    'run.work.outcome',
    outcome,
  );
  const correction = result.executionAcquired ? result.outcomeCorrection : undefined;
  if (auto && !correction) {
    const observed = await readRun(router, runId);
    if (observed.changeLifecycle?.protocol === 'tasks-v1') {
      const { value, diagnostics } = await advanceTasks(router, {
        value: observed,
        diagnostics: [],
      });
      return successEnvelope({
        command,
        runId,
        result: taskView(value),
        diagnostics: [...diagnostics, ...continuationDiagnostics(value.continuation)],
        nextActions: nextActions(value),
      });
    }
  }
  return successEnvelope({
    command,
    runId,
    result:
      command === 'run next'
        ? {
            status: correction ? 'needs-correction' : 'submitted',
            ...(correction ? { errors: [{ path: '$', message: correction.diagnostic }] } : {}),
            hostStep: correction
              ? {
                  kind: 'correct',
                  instruction: correction.diagnostic,
                  argv: correction.submitArgv?.map((a) => (a === 'result.json' ? taskFile : a)),
                }
              : {
                  kind: 'advance',
                  argv: ['repoctopus', 'run', 'next', '--run', runId, '--auto', '--json'],
                },
          }
        : result,
    diagnostics: correction
      ? [outcomeCorrectionDiagnostic(correction)]
      : result.acceptance === null
        ? [
            {
              level: 'info',
              code: 'runtime.outcome.awaiting-acceptance',
              message:
                'Submission received. This response carries no Runtime acceptance receipt. Read the next continuation before reporting progress.',
            },
          ]
        : [],
    nextActions: correction
      ? outcomeCorrectionActions(correction)
      : [`repoctopus run next --run ${runId} --json`],
  });
}

function hasDecisionChoice(parsed: ParsedArguments) {
  return [
    'request-id',
    'proposal-hash',
    'choice',
    'phase',
    'decision-kind',
    'isolation',
    'channel',
    'interaction-ref',
    'comment',
  ].some((flag) => parsed.flags.has(flag));
}

function shapeDecisionEnvelope(
  result: LifecycleHumanDecisionView,
  status: RunStatusView,
  config: EffectiveProjectConfig,
) {
  return successEnvelope({
    command: 'run decide',
    runId: status.state.runId,
    result:
      status.changeLifecycle?.protocol === 'tasks-v1'
        ? {
            ...withTeamContext(
              taskView(status),
              config.shared.lifecycle,
              process.env.REPOCTOPUS_HOST_CAPABILITIES,
            ),
            status: result.status,
          }
        : { ...result, hostStep: hostStep(status), changeLifecycle: status.changeLifecycle },
    nextActions: nextActions(status),
  });
}

async function runDecide(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const fromFile = parsed.flags.has('response-file');
  const inlineChoice = hasDecisionChoice(parsed);
  if (fromFile && inlineChoice)
    throw new Error('Choose either --response-file or the decision choice argv.');
  if (fromFile || inlineChoice) {
    const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
    const runId = stringFlag(parsed, 'run', { required: true })!;
    const response = fromFile
      ? await readLifecycleDecisionResponse(
          path.resolve(stringFlag(parsed, 'response-file', { required: true })!),
        )
      : readInlineDecisionResponse(parsed);
    if (response.phase === 'shape')
      rejectPlaceholders({ 'interaction.reference': response.interaction.reference });
    const app = await bootProjectComposition(PRODUCT_ROOT, workspace, 'task');
    try {
      const result = await app.context.commandRouter.execute<unknown, LifecycleHumanDecisionView>(
        'run.decision.submit',
        {
          runId,
          response,
          actor: { actorId: userInfo().username, source: 'cli', authenticated: true },
        },
      );
      if (response.phase === 'shape')
        return shapeDecisionEnvelope(
          result,
          await readRun(app.context.commandRouter, runId),
          app.config,
        );
      return successEnvelope({
        command: 'run decide',
        runId,
        result,
        nextActions: [
          `repoctopus run decision --run ${runId} --request-id ${response.requestId} --proposal-hash ${response.proposalHash} --json`,
        ],
      });
    } finally {
      await app.close();
    }
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(
      'Human approval requires an interactive terminal; a Host with a real user reply can read run decision and submit its choiceArgv or use run decide --response-file',
    );
  }
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const decisionView = await app.context.commandRouter.execute<
      { runId: string },
      LifecycleHumanDecisionView
    >('run.decision', { runId });
    if (decisionView.status === 'accepted' && !decisionView.requiresSubmission) {
      return successEnvelope({
        command: 'run decide',
        runId,
        result: decisionView,
        nextActions: [`repoctopus run next --run ${runId}`],
      });
    }
    const status = await app.context.commandRouter.execute<{ runId: string }, RunStatusView>(
      'run.status',
      { runId },
    );
    const lifecycle = status.changeLifecycle;
    if (
      !lifecycle ||
      lifecycle.protocol !== 'tasks-v1' ||
      lifecycle.legacyHandoff ||
      lifecycle.phase !== 'shape' ||
      lifecycle.status !== 'waiting' ||
      lifecycle.waitCondition?.kind !== 'human-decision'
    ) {
      throw new Error('Change Run is not waiting for a lifecycle Human Decision');
    }
    const approval = await app.context.commandRouter.execute<
      { changeId: string; approvalPhase: 'open' | 'design' },
      SpecificationApprovalState | null
    >('specification.approval.status', {
      changeId: lifecycle.identity.changeId,
      approvalPhase: 'design',
    });
    if (
      !approval ||
      !decisionView.requiresSubmission ||
      approval.status !== 'awaiting_approval' ||
      approval.decisionRequest.requestId !== lifecycle.waitCondition.requestId ||
      approval.decisionRequest.proposalHash !== lifecycle.waitCondition.proposalDigest
    ) {
      throw new Error(`Change Run ${lifecycle.phase} proposal is stale or unavailable`);
    }
    if (decisionView.presentation?.codearts) {
      const shown = await app.context.commandRouter.execute<unknown, LifecycleHumanDecisionView>(
        'run.decision.present-terminal',
        { runId, requestId: decisionView.requestId, proposalHash: decisionView.proposalHash },
      );
      if (shown.presentation?.codearts?.status !== 'opened')
        throw new Error(
          'Planning documents changed during presentation. Read the current request.',
        );
    }
    const selected = await reviewSpecificationApproval({
      request: approval.decisionRequest,
      review: decisionView.presentation!.review,
      shape: lifecycle.phase === 'shape',
      input: process.stdin,
      output: process.stdout,
      selectIsolation: decisionView.requiredInputs.approve.includes('isolation'),
      plannedIsolation: decisionView.plannedIsolation ?? null,
      isolationOnly: decisionView.status === 'accepted' && decisionView.requiresSubmission,
    });
    const result = await app.context.commandRouter.execute<unknown, LifecycleHumanDecisionView>(
      'run.change.decide',
      {
        runId,
        response: {
          apiVersion: 'repoctopus/v1alpha1',
          kind: 'HumanDecisionResponse',
          requestId: approval.decisionRequest.requestId,
          proposalHash: approval.decisionRequest.proposalHash,
          decision: selected.decision,
          ...(selected.comment ? { comment: selected.comment } : {}),
        },
        actor: {
          actorId: userInfo().username,
          source: 'cli',
          authenticated: true,
        },
        ...(selected.isolation ? { isolation: selected.isolation } : {}),
      },
    );
    if (lifecycle.phase === 'shape')
      return shapeDecisionEnvelope(
        result,
        await readRun(app.context.commandRouter, runId),
        app.config,
      );
    return successEnvelope({
      command: 'run decide',
      runId,
      result,
      nextActions: [`repoctopus run next --run ${runId}`],
    });
  } finally {
    await app.close();
  }
}

async function runDecision(
  parsed: ParsedArguments,
  present = false,
): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const requestId = stringFlag(parsed, 'request-id');
  const proposalHash = stringFlag(parsed, 'proposal-hash');
  if (Boolean(requestId) !== Boolean(proposalHash))
    throw new Error('--request-id and --proposal-hash must be provided together');
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const language = stringFlag(parsed, 'language');
    if (language && !['en', 'zh', 'zh-CN'].includes(language))
      throw new Error('--language must be en or zh');
    const host = skillReferenceHost(parsed);
    const result = await app.context.commandRouter.execute<unknown, LifecycleHumanDecisionView>(
      present ? 'run.decision.present' : 'run.decision',
      {
        runId,
        ...(language ? { language: language === 'en' ? 'en' : 'zh' } : {}),
        ...(host === 'codearts' ? { presentationHost: 'codearts' } : {}),
        ...(requestId ? { requestId, proposalHash } : {}),
      },
    );
    const display = result.presentation?.codearts;
    return successEnvelope({
      command: present ? 'run present' : 'run decision',
      runId,
      result: result.responseTemplate
        ? { ...result, inputSchema: decisionSchema }
        : result.reviewUnavailable && result.currentRequest
          ? { ...result, hostStep: refreshShape(parsed, runId) }
          : result,
      ...(display && display.status !== 'opened'
        ? {
            nextActions: [
              display.status === 'opening'
                ? 'An editor opening is in progress or its result is unknown. Read this request again or use interactive run decide to inspect the full documents.'
                : 'Open the current Provider files with ' + JSON.stringify(display.presentArgv),
            ],
          }
        : {}),
    });
  } finally {
    await app.close();
  }
}

async function runRecord(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const status = stringFlag(parsed, 'status', { required: true });
  if (status !== 'succeeded' && status !== 'failed') {
    throw new Error('--status must be succeeded or failed');
  }
  const requestedEventId = stringFlag(parsed, 'event-id');
  const evidenceAttemptId = stringFlag(parsed, 'evidence-attempt');
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute<
      {
        runId: string;
        actionId: string;
        status: 'succeeded' | 'failed';
        summary: string;
        eventId?: string;
        evidenceAttemptId?: string;
      },
      RuntimeResult<RunStatusView>
    >('run.record', {
      runId,
      actionId: stringFlag(parsed, 'action', { required: true })!,
      status,
      summary: stringFlag(parsed, 'summary', { required: true })!,
      ...(requestedEventId ? { eventId: requestedEventId } : {}),
      ...(evidenceAttemptId ? { evidenceAttemptId } : {}),
    });
    return successEnvelope({
      command: 'run record',
      runId,
      result: result.value,
      diagnostics: result.diagnostics,
      nextActions: nextActions(result.value),
    });
  } finally {
    await app.close();
  }
}

async function runResume(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute<
      { runId: string; reviewedHeads: string | undefined },
      RuntimeResult<ResumeView>
    >('run.resume', { runId, reviewedHeads: stringFlag(parsed, 'reviewed-heads') });
    return successEnvelope({
      command: 'run resume',
      runId,
      result: withTeamContext(
        taskView(result.value),
        app.config.shared.lifecycle,
        process.env.REPOCTOPUS_HOST_CAPABILITIES,
      ),
      diagnostics:
        result.value.continuation?.workspaceCorrection ||
        result.value.continuation?.outcomeCorrection
          ? [...result.diagnostics, ...continuationDiagnostics(result.value.continuation)]
          : result.diagnostics,
      nextActions:
        result.value.continuation?.continuation !== 'done' &&
        result.value.state.reconciliationRequired
          ? ['restore the bound repository state and resume the same Run']
          : nextActions(result.value),
    });
  } finally {
    await app.close();
  }
}

import type { ProvenanceCheck } from '../../platform/provenance/check.js';
import type { RunStoreInspection } from '../../domains/runtime/types.js';
async function doctor(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const [{ state, checkpoint, trajectory, cursor, pendingTransition }, provenance] =
      await Promise.all([
        app.context.commandRouter.execute<{ runId: string }, RunStoreInspection>('run.inspect', {
          runId,
        }),
        app.context.commandRouter.execute<Record<string, never>, ProvenanceCheck>(
          'provenance.check',
          {},
        ),
      ]);
    if (!state || !checkpoint) {
      throw new Error(
        pendingTransition
          ? 'Run has an incomplete transition; use run resume to recover it'
          : 'Run state or checkpoint is missing',
      );
    }
    if (checkpoint.stateVersion !== state.stateVersion) {
      throw new Error('Checkpoint stateVersion does not match Run state');
    }
    if (checkpoint.trajectoryOffset !== trajectory.length) {
      throw new Error('Checkpoint trajectoryOffset does not match Trajectory length');
    }
    if (cursor.trajectoryOffset > trajectory.length) {
      throw new Error('Telemetry cursor is beyond the Trajectory');
    }
    if (!provenance.valid) throw new Error(provenance.findings.join('\n'));
    return successEnvelope({
      command: 'doctor',
      runId,
      result: {
        healthy: true,
        pendingTransition,
        provenanceFiles: provenance.fileCount,
        stateVersion: state.stateVersion,
        trajectoryLength: trajectory.length,
        telemetryBacklog: trajectory.length - cursor.trajectoryOffset,
      },
    });
  } finally {
    await app.close();
  }
}

async function browserDoctor(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const app = await bootBootstrapComposition(PRODUCT_ROOT);
  try {
    const result = await app.context.commandRouter.execute<
      { workspace: string },
      Awaited<ReturnType<BrowserMaintenance['doctor']>>
    >('browser.doctor', { workspace });
    return successEnvelope({
      command: 'browser doctor',
      result,
      nextActions:
        result.status === 'ready'
          ? []
          : [`${result.installCommand.executable} ${result.installCommand.args.join(' ')}`],
    });
  } finally {
    await app.close();
  }
}

async function browserInstall(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const app = await bootBootstrapComposition(PRODUCT_ROOT);
  try {
    const result = await app.context.commandRouter.execute('browser.install', { workspace });
    return successEnvelope({ command: 'browser install', result });
  } finally {
    await app.close();
  }
}

async function dispatch(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const command = parsed.command.join(' ');
  if (command === 'preferences') {
    const value = parsed.flags.has('dashboard')
      ? stringFlag(parsed, 'dashboard', { required: true })
      : undefined;
    const git = parsed.flags.has('git') ? stringFlag(parsed, 'git', { required: true }) : undefined;
    return successEnvelope({ command, result: await personalSettings(value, git) });
  }
  if (command === 'project init') return projectInit(parsed);
  if (command === 'project decision') return projectDecision(parsed);
  if (command === 'project configure-verify') return projectConfigureVerify(parsed);
  if (command === 'project install-entry-skills') return projectInstallEntrySkills(parsed);
  if (command === 'project refresh-guides') return projectRefreshGuides(parsed);
  if (command === 'project detect') return projectDetect(parsed);
  if (command === 'project prepare') return projectPrepare(parsed);
  if (command === 'project review') return projectReview(parsed);
  if (command === 'skill install-init') {
    const hosts = stringFlag(parsed, 'entry-hosts', { required: true })!
      .split(',')
      .map((host) => host.trim());
    return successEnvelope({
      command,
      result: await installPersonalInitSkills(hosts, booleanFlag(parsed, 'preview')),
    });
  }
  if (command === 'skill list') return skillList(parsed);
  if (command === 'skill get') return skillGet(parsed);
  if (command === 'skill preview') return skillPreview(parsed);
  if (command === 'skill project') return skillProject(parsed);
  if (command === 'spec create') return specificationCreate(parsed);
  if (command === 'spec inspect') return specificationInspect(parsed);
  if (command === 'spec validate') return specificationValidate(parsed);
  if (command === 'spec approval status') return specificationApprovalStatus(parsed);
  if (command === 'spec approval review') return specificationApprovalReview(parsed);
  if (command === 'evidence plan') return evidencePlan(parsed);
  if (command === 'evidence run') return evidenceRun(parsed);
  if (command === 'evidence status') return evidenceStatus(parsed);
  if (command === 'evidence resume') return evidenceResume(parsed);
  if (command === 'evidence inspect') return evidenceInspect(parsed);
  if (command === 'evidence clean') return evidenceClean(parsed);
  if (command === 'run start') return withTaskObservation(() => runStart(parsed));
  if (command === 'run isolation') return runIsolation(parsed);
  if (command === 'run locate') {
    const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
    const config = await loadProjectConfig(workspace);
    const change = stringFlag(parsed, 'change', { required: parsed.flags.has('change') });
    if (parsed.flags.has('run'))
      throw new Error('Use run status --run for a known Run, or run locate --change for discovery');
    const result = await locateChange(workspace, config.shared.workspace.id, change);
    if (result.argv && parsed.flags.has('workspace')) result.argv.push('--workspace', workspace);
    return successEnvelope({
      command,
      result,
      nextActions: result.argv
        ? [parsed.flags.has('workspace') ? JSON.stringify(result.argv) : result.argv.join(' ')]
        : [],
    });
  }
  if (command === 'run diagnose') {
    const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
    let runId = stringFlag(parsed, 'run', { required: parsed.flags.has('run') });
    const preview = booleanFlag(parsed, 'preview');
    if (
      (parsed.flags.has('preview') && !preview) ||
      parsed.flags.has('change') ||
      (preview && runId)
    )
      throw new Error('Use run diagnose --preview to list tasks or --run to export one Run.');
    if (!runId) {
      const { candidates, skipped, single } = await discoverReportRuns(workspace);
      if (preview || !single) {
        return successEnvelope({
          command,
          result: { kind: candidates.length ? 'choose' : 'none', candidates, skipped },
          nextActions: candidates.length
            ? ['Choose a task, then run repoctopus run diagnose --run <run-id>.']
            : ['No diagnosable task found in this Workspace.'],
        });
      }
      runId = single.runId;
    }
    const reportPath = await exportRunReport(workspace, runId);
    return successEnvelope({
      command,
      result: { kind: 'report', reportPath },
      nextActions: ['Review the Markdown for sensitive details before copying it into an issue.'],
    });
  }
  if (command === 'run status') return runStatus(parsed);
  if (command === 'run next') return withTaskObservation(() => runNext(parsed));
  if (command === 'run verify') return runVerify(parsed);
  if (command === 'run archive') return withTaskObservation(() => runArchive(parsed));
  if (command === 'run decide') return withTaskObservation(() => runDecide(parsed));
  if (command === 'run decision') return runDecision(parsed);
  if (command === 'run present') return runDecision(parsed, true);
  if (command === 'run record') return runRecord(parsed);
  if (command === 'run recover') {
    const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
    const runId = stringFlag(parsed, 'run', { required: true })!;
    const to = stringFlag(parsed, 'to');
    if (to !== 'end' && to !== 'verify' && to !== 'archive')
      throw new Error('Use --to verify, archive or end');
    const confirm = stringFlag(parsed, 'confirm');
    const reason = stringFlag(parsed, 'reason');
    if (!!confirm !== !!reason?.trim()) throw new Error('Provide --confirm and --reason together');
    const input: RecoveryRequest = {
      runId,
      to,
      actor: userInfo().username,
      ...(parsed.flags.has('runner')
        ? { implementationRunnerId: stringFlag(parsed, 'runner', { required: true })! }
        : {}),
      ...(confirm && reason ? { confirm, reason } : {}),
    };
    if (to === 'end') {
      const result = await endLocalRun(localRecoveryStore(workspace), input);
      const diagnostics = [];
      if (result.status !== 'preview') {
        try {
          const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
          try {
            diagnostics.push(...(await app.context.workflowRuns.flushRecoveryTelemetry(runId)));
          } finally {
            await app.close();
          }
        } catch {
          diagnostics.push({
            level: 'warning' as const,
            code: 'recovery.telemetry-pending',
            message: 'Run ended locally. Telemetry export pending.',
          });
        }
      }
      return successEnvelope({ command, runId, result, diagnostics, nextActions: [] });
    }
    const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
    try {
      const result = await app.context.workflowRuns.recoverRun(input);
      return successEnvelope({
        command,
        runId,
        result,
        nextActions:
          result.status === 'preview' ? [] : ['repoctopus run status --run ' + runId + ' --json'],
      });
    } finally {
      await app.close();
    }
  }
  if (command === 'run resume') return runResume(parsed);
  if (command === 'change reconcile') return changeReconcile(parsed);
  if (command === 'doctor') return doctor(parsed);
  if (command === 'dashboard') {
    const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
    const noOpen = booleanFlag(parsed, 'no-open');
    const result = await launchDashboard(workspace, PRODUCT_ROOT, noOpen ? 'url' : 'open');
    return successEnvelope({
      command,
      result,
      diagnostics:
        !noOpen && !result.opened
          ? [
              {
                code: 'dashboard.open-failed',
                level: 'warning',
                message: 'Open the dashboard URL in your local browser. Do not share the URL.',
              },
            ]
          : [],
    });
  }
  if (command === 'browser doctor') return browserDoctor(parsed);
  if (command === 'browser install') return browserInstall(parsed);
  throw new Error(USAGE);
}

export function renderHuman(envelope: CliEnvelope<unknown>): string {
  if (envelope.ok && envelope.command === 'preferences') {
    const settings = envelope.result as Awaited<ReturnType<typeof personalSettings>>;
    return [
      'Dashboard preference: ' + settings.dashboard,
      'Git delivery after Archive (Agent): ' + settings.git,
      ...(settings.environmentOverride
        ? ['REPOCTOPUS_DASHBOARD=' + settings.environmentOverride + ' overrides this preference.']
        : []),
      'Automatic opening in this session: ' + (settings.autoOpen ? 'on' : 'off'),
      'Open manually: repoctopus dashboard',
    ].join('\n');
  }
  if (envelope.ok && envelope.command === 'dashboard')
    return [
      'Repoctopus Dashboard',
      ...envelope.diagnostics.map((d) => d.message),
      (envelope.result as { url: string }).url,
    ].join('\n');
  const lines = [envelope.ok ? `Repoctopus ${envelope.command}` : `Repoctopus error`];
  if (envelope.runId) lines.push(`Run: ${envelope.runId}`);
  for (const diagnostic of envelope.diagnostics) {
    lines.push(`${diagnostic.level.toUpperCase()} ${diagnostic.code}: ${diagnostic.message}`);
  }
  const projection = changeProjection(envelope.result);
  const handoff =
    envelope.command === 'run archive' && envelope.ok
      ? (
          envelope.result as
            | { value?: { branchHandoff?: Parameters<typeof renderBranchHandoff>[0] } }
            | undefined
        )?.value?.branchHandoff
      : undefined;
  if (envelope.command === 'skill preview' && envelope.ok && envelope.result) {
    lines.push(...renderWorkSkillPreview(envelope.result as WorkSkillPreview));
  } else if (envelope.command === 'run decision' && envelope.ok && envelope.result) {
    const view = envelope.result as LifecycleHumanDecisionView;
    lines.push('Decision status: ' + view.status + ' (' + view.changeId + ')');
    if (view.reviewUnavailable) lines.push(view.reviewUnavailable);
    if (view.presentation) {
      for (const material of view.presentation.review) lines.push('Review: ' + material);
      lines.push(view.presentation.question);
      for (const option of view.presentation.options)
        lines.push(option.label + ' — ' + option.consequence);
      if (view.presentation.isolationOptions.length) {
        lines.push('When approving, also select where the work runs:');
        for (const option of view.presentation.isolationOptions)
          lines.push(option.label + ' — ' + option.consequence);
      }
      if (view.presentation.pauseWithoutSubmission)
        lines.push(view.presentation.pauseWithoutSubmission);
    }
  } else if (projection) lines.push(...renderChangeProjection(projection));
  else if (handoff) lines.push(...renderBranchHandoff(handoff));
  else if (envelope.result) lines.push(JSON.stringify(envelope.result, null, 2));
  if (
    projection &&
    envelope.result &&
    typeof envelope.result === 'object' &&
    'worktreeCleanup' in envelope.result
  )
    lines.push(JSON.stringify(envelope.result.worktreeCleanup, null, 2));
  if (envelope.nextActions.length > 0) {
    lines.push('Next actions:', ...envelope.nextActions.map((action) => `- ${action}`));
  }
  return lines.join('\n');
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  let parsed!: ParsedArguments;
  let command = 'help';
  let asJson = false;
  try {
    if (argv[0] === '--dashboard-worker' && process.send && argv[1]) {
      const { connection } = await serveDashboard(argv[1], PRODUCT_ROOT);
      process.send(connection);
      return 0;
    }
    if (argv[0] === '--args-file') {
      if (argv.length !== 2 || !argv[1])
        throw new Error('Use repoctopus --args-file <file> with a UTF-8 JSON array of arguments');
      const raw = await readJsonFile(argv[1]);
      if (!Array.isArray(raw) || raw.some((argument) => typeof argument !== 'string')) {
        throw new Error('Arguments file must contain a JSON array of strings');
      }
      argv = raw as string[];
    }
    parsed = parseArguments(argv);
    asJson = booleanFlag(parsed, 'json');
    command = parsed.command.join(' ') || 'help';
    const showVersion = booleanFlag(parsed, 'version');
    if (booleanFlag(parsed, 'help') || (command === 'help' && !showVersion)) {
      process.stdout.write(`${renderCliHelp(command)}\n`);
      return 0;
    }
    if (showVersion) {
      process.stdout.write(`${PRODUCT_VERSION}\n`);
      return 0;
    }
    const retired = retiredHelp(command);
    if (retired) throw Object.assign(new Error(retired), { code: 'runtime.retired-command' });
    preflightCli(parsed);
    const showProgress =
      booleanFlag(parsed, 'progress') ||
      (!asJson &&
        process.stderr.isTTY &&
        ['run next', 'run verify', 'evidence run', 'evidence resume'].includes(command));
    const startedAt = Date.now();
    const progress = showProgress
      ? setInterval(() => {
          const seconds = Math.floor((Date.now() - startedAt) / 1000);
          process.stderr.write(`Repoctopus ${command} is still running (${seconds}s).\n`);
        }, 15_000).unref()
      : undefined;
    const envelope = await withManagedWorkspace(parsed, async () => {
      const outcome = await dispatch(parsed);
      await explainCompatibility(parsed, outcome);
      if (
        outcome.ok &&
        outcome.runId &&
        dashboardActivity(command, parsed.flags.has('details'), outcome.result)
      ) {
        const workspace = path.resolve(
          stringFlag(parsed, 'workspace', { fallback: process.cwd() })!,
        );
        try {
          await autoOpenDashboard(workspace, PRODUCT_ROOT);
        } catch {
          outcome.diagnostics.push({
            level: 'warning',
            code: 'dashboard.auto-open-failed',
            message:
              'The optional dashboard could not open. Continue the Run. In this workspace run repoctopus dashboard or use repoctopus dashboard --no-open and open the printed URL privately. Check repoctopus preferences.',
          });
        }
      }
      return outcome;
    }).finally(() => clearInterval(progress));
    const output = envelope.ok ? process.stdout : process.stderr;
    output.write(`${asJson ? JSON.stringify(envelope) : renderHuman(envelope)}\n`);
    return envelope.ok ? 0 : 1;
  } catch (error) {
    const envelope =
      error instanceof TaskInputError
        ? correctionEnvelope(parsed, error)
        : failureEnvelope(command, error);
    if (parsed && !(error instanceof TaskInputError)) {
      try {
        Object.assign(envelope, await explainShapeFailure(parsed, envelope));
        await explainCompatibility(parsed, envelope);
      } catch {
        /* Preserve the original diagnostic if the local record is unreadable. */
      }
    }
    process.stderr.write(`${asJson ? JSON.stringify(envelope) : renderHuman(envelope)}\n`);
    return 1;
  }
}

process.exitCode = await main();
