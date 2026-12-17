import { localRecoveryStore } from '../../plugins/run/file-run-store-provider.js';
import { endLocalRun, type RecoveryRequest } from '../../domains/runtime/legacy-recovery.js';
import { withManagedWorkspace } from './worktree.js';
import { inspectRunUpgrade, prepareRunUpgrade } from '../../services/run-upgrade.js';
import { recoverArchive } from '../../services/archive-upgrade.js';
import { reviewAuthorizedArchive } from './authorized-archive.js';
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
import {
  parseExecutionIsolation,
  selectExecutionIsolation,
} from '../../domains/change-lifecycle/isolation-selection.js';
import {
  isProtectedBranch,
  normalizeProtectedBranchPatterns,
} from '../../domains/delivery/branch-policy.js';
import { inspectExecutionCheckout } from '../../platform/git/execution-workspace.js';

import { parse } from 'yaml';
import { PRODUCT_VERSION } from '../../platform/product/version.js';

import type {
  DeliveryIntentV3,
  DeliveryPolicy,
  DeliveryState,
  DeliveryStateV3,
} from '../../domains/delivery/types.js';
import { parseDeliveryIntentV3 } from '../../domains/delivery/v3.js';
import type { DeliveryV2MigrationPlan } from '../../domains/delivery/migration.js';
import type { ProjectSnapshot } from '../../domains/project/types.js';
import type { EffectiveProjectConfig } from '../../domains/project-configuration/types.js';
import type {
  ResumeView,
  RunStatusView,
  RunStoreInspection,
  RuntimeResult,
} from '../../domains/runtime/types.js';
import { parseWorkflowPackage } from '../../domains/workflow-contract/package.js';
import { loadDeliveryPolicy } from '../../platform/delivery/config.js';
import { loadProjectConfig } from '../../platform/project-configuration/file-config.js';
import { hostStep } from './host-step.js';
import { advanceTasks, readRun } from './task-advance.js';
import { readJsonFile, taskInput } from './task-input.js';
import type { CommandRouter } from '../../services/command-router.js';
import type { ExternalWorkExecutionOutcome } from '../../domains/work-execution/types.js';
import decisionSchema from '../../docs/schemas/lifecycle-human-decision-response.schema.json' with { type: 'json' };
import { decisionView, detailsArgv, taskContext, taskView } from './task-view.js';
import { correctionEnvelope, rejectPlaceholders, TaskInputError } from './task-correction.js';
import { activeTask, resultStep, taskResultStep, taskOutcome } from './task-handoff.js';
import { outcomeStep } from './task-templates.js';
import type { ExecuteArchiveDeliveryResult } from '../../services/workflow-runs.js';
import { discoverReportRuns, exportRunReport } from '../../platform/runtime/run-report.js';
import { locateChange } from '../../platform/runtime/locate-change.js';
import {
  WORKSPACE_ENTRY_HOSTS,
  type WorkspaceEntryHost,
} from '../../domains/project-configuration/entry-skills.js';
import {
  readWorkspaceWorkSkill,
  workPacketReferenceView,
} from '../../platform/skill/work-packet-reference.js';
import type { ExternalWorkClaimResult } from '../../services/managed-work-executor.js';
import { installPersonalInitSkills } from '../../platform/project-configuration/workspace-entry-skills.js';
import { execute } from '../../platform/process/execute.js';
import type { ProvenanceCheck } from '../../platform/provenance/check.js';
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
import type {
  DelegationReceipt,
  WorkExecutionFinding,
  WorkExecutionPacket,
  WorkExecutionResult,
} from '../../domains/work-execution/types.js';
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
import { reviewHumanDecision } from './human-decision.js';
import {
  parseProjectConfigurationResponse,
  reviewProjectConfigurationDecision,
} from './project-configuration-decision.js';
import type {
  SpecificationApprovalState,
  SpecificationValidation,
} from '../../domains/specification/types.js';
import {
  reviewHumanDecision as reviewLifecycleDecision,
  reviewSpecificationApproval,
  reviewVerifyRepairDecision,
} from './specification-approval-decision.js';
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
import {
  type BuildExecutionMode,
  type BuildTddMode,
} from '../../domains/change-lifecycle/build-protocol.js';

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
  '  project   Set up a workspace, repositories, and Verify profiles.',
  '  run       Start or resume a Change, handle decisions, and archive it.',
  '  spec      Create, inspect, validate, and review OpenSpec artifacts.',
  '  skill     Find, preview, and install workflow skills.',
  '  evidence  Plan and run checks, then inspect their results.',
  '  delivery  Prepare, publish, and recover delivery for a Change.',
  '  worktree  Prepare managed checkouts or preview and retry cleanup.',
  '  change    Check for drift in a Change.',
  '  approval  Review a pending delivery approval.',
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
  'spec approval prepare',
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
  'run archive-prepare',
  'run archive-publish',
  'run work-claim',
  'run work-content',
  'run work-activity',
  'run work-outcome',
  'run work-reconcile',
  'run decide',
  'run revise-strategy',
  'run decision',
  'run present',
  'run record',
  'run resume',
  'run recover',
  'run recover-archive',
  'run recover-design',
  'run upgrade-check',
  'change reconcile',
  'delivery checkpoint',
  'delivery prepare',
  'delivery status',
  'delivery publish',
  'delivery resume',
  'delivery refresh',
  'delivery migration-plan',
  'approval review',
  'browser doctor',
  'browser install',
  'doctor',
]);

