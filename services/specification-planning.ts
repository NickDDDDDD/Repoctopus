import { Service, type Context } from '@deepseek-ai/cordis';
import { createHash } from 'node:crypto';
import type { ExecutionIsolation } from '../domains/change-lifecycle/build-protocol.js';
import type { HumanDecisionInteraction } from '../domains/change-lifecycle/human-decision.js';

import {
  assertSpecificationApprovalState,
  createPlanningSnapshot,
  createHumanDecisionId,
  createSpecificationApprovalMigrationPlan,
  recordSpecificationApprovalDecision,
  requestSpecificationApproval,
  type SpecificationApprovalStorePort,
} from '../domains/specification/planning-approval.js';
import type {
  PlanningBranch,
  SpecificationApprovalActor,
  SpecificationApprovalDecisionResponse,
  SpecificationApprovalState,
  SpecificationValidation,
  SpecificationArtifact,
  SpecificationChange,
  PlanningSnapshot,
  SpecificationApprovalMigrationPlan,
  SpecificationPlanningManifest,
} from '../domains/specification/types.js';
import { SpecificationChangeMissingError } from '../domains/specification/types.js';
import { FilePlanningApprovalStore } from '../platform/specification/file-planning-approval-store.js';

export interface SpecificationPlanningConfig {
  workspaceRoot: string;
}

export interface PrepareSpecificationApprovalInput {
  changeId: string;
  decisionRunId?: string;
  approvalPhase?: 'open' | 'design';
  changeBranch: PlanningBranch;
  requestId?: string;
  forceNewApproval?: boolean;
  approvalScope?: string;
  buildStrategyDigest?: `sha256:${string}`;
  now?: () => Date;
  signal?: AbortSignal;
  preflight?: (input: {
    manifest: SpecificationPlanningManifest;
    validation: SpecificationValidation;
    snapshot: PlanningSnapshot;
  }) => Promise<{ evidenceDigests: readonly `sha256:${string}`[] }>;
}

export interface DesignGateAssessment {
  status: 'blocked' | 'waiting' | 'approved';
  reason: string;
  evidenceDigests: `sha256:${string}`[];
  validation?: SpecificationValidation;
  snapshot?: PlanningSnapshot;
  approval?: SpecificationApprovalState;
  observation?: {
    artifacts: SpecificationArtifact[];
    validation: SpecificationValidation;
  };
}

export interface OpenApprovalRevalidation {
  status: 'accepted' | 'invalid' | 'unavailable';
  reason: string;
  source?: 'provider-artifacts' | 'strict-validation' | 'approval-drift';
  reasonCode?: 'provider-artifacts-invalid' | 'strict-validation-invalid' | 'approval-drift';
  evidenceDigests: `sha256:${string}`[];
  validation?: SpecificationValidation;
  snapshot?: PlanningSnapshot;
  observation?: {
    artifacts: SpecificationArtifact[];
    validation: SpecificationValidation;
  };
}

export type PlanningAuthorityObservation = {
  planningDigest: `sha256:${string}`;
  reasonCode:
    | 'authorized'
    | 'planning-incomplete'
    | 'strict-validation-failed'
    | 'observation-unavailable'
    | 'semantic-drift'
    | 'approval-missing'
    | 'approval-stale';
  reason: string;
  evidenceDigests: `sha256:${string}`[];
  snapshot: PlanningSnapshot | null;
} & (
  | { status: 'authorized'; observationKind: 'same' | 'publication'; invalidationKind: null }
  | {
      status: 'invalid';
      observationKind: 'semantic' | 'approval-authority';
      invalidationKind: 'semantic' | 'approval-authority';
    }
  | { status: 'unavailable'; observationKind: 'unknown'; invalidationKind: null }
);

export class SpecificationPlanning extends Service {
  static inject = ['specification'];
  private readonly store: SpecificationApprovalStorePort;

  constructor(
    context: Context,
    config: SpecificationPlanningConfig,
    store: SpecificationApprovalStorePort = new FilePlanningApprovalStore(config.workspaceRoot),
  ) {
    super(context, 'specificationPlanning');
    this.store = store;
  }

