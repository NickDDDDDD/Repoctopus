import { retainsTaskComposition } from '../domains/runtime/run-upgrade.js';
import {
  assertVerificationReview,
  assertAttributableFailure,
} from '../domains/change-lifecycle/verification-review.js';
import { assertTaskReviewer } from '../domains/change-lifecycle/task-acceptance.js';
import { assertTaskProjection } from '../domains/change-lifecycle/task-flow.js';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { Service, type Context } from '@deepseek-ai/cordis';
import type { RunState } from '../domains/engine/types.js';
import {
  deriveVerifyRepairScope,
  verifyRepairFailureSignature,
  VerifyRepairUnavailableError,
} from '../domains/change-lifecycle/verify-repair.js';

import {
  createEvidenceFingerprint,
  type EvidenceFingerprint,
  type RepositoryFingerprint,
} from '../domains/evidence/fingerprint.js';
import { projectEvidenceGate } from '../domains/evidence/gate.js';
import {
  assertEvidenceNodeInputSnapshot,
  createEvidenceNodeInputSnapshot,
} from '../domains/evidence/input-snapshot.js';
import { createAcceptanceTrace } from '../domains/evidence/acceptance-trace.js';
import { recoverEvidenceAttempt } from '../domains/evidence/recovery.js';
import { EvidenceService, type EvidenceRunResult } from '../domains/evidence/service.js';
import {
  createEvidenceTelemetryBatch,
  type EvidenceTelemetryPort,
} from '../domains/evidence/telemetry.js';
import type {
  EvidenceAttempt,
  EvidenceAcceptanceContext,
  EvidenceBundle,
  EvidenceGateProjection,
} from '../domains/evidence/types.js';
import { compileEvidenceProfile, type EvidenceExecutionPlan } from '../domains/feedback/profile.js';
import type { RequirementsConflictDecisionRequest } from '../domains/feedback/visual.js';
import type { EffectiveProjectConfig } from '../domains/project-configuration/types.js';
import { atomicWriteJson } from '../platform/filesystem/atomic-write.js';
import { FileArtifactStore } from '../platform/evidence/file-artifact-store.js';
import { FileDeliveryStore } from '../platform/delivery/file-delivery-store.js';
import { FileEvidenceJournal } from '../platform/evidence/file-evidence-journal.js';
import { FileEvidenceStore } from '../platform/evidence/file-evidence-store.js';
import { FileEvidenceInputProofs } from '../platform/evidence/file-input-proofs.js';
import { evidenceReceiptInputCurrent } from '../domains/evidence/receipt.js';
import {
  evidenceInputDigest,
  EvidenceInputDriftError,
} from '../domains/evidence/input-snapshot.js';
import { DEFAULT_EVIDENCE_INPUT_POLICY } from '../domains/evidence/input-policy.js';
import {
  FileEvidenceRetention,
  type EvidenceCleanupResult,
} from '../platform/evidence/retention.js';
import { collectRepositoryFingerprint } from '../platform/git/evidence-fingerprint.js';
import { observeEvidenceNodeInputs } from '../platform/evidence/node-input-observation.js';
import { loadProjectConfig } from '../platform/project-configuration/file-config.js';
import {
  FileResourceLeaseManager,
  ResourceLeaseConflictError,
} from '../platform/runtime/resource-lease.js';
import { FileEvidenceTelemetryOutbox } from '../platform/telemetry/evidence-outbox.js';
import { EvidenceObservationTelemetry } from './observation-telemetry.js';
import { bindOperationOwnership, type OperationOwnership } from './operation-ownership.js';

interface WorkflowEvidenceBinding {
  workflowRunId: string;
  workflowActionId: string;
  workflowStepId: string;
  workflowStateVersion?: number;
  checkEpoch?: number;
  workflowInputDigest?: `sha256:${string}`;
  expectedEvidenceFingerprint?: string;
  acceptanceContext?: EvidenceAcceptanceContext;
  reviewReceiptId?: string;
}

interface VerifyEvidenceCheckpoint {
  workId: string;
  checkEpoch: number;
  inputDigest: `sha256:${string}`;
  reviewReceiptId: string;
}

export class VerifyEvidenceCheckpointError extends Error {}

interface EvidenceRunContext {
  schemaVersion: 2;
  kind: 'EvidenceRunContext';
  attemptId: string;
  profileId: string;
  repositoryOverrides: EvidenceRepositoryOverride[] | null;
  workflowBinding: WorkflowEvidenceBinding | null;
  status: 'running' | 'completed' | 'recovered' | 'released-before-start';
  plan: EvidenceExecutionPlan;
  fingerprint: EvidenceFingerprint;
  bundleId: string | null;
  decisionRequests: RequirementsConflictDecisionRequest[];
  updatedAt: string;
}

class VerifyAttemptAlreadyBound extends Error {
  constructor(readonly attemptId: string) {
    super(`Verify Work already has a bound Evidence Attempt: ${attemptId}`);
  }
}

export interface EvidenceRepositoryOverride {
  repositoryId: string;
  root: string;
  head?: string;
}

export interface EvidenceStatus {
  context: EvidenceRunContext;
  attempt: EvidenceAttempt;
  bundle: EvidenceBundle | null;
  gate: EvidenceGateProjection | null;
  failedNodes?: readonly {
    nodeId: string;
    required: boolean;
    status: 'failed' | 'incomplete';
    exitCode?: number;
    findingCodes: readonly string[];
    outputArtifacts: readonly { sha256: string; artifactType: string }[];
  }[];
}

export interface EvidenceTelemetryStatus {
  status: 'exported' | 'pending' | 'not_ready';
  exportedEvents: number;
  diagnostic?: string;
}

function asContext(value: unknown): EvidenceRunContext {
  const record = value as Partial<EvidenceRunContext> | null;
  const fingerprintSchema = (
    record?.fingerprint as { manifest?: { schemaVersion?: unknown } } | undefined
  )?.manifest?.schemaVersion;
  if (fingerprintSchema !== undefined && fingerprintSchema !== 3) {
    const actualSchema =
      typeof fingerprintSchema === 'number' ? fingerprintSchema : typeof fingerprintSchema;
    throw new Error(`Unsupported Evidence fingerprint schema: ${actualSchema}; recollect Evidence`);
  }
  const binding = record?.workflowBinding;
  if (
    !record ||
    typeof record !== 'object' ||
    record.schemaVersion !== 2 ||
    record.kind !== 'EvidenceRunContext' ||
    typeof record.attemptId !== 'string' ||
    typeof record.profileId !== 'string' ||
    !record.fingerprint ||
    fingerprintSchema !== 3 ||
    (record.repositoryOverrides !== undefined &&
      record.repositoryOverrides !== null &&
      (!Array.isArray(record.repositoryOverrides) ||
        record.repositoryOverrides.some(
          (item) =>
            !item ||
            typeof item !== 'object' ||
            typeof item.repositoryId !== 'string' ||
            typeof item.root !== 'string' ||
            (item.head !== undefined && typeof item.head !== 'string'),
        ))) ||
    !['running', 'completed', 'recovered', 'released-before-start'].includes(record.status ?? '') ||
    (binding !== null &&
      (!binding ||
        typeof binding.workflowRunId !== 'string' ||
        typeof binding.workflowActionId !== 'string' ||
        typeof binding.workflowStepId !== 'string' ||
        (binding.workflowStateVersion !== undefined &&
          (!Number.isSafeInteger(binding.workflowStateVersion) ||
            binding.workflowStateVersion < 0)) ||
        (binding.checkEpoch !== undefined &&
          (!Number.isSafeInteger(binding.checkEpoch) || binding.checkEpoch < 0)) ||
        (binding.workflowStateVersion === undefined && binding.checkEpoch === undefined) ||
        (binding.workflowInputDigest !== undefined &&
          !/^sha256:[a-f0-9]{64}$/u.test(binding.workflowInputDigest)) ||
        (binding.expectedEvidenceFingerprint !== undefined &&
          typeof binding.expectedEvidenceFingerprint !== 'string') ||
        (binding.acceptanceContext !== undefined &&
          (!binding.acceptanceContext ||
            !/^sha256:[a-f0-9]{64}$/u.test(binding.acceptanceContext.verificationInputDigest) ||
            !/^sha256:[a-f0-9]{64}$/u.test(binding.acceptanceContext.acceptanceSetHash) ||
            !Array.isArray(binding.acceptanceContext.acceptanceIds) ||
            !Array.isArray(binding.acceptanceContext.acceptanceCoverage)))))
  ) {
    throw new Error('Invalid EvidenceRunContext');
  }
  const fingerprint = record.fingerprint;
  fingerprint.manifest.nodeInputs.forEach(assertEvidenceNodeInputSnapshot);
  if (createEvidenceFingerprint(fingerprint.manifest).digest !== fingerprint.digest)
    throw new Error('Evidence fingerprint content digest mismatch');
  return {
    ...(record as EvidenceRunContext),
    repositoryOverrides: record.repositoryOverrides ?? null,
  };
}