function renderCliHelp(command: string): string {
  const commands = [...COMMANDS].filter(
    (candidate) => candidate === command || candidate.startsWith(`${command} `),
  );
  if (commands.length === 0) return USAGE;
  if (command === 'spec create')
    return 'Usage: repoctopus spec create --change <id> [--workspace <directory>] [--json]\nCreate a spec-driven OpenSpec change. Existing changes are preserved.';
  if (command === 'run start')
    return 'Usage: repoctopus run start --change <id> --target <branch> [--auto] [--isolation current|branch|worktree] [--json]\nAll new Changes use Shape, Build, Verify and Archive. Read result.hostStep.';
  if (command === 'run archive')
    return 'Usage: repoctopus run archive --run <id> --intent <file> --confirm-publish <revision> [--agent-host <host>] [--token-usage-file <file>] [--json]\nOnly after explicit authorization of the delivery preview. Stops for custom Work or reconciliation.';
  if (command === 'run recover')
    return 'Usage: repoctopus run recover --run <id> --to verify|archive|end [--evidence-file <json>] [--confirm <preview-digest> --reason <text>] [--json]';
  if (command === 'run next')
    return 'Usage: repoctopus run next --run <id> [--shape-file <file> | --candidate-file <file> | --runner <id> --task-result <file>] [--runner <id> --host-capabilities <list>] [--auto] [--json]\nUse run next --run <id> --details [--runner <id>] --json to inspect the current inputSchema without advancing. Fill result.hostStep.resultTemplate as UTF-8 JSON. --auto settles pending tasks-v1 results until new input, review or explicit publication is needed.';
  if (command === 'run work-outcome')
    return 'Usage: repoctopus run work-outcome --run <id> --submission-id <id> --invocation-id <id> --host-id <id> --packet-digest <digest> --status succeeded|failed|unknown --summary <text> [--consumed-layers <digests>] [--result-file <file>] [--auto] [--json]';
  if (command === 'project refresh-guides')
    return 'Usage: repoctopus project refresh-guides [--workspace <directory>] [--preview] [--json]\nPreview managed README, AGENTS and Workspace guide updates without writing. Omit --preview to prepare a project review request when changes are needed.';
  if (command === 'worktree prepare')
    return 'Usage: repoctopus worktree prepare --change <id> [--branch <new-branch>] [--workspace <primary>] [--json]';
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
  'help',
  'json',
  'progress',
  'version',
  'workspace',
  'change',
  'target',
  'remote',
  'profile',
  'execution-mode',
  'protocol',
  'shape-file',
  'candidate-file',
  'task-result',
  'to',
  'reason',
  'confirm',
  'evidence-file',
  'auto',
  'details',
  'no-spec-change',
  'tdd-mode',
  'mode',
  'workflow',
  'run',
  'attempt',
  'work-attempt',
  'confirm-publish',
  'agent-host',
  'confirm-git-handoff',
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
  'claim-token',
  'receipt',
  'input-digest',
  'invocation-id',
  'submission-id',
  'host-id',
  'packet-digest',
  'consumed-layers',
  'mcp-calls',
  'host-capabilities',
  'skill-reference-host',
  'language',
  'layer-index',
  'result-file',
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
  'findings-file',
  'delegation-receipts-file',
  'child-execution-id',
  'delegation-role',
  'delegation-stage',
  'task-id',
  'repository-id',
  'candidate',
  'branch',
  'draft',
  'audience',
  'name',
  'store',
  'scan-root',
  'skip-pointer',
  'entry-hosts',
  'archive-commit',
  'reviewed-heads',
  'apply',
  'reviewed-targets',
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
  ['spec approval prepare', ['run']],
  ['spec approval status', ['change']],
  ['spec approval review', ['change']],
  ['run status', ['run']],
  ['run recover', ['run', 'to']],
  ['run recover-archive', ['run', 'archive-commit']],
  ['run recover-design', ['run']],
  ['run upgrade-check', ['run']],
  ['run next', ['run']],
  ['run work-claim', ['run']],
  [
    'run work-outcome',
    ['run', 'status', 'submission-id', 'invocation-id', 'host-id', 'packet-digest', 'summary'],
  ],
  ['run verify', ['run']],
  ['run decision', ['run']],
  ['run present', ['run', 'request-id', 'proposal-hash']],
  ['run decide', ['run']],
  ['run revise-strategy', ['run']],
  [
    'run work-activity',
    [
      'run',
      'runner',
      'host-id',
      'invocation-id',
      'packet-digest',
      'child-execution-id',
      'delegation-role',
      'delegation-stage',
    ],
  ],
  ['run archive', ['run', 'intent', 'confirm-publish']],
  ['run archive-prepare', ['run', 'intent']],
  ['run archive-publish', ['run']],
  ['delivery status', ['change']],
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
    (!['run next', 'run work-outcome', 'run start'].includes(command) ||
      parsed.flags.get('auto') !== true)
  )
    throw new Error('Use --auto only with run start, run next or run work-outcome');
  if (
    parsed.flags.has('task-result') &&
    (command !== 'run next' ||
      ['candidate-file', 'shape-file', 'host-capabilities', 'result-file'].some((flag) =>
        parsed.flags.has(flag),
      ))
  )
    throw new Error('Submit --task-result separately with run next --runner <id>');
  if (
    command === 'run next' &&
    (parsed.flags.has('host-capabilities') || parsed.flags.has('task-result'))
  ) {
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
  if (parsed.flags.has('no-spec-change'))
    throw new Error('Remove --mode hotfix and --no-spec-change. New changes use spec-driven.');
  if (
    parsed.flags.has('confirm-git-handoff') &&
    (command !== 'run archive-publish' || parsed.flags.get('confirm-git-handoff') !== true)
  )
    throw new Error(
      'Use --confirm-git-handoff only with run archive-publish after reviewing a legacy publication',
    );
  if (
    parsed.flags.has('reviewed-targets') &&
    !['run upgrade-check', 'run recover-design'].includes(command)
  )
    throw new Error('Use --reviewed-targets only with run upgrade-check or run recover-design');
  if (parsed.flags.has('confirm-publish') && command !== 'run archive')
    throw new Error('Use --confirm-publish only with run archive');
  if (parsed.flags.has('protocol') && (command !== 'run start' || !parsed.flags.has('change')))
    throw new Error('Use --protocol with run start --change');
  if (
    (parsed.flags.has('shape-file') || parsed.flags.has('candidate-file')) &&
    command !== 'run next'
  )
    throw new Error('Use --shape-file or --candidate-file with run next');
  if (parsed.flags.has('archive-commit') && command !== 'run recover-archive')
    throw new Error('Use --archive-commit only with run recover-archive');
  for (const flag of ['to', 'reason', 'confirm', 'evidence-file'])
    if (parsed.flags.has(flag)) {
      if (command !== 'run recover') throw new Error('Use --' + flag + ' only with run recover');
      stringFlag(parsed, flag, { required: true });
    }
  const required = [...(REQUIRED_FLAGS.get(command) ?? [])];
  if (command === 'run start' && parsed.flags.has('change')) required.push('target');
  if (command === 'run archive-prepare' && !parsed.flags.has('attempt'))
    required.push('evidence-attempt');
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
  for (const flag of [
    'shape-file',
    'candidate-file',
    'task-result',
    'response-file',
    'result-file',
    'findings-file',
    'delegation-receipts-file',
    'protocol',
  ])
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
      case 'configure-verify':
        return [
          'Use the repoctopus-configure-verify Skill to configure the Verify Profile, then resume this Run.',
        ];
      case 'archive-prepare':
        return [
          'Prepare the authorized Archive intent for Run ' +
            status.state.runId +
            ' before publishing.',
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

function evidenceBundleIds(parsed: ParsedArguments): string[] {
  const value = stringFlag(parsed, 'evidence-bundles', { required: true })!;
  const ids = value.split(',').map((item) => item.trim());
  if (ids.length === 0 || ids.some((item) => item.length === 0)) {
    throw new Error('--evidence-bundles must contain comma-separated Bundle IDs');
  }
  return [...new Set(ids)].sort();
}

async function deliveryInputs(parsed: ParsedArguments): Promise<{
  workspace: string;
  config: EffectiveProjectConfig;
  intent: DeliveryIntentV3;
  policy: DeliveryPolicy;
}> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const intentFile = path.resolve(stringFlag(parsed, 'intent', { required: true })!);
  const policyFile = path.resolve(
    stringFlag(parsed, 'policy', { fallback: path.join(workspace, 'repoctopus.yaml') })!,
  );
  const [config, intentSource, policy] = await Promise.all([
    loadProjectConfig(workspace),
    readFile(intentFile, 'utf8'),
    loadDeliveryPolicy(policyFile),
  ]);
  return {
    workspace,
    config,
    intent: parseDeliveryIntentV3(parse(intentSource)),
    policy,
  };
}

async function assertCommittedReport(
  reportFile: string,
  project: ProjectSnapshot,
  intent: DeliveryIntentV3,
): Promise<void> {
  const selected = new Set(intent.businessDeliveries.map((item) => item.repositoryId));
  const repository = project.repositories.find((item) => {
    if (!selected.has(item.id)) return false;
    const relative = path.relative(item.path, reportFile);
    return (
      relative !== '' &&
      relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative)
    );
  });
  if (!repository) {
    throw new Error(
      'Verification report must be inside a repository selected by the delivery intent',
    );
  }
  const relative = path.relative(repository.path, reportFile);
  await execute('git', ['ls-files', '--error-unmatch', '--', relative], { cwd: repository.path });
}

