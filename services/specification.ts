import { createHash } from 'node:crypto';

import { Service, type Context } from '@deepseek-ai/cordis';

import type {
  ArchiveRecoveryEvidence,
  SpecificationChange,
  CompleteSpecificationTaskInput,
  CompleteSpecificationTaskResult,
  SpecificationClosurePlan,
  SpecificationClosureResult,
  SpecificationProviderIdentity,
  SpecificationSchemaInstructions,
  SpecificationPlanningContext,
  SpecificationTaskSet,
  SpecificationPlanningManifest,
  SpecificationPlanningGuidance,
  PlanningSpecificationRoot,
  SpecificationValidation,
  SpecificationFollowUpChange,
  SpecificationFollowUpChangeInput,
  SpecificationPhaseContext,
  SpecificationEvidenceProjection,
  PlanningArtifactSnapshot,
  PlanningReviewDocument,
  PlanningSnapshot,
} from '../domains/specification/types.js';
import { createSpecificationPlanningManifest } from '../domains/specification/planning-manifest.js';
import { createSpecificationPlanningGuidance } from '../domains/specification/planning-guidance.js';
import { canonicalJson } from '../domains/workflow-contract/canonical.js';
import { assertPlanningArtifacts } from '../domains/specification/artifacts.js';

export interface CreateSpecificationChangeInput {
  changeId: string;
  localPreset?: string;
  signal?: AbortSignal;
}

/** Advisory only. These instructions cannot supply results for required team checks. */
export interface SpecificationLifecycleAction {
  id: string;
  mode: 'suggest' | 'auto';
  instructions: string;
}

export type SpecificationRoot = PlanningSpecificationRoot;

export function specificationPhaseArtifacts(
  phase: SpecificationPhaseContext['phase'],
  artifacts: SpecificationPlanningContext['artifacts'],
  schemaName = 'spec-driven',
): SpecificationPlanningContext['artifacts'] {
  assertPlanningArtifacts(schemaName, artifacts);
  if (phase === 'build') return artifacts.filter(({ id }) => id === 'tasks');
  if (phase === 'verify') return artifacts.filter(({ id }) => id === 'specs' || id === 'tasks');
  return artifacts;
}

export function createSpecificationPhaseContext(input: {
  phase: SpecificationPhaseContext['phase'];
  provider: SpecificationProviderIdentity;
  artifacts: SpecificationPlanningContext['artifacts'];
}): SpecificationPhaseContext {
  const allowedOperations: SpecificationPhaseContext['allowedOperations'] =
    input.phase === 'open'
      ? ['inspect-change', 'write-planning-artifact']
      : input.phase === 'design' || input.phase === 'shape'
        ? ['inspect-change', 'write-planning-artifact', 'validate-strict']
        : input.phase === 'build'
          ? ['inspect-change', 'read-tasks', 'complete-task-from-receipt']
          : input.phase === 'verify'
            ? ['inspect-change', 'validate-strict', 'read-tasks']
            : ['inspect-change', 'validate-strict', 'prepare-closure', 'close-change'];
  const stable = {
    schemaVersion: 1 as const,
    phase: input.phase,
    provider: structuredClone(input.provider),
    instruction: `Use only the ${input.provider.id} Specification Provider operations allowed for ${input.phase}; Runtime validators own completion.`,
    allowedOperations,
    artifacts: structuredClone(input.artifacts),
  };
  return {
    ...stable,
    digest: `sha256:${createHash('sha256').update(canonicalJson(stable)).digest('hex')}`,
  };
}

export interface PrepareSpecificationClosureInput {
  expectedSourceOid?: string;
  changeId: string;
  mergeFactsDigest: `sha256:${string}`;
  targetBaselineDigest: `sha256:${string}`;
  signal?: AbortSignal;
}

