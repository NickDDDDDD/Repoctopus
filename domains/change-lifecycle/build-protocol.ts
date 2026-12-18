import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import type { RuntimeIdentityKind } from '../runtime/identity.js';
import { canonicalJson } from '../workflow-contract/canonical.js';
import { type EvidenceDependencyRecord } from '../evidence/dependencies.js';
import { type VerifyRepair } from './verify-repair.js';

export type Digest = `sha256:${string}`;
export type ExecutionIsolation = 'current' | 'branch' | 'worktree';
export type BuildExecutionMode = 'autonomous' | 'subagent-driven-development';
export type BuildTddMode = 'tdd' | 'direct';
export type BuildReviewMode = 'standard';
export type BuildActionKind = 'configure' | 'plan' | 'plan-evidence' | 'execute' | 'check';

const ISOLATIONS = new Set<ExecutionIsolation>(['current', 'branch', 'worktree']);
const SHA256 = /^sha256:[a-f0-9]{64}$/u;
const GIT_HEAD = /^[a-f0-9]{40,64}$/u;
const MAX_ITEMS = 256;
const MAX_TEXT = 512;

function digest(value: unknown): Digest {
  return `sha256:${createHash('sha256').update(canonicalJson(value)).digest('hex')}`;
}

function text(value: string, label: string, maximum = MAX_TEXT): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new Error(`${label} must contain 1-${maximum} characters`);
  }
  return normalized;
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

export interface ExecutionWorkspaceIntent {
  schemaVersion: 2;
  workspaceId: string;
  changeId: string;
  isolation: ExecutionIsolation;
  semanticDigest: Digest;
  intentId: string;
}

export interface ExecutionRepositoryBinding {
  repositoryId: string;
  checkoutPath: string;
  branch: string;
  head: string;
  worktreeId: string | null;
  workspaceOwned: boolean;
}

export interface ExecutionWorkspaceBinding {
  schemaVersion: 1;
  intentDigest: Digest;
  isolation: ExecutionIsolation;
  repositories: readonly ExecutionRepositoryBinding[];
  semanticDigest: Digest;
  localDigest: Digest;
  stateDigest: Digest;
  bindingId: string;
}

export function createExecutionWorkspaceIntent(input: {
  workspaceId: string;
  changeId: string;
  isolation: ExecutionIsolation;
}): ExecutionWorkspaceIntent {
  if (!ISOLATIONS.has(input.isolation)) throw new Error('Unsupported execution isolation');
  const stable = {
    schemaVersion: 2 as const,
    workspaceId: text(input.workspaceId, 'Workspace identity'),
    changeId: text(input.changeId, 'Change identity'),
    isolation: input.isolation,
  };
  const semanticDigest = digest(stable);
  return deepFreeze({
    ...stable,
    semanticDigest,
    intentId: `workspace-intent:${semanticDigest.slice(-24)}`,
  });
}