async function deliveryProject(
  app: Awaited<ReturnType<typeof bootProjectComposition>>,
  input: { workspace: string; config: EffectiveProjectConfig },
): Promise<ProjectSnapshot> {
  return app.context.commandRouter.execute('workspace.snapshot', {
    workspaceId: input.config.shared.workspace.id,
    workspaceRoot: input.workspace,
    workspaceRepositoryId: input.config.shared.workspace.repositoryId,
    repositories: input.config.repositories.map((repository) => ({
      id: repository.id,
      path: repository.resolvedPath,
    })),
  });
}

async function currentWorkspaceSnapshot(
  app: Awaited<ReturnType<typeof bootProjectComposition>>,
  workspace: string,
): Promise<ProjectSnapshot> {
  return deliveryProject(app, { workspace, config: await loadProjectConfig(workspace) });
}

function deliveryNextActions(status: DeliveryState | DeliveryStateV3): string[] {
  if (status.status === 'awaiting_approval') {
    return [`repoctopus approval review --change ${status.changeId}`];
  }
  if (status.status === 'approved' || status.status === 'partially_published') {
    return [
      `repoctopus delivery publish --change ${status.changeId} --intent <file> --policy <file> --report <file>`,
    ];
  }
  if (status.status === 'in_review' && status.schemaVersion === 2)
    return [`repoctopus delivery refresh --change ${status.changeId}`];
  return [];
}

async function deliveryCheckpoint(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const input = await deliveryInputs(parsed);
  const app = await bootProjectComposition(PRODUCT_ROOT, input.workspace);
  try {
    const result = await app.context.commandRouter.execute('delivery.checkpoint', {
      project: await deliveryProject(app, input),
      intent: input.intent,
      policy: input.policy,
    });
    return successEnvelope({ command: 'delivery checkpoint', result });
  } finally {
    await app.close();
  }
}

async function deliveryPrepare(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const input = await deliveryInputs(parsed);
  const reportFile = path.resolve(stringFlag(parsed, 'report', { required: true })!);
  const app = await bootProjectComposition(PRODUCT_ROOT, input.workspace);
  try {
    const project = await deliveryProject(app, input);
    await assertCommittedReport(reportFile, project, input.intent);
    const report = await readFile(reportFile, 'utf8');
    const result = await app.context.commandRouter.execute<
      unknown,
      DeliveryState | DeliveryStateV3
    >('delivery.prepare', {
      project,
      intent: input.intent,
      policy: input.policy,
      reportContents: report,
      evidenceBundleIds: evidenceBundleIds(parsed),
    });
    return successEnvelope({
      command: 'delivery prepare',
      result,
      nextActions: deliveryNextActions(result),
    });
  } finally {
    await app.close();
  }
}

async function deliveryStatus(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const changeId = stringFlag(parsed, 'change', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute<
      unknown,
      DeliveryState | DeliveryStateV3
    >('delivery.status', { changeId });
    return successEnvelope({
      command: 'delivery status',
      result,
      nextActions: deliveryNextActions(result),
    });
  } finally {
    await app.close();
  }
}

async function approvalReview(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Human approval requires an interactive terminal or a trusted IDE Adapter');
  }
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const changeId = stringFlag(parsed, 'change', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const state = await app.context.commandRouter.execute<unknown, DeliveryState | DeliveryStateV3>(
      'delivery.status',
      { changeId },
    );
    if (state.status !== 'awaiting_approval' || !state.decisionRequest) {
      throw new Error(`Delivery is not awaiting approval: ${changeId}`);
    }
    const selected = await reviewHumanDecision({
      request: state.decisionRequest,
      input: process.stdin,
      output: process.stdout,
    });
    const result = await app.context.commandRouter.execute<
      unknown,
      DeliveryState | DeliveryStateV3
    >('delivery.decide', {
      changeId,
      response: {
        apiVersion: 'repoctopus/v1alpha1',
        kind: 'HumanDecisionResponse',
        requestId: state.decisionRequest.requestId,
        snapshotDigest: state.decisionRequest.snapshotDigest,
        decision: selected.decision,
        ...(selected.comment ? { comment: selected.comment } : {}),
      },
      actor: {
        subject: userInfo().username,
        provider: 'interactive-cli',
        sessionId: state.decisionRequest.requestId,
      },
    });
    return successEnvelope({
      command: 'approval review',
      result,
      nextActions: deliveryNextActions(result),
    });
  } finally {
    await app.close();
  }
}

async function deliveryPublish(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const input = await deliveryInputs(parsed);
  const changeId = stringFlag(parsed, 'change', { required: true })!;
  if (input.intent.changeId !== changeId)
    throw new Error('--change does not match the delivery intent');
  const report = await readFile(
    path.resolve(stringFlag(parsed, 'report', { required: true })!),
    'utf8',
  );
  const app = await bootProjectComposition(PRODUCT_ROOT, input.workspace);
  try {
    const result = await app.context.commandRouter.execute<
      unknown,
      DeliveryState | DeliveryStateV3
    >('delivery.publish', {
      project: await deliveryProject(app, input),
      intent: input.intent,
      policy: input.policy,
      reportContents: report,
      evidenceBundleIds: evidenceBundleIds(parsed),
    });
    return successEnvelope({
      command: 'delivery publish',
      result,
      nextActions: deliveryNextActions(result),
    });
  } finally {
    await app.close();
  }
}

async function deliveryRefresh(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const changeId = stringFlag(parsed, 'change', { required: true })!;
  const policy = await loadDeliveryPolicy(
    path.resolve(
      stringFlag(parsed, 'policy', { fallback: path.join(workspace, 'repoctopus.yaml') })!,
    ),
  );
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute<
      unknown,
      DeliveryState | DeliveryStateV3
    >('delivery.refresh', { changeId, policy });
    return successEnvelope({
      command: 'delivery refresh',
      result,
      nextActions: deliveryNextActions(result),
    });
  } finally {
    await app.close();
  }
}

async function deliveryMigrationPlan(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const changeId = stringFlag(parsed, 'change', { required: true })!;
  const policy = await loadDeliveryPolicy(
    path.resolve(
      stringFlag(parsed, 'policy', { fallback: path.join(workspace, 'repoctopus.yaml') })!,
    ),
  );
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute<unknown, DeliveryV2MigrationPlan>(
      'delivery.migration-plan',
      { changeId, policy },
    );
    return successEnvelope({ command: 'delivery migration-plan', result });
  } finally {
    await app.close();
  }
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
      result: await previewWorkSkills(app.context, workspace),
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