  status(
    changeId: string,
    approvalPhase: 'open' | 'design' = 'design',
    runId?: string,
  ): Promise<SpecificationApprovalState | null> {
    return this.store.load(changeId, approvalPhase, runId);
  }

  async reviewDocuments(snapshot: PlanningSnapshot) {
    const provider = this.ctx.specification;
    const manifest = await provider.planningManifest(snapshot.changeId);
    if (manifest.semanticDigest !== snapshot.planningManifestDigest)
      throw new Error(
        'Review documents drifted from the approved planning manifest; refresh the current decision',
      );
    return provider.reviewDocuments(snapshot.changeId, snapshot.artifacts);
  }

  async migrationPlan(changeId: string): Promise<SpecificationApprovalMigrationPlan> {
    const current = await this.store.load(changeId);
    if (!current) throw new Error(`Specification approval does not exist: ${changeId}`);
    return createSpecificationApprovalMigrationPlan(current);
  }

  async prepare(input: PrepareSpecificationApprovalInput): Promise<SpecificationApprovalState> {
    const assessment = await this.assess(input);
    if (!assessment.approval) throw new Error(assessment.reason);
    return assessment.approval;
  }

  async assess(input: PrepareSpecificationApprovalInput): Promise<DesignGateAssessment> {
    let collected: Awaited<ReturnType<SpecificationPlanning['collect']>>;
    try {
      collected = await this.collect(input);
    } catch (error) {
      return {
        status: 'blocked',
        reason: error instanceof Error ? error.message : 'Specification planning assessment failed',
        evidenceDigests: [],
      };
    }
    const { manifest, validation, current } = collected;
    const observation = {
      artifacts: structuredClone(manifest.change.artifacts),
      validation: structuredClone(validation),
    };
    const { change, schema, specificationRoot } = manifest;
    const evidenceDigests = [schema.digest, change.changeDigest, validation.validationDigest];
    if (!change.planningComplete) {
      return {
        status: 'blocked',
        reason: 'Specification planning is incomplete',
        evidenceDigests,
        validation,
        observation,
      };
    }
    if (!validation.strict || !validation.valid) {
      return {
        status: 'blocked',
        reason: 'Specification planning requires successful strict validation',
        evidenceDigests,
        validation,
        observation,
      };
    }
    let snapshot: PlanningSnapshot;
    try {
      snapshot = createPlanningSnapshot({
        change,
        validation,
        schema,
        specificationRoot,
        changeBranch: input.changeBranch,
        planningManifest: manifest,
        approvalPhase: input.approvalPhase ?? 'design',
        ...(input.buildStrategyDigest ? { buildStrategyDigest: input.buildStrategyDigest } : {}),
      });
    } catch (error) {
      return {
        status: 'blocked',
        reason: error instanceof Error ? error.message : 'Specification planning manifest failed',
        evidenceDigests,
        validation,
        observation,
      };
    }
    if (input.preflight) {
      try {
        const preflight = await input.preflight({
          manifest: structuredClone(manifest),
          validation: structuredClone(validation),
          snapshot: structuredClone(snapshot),
        });
        if (preflight.evidenceDigests.some((digest) => !/^sha256:[a-f0-9]{64}$/u.test(digest))) {
          throw new Error('Specification planning preflight returned an invalid evidence digest');
        }
        const currentManifest = await this.ctx.specification.planningManifest(
          input.changeId,
          input.signal,
        );
        if (currentManifest.semanticDigest !== manifest.semanticDigest) {
          throw new Error('Specification planning changed during preflight');
        }
        evidenceDigests.push(...new Set(preflight.evidenceDigests));
      } catch (error) {
        return {
          status: 'blocked',
          reason:
            error instanceof Error ? error.message : 'Specification planning preflight failed',
          evidenceDigests,
          validation,
          snapshot,
          observation,
        };
      }
    }
    if (
      input.approvalScope !== undefined &&
      (!input.approvalScope.trim() || input.approvalScope.length > 1024)
    )
      throw new Error('Planning approval scope must be a bounded explicit proposal identity');
    const requestId = input.approvalScope
      ? createHumanDecisionId({
          runId: input.decisionRunId ?? input.changeId,
          decisionKind: `specification-${snapshot.approvalPhase}:${input.approvalScope}`,
          semanticDigest: snapshot.digest,
        })
      : input.requestId;
    const scopeChanged = Boolean(
      input.approvalScope && current?.decisionRequest.requestId !== requestId,
    );
    let next = requestSpecificationApproval({
      current,
      snapshot,
      timestamp: (input.now ?? (() => new Date()))().toISOString(),
      ...(requestId ? { requestId } : {}),
      ...(input.decisionRunId ? { decisionRunId: input.decisionRunId } : {}),
      ...(input.forceNewApproval || scopeChanged ? { forceNewRequest: true } : {}),
    });
    if (current?.stateVersion !== next.stateVersion) {
      try {
        await this.store.commit(next, current?.stateVersion ?? null);
      } catch (error) {
        const latest = await this.store.load(
          input.changeId,
          input.approvalPhase ?? 'design',
          input.decisionRunId,
        );
        if (
          !latest ||
          latest.snapshot.digest !== next.snapshot.digest ||
          latest.decisionRequest.requestId !== next.decisionRequest.requestId ||
          latest.decisionRequest.proposalHash !== next.decisionRequest.proposalHash
        ) {
          throw error;
        }
        next = latest;
      }
    }
    if (
      next.status === 'approved' &&
      next.decision?.decision === 'approve' &&
      next.decision.approvalHash !== null &&
      next.decision.snapshotDigest === snapshot.digest
    ) {
      return {
        status: 'approved',
        reason: 'Specification planning is strictly valid and has a trusted Human Decision',
        evidenceDigests: [...evidenceDigests, snapshot.digest, next.decision.approvalHash],
        validation,
        snapshot,
        approval: next,
        observation,
      };
    }
    if (next.status === 'changes_requested' || next.status === 'rejected') {
      return {
        status: 'blocked',
        reason:
          next.status === 'changes_requested'
            ? 'Specification planning changes were requested'
            : 'Specification planning was rejected',
        evidenceDigests: [...evidenceDigests, snapshot.digest],
        validation,
        snapshot,
        approval: next,
        observation,
      };
    }
    return {
      status: 'waiting',
      reason: 'Specification planning is waiting for a trusted Human Decision',
      evidenceDigests: [...evidenceDigests, snapshot.digest],
      validation,
      snapshot,
      approval: next,
      observation,
    };
  }