export function createExecutionWorkspaceBinding(input: {
  intent: ExecutionWorkspaceIntent;
  repositories: readonly ExecutionRepositoryBinding[];
}): ExecutionWorkspaceBinding {
  if (!SHA256.test(input.intent.semanticDigest))
    throw new Error('Workspace intent digest is invalid');
  if (input.repositories.length === 0 || input.repositories.length > MAX_ITEMS) {
    throw new Error('Execution workspace binding requires bounded repositories');
  }
  const repositories = input.repositories
    .map((entry) => ({
      repositoryId: text(entry.repositoryId, 'Repository identity'),
      checkoutPath: text(entry.checkoutPath, 'Checkout path', 4096),
      branch: text(entry.branch, 'Repository branch'),
      head: text(entry.head, 'Repository head'),
      worktreeId: entry.worktreeId?.trim() || null,
      workspaceOwned: entry.workspaceOwned,
    }))
    .sort((left, right) => left.repositoryId.localeCompare(right.repositoryId));
  if (new Set(repositories.map((entry) => entry.repositoryId)).size !== repositories.length) {
    throw new Error('Execution workspace binding contains duplicate repositories');
  }
  for (const repository of repositories) {
    if (!isAbsolute(repository.checkoutPath)) throw new Error('Checkout path must be absolute');
    if (!GIT_HEAD.test(repository.head)) throw new Error('Repository head must be a Git object id');
    if (!repository.workspaceOwned) throw new Error('Repository checkout is not Workspace-owned');
    if (input.intent.isolation === 'worktree' && !repository.worktreeId) {
      throw new Error('Worktree isolation requires worktree ownership facts');
    }
    if (input.intent.isolation === 'current' && repository.worktreeId) {
      throw new Error('Current isolation cannot claim a linked worktree');
    }
  }
  const portable = {
    schemaVersion: 1 as const,
    intentDigest: input.intent.semanticDigest,
    isolation: input.intent.isolation,
    repositories: repositories.map((repository) => ({
      repositoryId: repository.repositoryId,
      branch: repository.branch,
      worktreeId: repository.worktreeId,
      workspaceOwned: repository.workspaceOwned,
    })),
  };
  const semanticDigest = digest(portable);
  const localDigest = digest({
    ...portable,
    repositories: repositories.map((repository) => ({
      repositoryId: repository.repositoryId,
      checkoutPath: repository.checkoutPath,
      branch: repository.branch,
      worktreeId: repository.worktreeId,
      workspaceOwned: repository.workspaceOwned,
    })),
  });
  const stateDigest = digest({ ...portable, repositories });
  return deepFreeze({
    ...portable,
    repositories,
    semanticDigest,
    localDigest,
    stateDigest,
    bindingId: `workspace-binding:${semanticDigest.slice(-24)}`,
  });
}

/**
 * Stable, human-reviewable Build choices. Machine observations deliberately do
 * not belong here: changing Runner, checkout path or HEAD must not invalidate a
 * decision that still means the same thing to the team.
 */
export interface BuildStrategy {
  schemaVersion: 1;
  strategyId: string;
  revision: number;
  executionMode: BuildExecutionMode;
  tddMode: BuildTddMode;
  reviewMode: BuildReviewMode;
  isolationIntent: ExecutionIsolation;
  semanticDigest: Digest;
}

export interface ExecutionBindingRepository {
  repositoryId: string;
  branchRef: string;
  headRevision: string;
  isolation: ExecutionIsolation;
  workspaceOwnerId: string;
  worktreeId: string | null;
}

/**
 * Portable execution observation. Local absolute paths are held behind the
 * opaque localOverlayRef and are never copied into this value.
 */
export interface ExecutionBinding {
  schemaVersion: 3;
  bindingId: string;
  revision: number;
  strategyDigest: Digest;
  coordinatorHostId: string;
  repositories: readonly ExecutionBindingRepository[];
  semanticDigest: Digest;
  stateDigest: Digest;
  localOverlayRef: string;
}

export interface BuildWorkspaceCheckpointRepository {
  repositoryId: string;
  branchRef: string;
  headRevision: string;
  externalInputHead?: string;
  // Applies only to this exact source HEAD. Never infer an MR identity from Git ancestry.
  integratedTarget?: {
    remote: string;
    remoteIdentity: string;
    targetBranch: string;
    remoteOid: string;
  };
}

/**
 * Runtime-owned progress through the bound workspace. Unlike ExecutionBinding,
 * this value advances after an accepted package and contains no local paths or
 * Host-provided repository assertions.
 */
export interface BuildWorkspaceCheckpoint {
  schemaVersion: 1;
  revision: number;
  repositories: readonly BuildWorkspaceCheckpointRepository[];
  digest: Digest;
}

export type BuildWorkspaceHeadRelation = 'unchanged' | 'fast-forward' | 'non-fast-forward';
export type BuildWorkspaceProgressRejection =
  | 'unauthorized-head-change'
  | 'non-fast-forward'
  | 'identity-drift'
  | 'observation-failed';

export interface WorkPackageWriteScope {
  repositoryId: string;
  paths: readonly string[];
}

export type WorkPackageSideEffectClass =
  | 'process'
  | 'repository-write'
  | 'git-publish'
  | 'platform-mutation';

export type WorkPackageEvidenceRequirement =
  | 'acceptance'
  | 'implementation'
  | 'red'
  | 'green'
  | 'test'
  | 'regression';