export interface SpecificationWorkspace {
  createChange?(input: CreateSpecificationChangeInput): Promise<SpecificationPlanningContext>;
  lifecycleActions?(
    changeId: string,
    hook: string,
    signal?: AbortSignal,
  ): Promise<SpecificationLifecycleAction[]>;
  identity(): SpecificationProviderIdentity;
  root(): SpecificationRoot;
  verifyRoot(signal?: AbortSignal): Promise<SpecificationRoot>;
  planningInstructions(
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationSchemaInstructions>;
  planningContext(changeId: string, signal?: AbortSignal): Promise<SpecificationPlanningContext>;
  phaseContext(
    phase: SpecificationPhaseContext['phase'],
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationPhaseContext>;
  planningManifest(changeId: string, signal?: AbortSignal): Promise<SpecificationPlanningManifest>;
  evidenceProjection(
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationEvidenceProjection>;
  closureExecutionStarted(changeId: string): Promise<boolean>;
  planningGuidance(changeId: string, signal?: AbortSignal): Promise<SpecificationPlanningGuidance>;
  tasks(changeId: string, signal?: AbortSignal): Promise<SpecificationTaskSet>;
  completeTask(input: CompleteSpecificationTaskInput): Promise<CompleteSpecificationTaskResult>;
  inspect(changeId: string, signal?: AbortSignal): Promise<SpecificationChange>;
  validate(
    changeId: string,
    options?: { strict?: boolean; signal?: AbortSignal },
  ): Promise<SpecificationValidation>;
  prepareClosure(input: PrepareSpecificationClosureInput): Promise<SpecificationClosurePlan>;
  close(plan: SpecificationClosurePlan, signal?: AbortSignal): Promise<SpecificationClosureResult>;
  openFollowUp(input: SpecificationFollowUpChangeInput): Promise<SpecificationFollowUpChange>;
}

export abstract class Specification extends Service implements SpecificationWorkspace {
  constructor(context: Context) {
    super(context, 'specification');
  }

  abstract identity(): SpecificationProviderIdentity;
  createChange(input: CreateSpecificationChangeInput): Promise<SpecificationPlanningContext> {
    return Promise.reject(new Error(`Specification Provider cannot create ${input.changeId}`));
  }
  lifecycleActions?(
    changeId: string,
    hook: string,
    signal?: AbortSignal,
  ): Promise<SpecificationLifecycleAction[]>;
  root(): SpecificationRoot {
    throw new Error(`Specification provider ${this.identity().id} has no configured root`);
  }
  verifyRoot(signal?: AbortSignal): Promise<SpecificationRoot> {
    void signal;
    return Promise.reject(
      new Error(`Specification provider ${this.identity().id} cannot verify its root`),
    );
  }
  activeChanges(signal?: AbortSignal): Promise<readonly string[]> {
    void signal;
    return Promise.reject(new Error('Specification Provider cannot list active changes'));
  }
  planningInstructions(
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationSchemaInstructions> {
    void changeId;
    void signal;
    return Promise.reject(
      new Error(`Specification provider ${this.identity().id} has no planning instructions`),
    );
  }
  planningContext(changeId: string, signal?: AbortSignal): Promise<SpecificationPlanningContext> {
    void changeId;
    void signal;
    return Promise.reject(
      new Error(`Specification provider ${this.identity().id} has no planning context`),
    );
  }
  async phaseContext(
    phase: SpecificationPhaseContext['phase'],
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationPhaseContext> {
    const planning = await this.planningContext(changeId, signal);
    const artifacts = specificationPhaseArtifacts(phase, planning.artifacts, planning.schemaName);
    return createSpecificationPhaseContext({ phase, provider: this.identity(), artifacts });
  }
  tasks(changeId: string, signal?: AbortSignal): Promise<SpecificationTaskSet> {
    void changeId;
    void signal;
    return Promise.reject(
      new Error(`Specification provider ${this.identity().id} cannot read planning tasks`),
    );
  }
  evidenceProjection(
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationEvidenceProjection> {
    void changeId;
    void signal;
    return Promise.reject(
      new Error(`Specification provider ${this.identity().id} has no Evidence projection`),
    );
  }
  reviewDocuments(
    changeId: string,
    artifacts: readonly PlanningArtifactSnapshot[],
  ): Promise<PlanningReviewDocument[]> {
    void artifacts;
    return Promise.reject(
      new Error(
        `Specification provider ${this.identity().id} cannot present review documents for ${changeId}`,
      ),
    );
  }
  provePublishedArchive?(
    changeId: string,
    base: string,
    head: string,
    remote: string,
    branch: string,
    evidence: ArchiveRecoveryEvidence,
  ): Promise<{
    archiveId: string;
    changedFiles: string[];
    checkoutHead: string;
    sourceHead: string;
  }>;

  closureExecutionStarted(changeId: string): Promise<boolean> {
    return Promise.reject(
      new Error(
        `Specification provider ${this.identity().id} cannot inspect closure execution for ${changeId}`,
      ),
    );
  }
  completeTask(input: CompleteSpecificationTaskInput): Promise<CompleteSpecificationTaskResult> {
    void input;
    return Promise.reject(
      new Error(`Specification provider ${this.identity().id} cannot project Task completion`),
    );
  }
  observePlanning?(
    changeId: string,
    signal?: AbortSignal,
  ): Promise<[SpecificationPlanningManifest, SpecificationValidation]>;
  async planningManifest(
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationPlanningManifest> {
    const [change, specificationRoot, schema] = await Promise.all([
      this.inspect(changeId, signal),
      this.verifyRoot(signal),
      this.planningInstructions(changeId, signal),
    ]);
    return createSpecificationPlanningManifest({ change, specificationRoot, schema });
  }
  async planningGuidance(
    changeId: string,
    signal?: AbortSignal,
  ): Promise<SpecificationPlanningGuidance> {
    return createSpecificationPlanningGuidance(await this.planningInstructions(changeId, signal));
  }
  canReuseProposal?(snapshot: PlanningSnapshot, signal?: AbortSignal): Promise<boolean>;
  matchesApprovedPlan?(snapshot: PlanningSnapshot, signal?: AbortSignal): Promise<boolean>;
  abstract inspect(changeId: string, signal?: AbortSignal): Promise<SpecificationChange>;
  abstract validate(
    changeId: string,
    options?: { strict?: boolean; signal?: AbortSignal },
  ): Promise<SpecificationValidation>;
  archiveLocal?(input: {
    runId: string;
    changeId: string;
    reviewId: string;
    sourceOid: string;
    approval: PlanningSnapshot;
    signal?: AbortSignal;
    checkWorkspace: (pendingPaths: readonly string[]) => Promise<void>;
  }): Promise<{
    archiveId: string;
    changedFiles: readonly string[];
    clearCheckpoint?: () => Promise<void>;
  }>;
  closeReviewed?(
    input: PrepareSpecificationClosureInput,
    approval: PlanningSnapshot,
  ): Promise<SpecificationClosureResult>;
  abstract prepareClosure(
    input: PrepareSpecificationClosureInput,
  ): Promise<SpecificationClosurePlan>;
  abstract close(
    plan: SpecificationClosurePlan,
    signal?: AbortSignal,
  ): Promise<SpecificationClosureResult>;
  openFollowUp(input: SpecificationFollowUpChangeInput): Promise<SpecificationFollowUpChange> {
    return Promise.reject(
      new Error(
        `Specification provider ${this.identity().id} cannot open follow-up ${input.changeId}`,
      ),
    );
  }

  atWorkspace(workspaceRoot: string): SpecificationWorkspace {
    throw new Error(
      `Specification provider ${this.identity().id} cannot bind workspace: ${workspaceRoot}`,
    );
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    specification: Specification;
  }
}