  async revalidateOpenApproval(
    input: PrepareSpecificationApprovalInput & {
      expectedSnapshotDigest: `sha256:${string}`;
      buildStrategyDigest?: `sha256:${string}`;
    },
  ): Promise<OpenApprovalRevalidation> {
    let collected: Awaited<ReturnType<SpecificationPlanning['collect']>>;
    try {
      collected = await this.collect({ ...input, approvalPhase: 'open' });
    } catch (error) {
      return {
        status: 'unavailable',
        reason:
          error instanceof Error ? error.message : 'Open approval revalidation is unavailable',
        evidenceDigests: [],
      };
    }
    const { manifest, validation, current } = collected;
    const observation = {
      artifacts: structuredClone(manifest.change.artifacts),
      validation: structuredClone(validation),
    };
    const evidenceDigests = [
      manifest.schema.digest,
      manifest.change.changeDigest,
      validation.validationDigest,
    ];
    const invalid = (
      source: NonNullable<OpenApprovalRevalidation['source']>,
      reasonCode: NonNullable<OpenApprovalRevalidation['reasonCode']>,
      reason: string,
      snapshot?: PlanningSnapshot,
    ): OpenApprovalRevalidation => ({
      status: 'invalid',
      source,
      reasonCode,
      reason,
      evidenceDigests: [...evidenceDigests, ...(snapshot ? [snapshot.digest] : [])],
      validation,
      ...(snapshot ? { snapshot } : {}),
      observation,
    });
    if (!manifest.change.planningComplete) {
      return invalid(
        'provider-artifacts',
        'provider-artifacts-invalid',
        'Open planning artifacts are incomplete after approval',
      );
    }
    if (!validation.strict || !validation.valid) {
      return invalid(
        'strict-validation',
        'strict-validation-invalid',
        'Open planning no longer passes strict validation',
      );
    }
    let snapshot: PlanningSnapshot;
    try {
      snapshot = createPlanningSnapshot({
        change: manifest.change,
        validation,
        schema: manifest.schema,
        specificationRoot: manifest.specificationRoot,
        changeBranch: input.changeBranch,
        planningManifest: manifest,
        approvalPhase: 'open',
        ...(input.buildStrategyDigest ? { buildStrategyDigest: input.buildStrategyDigest } : {}),
      });
    } catch (error) {
      return invalid(
        'provider-artifacts',
        'provider-artifacts-invalid',
        error instanceof Error ? error.message : 'Open planning manifest is invalid',
      );
    }
    if (
      !current ||
      current.status !== 'approved' ||
      current.decision?.decision !== 'approve' ||
      !current.decision.approvalHash ||
      current.snapshot.digest !== input.expectedSnapshotDigest ||
      current.decision.snapshotDigest !== input.expectedSnapshotDigest ||
      snapshot.digest !== input.expectedSnapshotDigest
    ) {
      return invalid(
        'approval-drift',
        'approval-drift',
        'Current Open planning no longer matches the approved snapshot',
        snapshot,
      );
    }
    return {
      status: 'accepted',
      reason: 'Current Open planning still matches the trusted approval',
      evidenceDigests: [...evidenceDigests, snapshot.digest, current.decision.approvalHash],
      validation,
      snapshot,
      observation,
    };
  }