async function specificationApprovalPrepare(
  parsed: ParsedArguments,
): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  if (parsed.flags.has('execution-mode') || parsed.flags.has('tdd-mode'))
    throw new Error('Use run revise-strategy to change the current Run strategy');
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('run.change.prepare-design', {
      runId,
      ...(parsed.flags.has('change')
        ? { changeId: stringFlag(parsed, 'change', { required: true }) }
        : {}),
      ...(parsed.flags.has('branch')
        ? { sourceBranch: stringFlag(parsed, 'branch', { required: true }) }
        : {}),
      ...(parsed.flags.has('target')
        ? { targetBranch: stringFlag(parsed, 'target', { required: true }) }
        : {}),
    });
    return successEnvelope({
      command: 'spec approval prepare',
      runId,
      result,
      nextActions: [`repoctopus run decision --run ${runId}`],
    });
  } finally {
    await app.close();
  }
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
      ...(layout ? { layout, mode: 'minimal' } : {}),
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
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const file = path.resolve(stringFlag(parsed, 'candidate', { required: true })!);
  const profile = parse(await readFile(file, 'utf8')) as unknown;
  const runId = stringFlag(parsed, 'run', { required: parsed.flags.has('run') });
  const app = runId
    ? await bootProjectComposition(PRODUCT_ROOT, workspace)
    : await bootBootstrapComposition(PRODUCT_ROOT);
  try {
    const result = await app.context.commandRouter.execute('project.configure-verify', {
      workspace,
      profile,
      ...(runId ? { runId } : {}),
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
) {
  if (snapshot.diagnostics.length)
    throw new Error('Resolve repository diagnostics before selecting isolation');
  const checkouts = await Promise.all(
    snapshot.repositories.map(({ path }) => inspectExecutionCheckout(path)),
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
    linkedCheckout: checkouts.some((checkout) => !!checkout.worktreeId),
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
  const mode = parsed.flags.has('mode')
    ? stringFlag(parsed, 'mode', { required: true })
    : undefined;
  if (mode !== undefined && (!changeId || (mode !== 'hotfix' && mode !== 'full')))
    throw new Error('Use --mode full|hotfix when starting a Change');
  const protocol = stringFlag(parsed, 'protocol', { fallback: 'tasks-v1' });
  if (protocol !== 'legacy' && protocol !== 'tasks-v1')
    throw new Error('Use --protocol tasks-v1|legacy');
  if (protocol !== 'legacy' && mode === 'hotfix')
    throw new Error(
      'Remove --mode hotfix. New repairs use the same spec-driven Shape as other changes.',
    );
  const auto = booleanFlag(parsed, 'auto');
  if (auto && (!changeId || protocol === 'legacy'))
    throw new Error('Use --auto with a new tasks-v1 Change');
  const targetBranch = changeId ? stringFlag(parsed, 'target', { required: true })! : null;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const reconciliation = await app.context.commandRouter.execute<
      Record<string, never>,
      ConsistencyReconciliationResult
    >('change.reconcile', {});
    if (changeId) {
      const config = await loadProjectConfig(workspace);
      const projectSnapshot = await deliveryProject(app, { workspace, config });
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
          verificationProfileId: string;
          verificationProfileExplicit?: boolean;
          executionCheckouts: Array<{ repositoryId: string; checkoutPath: string }>;
          executionMode?: 'autonomous' | 'subagent-driven-development';
          tddMode?: 'tdd' | 'direct';
          isolation?: ReturnType<typeof parseExecutionIsolation>;
          mode?: 'full' | 'hotfix';
          protocol: 'legacy' | 'tasks-v1';
          protectedBranches?: readonly string[];
        },
        RuntimeResult<RunStatusView>
      >('run.change.start', {
        protocol,
        workspaceId: config.shared.workspace.id,
        workspaceRepositoryId: config.shared.workspace.repositoryId,
        repositoryIds: config.shared.repositories.map((repository) => repository.id),
        changeId,
        targetBranch: targetBranch!,
        remote: stringFlag(parsed, 'remote', { fallback: 'origin' })!,
        projectSnapshot,
        projectConfigDigest: qualifiedSha256(config.effectiveDigest, 'Project configuration'),
        verificationProfileId: stringFlag(
          parsed,
          'profile',
          parsed.flags.has('profile') ? { required: true } : { fallback: 'verify' },
        )!,
        ...(mode ? { mode } : {}),
        ...(parsed.flags.has('profile') ? { verificationProfileExplicit: true } : {}),
        executionCheckouts: projectSnapshot.repositories.map((repository) => ({
          repositoryId: repository.id,
          checkoutPath: repository.path,
        })),
        ...(parsed.flags.has('execution-mode')
          ? {
              executionMode: stringFlag(parsed, 'execution-mode', {
                required: true,
              }) as BuildExecutionMode,
            }
          : {}),
        ...(parsed.flags.has('tdd-mode')
          ? { tddMode: stringFlag(parsed, 'tdd-mode', { required: true }) as BuildTddMode }
          : {}),
        ...(selected ? { isolation: selected } : {}),
        protectedBranches: config.shared.delivery?.checkpoint.protectedBranches ?? [],
      });
      const specification =
        auto && result.value.changeLifecycle?.phase === 'shape'
          ? changes.includes(changeId)
            ? await app.context.specification.planningContext(changeId)
            : await app.context.commandRouter.execute('specification.create', { changeId })
          : undefined;
      return successEnvelope({
        command: 'run start',
        runId: result.value.state.runId,
        result: {
          ...taskView(result.value),
          ...(auto ? { isolation: isolation?.result, specification } : {}),
        },
        diagnostics: [
          ...result.diagnostics,
          ...continuationDiagnostics(result.value.continuation),
          ...reconciliation.diagnostics,
        ],
        nextActions: nextActions(result.value),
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
      result: { ...status, hostStep: hostStep(status), ...(entryRunner ? { entryRunner } : {}) },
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
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const shape = stringFlag(parsed, 'shape-file');
    const candidate = stringFlag(parsed, 'candidate-file');
    const file = shape ?? candidate;
    const router = app.context.commandRouter;
    const auto = booleanFlag(parsed, 'auto');
    const taskFile = stringFlag(parsed, 'task-result');
    const details = booleanFlag(parsed, 'details');
    const executor = () => ({
      actorId: userInfo().username,
      runnerId: stringFlag(parsed, 'runner', { required: true })!,
      source: 'cli' as const,
      authenticated: true,
    });
    if (taskFile) {
      const outcome = await taskOutcome(
        router,
        await readRun(router, runId),
        executor(),
        await readJsonFile(taskFile),
      );
      return await submitWork(router, outcome, auto, 'run next');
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
            hostStep: resultStep(packet, identity.invocationId, actor.runnerId, true),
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
    if (
      parsed.flags.has('host-capabilities') &&
      result.value.changeLifecycle?.protocol === 'tasks-v1' &&
      step?.kind === 'claim' &&
      'attempt' in step
    ) {
      return await claimWork(router, parsed, workspace, runId, step.attempt);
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
              'Show decision.presentation and wait for the real reply. Fill decision.responseTemplate in response.json. Include isolation only for approval. Only then submit with decision.commands.submit. Keep free text in the file.',
          }
        : undefined;
    const configure = result.diagnostics.some(
      (d) => d.code === 'change.verify-configuration-required',
    );
    return successEnvelope({
      command: 'run next',
      runId,
      result: {
        ...taskView(
          result.value,
          configure
            ? { kind: 'configure-verify', argv: null, requiredInputs: ['profile'] }
            : (ask ?? step),
        ),
        ...(decision ? { decision: ask && !details ? decisionView(decision) : decision } : {}),
      },
      diagnostics: [...result.diagnostics, ...continuationDiagnostics(result.value.continuation)],
      nextActions: configure
        ? ['Configure the required Verify Profile before submitting the candidate again.']
        : ask
          ? [ask.instruction]
          : nextActions(result.value),
    });
  } finally {
    await app.close();
  }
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

async function archiveRuntimeInputs(parsed: ParsedArguments) {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const policyFile = path.resolve(
    stringFlag(parsed, 'policy', { fallback: path.join(workspace, 'repoctopus.yaml') })!,
  );
  const [config, policy] = await Promise.all([
    loadProjectConfig(workspace),
    loadDeliveryPolicy(policyFile),
  ]);
  return { workspace, config, policy };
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
  return { agentHost, totalTokens };
}

async function runArchivePrepare(
  parsed: ParsedArguments,
  publish = false,
): Promise<CliEnvelope<unknown>> {
  if (parsed.flags.has('attempt')) {
    throw new Error(
      'run archive-prepare no longer accepts ambiguous --attempt; use --evidence-attempt <attempt-id>',
    );
  }
  let attemptId = publish ? '' : stringFlag(parsed, 'evidence-attempt', { required: true })!;
  const { workspace, intent, policy, config } = await deliveryInputs(parsed);
  rejectPlaceholders({
    'changeBranch.remoteOid': intent.changeBranch.remoteOid,
    'businessSplitReason.summary': intent.businessSplitReason?.summary,
    ...Object.fromEntries(
      intent.businessDeliveries.flatMap((delivery, i) => [
        ['businessDeliveries[' + i + '].targetBranch', delivery.targetBranch],
        ['businessDeliveries[' + i + '].commitMessage', delivery.commitMessage],
      ]),
    ),
  });
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const router = app.context.commandRouter;
    const metrics = publish ? await archiveMetrics(parsed, runId) : undefined;
    if (publish) {
      const current = await readRun(router, runId);
      const lifecycle = current.changeLifecycle;
      if (
        lifecycle?.protocol !== 'tasks-v1' ||
        !lifecycle.candidate ||
        lifecycle.phase !== 'archive' ||
        lifecycle.currentWork ||
        current.state.reconciliationRequired ||
        !lifecycle.evidence.latestAttemptId ||
        String(lifecycle.revision) !== stringFlag(parsed, 'confirm-publish', { required: true })
      )
        throw new Error(
          'Stale or unavailable publication preview. Resume this Run and review its current delivery intent.',
        );
      attemptId = lifecycle.evidence.latestAttemptId;
    }
    const result = await router.execute<unknown, RuntimeResult<RunStatusView>>(
      'run.archive.prepare',
      {
        runId,
        attemptId,
        intent,
        policy,
      },
    );
    if (publish) {
      const executor = {
        actorId: userInfo().username,
        runnerId: 'runtime:authorized-archive',
        source: 'cli' as const,
        authenticated: true,
      };
      let view = result.value;
      const digest = view.changeLifecycle?.archiveDeliveryInput?.digest;
      const diagnostics = [...result.diagnostics];
      let value;
      for (const kind of ['specification.close', 'delivery.publish'] as const) {
        if (!digest || !(await reviewAuthorizedArchive(router, view, kind, digest, executor))) {
          view = await readRun(router, runId);
          break;
        }
        const executed = await router.execute<unknown, RuntimeResult<ExecuteArchiveDeliveryResult>>(
          'run.archive.publish',
          {
            runId,
            policy,
            project: await deliveryProject(app, { workspace, config }),
            executor,
            attempt: 1,
            ...metrics,
          },
        );
        diagnostics.push(...executed.diagnostics);
        view = executed.value.run;
        const { stage, branchHandoff, worktreeCleanupRunId } = executed.value;
        value = { stage, branchHandoff, worktreeCleanupRunId };
        if (stage !== 'specification-closed') break;
      }
      return successEnvelope({
        command: 'run archive',
        runId,
        result: { ...taskView(view), value },
        diagnostics,
        nextActions: nextActions(view),
      });
    }
    return successEnvelope({
      command: 'run archive-prepare',
      runId,
      result:
        result.value.changeLifecycle?.protocol === 'tasks-v1'
          ? taskView(result.value)
          : { ...result, hostStep: hostStep(result.value) },
      diagnostics: result.diagnostics,
      nextActions: nextActions(result.value),
    });
  } finally {
    await app.close();
  }
}

async function runArchivePublish(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  if (parsed.flags.has('attempt')) {
    throw new Error(
      'run archive-publish no longer accepts ambiguous --attempt; use --work-attempt <integer>',
    );
  }
  const attempt = integerFlag(parsed, 'work-attempt', { fallback: 1, minimum: 1 })!;
  const { workspace, config, policy } = await archiveRuntimeInputs(parsed);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const { agentHost, totalTokens } = await archiveMetrics(parsed, runId);
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const project = await deliveryProject(app, { workspace, config });
    const result = await app.context.commandRouter.execute<
      unknown,
      RuntimeResult<ExecuteArchiveDeliveryResult>
    >('run.archive.publish', {
      runId,
      attempt,
      project,
      policy,
      agentHost,
      confirmGitHandoff: booleanFlag(parsed, 'confirm-git-handoff'),
      totalTokens,
      executor: {
        actorId: userInfo().username,
        runnerId: `cli:${process.pid}`,
        source: 'cli',
        authenticated: true,
      },
    });
    return successEnvelope({
      command: 'run archive-publish',
      runId,
      result:
        result.value.run.changeLifecycle?.protocol === 'tasks-v1'
          ? {
              ...taskView(result.value.run),
              value: {
                stage: result.value.stage,
                worktreeCleanupRunId: result.value.worktreeCleanupRunId,
                branchHandoff: result.value.branchHandoff,
              },
            }
          : { ...result, hostStep: hostStep(result.value.run) },
      diagnostics: result.diagnostics,
      nextActions: nextActions(result.value.run),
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

async function runWorkContent(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const host = skillReferenceHost(parsed);
  const layerIndex = integerFlag(parsed, 'layer-index', { minimum: 0 });
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const packet = await app.context.commandRouter.execute<unknown, WorkExecutionPacket>(
      'run.work.content',
      {
        runId,
        invocationId: stringFlag(parsed, 'invocation-id', { required: true })!,
        hostId: stringFlag(parsed, 'host-id', { required: true })!,
        packetDigest: stringFlag(parsed, 'packet-digest', { required: true })!,
        ...(host ? { skillReferenceHost: host } : {}),
        executor: {
          actorId: userInfo().username,
          runnerId: stringFlag(parsed, 'runner', { required: true })!,
          source: 'cli',
          authenticated: true,
        },
      },
    );
    if (layerIndex === undefined) {
      return successEnvelope({ command: 'run work-content', runId, result: { packet } });
    }
    const layer = packet.context.layers[layerIndex];
    if (!layer) throw new Error(`Unknown Work content layer index: ${layerIndex}`);
    const local = host && (await readWorkspaceWorkSkill(workspace, packet, layer, host));
    return successEnvelope({
      command: 'run work-content',
      runId,
      result: {
        source: local ? 'workspace' : 'packet',
        ...(local ? { path: local.path } : {}),
        layerIndex,
        layer: local ? local.layer : layer,
      },
    });
  } finally {
    await app.close();
  }
}

async function runWorkClaim(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    return await claimWork(app.context.commandRouter, parsed, workspace, runId);
  } finally {
    await app.close();
  }
}
async function claimWork(
  router: Pick<CommandRouter, 'execute'>,
  parsed: ParsedArguments,
  workspace: string,
  runId: string,
  taskAttempt?: number,
): Promise<CliEnvelope<unknown>> {
  const adapter = taskAttempt ? 'manual' : stringFlag(parsed, 'adapter', { fallback: 'process' })!;
  const attempt = taskAttempt ?? integerFlag(parsed, 'attempt', { fallback: 1, minimum: 1 })!;
  const hostCapabilities = stringFlag(parsed, 'host-capabilities')
    ?.split(',')
    .map((capability) => capability.trim())
    .filter(Boolean);
  const referenceHost = skillReferenceHost(parsed);
  const runnerId = referenceHost
    ? stringFlag(parsed, 'runner', { required: true })!
    : stringFlag(parsed, 'runner', { fallback: `cli:${process.pid}` })!;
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
    command: taskAttempt ? 'run next' : 'run work-claim',
    runId,
    result: taskAttempt
      ? {
          executionAcquired: result.executionAcquired,
          detailsArgv: detailsArgv(runId, runnerId),
          ...(result.executionAcquired
            ? {
                context: taskContext(delivery.packet),
                hostStep: taskResultStep(result, runnerId),
              }
            : { hostStep: { kind: 'wait', argv: null, reason: result.recovery.reason } }),
        }
      : { ...delivery, hostStep: outcomeStep(result) },
    ...(result.executionAcquired && result.packet.work.kind === 'specification.close'
      ? {
          nextActions: [
            'Review the approved Archive inputs and submit the Work Outcome. Leave the active Change and Workspace HEAD intact. Only the Runtime archive-publish step may execute OpenSpec archive and publish the result.',
          ],
        }
      : {}),
  });
}

async function runWorkActivity(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('run.work.activity', {
      runId,
      invocationId: stringFlag(parsed, 'invocation-id', { required: true })!,
      hostId: stringFlag(parsed, 'host-id', { required: true })!,
      packetDigest: qualifiedSha256(
        stringFlag(parsed, 'packet-digest', { required: true })!,
        'Packet digest',
      ),
      executor: {
        actorId: userInfo().username,
        runnerId: stringFlag(parsed, 'runner', { required: true })!,
        source: 'cli',
        authenticated: true,
      },
      activity: {
        executionId: stringFlag(parsed, 'child-execution-id', { required: true })!,
        role: stringFlag(parsed, 'delegation-role', { required: true })!,
        stage: stringFlag(parsed, 'delegation-stage', { required: true })!,
        taskId: stringFlag(parsed, 'task-id'),
        repositoryId: stringFlag(parsed, 'repository-id'),
      },
    });
    return successEnvelope({ command: 'run work-activity', runId, result });
  } finally {
    await app.close();
  }
}

async function runWorkOutcome(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const status = stringFlag(parsed, 'status', { required: true });
  if (status !== 'succeeded' && status !== 'failed' && status !== 'unknown') {
    throw new Error('--status must be succeeded, failed, or unknown');
  }
  const resultFile = stringFlag(parsed, 'result-file');
  const structuredResult = resultFile
    ? ((await readJsonFile(resultFile)) as WorkExecutionResult)
    : undefined;
  const mcpCalls = stringFlag(parsed, 'mcp-calls');
  const findingsFile = stringFlag(parsed, 'findings-file');
  const findings = findingsFile
    ? ((await readJsonFile(findingsFile)) as readonly WorkExecutionFinding[])
    : undefined;
  const receiptsFile = stringFlag(parsed, 'delegation-receipts-file');
  const delegationReceipts = receiptsFile
    ? ((await readJsonFile(receiptsFile)) as readonly DelegationReceipt[])
    : undefined;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    return await submitWork(
      app.context.commandRouter,
      {
        schemaVersion: 3,
        runId,
        submissionId: stringFlag(parsed, 'submission-id', { required: true })!,
        invocationId: stringFlag(parsed, 'invocation-id', { required: true })!,
        hostId: stringFlag(parsed, 'host-id', { required: true })!,
        packetDigest: qualifiedSha256(
          stringFlag(parsed, 'packet-digest', { required: true })!,
          'Packet digest',
        ),
        status,
        summary: stringFlag(parsed, 'summary', { required: true })!,
        consumedLayerDigests: (stringFlag(parsed, 'consumed-layers', { fallback: '' }) ?? '')
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean)
          .map((value) => qualifiedSha256(value, 'Consumed layer digest')),
        ...(structuredResult ? { result: structuredResult } : {}),
        ...(findings ? { findings } : {}),
        ...(mcpCalls === undefined
          ? {}
          : {
              mcpCalls: mcpCalls === 'none' ? [] : mcpCalls.split(',').map((call) => call.trim()),
            }),
        ...(receiptsFile ? { delegationReceipts: delegationReceipts! } : {}),
      },
      booleanFlag(parsed, 'auto'),
      'run work-outcome',
    );
  } finally {
    await app.close();
  }
}
async function submitWork(
  router: Pick<CommandRouter, 'execute'>,
  outcome: ExternalWorkExecutionOutcome,
  auto: boolean,
  command: 'run next' | 'run work-outcome',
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
        result:
          command === 'run next'
            ? taskView(value)
            : {
                ...result,
                hostStep: hostStep(value),
                changeLifecycle: value.changeLifecycle,
                continuation: value.continuation,
              },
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
            status: correction ? 'awaiting-correction' : 'submitted',
            hostStep: correction
              ? { kind: 'correct', argv: correction.readArgv }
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

async function runReviseStrategy(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const mode = parsed.flags.has('mode')
    ? stringFlag(parsed, 'mode', { required: true })
    : undefined;
  if (mode !== undefined && mode !== 'full')
    throw new Error('Use --mode full to upgrade Hotfix to the full workflow');
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const outcome = await app.context.commandRouter.execute<unknown, RuntimeResult<RunStatusView>>(
      'run.change.revise-strategy',
      {
        runId,
        ...(mode === 'full' ? { upgradeHotfix: true } : {}),
        ...(parsed.flags.has('execution-mode')
          ? { executionMode: stringFlag(parsed, 'execution-mode', { required: true }) }
          : {}),
        ...(parsed.flags.has('tdd-mode')
          ? { tddMode: stringFlag(parsed, 'tdd-mode', { required: true }) }
          : {}),
        actor: { actorId: userInfo().username, source: 'cli', authenticated: true },
      },
    );
    return successEnvelope({
      command: 'run revise-strategy',
      runId,
      result: outcome.value,
      diagnostics: outcome.diagnostics,
      nextActions: nextActions(outcome.value),
    });
  } finally {
    await app.close();
  }
}

async function runWorkReconcile(parsed: ParsedArguments): Promise<CliEnvelope<unknown>> {
  const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
  const runId = stringFlag(parsed, 'run', { required: true })!;
  const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
  try {
    const result = await app.context.commandRouter.execute('run.work.reconcile', { runId });
    return successEnvelope({ command: 'run work-reconcile', runId, result });
  } finally {
    await app.close();
  }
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

function shapeDecisionEnvelope(result: LifecycleHumanDecisionView, status: RunStatusView) {
  return successEnvelope({
    command: 'run decide',
    runId: status.state.runId,
    result:
      status.changeLifecycle?.protocol === 'tasks-v1'
        ? { ...taskView(status), status: result.status }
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
    const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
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
        return shapeDecisionEnvelope(result, await readRun(app.context.commandRouter, runId));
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
      !['shape', 'open', 'design', 'build', 'verify'].includes(lifecycle.phase) ||
      lifecycle.status !== 'waiting' ||
      lifecycle.waitCondition?.kind !== 'human-decision'
    ) {
      throw new Error('Change Run is not waiting for a lifecycle Human Decision');
    }
    if (lifecycle.phase === 'verify' && lifecycle.waitCondition.verifyRepair) {
      const { waitCondition: wait } = lifecycle;
      const failed = lifecycle.waitCondition.verifyRepair;
      const approved = await reviewVerifyRepairDecision({
        proposalHash: wait.proposalDigest,
        details: [
          wait.reason,
          `Evidence Attempt: ${failed.attemptId}`,
          `Evidence Bundle: ${failed.bundleId}`,
          `Failed checks: ${failed.failedNodeIds.join(', ')}`,
          `Affected work packages: ${failed.affectedPackageIds.join(', ')}`,
        ],
        input: process.stdin,
        output: process.stdout,
      });
      const result = approved
        ? await app.context.commandRouter.execute('run.change.decide', {
            runId,
            response: {
              apiVersion: 'repoctopus/v1alpha1',
              kind: 'HumanDecisionResponse',
              requestId: wait.requestId,
              proposalHash: wait.proposalDigest,
              decision: 'approve',
            },
            actor: { actorId: userInfo().username, source: 'cli', authenticated: true },
          })
        : decisionView;
      return successEnvelope({
        command: 'run decide',
        runId,
        result,
        ...(approved ? { nextActions: [`repoctopus run next --run ${runId}`] } : {}),
      });
    }
    if (
      lifecycle.phase === 'open' &&
      lifecycle.waitCondition.waitId.startsWith('workspace-intent:')
    ) {
      const revision = lifecycle.waitCondition.workspaceIntentRevision;
      if (!revision) {
        throw new Error('Workspace intent revision metadata is missing');
      }
      const selected = await reviewLifecycleDecision({
        decisionKind: 'workspace-intent-revision',
        title: `Revise execution isolation: ${lifecycle.identity.changeId}`,
        proposalHash: lifecycle.waitCondition.proposalDigest,
        details: [
          lifecycle.waitCondition.reason,
          `Binding error: ${revision.errorCode}`,
          `Previous isolation: ${revision.previousIsolation}`,
          'The replacement is validated before the Run can return to Design.',
        ],
        input: process.stdin,
        output: process.stdout,
        selectIsolation: true,
      });
      const result = await app.context.commandRouter.execute('run.change.decide', {
        runId,
        response: {
          apiVersion: 'repoctopus/v1alpha1',
          kind: 'HumanDecisionResponse',
          requestId: lifecycle.waitCondition.requestId,
          proposalHash: lifecycle.waitCondition.proposalDigest,
          decision: selected.decision,
          ...(selected.comment ? { comment: selected.comment } : {}),
        },
        actor: {
          actorId: userInfo().username,
          source: 'cli',
          authenticated: true,
        },
        ...(selected.isolation ? { isolation: selected.isolation } : {}),
      });
      return successEnvelope({
        command: 'run decide',
        runId,
        result,
        nextActions: [`repoctopus run next --run ${runId}`],
      });
    }
    if (lifecycle.phase === 'build' && lifecycle.waitCondition.waitId.startsWith('build-plan:')) {
      const selected = await reviewLifecycleDecision({
        decisionKind: 'build-plan-risk',
        title: `Approve Build Plan: ${lifecycle.identity.changeId}`,
        proposalHash: lifecycle.waitCondition.proposalDigest,
        details: [
          lifecycle.waitCondition.reason,
          `Plan revision: ${lifecycle.buildProtocol?.plan?.revision ?? '-'}`,
        ],
        input: process.stdin,
        output: process.stdout,
      });
      const result = await app.context.commandRouter.execute('run.change.decide', {
        runId,
        response: {
          apiVersion: 'repoctopus/v1alpha1',
          kind: 'HumanDecisionResponse',
          requestId: lifecycle.waitCondition.requestId,
          proposalHash: lifecycle.waitCondition.proposalDigest,
          decision: selected.decision,
          ...(selected.comment ? { comment: selected.comment } : {}),
        },
        actor: {
          actorId: userInfo().username,
          source: 'cli',
          authenticated: true,
        },
      });
      return successEnvelope({
        command: 'run decide',
        runId,
        result,
        nextActions: [`repoctopus run next --run ${runId}`],
      });
    }
    if (lifecycle.phase !== 'open' && lifecycle.phase !== 'design' && lifecycle.phase !== 'shape') {
      throw new Error('Unsupported lifecycle Human Decision');
    }
    const approval = await app.context.commandRouter.execute<
      { changeId: string; approvalPhase: 'open' | 'design' },
      SpecificationApprovalState | null
    >('specification.approval.status', {
      changeId: lifecycle.identity.changeId,
      approvalPhase:
        lifecycle.phase === 'shape'
          ? lifecycle.mode === 'hotfix'
            ? 'open'
            : 'design'
          : lifecycle.phase,
    });
    if (
      !approval ||
      !decisionView.requiresSubmission ||
      (approval.status !== 'awaiting_approval' &&
        !(
          (lifecycle.phase === 'open' || lifecycle.phase === 'shape') &&
          decisionView.status === 'accepted'
        )) ||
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
      hotfix: lifecycle.mode === 'hotfix',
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
      return shapeDecisionEnvelope(result, await readRun(app.context.commandRouter, runId));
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
      result: result.responseTemplate ? { ...result, inputSchema: decisionSchema } : result,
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
      result: taskView(result.value),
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
  if (command === 'spec approval prepare') return specificationApprovalPrepare(parsed);
  if (command === 'spec approval status') return specificationApprovalStatus(parsed);
  if (command === 'spec approval review') return specificationApprovalReview(parsed);
  if (command === 'evidence plan') return evidencePlan(parsed);
  if (command === 'evidence run') return evidenceRun(parsed);
  if (command === 'evidence status') return evidenceStatus(parsed);
  if (command === 'evidence resume') return evidenceResume(parsed);
  if (command === 'evidence inspect') return evidenceInspect(parsed);
  if (command === 'evidence clean') return evidenceClean(parsed);
  if (command === 'run start') return runStart(parsed);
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
  if (command === 'run next') return runNext(parsed);
  if (command === 'run verify') return runVerify(parsed);
  if (command === 'run archive') return runArchivePrepare(parsed, true);
  if (command === 'run archive-prepare') return runArchivePrepare(parsed);
  if (command === 'run archive-publish') return runArchivePublish(parsed);
  if (command === 'run work-claim') return runWorkClaim(parsed);
  if (command === 'run work-content') return runWorkContent(parsed);
  if (command === 'run work-activity') return runWorkActivity(parsed);
  if (command === 'run work-outcome') return runWorkOutcome(parsed);
  if (command === 'run work-reconcile') return runWorkReconcile(parsed);
  if (command === 'run decide') return runDecide(parsed);
  if (command === 'run decision') return runDecision(parsed);
  if (command === 'run present') return runDecision(parsed, true);
  if (command === 'run revise-strategy') return runReviseStrategy(parsed);
  if (command === 'run record') return runRecord(parsed);
  if (command === 'run recover') {
    const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
    const runId = stringFlag(parsed, 'run', { required: true })!;
    const to = stringFlag(parsed, 'to');
    if (to !== 'end' && to !== 'verify' && to !== 'archive')
      throw new Error('Use --to verify, archive or end');
    const file = stringFlag(parsed, 'evidence-file');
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
      ...(file
        ? { evidence: (await readJsonFile(file)) as NonNullable<RecoveryRequest['evidence']> }
        : {}),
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
          result.status === 'blocked'
            ? result.missing
            : result.status === 'preview'
              ? []
              : ['repoctopus run status --run ' + runId + ' --json'],
      });
    } finally {
      await app.close();
    }
  }
  if (command === 'run recover-archive') {
    const { workspace, policy } = await archiveRuntimeInputs(parsed);
    const runId = stringFlag(parsed, 'run', { required: true })!;
    const head = stringFlag(parsed, 'archive-commit', { required: true })!;
    const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
    try {
      const result = await recoverArchive(app.context, workspace, runId, head, policy);
      return successEnvelope({
        command,
        runId,
        result,
        nextActions: ['repoctopus run resume --run ' + runId + ' --json'],
      });
    } finally {
      await app.close();
    }
  }
  if (command === 'run recover-design' || command === 'run upgrade-check') {
    const workspace = path.resolve(stringFlag(parsed, 'workspace', { fallback: process.cwd() })!);
    const runId = stringFlag(parsed, 'run', { required: true })!;
    const app = await bootProjectComposition(PRODUCT_ROOT, workspace);
    try {
      const reviewedHeads = stringFlag(parsed, 'reviewed-heads');
      if (command === 'run upgrade-check') {
        const result = await inspectRunUpgrade(
          app.context,
          workspace,
          runId,
          reviewedHeads,
          stringFlag(parsed, 'reviewed-targets'),
        );
        return successEnvelope({
          command,
          runId,
          result,
          nextActions:
            result.kind === 'blocked' || result.kind === 'terminal'
              ? []
              : ['repoctopus run resume --run ' + runId + ' --json'],
        });
      }
      const result = await prepareRunUpgrade(
        app.context,
        workspace,
        runId,
        reviewedHeads,
        true,
        stringFlag(parsed, 'reviewed-targets'),
      );
      return successEnvelope({
        command,
        runId,
        result,
        nextActions: ['repoctopus run resume --run ' + runId + ' --json'],
      });
    } finally {
      await app.close();
    }
  }
  if (command === 'run resume') return runResume(parsed);
  if (command === 'change reconcile') return changeReconcile(parsed);
  if (command === 'delivery checkpoint') return deliveryCheckpoint(parsed);
  if (command === 'delivery prepare') return deliveryPrepare(parsed);
  if (command === 'delivery status') return deliveryStatus(parsed);
  if (command === 'approval review') return approvalReview(parsed);
  if (command === 'delivery publish' || command === 'delivery resume')
    return deliveryPublish(parsed);
  if (command === 'delivery refresh') return deliveryRefresh(parsed);
  if (command === 'delivery migration-plan') return deliveryMigrationPlan(parsed);
  if (command === 'doctor') return doctor(parsed);
  if (command === 'browser doctor') return browserDoctor(parsed);
  if (command === 'browser install') return browserInstall(parsed);
  throw new Error(USAGE);
}

export function renderHuman(envelope: CliEnvelope<unknown>): string {
  const lines = [envelope.ok ? `Repoctopus ${envelope.command}` : `Repoctopus error`];
  if (envelope.runId) lines.push(`Run: ${envelope.runId}`);
  for (const diagnostic of envelope.diagnostics) {
    lines.push(`${diagnostic.level.toUpperCase()} ${diagnostic.code}: ${diagnostic.message}`);
  }
  const projection = changeProjection(envelope.result);
  const handoff =
    ['run archive', 'run archive-publish'].includes(envelope.command) && envelope.ok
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
  else if (
    envelope.command === 'run work-claim' &&
    envelope.result &&
    typeof envelope.result === 'object' &&
    'intent' in envelope.result &&
    'packet' in envelope.result
  ) {
    const result = envelope.result as {
      intent?: { intentId?: unknown; workId?: unknown; attempt?: unknown };
      packet?: { identity?: unknown };
    };
    lines.push(
      JSON.stringify(
        {
          intentId: result.intent?.intentId,
          workId: result.intent?.workId,
          attempt: result.intent?.attempt,
          packet: result.packet?.identity,
        },
        null,
        2,
      ),
    );
  } else if (envelope.result) lines.push(JSON.stringify(envelope.result, null, 2));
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
  let parsed: ParsedArguments;
  let command = 'help';
  let asJson = false;
  try {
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
    preflightCli(parsed);
    const showProgress =
      booleanFlag(parsed, 'progress') ||
      (!asJson &&
        process.stderr.isTTY &&
        [
          'run next',
          'run verify',
          'run archive-prepare',
          'run archive-publish',
          'evidence run',
          'evidence resume',
        ].includes(command));
    const startedAt = Date.now();
    const progress = showProgress
      ? setInterval(() => {
          const seconds = Math.floor((Date.now() - startedAt) / 1000);
          process.stderr.write(`Repoctopus ${command} is still running (${seconds}s).\n`);
        }, 15_000).unref()
      : undefined;
    const envelope = await withManagedWorkspace(parsed, () => dispatch(parsed)).finally(() =>
      clearInterval(progress),
    );
    const output = envelope.ok ? process.stdout : process.stderr;
    output.write(`${asJson ? JSON.stringify(envelope) : renderHuman(envelope)}\n`);
    return envelope.ok ? 0 : 1;
  } catch (error) {
    const envelope =
      error instanceof TaskInputError
        ? correctionEnvelope(parsed!, error)
        : failureEnvelope(command, error);
    process.stderr.write(`${asJson ? JSON.stringify(envelope) : renderHuman(envelope)}\n`);
    return 1;
  }
}

process.exitCode = await main();