async function optional<T>(operation: () => Promise<T>): Promise<T | null> {
  try {
    return await operation();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export interface EvidenceCoordinatorConfig {
  workspaceRoot: string;
  environment?: NodeJS.ProcessEnv;
  telemetry?: EvidenceTelemetryPort;
}

export class EvidenceCoordinator extends Service {
  static inject = [
    'compositionIdentity',
    'evidenceAdapters',
    'repositoryInputPolicies',
    'runStore',
  ];

  private readonly store: FileEvidenceStore;
  private readonly journal: FileEvidenceJournal;
  private readonly leases: FileResourceLeaseManager;
  private readonly telemetryOutbox: FileEvidenceTelemetryOutbox;
  private readonly workspace: string;
  private readonly telemetry: EvidenceTelemetryPort | undefined;
  private readonly environment: NodeJS.ProcessEnv;
  private readonly operations: OperationOwnership;

  constructor(context: Context, config: EvidenceCoordinatorConfig) {
    super(context, 'evidenceCoordinator');
    this.operations = bindOperationOwnership(context, 'evidenceCoordinator');
    this.workspace = path.resolve(config.workspaceRoot);
    this.telemetry = config.telemetry;
    this.environment = config.environment ?? process.env;
    this.store = new FileEvidenceStore(this.workspace);
    this.journal = new FileEvidenceJournal(this.workspace);
    this.leases = new FileResourceLeaseManager(this.workspace);
    this.telemetryOutbox = new FileEvidenceTelemetryOutbox(this.workspace);
  }

  private contextFile(attemptId: string): string {
    return path.join(this.workspace, '.repoctopus', 'evidence', 'runs', `${attemptId}.json`);
  }

  private async loadContext(attemptId: string): Promise<EvidenceRunContext> {
    return asContext(JSON.parse(await readFile(this.contextFile(attemptId), 'utf8')) as unknown);
  }

  private assertRunOwner(
    context: EvidenceRunContext,
    profileId: string,
    workflowRunId: string,
  ): void {
    if (
      context.profileId !== profileId ||
      context.workflowBinding?.workflowRunId !== workflowRunId
    ) {
      throw new VerifyEvidenceCheckpointError(
        `Evidence attempt ownership mismatch: ${context.attemptId}`,
      );
    }
  }

  async lookup(attemptId: string): Promise<EvidenceStatus | null> {
    return optional(() => this.status(attemptId));
  }

  async hasUnsettledWorkAttempt(workflowRunId: string, workId: string): Promise<boolean> {
    return (await this.unsettledWorkAttemptIds(workflowRunId, workId)).length > 0;
  }

  private async boundVerifyAttempt(
    binding: WorkflowEvidenceBinding | null,
  ): Promise<string | null> {
    if (!binding?.acceptanceContext) return null;
    const matches = (await this.contexts()).filter(
      ({ workflowBinding }) =>
        workflowBinding?.workflowRunId === binding.workflowRunId &&
        workflowBinding.workflowActionId === binding.workflowActionId &&
        workflowBinding.checkEpoch === binding.checkEpoch &&
        workflowBinding.workflowInputDigest === binding.workflowInputDigest,
    );
    if (matches.length > 1)
      throw new VerifyEvidenceCheckpointError(
        'Verify Work has conflicting Evidence Attempt bindings',
      );
    if (matches[0] && !this.verifyBindingMatches(binding, matches[0]))
      throw new VerifyEvidenceCheckpointError(
        'Verify Evidence Attempt has a different Host review receipt',
      );
    return matches[0]?.attemptId ?? null;
  }
  async unsettledWorkAttemptIds(workflowRunId: string, workId: string): Promise<string[]> {
    const ids: string[] = [];
    for (const context of await this.contexts()) {
      if (
        context.workflowBinding?.workflowRunId !== workflowRunId ||
        context.workflowBinding.workflowActionId !== workId
      )
        continue;
      if (context.status === 'running') {
        ids.push(context.attemptId);
        continue;
      }
      if (context.bundleId) {
        const bundle = await this.store.loadBundle(context.bundleId);
        if (bundle.findings.some((finding) => finding.code === 'recovery-uncertain-side-effect'))
          ids.push(context.attemptId);
      }
    }
    return ids.sort();
  }

  private assertVerifyCheckpoint(
    state: RunState,
    expected: Omit<VerifyEvidenceCheckpoint, 'reviewReceiptId'> & { reviewReceiptId?: string },
  ): string {
    const lifecycle = state.changeLifecycle;
    const work = lifecycle?.currentWork;
    const execution = state.workExecution;
    if (
      state.reconciliationRequired ||
      state.status !== 'running' ||
      lifecycle?.phase !== 'verify' ||
      work?.kind !== 'evidence.verify' ||
      work.workId !== expected.workId ||
      lifecycle.checkEpoch !== expected.checkEpoch ||
      work.inputDigest !== expected.inputDigest ||
      execution?.workId !== work.workId ||
      execution.checkEpoch !== lifecycle.checkEpoch ||
      execution.inputDigest !== work.inputDigest ||
      (execution.status !== 'outcome' &&
        !(
          execution.status === 'validated' && execution.validatorId === work.validatorProfile.id
        )) ||
      execution.actionOutcome?.status !== 'succeeded' ||
      !execution.receiptId ||
      (expected.reviewReceiptId !== undefined && execution.receiptId !== expected.reviewReceiptId)
    )
      throw new VerifyEvidenceCheckpointError(
        'Evidence requires the exact active Verify Work and succeeded Host review',
      );
    if (lifecycle.candidate) {
      assertTaskReviewer(
        !!lifecycle.scope?.requireIndependentReview,
        lifecycle.candidate,
        execution.hostInvocation?.executor?.runnerId ?? execution.hostInvocation?.host.id,
      );
      const verification = lifecycle.verificationInput;
      if (
        !verification ||
        verification.candidateDigest !== evidenceInputDigest(lifecycle.candidate)
      )
        throw new VerifyEvidenceCheckpointError('Verify candidate changed');
      assertVerificationReview(
        execution.hostOutcome?.result,
        verification.digest,
        verification.acceptanceCriteria.map((c) => c.acceptanceId),
        lifecycle.candidate.checks,
      );
    }
    return execution.receiptId;
  }

  private verifyBindingMatches(
    binding: WorkflowEvidenceBinding,
    context: EvidenceRunContext,
  ): boolean {
    const previous = context.workflowBinding;
    return (
      previous?.workflowRunId === binding.workflowRunId &&
      previous.workflowActionId === binding.workflowActionId &&
      previous.checkEpoch === binding.checkEpoch &&
      previous.workflowInputDigest === binding.workflowInputDigest &&
      (previous.reviewReceiptId === undefined ||
        previous.reviewReceiptId === binding.reviewReceiptId)
    );
  }

  private async effectiveConfig(
    profileId: string,
    repositoryOverrides: readonly EvidenceRepositoryOverride[] | null,
  ): Promise<EffectiveProjectConfig> {
    const config = await loadProjectConfig(this.workspace);
    if (repositoryOverrides === null) return config;
    const overrides = new Map<string, string>();
    for (const item of repositoryOverrides) {
      if (!item.repositoryId.trim() || overrides.has(item.repositoryId)) {
        throw new Error('Evidence repository overrides contain duplicate or empty identities');
      }
      overrides.set(item.repositoryId, path.resolve(item.root));
    }
    const profile = config.shared.profiles.find((candidate) => candidate.id === profileId);
    if (!profile) throw new Error(`Evidence profile not found: ${profileId}`);
    const expected = [...new Set(profile.nodes.map((node) => node.repository))].sort();
    const received = [...overrides.keys()].sort();
    if (JSON.stringify(expected) !== JSON.stringify(received)) {
      throw new Error(
        'Evidence repository overrides must exactly cover the selected profile repository set',
      );
    }
    return {
      ...config,
      repositories: config.repositories
        .filter((repository) => overrides.has(repository.id))
        .map((repository) => ({
          ...repository,
          resolvedPath: overrides.get(repository.id)!,
        })),
    };
  }

  private async fingerprint(
    profileId: string,
    config: EffectiveProjectConfig,
    workflowRunId: string | null = null,
    selected?: { nodeIds: readonly string[]; priorRepositories: readonly RepositoryFingerprint[] },
    recoveryState?: RunState,
  ): Promise<EvidenceFingerprint> {
    const executionPlan = compileEvidenceProfile(config, profileId);
    const state =
      recoveryState ?? (workflowRunId ? await this.ctx.runStore.loadRun(workflowRunId) : null);
    const lifecycle = state?.changeLifecycle;
    const hostOnly =
      executionPlan.nodes.length === 1 && executionPlan.nodes[0]?.type === 'host-review';
    if (
      (hostOnly || lifecycle?.protocol === 'tasks-v1') &&
      lifecycle &&
      (state?.trigger?.facts.projectConfigDigest !== 'sha256:' + config.effectiveDigest ||
        (lifecycle.verificationInput &&
          lifecycle.verificationInput.projectConfigDigest !== 'sha256:' + config.effectiveDigest))
    )
      throw new VerifyEvidenceCheckpointError(
        hostOnly
          ? 'host-review cannot replace the Verify policy bound to this Run. Restore the approved configuration'
          : 'Restore the approved Verify policy before continuing Tasks',
      );
    // Host review has no machine inputs. The Work separately freezes the candidate
    // and its checks. Keep the normal receipt, trace and Archive report pipeline.
    if (hostOnly && lifecycle?.protocol === 'tasks-v1') {
      if (
        !lifecycle.scope ||
        !lifecycle.planningDigest ||
        state?.trigger?.facts.verificationProfileId !== profileId
      )
        throw new VerifyEvidenceCheckpointError('Host review requires approved Shape and profile');
      const node = executionPlan.nodes[0]!;
      return createEvidenceFingerprint({
        schemaVersion: 3,
        profileId,
        sharedConfigDigest: config.sharedDigest,
        localConfigDigest: config.localDigest,
        repositories: [],
        planningProjection: null,
        tools: {},
        adapters: {},
        inputArtifactDigests: [],
        nodeInputs: [
          createEvidenceNodeInputSnapshot({
            node,
            repositories: [],
            derivedFrom: [],
            outputs: [],
            executionIdentity: {
              workflowRunId,
              shape: lifecycle.scope.digest,
              planning: lifecycle.planningDigest,
            },
            environmentDigest: evidenceInputDigest({}),
          }),
        ],
      });
    }
    const hasVisualAdapter = this.ctx.evidenceAdapters.has('visual') && !!config.local?.visual;
    const inputPolicy = this.ctx.repositoryInputPolicies.current();
    const gitRepositories = selected
      ? new Set(
          executionPlan.nodes
            .filter((n) => selected.nodeIds.includes(n.id))
            .flatMap((n) => {
              const policy =
                n.type === 'command'
                  ? (n.inputs ?? DEFAULT_EVIDENCE_INPUT_POLICY)
                  : DEFAULT_EVIDENCE_INPUT_POLICY;
              return policy.git === 'all'
                ? (policy.repositories?.map((r) => r.repository) ??
                    config.repositories.map((r) => r.id))
                : [];
            }),
        )
      : null;
    const repositories = await Promise.all(
      config.repositories.map((repository) =>
        selected && !gitRepositories!.has(repository.id)
          ? Promise.resolve(
              selected.priorRepositories.find((r) => r.repositoryId === repository.id)!,
            )
          : collectRepositoryFingerprint({
              repositoryId: repository.id,
              root: repository.resolvedPath,
              policy: inputPolicy,
            }),
      ),
    );
    let projection;
    if (lifecycle) {
      const specification = this.ctx.get('specification');
      if (!specification) throw new Error('Evidence requires the bound Specification Provider');
      projection = await specification.evidenceProjection(lifecycle.identity.changeId);
      const { digest: projectionDigest, ...projectionFacts } = projection;
      if (
        projection.schemaVersion !== 1 ||
        projection.changeId !== lifecycle.identity.changeId ||
        projectionDigest !== evidenceInputDigest(projectionFacts) ||
        evidenceInputDigest(projection.provider) !==
          evidenceInputDigest(specification.identity()) ||
        evidenceInputDigest(projection.root) !== evidenceInputDigest(specification.root()) ||
        projection.tasks.tasks.length !== (lifecycle.tasks ?? []).length
      ) {
        throw new Error('Specification Evidence projection does not match the bound Run authority');
      }
      assertTaskProjection(lifecycle, projection.tasks.tasks);
    }
    const adapters = {
      command: 'local/v3',
      service: 'local/v1',
      browser: 'playwright-core/v2',
      visual: hasVisualAdapter ? 'file-exchange-or-provided/v1' : 'unavailable/v1',
    };
    const nodeInputs = await observeEvidenceNodeInputs({
      plan: executionPlan,
      config,
      repositories,
      policy: inputPolicy,
      adapters,
      ...(selected ? { nodeIds: selected.nodeIds } : {}),
      ...(projection ? { projection } : {}),
    });
    return createEvidenceFingerprint({
      schemaVersion: 3,
      profileId,
      sharedConfigDigest: config.sharedDigest,
      localConfigDigest: config.localDigest,
      repositories,
      nodeInputs,
      planningProjection: projection ?? null,
      tools: { node: process.version },
      adapters,
      inputArtifactDigests: [],
    });
  }

  private async workflowBinding(
    workflowRunId: string | null,
    profileId: string,
    expected?: VerifyEvidenceCheckpoint,
  ): Promise<WorkflowEvidenceBinding | null> {
    if (workflowRunId === null) return null;
    const [state, workflow] = await Promise.all([
      this.ctx.runStore.loadRun(workflowRunId),
      this.ctx.runStore.loadWorkflow(workflowRunId),
    ]);
    const current = this.ctx.compositionIdentity.current();
    const { compositionDigest } = current;
    if (!retainsTaskComposition(state, current)) {
      throw new Error(
        `Workflow run ${workflowRunId} requires composition ${state.composition.compositionDigest}; current composition ${compositionDigest} is migration_required`,
      );
    }
    const lifecycle = state.changeLifecycle;
    if (lifecycle?.phase === 'verify') {
      const work = lifecycle.currentWork;
      const verification = lifecycle.verificationInput;
      if (
        state.status !== 'running' ||
        !work ||
        work.kind !== 'evidence.verify' ||
        !verification ||
        verification.schemaVersion !== 4 ||
        work.inputDigest !== verification.digest
      ) {
        throw new VerifyEvidenceCheckpointError(
          `Change Run ${workflowRunId} has no active Verify Work`,
        );
      }
      if (verification.evidenceProfile.id !== profileId) {
        throw new Error(
          `Verify Work requires evidence profile ${verification.evidenceProfile.id}, not ${profileId}`,
        );
      }
      const reviewReceiptId = this.assertVerifyCheckpoint(
        state,
        expected ?? {
          workId: work.workId,
          checkEpoch: lifecycle.checkEpoch,
          inputDigest: verification.digest,
        },
      );
      return {
        workflowRunId,
        workflowActionId: work.workId,
        workflowStepId: 'verify',
        checkEpoch: lifecycle.checkEpoch,
        workflowInputDigest: verification.digest,
        expectedEvidenceFingerprint: verification.evidenceProfile.fingerprintDigest,
        reviewReceiptId,
        acceptanceContext: {
          verificationInputDigest: verification.digest,
          acceptanceSetHash: verification.acceptanceSetHash,
          acceptanceIds: verification.acceptanceCriteria.map((criterion) => criterion.acceptanceId),
          acceptanceCoverage: verification.acceptanceCoverage.map((coverage) => ({
            acceptanceId: coverage.acceptanceId,
            nodeIds: [...coverage.nodeIds],
          })),
        },
      };
    }
    if (expected)
      throw new VerifyEvidenceCheckpointError('The requested Verify Work is no longer active');
    if (
      state.status !== 'waiting' ||
      state.pendingActionId === null ||
      state.currentStep === null
    ) {
      throw new Error(`Workflow run ${workflowRunId} has no pending action to verify`);
    }
    const step = workflow.definition.steps.find((candidate) => candidate.id === state.currentStep);
    if (!step) throw new Error(`Workflow run ${workflowRunId} has an unknown current step`);
    if (step.action.evidenceProfile !== profileId) {
      throw new Error(
        `Workflow step ${step.id} requires evidence profile ${step.action.evidenceProfile ?? '(none)'}, not ${profileId}`,
      );
    }
    return {
      workflowRunId,
      workflowActionId: state.pendingActionId,
      workflowStepId: step.id,
      workflowStateVersion: state.stateVersion,
    };
  }

  async plan(
    profileId: string,
    workflowRunId: string | null = null,
  ): Promise<{
    plan: EvidenceExecutionPlan;
    fingerprint: EvidenceFingerprint;
  }> {
    return this.planWithRepositories(profileId, null, workflowRunId);
  }

  async planHandoff(state: RunState, profileId: string) {
    const config = await this.effectiveConfig(profileId, null);
    return {
      plan: compileEvidenceProfile(config, profileId),
      fingerprint: await this.fingerprint(profileId, config, state.runId, undefined, state),
    };
  }

  async compile(profileId: string): Promise<EvidenceExecutionPlan> {
    const config = await this.effectiveConfig(profileId, null);
    return compileEvidenceProfile(config, profileId);
  }

  private async planWithRepositories(
    profileId: string,
    repositoryOverrides: readonly EvidenceRepositoryOverride[] | null,
    workflowRunId: string | null = null,
  ): Promise<{
    config: EffectiveProjectConfig;
    plan: EvidenceExecutionPlan;
    fingerprint: EvidenceFingerprint;
  }> {
    const config = await this.effectiveConfig(profileId, repositoryOverrides);
    const [fingerprint, plan] = await Promise.all([
      this.fingerprint(profileId, config, workflowRunId),
      Promise.resolve(compileEvidenceProfile(config, profileId)),
    ]);
    if (repositoryOverrides !== null) {
      const expectedHeads = new Map(
        repositoryOverrides.flatMap((repository) =>
          repository.head ? [[repository.repositoryId, repository.head] as const] : [],
        ),
      );
      for (const repository of fingerprint.manifest.repositories) {
        const expectedHead = expectedHeads.get(repository.repositoryId);
        if (
          (expectedHead && repository.head.toLowerCase() !== expectedHead.toLowerCase()) ||
          repository.dirtyFiles.length > 0
        ) {
          throw new Error(
            `Evidence repository override changed before execution: ${repository.repositoryId}`,
          );
        }
      }
    }
    return { config, plan, fingerprint };
  }

  async run(
    profileId: string,
    attemptId: string = randomUUID(),
    workflowRunId: string | null = null,
    signal?: AbortSignal,
    expectedVerify?: VerifyEvidenceCheckpoint,
  ): Promise<
    EvidenceRunResult & { gate: EvidenceGateProjection; telemetry: EvidenceTelemetryStatus }
  > {
    return this.runWithRepositories(
      profileId,
      [],
      attemptId,
      workflowRunId,
      signal,
      false,
      expectedVerify,
    );
  }

  async runForRepositories(
    profileId: string,
    repositories: EvidenceRepositoryOverride[],
    attemptId: string = randomUUID(),
    workflowRunId: string | null = null,
    signal?: AbortSignal,
  ): Promise<
    EvidenceRunResult & { gate: EvidenceGateProjection; telemetry: EvidenceTelemetryStatus }
  > {
    return this.runWithRepositories(
      profileId,
      repositories,
      attemptId,
      workflowRunId,
      signal,
      true,
    );
  }

  private async executeContext(
    context: EvidenceRunContext,
    config: EffectiveProjectConfig,
    signal: AbortSignal | undefined,
    completedStatus: Extract<EvidenceRunContext['status'], 'completed' | 'recovered'>,
  ): Promise<
    EvidenceRunResult & { gate: EvidenceGateProjection; telemetry: EvidenceTelemetryStatus }
  > {
    const current = this.ctx.compositionIdentity.current();
    const boundRun =
      context.workflowBinding?.checkEpoch !== undefined
        ? await this.ctx.runStore.loadRun(context.workflowBinding.workflowRunId)
        : undefined;
    if (boundRun && !retainsTaskComposition(boundRun, current))
      throw new VerifyEvidenceCheckpointError('Verify composition changed');
    let hostReviewReceiptId: string | undefined;
    if (context.plan.nodes.some((node) => node.type === 'host-review')) {
      const binding = context.workflowBinding;
      if (!binding?.acceptanceContext || !binding.reviewReceiptId)
        throw new VerifyEvidenceCheckpointError(
          'host-review cannot run outside a managed Verify Work',
        );
      const state = boundRun ?? (await this.ctx.runStore.loadRun(binding.workflowRunId));
      const verification = state.changeLifecycle?.verificationInput;
      if (!verification || verification.digest !== binding.workflowInputDigest)
        throw new VerifyEvidenceCheckpointError('host-review requires the current candidate');
      hostReviewReceiptId = this.assertVerifyCheckpoint(state, {
        workId: binding.workflowActionId,
        checkEpoch: state.changeLifecycle!.checkEpoch,
        inputDigest: verification.digest,
        reviewReceiptId: binding.reviewReceiptId,
      });
      if (!state.changeLifecycle?.candidate)
        assertVerificationReview(
          state.workExecution?.hostOutcome?.result,
          verification.digest,
          verification.acceptanceCriteria.map((c) => c.acceptanceId),
        );
    }
    const artifacts = new FileArtifactStore(this.workspace);
    const adapters = this.ctx.evidenceAdapters.create(config, artifacts);
    const specification = this.ctx.get('specification');
    const inputProofs = new FileEvidenceInputProofs(config, context.plan, artifacts);
    let endingObservation:
      | Promise<Awaited<ReturnType<EvidenceCoordinator['planWithRepositories']>>>
      | undefined;
    const observeEnding = () =>
      (endingObservation ??= this.planWithRepositories(
        context.profileId,
        context.repositoryOverrides,
        context.workflowBinding?.workflowRunId,
      ));
    const candidates = await this.store.reusableReceipts(
      context.plan.nodes
        .filter((node) => node.type === 'command' && node.cache)
        .map((node) => node.id),
    );
    const reusableReceipts = [];
    for (const candidate of candidates) {
      const bundle = await this.store.findBundleByAttempt(candidate.attemptId);
      const check = bundle?.checks.find(
        (entry) => entry.receiptId === candidate.receiptId && entry.nodeId === candidate.nodeId,
      );
      // The immutable Receipt precedes ending-input validation. Its original
      // Bundle owns the later superseded conclusion for this particular node.
      if (!check || check.status !== 'passed' || check.freshness === 'superseded') continue;
      const entries = await this.journal.load(candidate.attemptId);
      if (
        entries.some(
          (entry) =>
            entry.type === 'node.completed' &&
            entry.nodeId === candidate.nodeId &&
            entry.receiptId === candidate.receiptId,
        )
      )
        reusableReceipts.push(candidate);
    }
    const result = await new EvidenceService(
      artifacts,
      this.store,
      adapters.command,
      undefined,
      this.journal,
      {
        ...adapters,
        ...(specification ? { specification } : {}),
      },
    ).run(context.plan, context.fingerprint.digest, {
      compositionDigest: (boundRun?.composition ?? current).compositionDigest,
      attemptId: context.attemptId,
      nodeInputs: context.fingerprint.manifest.nodeInputs,
      inputProofs,
      ...(hostReviewReceiptId ? { hostReviewReceiptId } : {}),
      reusableReceipts,
      ...(signal ? { signal } : {}),
      ...(config.local?.resources?.maxParallel
        ? { maxParallel: config.local.resources.maxParallel }
        : {}),
      ...(config.local?.resources?.maxLogBytes
        ? { maxOutputBytes: config.local.resources.maxLogBytes }
        : {}),
      captureEndingFingerprint: async () => (await observeEnding()).fingerprint.digest,
      captureEndingNodeInputs: async () => (await observeEnding()).fingerprint.manifest.nodeInputs,
      ...(context.workflowBinding?.acceptanceContext
        ? { acceptanceContext: context.workflowBinding.acceptanceContext }
        : {}),
    });
    await atomicWriteJson(this.contextFile(context.attemptId), {
      ...context,
      status: completedStatus,
      bundleId: result.bundle.bundleId,
      decisionRequests: result.decisionRequests,
      updatedAt: new Date().toISOString(),
    } satisfies EvidenceRunContext);
    const gate = projectEvidenceGate(result.bundle, context.workflowBinding);
    await this.telemetryOutbox.save(
      createEvidenceTelemetryBatch({
        workflowRunId: context.workflowBinding?.workflowRunId ?? null,
        result,
        gate,
      }),
    );
    const telemetry = await this.flushTelemetry(context.attemptId);
    return { ...result, gate, telemetry };
  }

  private async runWithRepositories(
    profileId: string,
    repositories: EvidenceRepositoryOverride[],
    attemptId: string,
    workflowRunId: string | null,
    signal: AbortSignal | undefined,
    useOverrides: boolean,
    expectedVerify?: VerifyEvidenceCheckpoint,
  ): Promise<
    EvidenceRunResult & { gate: EvidenceGateProjection; telemetry: EvidenceTelemetryStatus }
  > {
    const attemptResource = `evidence-attempt:${attemptId}`;
    try {
      return await this.operations.run(
        { cancellable: true, signal },
        ({ signal: operationSignal, markDurableBoundary }) =>
          this.leases.withLease(attemptResource, () =>
            this.leases.withLease(`evidence-profile:${profileId}`, async () => {
              if (operationSignal.aborted) throw operationSignal.reason;
              if (await optional(() => this.loadContext(attemptId))) {
                throw new Error(`Evidence attempt already exists: ${attemptId}`);
              }
              const [binding, planned] = await Promise.all([
                this.workflowBinding(workflowRunId, profileId, expectedVerify),
                this.planWithRepositories(
                  profileId,
                  useOverrides ? repositories : null,
                  workflowRunId,
                ),
              ]);
              const { config, plan, fingerprint } = planned;
              if (
                plan.nodes.some((n) => n.type === 'host-review') &&
                (!binding?.reviewReceiptId || !binding.acceptanceContext)
              )
                throw new VerifyEvidenceCheckpointError(
                  'host-review requires a current managed Verify Work. Resume the Change instead of invoking standalone evidence run',
                );
              const boundAttempt = await this.boundVerifyAttempt(binding);
              if (boundAttempt) throw new VerifyAttemptAlreadyBound(boundAttempt);
              if (
                binding?.expectedEvidenceFingerprint &&
                binding.expectedEvidenceFingerprint !== fingerprint.digest
              ) {
                throw new Error(
                  `Verify Work input fingerprint changed before Evidence execution: ${profileId}`,
                );
              }
              const context: EvidenceRunContext = {
                schemaVersion: 2,
                kind: 'EvidenceRunContext',
                attemptId,
                profileId,
                repositoryOverrides: useOverrides ? structuredClone(repositories) : null,
                workflowBinding: binding,
                status: 'running',
                plan,
                fingerprint,
                bundleId: null,
                decisionRequests: [],
                updatedAt: new Date().toISOString(),
              };
              if (binding?.acceptanceContext) {
                const workflowRuns = this.ctx.get('workflowRuns');
                if (!workflowRuns)
                  throw new VerifyEvidenceCheckpointError(
                    'Runtime Verify reservation authority is unavailable',
                  );
                await workflowRuns.reserveVerifyEvidenceAttempt(
                  binding.workflowRunId,
                  async (state) => {
                    this.assertVerifyCheckpoint(state, {
                      workId: binding.workflowActionId,
                      checkEpoch: binding.checkEpoch!,
                      inputDigest: binding.workflowInputDigest!,
                      reviewReceiptId: binding.reviewReceiptId!,
                    });
                    await atomicWriteJson(this.contextFile(attemptId), context);
                  },
                );
              } else {
                await atomicWriteJson(this.contextFile(attemptId), context);
              }
              markDurableBoundary();
              return this.executeContext(context, config, operationSignal, 'completed');
            }),
          ),
      );
    } catch (error) {
      if (
        error instanceof ResourceLeaseConflictError &&
        error.owner.resourceKey === attemptResource
      ) {
        throw new Error(`Evidence attempt already exists: ${attemptId}`, { cause: error });
      }
      throw error;
    }
  }

  async status(attemptId: string): Promise<EvidenceStatus> {
    const context = await this.loadContext(attemptId);
    const [attempt, bundle] = await Promise.all([
      this.store.loadAttempt(attemptId),
      context.bundleId ? this.store.loadBundle(context.bundleId) : Promise.resolve(null),
    ]);
    const failedNodes: NonNullable<EvidenceStatus['failedNodes']>[number][] = [];
    if (bundle) {
      if (
        bundle.attemptId !== context.attemptId ||
        bundle.profileId !== context.profileId ||
        bundle.inputFingerprint !== context.fingerprint.digest ||
        bundle.compositionDigest !== attempt.compositionDigest ||
        JSON.stringify(bundle.receiptIds) !== JSON.stringify(attempt.receiptIds)
      )
        throw new Error('Evidence Bundle does not match its frozen Attempt');
      const receipts = await Promise.all(bundle.receiptIds.map((id) => this.store.loadReceipt(id)));
      for (const receipt of receipts) {
        const snapshot = context.fingerprint.manifest.nodeInputs.find(
          (entry) => entry.nodeId === receipt.nodeId,
        );
        if (
          !snapshot ||
          (context.plan.nodes.some((n) => n.id === receipt.nodeId && n.type === 'host-review') &&
            (!receipt.hostReviewReceiptId ||
              receipt.adapter !== 'host-review' ||
              receipt.hostReviewReceiptId !== context.workflowBinding?.reviewReceiptId)) ||
          !evidenceReceiptInputCurrent(receipt, snapshot, receipts) ||
          receipt.attemptId !== context.attemptId
        )
          throw new Error('Persisted Receipt does not prove the frozen node inputs');
        const check = bundle.checks.find((entry) => entry.nodeId === receipt.nodeId);
        if (check && (receipt.status === 'failed' || receipt.status === 'incomplete')) {
          failedNodes.push({
            nodeId: receipt.nodeId,
            required: check.required,
            status: receipt.status,
            ...(receipt.exitCode === undefined ? {} : { exitCode: receipt.exitCode }),
            findingCodes: receipt.findings.map(({ code }) => code),
            outputArtifacts: receipt.artifacts
              .filter(({ artifactType }) =>
                ['command-stdout', 'command-stderr'].includes(artifactType),
              )
              .map(({ sha256, artifactType }) => ({ sha256, artifactType })),
          });
        }
      }
      if (
        JSON.stringify(bundle.checks.map((check) => check.nodeId)) !==
        JSON.stringify(context.plan.order)
      )
        throw new Error('Evidence Bundle does not match its frozen DAG');
      if (context.workflowBinding?.acceptanceContext) {
        const expected = createAcceptanceTrace({
          context: context.workflowBinding.acceptanceContext,
          checks: bundle.checks,
          receipts,
          inputFingerprint: bundle.inputFingerprint,
          nodeInputs: context.fingerprint.manifest.nodeInputs,
        });
        if (evidenceInputDigest(expected) !== evidenceInputDigest(bundle.acceptanceTrace))
          throw new Error('Persisted Acceptance Trace does not match its Receipt proof');
      }
    }
    return {
      context,
      attempt,
      bundle,
      gate: bundle ? projectEvidenceGate(bundle, context.workflowBinding) : null,
      ...(failedNodes.length ? { failedNodes } : {}),
    };
  }

  async resume(attemptId: string, signal?: AbortSignal): Promise<EvidenceStatus> {
    return this.operations.run({ cancellable: false, signal }, () =>
      this.leases.withLease(`evidence-attempt:${attemptId}`, async () => {
        const discovered = await this.loadContext(attemptId);
        return this.leases.withLease(`evidence-profile:${discovered.profileId}`, async () => {
          const context = await this.loadContext(attemptId);
          if (context.status === 'released-before-start')
            throw new Error(
              `Verify Work input fingerprint changed before Evidence execution: ${context.profileId}`,
            );
          if (context.status !== 'running') {
            await this.flushTelemetry(attemptId);
            return this.status(attemptId);
          }
          if (context.workflowBinding?.acceptanceContext) {
            const active = await this.workflowBinding(
              context.workflowBinding.workflowRunId,
              context.profileId,
            );
            if (!active || !this.verifyBindingMatches(active, context))
              throw new VerifyEvidenceCheckpointError(
                'Evidence Attempt no longer belongs to the active Verify Work',
              );
          }
          const attempt = await optional(() => this.store.loadAttempt(attemptId));
          if (!attempt) {
            const [entries, bundle] = await Promise.all([
              this.journal.load(attemptId),
              this.store.findBundleByAttempt(attemptId),
            ]);
            if (entries.length > 0 || bundle || context.bundleId) {
              throw new Error(
                `Evidence attempt is missing but durable execution facts exist: ${attemptId}`,
              );
            }
            const config = await this.effectiveConfig(
              context.profileId,
              context.repositoryOverrides,
            );
            const currentFingerprint = await this.fingerprint(
              context.profileId,
              config,
              context.workflowBinding?.workflowRunId,
            );
            if (currentFingerprint.digest !== context.fingerprint.digest) {
              if (context.workflowBinding?.acceptanceContext)
                await atomicWriteJson(this.contextFile(attemptId), {
                  ...context,
                  status: 'released-before-start',
                  updatedAt: new Date().toISOString(),
                } satisfies EvidenceRunContext);
              throw new Error(
                `Verify Work input fingerprint changed before Evidence execution: ${context.profileId}`,
              );
            }
            await this.executeContext(context, config, signal, 'recovered');
            return this.status(attemptId);
          }
          let recovered;
          if (attempt.status === 'running') {
            const config = await this.effectiveConfig(
              context.profileId,
              context.repositoryOverrides,
            );
            const endingFingerprint = await this.fingerprint(
              context.profileId,
              config,
              context.workflowBinding?.workflowRunId,
            );
            recovered = await recoverEvidenceAttempt({
              attemptId,
              plan: context.plan,
              store: this.store,
              journal: this.journal,
              timestamp: new Date().toISOString(),
              endingFingerprint: endingFingerprint.digest,
              nodeInputs: context.fingerprint.manifest.nodeInputs,
              endingNodeInputs: endingFingerprint.manifest.nodeInputs,
              inputProofs: new FileEvidenceInputProofs(
                config,
                context.plan,
                new FileArtifactStore(this.workspace),
              ),
              artifacts: new FileArtifactStore(this.workspace),
              ...(context.workflowBinding?.acceptanceContext
                ? { acceptanceContext: context.workflowBinding.acceptanceContext }
                : {}),
            });
          } else {
            const bundle = await this.store.findBundleByAttempt(attemptId);
            if (bundle) {
              recovered = {
                bundle,
                receipts: await Promise.all(
                  bundle.receiptIds.map((receiptId) => this.store.loadReceipt(receiptId)),
                ),
              };
            } else {
              const config = await this.effectiveConfig(
                context.profileId,
                context.repositoryOverrides,
              );
              const endingFingerprint = await this.fingerprint(
                context.profileId,
                config,
                context.workflowBinding?.workflowRunId,
              );
              recovered = await recoverEvidenceAttempt({
                attemptId,
                plan: context.plan,
                store: this.store,
                journal: this.journal,
                timestamp: new Date().toISOString(),
                endingFingerprint: endingFingerprint.digest,
                nodeInputs: context.fingerprint.manifest.nodeInputs,
                endingNodeInputs: endingFingerprint.manifest.nodeInputs,
                inputProofs: new FileEvidenceInputProofs(
                  config,
                  context.plan,
                  new FileArtifactStore(this.workspace),
                ),
                artifacts: new FileArtifactStore(this.workspace),
                allowTerminalAttempt: true,
                ...(context.workflowBinding?.acceptanceContext
                  ? { acceptanceContext: context.workflowBinding.acceptanceContext }
                  : {}),
              });
            }
          }
          await atomicWriteJson(this.contextFile(attemptId), {
            ...context,
            status: 'recovered',
            bundleId: recovered.bundle.bundleId,
            updatedAt: new Date().toISOString(),
          } satisfies EvidenceRunContext);
          const recoveredAttempt = await this.store.loadAttempt(attemptId);
          const result: EvidenceRunResult = {
            attempt: recoveredAttempt,
            ...recovered,
            decisionRequests: [],
          };
          await this.telemetryOutbox.save(
            createEvidenceTelemetryBatch({
              workflowRunId: context.workflowBinding?.workflowRunId ?? null,
              result,
              gate: projectEvidenceGate(recovered.bundle, context.workflowBinding),
            }),
          );
          await this.flushTelemetry(attemptId);
          return this.status(attemptId);
        });
      }),
    );
  }

  async runOrResume(
    profileId: string,
    attemptId: string,
    workflowRunId: string,
    signal?: AbortSignal,
    expectedVerify?: VerifyEvidenceCheckpoint,
  ): Promise<EvidenceStatus> {
    const existing = await this.lookup(attemptId);
    if (existing) {
      this.assertRunOwner(existing.context, profileId, workflowRunId);
      if (!expectedVerify && !existing.context.workflowBinding?.acceptanceContext)
        return this.resume(attemptId, signal);
    }
    const binding = await this.workflowBinding(workflowRunId, profileId, expectedVerify);
    const bound = await this.boundVerifyAttempt(binding);
    if (bound) return this.resume(bound, signal);
    if (existing) {
      if (!binding || !this.verifyBindingMatches(binding, existing.context))
        throw new VerifyEvidenceCheckpointError(
          'Requested Evidence Attempt belongs to an older Verify Work',
        );
      return this.resume(attemptId, signal);
    }
    try {
      await this.run(profileId, attemptId, workflowRunId, signal, expectedVerify);
      return this.status(attemptId);
    } catch (error) {
      if (error instanceof VerifyAttemptAlreadyBound) return this.resume(error.attemptId, signal);
      const reason = error instanceof Error ? error.message : String(error);
      if (!reason.includes(`Evidence attempt already exists: ${attemptId}`)) throw error;
      const owned = await optional(() => this.loadContext(attemptId));
      if (!owned)
        throw error instanceof Error && error.cause instanceof ResourceLeaseConflictError
          ? error.cause
          : error;
      this.assertRunOwner(owned, profileId, workflowRunId);
      if (binding?.acceptanceContext && !this.verifyBindingMatches(binding, owned))
        throw new VerifyEvidenceCheckpointError(
          'Requested Evidence Attempt belongs to another Verify Work',
        );
      return this.resume(attemptId, signal);
    }
  }

  async evaluate(input: {
    workflowRunId: string;
    workflowActionId: string;
    workflowStepId: string;
    workflowStateVersion?: number;
    checkEpoch?: number;
    profileId: string;
    attemptId: string;
  }): Promise<EvidenceGateProjection> {
    const status = await this.status(input.attemptId);
    if (!status.bundle) {
      throw new Error(`Evidence attempt has no completed bundle: ${input.attemptId}`);
    }
    const gate = projectEvidenceGate(status.bundle, status.context.workflowBinding);
    const binding = status.context.workflowBinding;
    if (binding?.workflowRunId !== input.workflowRunId) {
      return {
        ...gate,
        status: 'blocked',
        failureKind: 'unavailable',
        reason: `Evidence attempt ${input.attemptId} belongs to a different workflow run`,
      };
    }
    if (binding.workflowActionId !== input.workflowActionId) {
      return {
        ...gate,
        status: 'blocked',
        failureKind: 'unavailable',
        reason: `Evidence attempt ${input.attemptId} belongs to a different workflow action`,
      };
    }
    if (binding.workflowStepId !== input.workflowStepId) {
      return {
        ...gate,
        status: 'blocked',
        failureKind: 'unavailable',
        reason: `Evidence attempt ${input.attemptId} belongs to a different workflow step`,
      };
    }
    if (
      (input.checkEpoch !== undefined && binding.checkEpoch !== input.checkEpoch) ||
      (input.checkEpoch === undefined &&
        binding.workflowStateVersion !== input.workflowStateVersion)
    ) {
      return {
        ...gate,
        status: 'blocked',
        failureKind: 'unavailable',
        reason: `Evidence attempt ${input.attemptId} belongs to a stale lifecycle fence`,
      };
    }
    if (status.context.profileId !== input.profileId) {
      return {
        ...gate,
        status: 'blocked',
        failureKind: 'unavailable',
        reason: `Evidence attempt ${input.attemptId} uses profile ${status.context.profileId}`,
      };
    }
    const assessment = await this.assessInputs(input.attemptId, input.workflowRunId);
    if (assessment !== 'same')
      return {
        ...gate,
        status: 'blocked',
        failureKind: 'input-drift',
        reason: `Evidence input fingerprint changed after attempt ${input.attemptId}`,
      };
    const failures = status.failedNodes?.filter(({ required }) => required) ?? [];
    if (
      gate.failureKind === 'implementation' &&
      failures.length > 0 &&
      failures.every(({ findingCodes }) =>
        findingCodes.some((code) => code === 'command-start-failed' || code === 'command-timeout'),
      )
    ) {
      return {
        ...gate,
        failureKind: 'unavailable',
        reason: `Evidence commands could not run to completion: ${failures.map(({ nodeId }) => nodeId).join(', ')}. Correct the Verify Profile or its execution inputs before retrying this Verify Work.`,
      };
    }
    return gate;
  }

  async assessInputs(
    attemptId: string,
    workflowRunId: string,
    expected?: { id: string; fingerprintDigest: string },
  ): Promise<'same' | 'drift'> {
    const status = await this.status(attemptId);
    if (status.context.workflowBinding?.workflowRunId !== workflowRunId || !status.bundle) {
      throw new Error('Evidence input observation requires the owning Run and completed Bundle');
    }
    const config = await this.effectiveConfig(
      status.context.profileId,
      status.context.repositoryOverrides,
    );
    const current = await this.fingerprint(status.context.profileId, config, workflowRunId);
    // For the ordinary Run configuration this observation already computes
    // the entire profile fingerprint. Only an override needs a second view.
    if (
      expected &&
      (expected.id !== status.context.profileId ||
        expected.fingerprintDigest !== current.digest ||
        (status.context.repositoryOverrides !== null &&
          (await this.plan(expected.id, workflowRunId)).fingerprint.digest !==
            expected.fingerprintDigest))
    )
      return 'drift';
    if (current.digest !== status.bundle.inputFingerprint) {
      return 'drift';
    }
    const receipts = await Promise.all(
      status.bundle.receiptIds.map((id) => this.store.loadReceipt(id)),
    );
    const proofs = new FileEvidenceInputProofs(
      config,
      status.context.plan,
      new FileArtifactStore(this.workspace),
    );
    for (const receipt of receipts) {
      const snapshot = status.context.fingerprint.manifest.nodeInputs.find(
        (entry) => entry.nodeId === receipt.nodeId,
      );
      if (!snapshot || !evidenceReceiptInputCurrent(receipt, snapshot, receipts)) {
        throw new Error('Evidence node dependency proof is invalid');
      }
      if (snapshot.derivedFrom.length) {
        let observed;
        try {
          observed = await proofs.captureDerived(
            snapshot,
            new Map(receipts.map((entry) => [entry.nodeId, entry])),
          );
        } catch (error) {
          if (error instanceof EvidenceInputDriftError) return 'drift';
          throw error;
        }
        if (JSON.stringify(observed) !== JSON.stringify(receipt.derivedInputs)) {
          return 'drift';
        }
      }
      if (receipt.status === 'passed' && !(await proofs.outputsCurrent(snapshot, receipt)))
        return 'drift';
    }
    return 'same';
  }

  async assessBundleInputs(
    bundleId: string,
    workflowRunId: string,
    verificationInputDigest: string,
    expected?: { id: string; fingerprintDigest: string },
  ): Promise<'same' | 'drift'> {
    const bundle = await this.store.loadBundle(bundleId);
    if (bundle.acceptanceTrace?.verificationInputDigest !== verificationInputDigest)
      throw new Error('Archive Evidence Bundle does not match its frozen Verification Input');
    return this.assessInputs(bundle.attemptId, workflowRunId, expected);
  }

  async verifyRepairFacts(state: RunState, attemptId: string) {
    const lifecycle = state.changeLifecycle;
    const verification = lifecycle?.verificationInput;
    const protocol = lifecycle?.buildProtocol;
    const status = await this.status(attemptId);
    const owner = status.context.workflowBinding;
    if (
      !verification ||
      verification.schemaVersion !== 4 ||
      !protocol?.plan ||
      !status.bundle ||
      lifecycle?.phase !== 'verify' ||
      !owner ||
      owner.workflowRunId !== state.runId ||
      owner.workflowActionId !== lifecycle.currentWork?.workId ||
      owner.checkEpoch !== lifecycle.checkEpoch ||
      owner.workflowInputDigest !== verification.digest ||
      status.bundle.compositionDigest !== state.composition.compositionDigest ||
      status.bundle.attemptId !== attemptId ||
      status.bundle.profileId !== verification.evidenceProfile.id
    )
      throw new VerifyRepairUnavailableError(
        'failed evidence does not belong to the active Verify',
      );
    const receipts = await Promise.all(
      status.bundle.receiptIds.map((id) => this.store.loadReceipt(id)),
    );
    assertAttributableFailure(
      protocol.plan.packages.length,
      status.bundle.checks,
      status.context.plan.nodes,
    );
    const facts = deriveVerifyRepairScope({
      bundle: status.bundle,
      verification,
      plan: protocol.plan,
      completions: protocol.packageCompletions,
      receipts,
    });
    const assessments = await this.assessSelectedReceiptInputs(
      attemptId,
      state.runId,
      facts.retained.flatMap((r) => r.receiptIds),
    );
    const drifted = facts.retained.filter((r) =>
      r.receiptIds.some((id) => assessments[id] === 'drift'),
    );
    return {
      ...facts,
      affectedPackageIds: [
        ...new Set([...facts.affectedPackageIds, ...drifted.map((r) => r.packageId)]),
      ],
      retained: facts.retained.filter((r) => !drifted.includes(r)),
      attemptId,
      bundleId: status.bundle.bundleId,
    };
  }

  async verifyRepairStagnation(state: RunState, attemptId: string, bundleId: string) {
    const lifecycle = state.changeLifecycle;
    const previous = lifecycle?.buildProtocol?.verifyRepair?.source;
    if (!previous) return null;
    if (
      lifecycle?.phase !== 'verify' ||
      !lifecycle.verificationInput ||
      !lifecycle.currentWork ||
      previous.checkEpoch >= lifecycle.checkEpoch ||
      previous.attemptId === attemptId
    )
      throw new VerifyRepairUnavailableError('previous repair does not precede the current Verify');

    const [prior, current] = await Promise.all([
      this.status(previous.attemptId),
      this.status(attemptId),
    ]);
    for (const { evidence, expectedBundle, expectedInput, expectedEpoch } of [
      {
        evidence: prior,
        expectedBundle: previous.bundleId,
        expectedInput: previous.verificationInputDigest,
        expectedEpoch: previous.checkEpoch,
      },
      {
        evidence: current,
        expectedBundle: bundleId,
        expectedInput: lifecycle.verificationInput.digest,
        expectedEpoch: lifecycle.checkEpoch,
      },
    ]) {
      const binding = evidence.context.workflowBinding;
      if (
        binding?.workflowRunId !== state.runId ||
        binding.workflowStepId !== 'verify' ||
        binding.checkEpoch !== expectedEpoch ||
        binding.workflowInputDigest !== expectedInput ||
        evidence.bundle?.bundleId !== expectedBundle ||
        evidence.gate?.failureKind !== 'implementation'
      )
        throw new VerifyRepairUnavailableError(
          'failed Bundle does not match its Verify checkpoint',
        );
    }
    if (current.context.workflowBinding!.workflowActionId !== lifecycle.currentWork.workId)
      throw new VerifyRepairUnavailableError(
        'failed Bundle does not match the current Verify Work',
      );
    const signature = async (status: EvidenceStatus) =>
      verifyRepairFailureSignature(
        status.bundle!,
        await Promise.all(status.bundle!.receiptIds.map((id) => this.store.loadReceipt(id))),
      );
    const [before, after] = await Promise.all([signature(prior), signature(current)]);
    return before === after ? after : null;
  }

  /** Observe only selected nodes and their producer closure. A repair elsewhere may change the whole fingerprint. */
  async assessSelectedReceiptInputs(
    attemptId: string,
    workflowRunId: string,
    selectedIds: readonly string[],
  ): Promise<Record<string, 'same' | 'drift'>> {
    if (selectedIds.length === 0) return {};
    const status = await this.status(attemptId);
    if (!status.bundle || status.context.workflowBinding?.workflowRunId !== workflowRunId)
      throw new VerifyRepairUnavailableError(
        'receipt observation requires the owning Run and Bundle',
      );
    const config = await this.effectiveConfig(
      status.context.profileId,
      status.context.repositoryOverrides,
    );
    const receipts = await Promise.all(
      status.bundle.receiptIds.map((id) => this.store.loadReceipt(id)),
    );
    const closure = new Set<string>();
    const collect = (id: string) => {
      if (closure.has(id)) return;
      const receipt = receipts.find((r) => r.receiptId === id);
      if (!receipt) throw new VerifyRepairUnavailableError('missing selected receipt dependency');
      closure.add(id);
      for (const predecessor of receipt.dependencies.dependsOnEvidenceIds) collect(predecessor);
    };
    for (const id of selectedIds) collect(id);
    const current = await this.fingerprint(status.context.profileId, config, workflowRunId, {
      nodeIds: receipts.filter((r) => closure.has(r.receiptId)).map((r) => r.nodeId),
      priorRepositories: status.context.fingerprint.manifest.repositories,
    });
    const proofs = new FileEvidenceInputProofs(
      config,
      status.context.plan,
      new FileArtifactStore(this.workspace),
    );
    const assessed: Record<string, 'same' | 'drift'> = {};
    const visiting = new Set<string>();
    const observe = async (id: string): Promise<'same' | 'drift'> => {
      if (assessed[id]) return assessed[id];
      if (visiting.has(id)) throw new VerifyRepairUnavailableError('cyclic receipt dependency');
      visiting.add(id);
      const receipt = receipts.find((r) => r.receiptId === id);
      if (
        !receipt ||
        receipt.status !== 'passed' ||
        receipt.trust !== 'verified' ||
        !['fresh', 'reused'].includes(receipt.freshness)
      )
        throw new VerifyRepairUnavailableError('retained receipt is missing or untrusted');
      const snapshot = current.manifest.nodeInputs.find((n) => n.nodeId === receipt.nodeId);
      const original = status.context.fingerprint.manifest.nodeInputs.find(
        (n) => n.nodeId === receipt.nodeId,
      );
      if (!snapshot || !original || !evidenceReceiptInputCurrent(receipt, original, receipts))
        throw new VerifyRepairUnavailableError('invalid saved receipt dependency proof');
      let drift = !!receipt.validUntil && Date.parse(receipt.validUntil) <= Date.now();
      if (!evidenceReceiptInputCurrent(receipt, snapshot, receipts)) drift = true;
      for (const dependencyId of receipt.dependencies.dependsOnEvidenceIds) {
        if ((await observe(dependencyId)) !== 'same') drift = true;
      }
      if (!drift) {
        try {
          if (
            snapshot.derivedFrom.length &&
            JSON.stringify(
              await proofs.captureDerived(snapshot, new Map(receipts.map((r) => [r.nodeId, r]))),
            ) !== JSON.stringify(receipt.derivedInputs)
          )
            drift = true;
          if (!(await proofs.outputsCurrent(snapshot, receipt))) drift = true;
        } catch (error) {
          if (error instanceof EvidenceInputDriftError) drift = true;
          else throw error;
        }
      }
      visiting.delete(id);
      return (assessed[id] = drift ? 'drift' : 'same');
    };
    for (const id of selectedIds) await observe(id);
    return assessed;
  }

  async flushTelemetry(attemptId: string): Promise<EvidenceTelemetryStatus> {
    const [batch, cursor] = await Promise.all([
      this.telemetryOutbox.load(attemptId),
      this.telemetryOutbox.readCursor(attemptId),
    ]);
    if (!batch) return { status: 'not_ready', exportedEvents: 0 };
    const events = batch.events.filter((event) => event.sequence > cursor.offset);
    if (events.length === 0) return { status: 'exported', exportedEvents: 0 };
    try {
      // Resolve optional delivery after Cordis starts the project services.
      const delivery = this.ctx.get('observationDelivery');
      const telemetry =
        this.telemetry ??
        (delivery && new EvidenceObservationTelemetry(delivery, this.environment));
      await telemetry?.export({ ...batch, events });
      const last = events.at(-1)!;
      await this.telemetryOutbox.writeCursor({
        schemaVersion: 1,
        attemptId,
        offset: last.sequence,
        updatedAt: new Date().toISOString(),
      });
      return { status: 'exported', exportedEvents: events.length };
    } catch (error) {
      return {
        status: 'pending',
        exportedEvents: 0,
        diagnostic: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async inspect(
    attemptId: string,
  ): Promise<EvidenceStatus & { journal: Awaited<ReturnType<FileEvidenceJournal['load']>> }> {
    const [status, journal] = await Promise.all([
      this.status(attemptId),
      this.journal.load(attemptId),
    ]);
    return { ...status, journal };
  }

  private async contexts(): Promise<EvidenceRunContext[]> {
    const directory = path.dirname(this.contextFile('placeholder'));
    const entries = await optional(() => readdir(directory, { withFileTypes: true }));
    if (!entries) return [];
    return Promise.all(
      entries
        .filter(
          (entry) => entry.isFile() && !entry.isSymbolicLink() && entry.name.endsWith('.json'),
        )
        .map(async (entry) =>
          asContext(
            JSON.parse(await readFile(path.join(directory, entry.name), 'utf8')) as unknown,
          ),
        ),
    );
  }

  async clean(options: { maxAgeMs: number; maxBytes: number }): Promise<EvidenceCleanupResult> {
    const config = await loadProjectConfig(this.workspace);
    const contexts = await this.contexts();
    const completed = (
      await Promise.all(
        contexts
          .filter((context) => context.bundleId)
          .map(async (context) => ({
            context,
            bundle: await this.store.loadBundle(context.bundleId!),
          })),
      )
    ).sort((left, right) => right.bundle.createdAt.localeCompare(left.bundle.createdAt));
    const keepSuccesses = config.shared.evidence?.retention?.minRecentSuccesses ?? 1;
    const recentSuccessBundleIds: string[] = [];
    const successCounts = new Map<string, number>();
    for (const { context, bundle } of completed) {
      if (bundle.outcome !== 'passed' && bundle.outcome !== 'passed_with_warnings') continue;
      const group = `${context.workflowBinding?.workflowRunId ?? 'standalone'}\0${context.profileId}`;
      const count = successCounts.get(group) ?? 0;
      if (count >= keepSuccesses) continue;
      successCounts.set(group, count + 1);
      recentSuccessBundleIds.push(bundle.bundleId);
    }
    const approvedBundleIds = await new FileDeliveryStore(
      this.workspace,
    ).approvedEvidenceBundleIds();
    const runtimeRetention = await this.ctx.runStore.evidenceRetentionState();
    return new FileEvidenceRetention(this.workspace).cleanup({
      roots: {
        activeAttemptIds: contexts
          .filter((context) => context.status === 'running')
          .map((context) => context.attemptId),
        acceptedBundleIds: runtimeRetention.acceptedBundleIds,
        approvedBundleIds,
        recentSuccessBundleIds,
        failureBundleIds: completed
          .filter(({ bundle }) => bundle.outcome === 'failed' || bundle.outcome === 'incomplete')
          .map(({ bundle }) => bundle.bundleId),
      },
      maxAgeMs: options.maxAgeMs,
      maxBytes: options.maxBytes,
      defer: runtimeRetention.deferred,
    });
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    evidenceCoordinator: EvidenceCoordinator;
  }
}