  async observeAuthority(
    input: Omit<PrepareSpecificationApprovalInput, 'changeBranch'> & {
      changeBranch?: PlanningBranch;
      expectedPlanningDigest: `sha256:${string}`;
    },
  ): Promise<PlanningAuthorityObservation> {
    const approvalPhase = input.approvalPhase ?? 'design';
    // The approved task set is authoritative. Do not recreate a proposal, ask for
    // authoring instructions or re-run strict validation while executing it.
    let change: SpecificationChange | undefined;
    let current: SpecificationApprovalState | null;
    try {
      current = await this.store.load(input.changeId, approvalPhase, input.decisionRunId);
      const spec = this.ctx.specification;
      if (
        !current ||
        current.snapshot.changeId !== input.changeId ||
        !(await spec.matchesApprovedPlan?.(current.snapshot, input.signal))
      ) {
        change = await spec.inspect(input.changeId, input.signal);
      }
    } catch (error) {
      input.signal?.throwIfAborted();
      if (error instanceof SpecificationChangeMissingError && error.changeId === input.changeId) {
        const absence =
          `sha256:${createHash('sha256').update(error.message).digest('hex')}` as const;
        return {
          status: 'invalid',
          observationKind: 'semantic',
          invalidationKind: 'semantic',
          planningDigest: absence,
          reasonCode: 'planning-incomplete',
          reason: error.message,
          evidenceDigests: [absence],
          snapshot: null,
        };
      }
      return {
        status: 'unavailable',
        observationKind: 'unknown',
        invalidationKind: null,
        planningDigest: input.expectedPlanningDigest,
        reasonCode: 'observation-unavailable',
        reason:
          error instanceof Error ? error.message : 'Specification planning observation failed',
        evidenceDigests: [],
        snapshot: null,
      };
    }
    const observedDigest = change?.changeDigest ?? current!.snapshot.changeDigest;
    const invalid = (
      invalidationKind: 'semantic' | 'approval-authority',
      reasonCode: 'planning-incomplete' | 'semantic-drift' | 'approval-missing' | 'approval-stale',
      reason: string,
    ): PlanningAuthorityObservation => ({
      status: 'invalid',
      observationKind: invalidationKind,
      invalidationKind,
      reasonCode,
      reason,
      planningDigest: observedDigest,
      evidenceDigests: [observedDigest],
      snapshot: null,
    });
    if (change && !change.planningComplete)
      return invalid('semantic', 'planning-incomplete', 'Specification planning is incomplete');
    if (!current)
      return invalid('approval-authority', 'approval-missing', 'Missing Shape approval');
    const snapshot = current.snapshot;
    const root = this.ctx.specification.root();
    if (
      snapshot.changeId !== input.changeId ||
      (change &&
        (change.changeId !== input.changeId ||
          change.provider.id !== snapshot.provider.id ||
          change.provider.protocolVersion !== snapshot.provider.protocolVersion ||
          (change.schemaName && change.schemaName !== snapshot.schema.schemaName) ||
          change.changeDigest !== snapshot.changeDigest ||
          snapshot.artifacts.some(
            (approved) =>
              !change.artifacts.some(
                (a) =>
                  a.id === approved.id && a.kind === approved.kind && a.digest === approved.digest,
              ),
          ))) ||
      root.repositoryId !== snapshot.specificationRoot.repositoryId ||
      root.storeId !== snapshot.specificationRoot.storeId ||
      this.ctx.specification.identity().id !== snapshot.provider.id ||
      this.ctx.specification.identity().protocolVersion !== snapshot.provider.protocolVersion
    )
      return invalid('semantic', 'semantic-drift', 'Approved Shape content changed');
    if (
      current.status !== 'approved' ||
      current.decision?.decision !== 'approve' ||
      !current.decision.approvalHash ||
      snapshot.approvalPhase !== approvalPhase ||
      snapshot.planningManifestDigest !== input.expectedPlanningDigest ||
      snapshot.buildStrategyDigest !== (input.buildStrategyDigest ?? null) ||
      (input.changeBranch && input.changeBranch.targetBranch !== snapshot.changeBranch.targetBranch)
    )
      return invalid(
        'approval-authority',
        'approval-stale',
        'Shape approval no longer matches the current tasks',
      );
    try {
      assertSpecificationApprovalState(current);
    } catch {
      return invalid('approval-authority', 'approval-stale', 'Invalid Shape approval');
    }
    return {
      status: 'authorized',
      observationKind:
        input.changeBranch && input.changeBranch.remoteOid !== snapshot.changeBranch.remoteOid
          ? 'publication'
          : 'same',
      invalidationKind: null,
      planningDigest: input.expectedPlanningDigest,
      reasonCode: 'authorized',
      reason: 'The current tasks match the approved Shape',
      evidenceDigests: [observedDigest, snapshot.digest, current.decision.approvalHash],
      snapshot,
    };
  }