export interface WorkPackageCompletionContract {
  schemaVersion: 1;
  behaviorSlice: string;
  requiredEvidence: readonly WorkPackageEvidenceRequirement[];
}

export interface WorkPackageCandidate {
  packageKey: string;
  taskIds: readonly string[];
  repositoryIds: readonly string[];
  writeScopes: readonly WorkPackageWriteScope[];
  acceptanceRefs: readonly string[];
  expectedOutcomes: readonly string[];
  validatorProfile: string;
  dependsOn: readonly string[];
  sideEffectClass: WorkPackageSideEffectClass;
  completionContract: WorkPackageCompletionContract;
}

export interface WorkPackage {
  schemaVersion: 1;
  packageId: string;
  packageKey: string;
  taskIds: readonly string[];
  repositoryIds: readonly string[];
  writeScopes: readonly WorkPackageWriteScope[];
  acceptanceRefs: readonly string[];
  expectedOutcomes: readonly string[];
  validatorProfile: string;
  dependsOn: readonly string[];
  sideEffectClass: WorkPackageSideEffectClass;
  completionContract: WorkPackageCompletionContract;
  digest: Digest;
}

export interface BuildPlan {
  schemaVersion: 1;
  runId: string;
  planId: string;
  revision: number;
  strategyId: string;
  strategyDigest: Digest;
  bindingId: string;
  bindingStateDigest: Digest;
  planningDigest: Digest;
  taskSetDigest: Digest;
  packages: readonly WorkPackage[];
  digest: Digest;
}

export interface BuildPlanValidation {
  accepted: boolean;
  diagnostics: readonly string[];
  findings: readonly BuildPlanFinding[];
  protectedBranchFindings: readonly {
    repositoryId: string;
    branch: string;
  }[];
  protectedBranchPolicyDigest: Digest;
  inputDigest: Digest;
}

export type BuildPlanFindingCode =
  | 'package-outcome-missing'
  | 'package-validator-unsupported'
  | 'package-acceptance-incomplete'
  | 'package-evidence-incomplete'
  | 'tdd-slice-split';

export interface BuildPlanFinding {
  code: BuildPlanFindingCode;
  authority: 'plan';
  packageIds: readonly string[];
  behaviorSlice: string | null;
  message: string;
}

export interface BuildPlanAuthorizationEnvelope {
  schemaVersion: 1;
  taskIds: readonly string[];
  repositoryIds: readonly string[];
  writeScopes: readonly string[];
  riskLevel: BuildPlanRisk['level'];
  sideEffectClasses: readonly WorkPackageSideEffectClass[];
  digest: Digest;
}

export type BuildPlanAuthorizationExpansion = 'repository' | 'write-scope' | 'risk' | 'side-effect';

export interface BuildProtocolState {
  schemaVersion: 3;
  runId: string;
  planningDigest: Digest;
  strategy: BuildStrategy;
  binding: ExecutionBinding | null;
  bindingHistory: readonly ExecutionBinding[];
  workspaceCheckpoint: BuildWorkspaceCheckpoint | null;
  currentAction: BuildActionKind | null;
  status: 'active' | 'ready-for-verify' | 'suspended-for-design';
  actionAttempt: number;
  plans: readonly BuildPlan[];
  plan: BuildPlan | null;
  planEvidence: PlanEvidence | null;
  packageCompletions: readonly PackageCompletionEvidence[];
  readInputRevalidations?: readonly PackageCompletionEvidence[];
  checkEvidence: BuildCheckEvidence | null;
  invalidations: readonly BuildInvalidation[];
  verifyRepair: VerifyRepair | null;
  authorizationEnvelope: BuildPlanAuthorizationEnvelope | null;
  suspension: BuildProtocolSuspension | null;
  revision: number;
}

export interface BuildProtocolSuspension {
  schemaVersion: 1;
  supersededPlanningDigest: Digest;
  observedPlanningDigest: Digest;
  reasonCode: string;
  invalidatedIdentities: readonly RuntimeIdentityKind[];
}