  private async collect(
    input: Pick<
      PrepareSpecificationApprovalInput,
      'changeId' | 'approvalPhase' | 'signal' | 'decisionRunId'
    >,
  ) {
    const [[manifest, validation], current] = await Promise.all([
      this.ctx.specification.observePlanning?.(input.changeId, input.signal) ??
        Promise.all([
          this.ctx.specification.planningManifest(input.changeId, input.signal),
          this.ctx.specification.validate(input.changeId, {
            strict: true,
            ...(input.signal ? { signal: input.signal } : {}),
          }),
        ]),
      this.store.load(input.changeId, input.approvalPhase ?? 'design', input.decisionRunId),
    ]);
    return { manifest, validation, current };
  }

  /** Observe a pending proposal without creating a request or changing approval state. */
  async assertCurrentProposal(
    changeId: string,
    approvalPhase: 'open' | 'design',
    requestId: string,
    proposalHash: string,
    changeBranch?: PlanningBranch,
    signal?: AbortSignal,
    runId?: string,
  ): Promise<{
    approval: SpecificationApprovalState;
    validation: Pick<SpecificationValidation, 'provider' | 'validationDigest'>;
    reused?: boolean;
  }> {
    const spec = this.ctx.specification;
    if (!changeBranch && approvalPhase === 'design' && spec.canReuseProposal) {
      const saved = await this.store.load(changeId, approvalPhase, runId);
      if (
        saved &&
        saved.snapshot.changeId === changeId &&
        saved.decisionRequest.requestId === requestId &&
        saved.decisionRequest.proposalHash === proposalHash &&
        (await spec.canReuseProposal(saved.snapshot, signal))
      ) {
        assertSpecificationApprovalState(saved);
        return {
          approval: saved,
          validation: {
            provider: saved.snapshot.provider,
            validationDigest: saved.snapshot.validationDigest,
          },
          reused: true,
        };
      }
    }
    const { manifest, validation, current } = await this.collect({
      changeId,
      approvalPhase,
      ...(runId ? { decisionRunId: runId } : {}),
    }).catch((error: unknown) => {
      throw Object.assign(
        new Error('Planning authority is unavailable during proposal revalidation', {
          cause: error,
        }),
        { code: 'runtime.planning-observation-unavailable' },
      );
    });
    if (
      !current ||
      current.decisionRequest.requestId !== requestId ||
      current.decisionRequest.proposalHash !== proposalHash
    )
      throw new Error('Human Decision proposal is stale or unavailable');
    if (!manifest.change.planningComplete || !validation.valid || !validation.strict)
      throw Object.assign(
        new Error('Human Decision requires complete, strictly valid planning artifacts'),
        { code: 'runtime.shape-changed' },
      );
    const snapshot = createPlanningSnapshot({
      change: manifest.change,
      validation,
      schema: manifest.schema,
      specificationRoot: manifest.specificationRoot,
      changeBranch: changeBranch ?? current.snapshot.changeBranch,
      planningManifest: manifest,
      approvalPhase,
      ...(current.snapshot.buildStrategyDigest
        ? { buildStrategyDigest: current.snapshot.buildStrategyDigest }
        : {}),
    });
    if (snapshot.digest !== current.snapshot.digest)
      throw Object.assign(new Error('Human Decision planning or Provider identity drifted'), {
        code: 'runtime.shape-changed',
      });
    return { approval: current, validation };
  }