export type BuildProtocolObservation =
  | { kind: 'binding-accepted'; binding: ExecutionBinding }
  | { kind: 'binding-revalidation-required'; reasonCode: string }
  | {
      kind: 'plan-accepted';
      plan: BuildPlan;
      workspaceCheckpoint: BuildWorkspaceCheckpoint;
      retentionInvalidation?: BuildInvalidation;
    }
  | {
      kind: 'plan-evidence-accepted';
      evidence: PlanEvidence;
      approvedAuthorizationEnvelopeDigest?: Digest;
    }
  | { kind: 'plan-rejected' }
  | { kind: 'runtime-output-cleanup-observed'; workspaceCheckpoint: BuildWorkspaceCheckpoint }
  | {
      kind: 'build-read-inputs-reobserved';
      workspaceCheckpoint: BuildWorkspaceCheckpoint;
      invalidation: BuildInvalidation;
    }
  | {
      kind: 'package-completed';
      completion: PackageCompletionEvidence;
      workspaceCheckpoint: BuildWorkspaceCheckpoint;
      retentionInvalidation?: BuildInvalidation;
    }
  | { kind: 'check-accepted'; evidence: BuildCheckEvidence }
  | {
      kind: 'revision-required';
      invalidation: BuildInvalidation;
      verifyRepair?: VerifyRepair;
    }
  | { kind: 'retry'; action: BuildActionKind };

export interface PlanEvidence {
  schemaVersion: 2;
  evidenceId: string;
  planDigest: Digest;
  strategyDigest: Digest;
  bindingId: string;
  bindingStateDigest: Digest;
  taskSetDigest: Digest;
  compositionCheckpointDigest: Digest;
  reportOwnerId: string;
  repositoryIds: readonly string[];
  taskIds: readonly string[];
  acceptanceRefs: readonly string[];
  validatorProfiles: readonly string[];
  writeScopeDigest: Digest;
  dependencyDigest: Digest;
  reviewMode: BuildReviewMode;
  validationDigest: Digest;
  risk: BuildPlanRisk;
  riskDecisionDigest: Digest;
  authorizationEnvelope: BuildPlanAuthorizationEnvelope;
  accepted: true;
  dependencies: EvidenceDependencyRecord;
}

export interface BuildPlanRisk {
  level: 'low' | 'high';
  reasons: readonly ('cross-repository-package' | 'cross-repository-order')[];
  digest: Digest;
}

export interface PackageCompletionEvidence {
  schemaVersion: 1;
  completionId: string;
  packageId: string;
  packageDigest: Digest;
  executionId: string;
  acceptanceEvidenceIds: readonly string[];
  testEvidenceIds: readonly string[];
  tddEvidence: {
    redEvidenceId: string;
    greenEvidenceId: string;
    regressionEvidenceId: string;
  } | null;
  workspaceCheckpointDigest: Digest;
  implementationDigest: Digest;
  digest: Digest;
}

export type BuildFindingClassification =
  | 'implementation'
  | 'planning'
  | 'evidence-infrastructure'
  | 'unknown';

export interface BuildFinding {
  findingId: string;
  classification: BuildFindingClassification;
  blocking: boolean;
  requirementRefs: readonly string[];
  taskIds: readonly string[];
  packageIds: readonly string[];
  summary: string;
}

export interface BuildInvalidation {
  schemaVersion: 1;
  invalidationId: string;
  source: 'build-check' | 'verify' | 'workspace-input';
  planDigest: Digest;
  classification: BuildFindingClassification;
  affectedPackageIds: readonly string[];
  retainedCompletionIds: readonly string[];
  reason: string;
  digest: Digest;
}

export interface BuildCheckEvidence {
  schemaVersion: 2;
  evidenceId: string;
  strategyDigest: Digest;
  bindingStateDigest: Digest;
  planDigest: Digest;
  workspaceCheckpointDigest: Digest;
  implementationDigest: Digest;
  completedPackageIds: readonly string[];
  acceptedTaskIds: readonly string[];
  testEvidenceIds: readonly string[];
  review: { mode: 'standard'; implementationExecutionId: string; reviewerExecutionId: string };
  findings: readonly BuildFinding[];
  accepted: boolean;
  digest: Digest;
  dependencies: EvidenceDependencyRecord;
}