  async decide(input: {
    changeId: string;
    approvalPhase?: 'open' | 'design';
    response: SpecificationApprovalDecisionResponse;
    actor: SpecificationApprovalActor;
    now?: () => Date;
    recordedViaRunId?: string;
    isolation?: ExecutionIsolation;
    interaction?: HumanDecisionInteraction;
  }): Promise<SpecificationApprovalState> {
    const current = await this.store.load(
      input.changeId,
      input.approvalPhase ?? 'design',
      input.recordedViaRunId,
    );
    if (!current) throw new Error(`Specification approval does not exist: ${input.changeId}`);
    const documentBaseline =
      current.approvalPhase === 'open' && input.response.decision === 'approve' && !current.decision
        ? (await this.reviewDocuments(current.snapshot)).map(({ path, digest }) => ({
            path,
            digest,
          }))
        : undefined;
    let next = recordSpecificationApprovalDecision({
      ...(documentBaseline ? { documentBaseline } : {}),
      state: current,
      response: input.response,
      actor: input.actor,
      timestamp: (input.now ?? (() => new Date()))().toISOString(),
      ...(input.recordedViaRunId ? { recordedViaRunId: input.recordedViaRunId } : {}),
      ...(input.isolation ? { isolation: input.isolation } : {}),
      ...(input.interaction ? { interaction: input.interaction } : {}),
    });
    try {
      await this.store.commit(next, current.stateVersion);
    } catch (error) {
      const latest = await this.store.load(
        input.changeId,
        input.approvalPhase ?? 'design',
        input.recordedViaRunId,
      );
      if (
        !latest ||
        latest.decision?.requestId !== next.decision?.requestId ||
        latest.decision?.proposalHash !== next.decision?.proposalHash ||
        latest.decision?.decision !== next.decision?.decision ||
        latest.decision?.actorId !== next.decision?.actorId ||
        latest.decision?.source !== next.decision?.source
      ) {
        throw error;
      }
      next = latest;
    }
    return next;
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    specificationPlanning: SpecificationPlanning;
  }
}
