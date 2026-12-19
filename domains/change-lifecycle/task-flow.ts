import type { ArchiveChangeMetrics } from '../telemetry/archive-change-metrics.js';
import { assertCandidateChecks, type TaskCandidate } from './task-acceptance.js';
import { approvedAcceptanceSet } from './acceptance-coverage.js';
import { evidenceInputDigest } from '../evidence/input-snapshot.js';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../workflow-contract/canonical.js';
import { isProtectedBranch } from '../delivery/branch-policy.js';
import type { SpecificationTask } from '../specification/types.js';
import { assertSpecificationTaskAcceptance } from '../specification/tasks.js';
import type { ExecutionWorkspaceBinding, ExecutionWorkspaceIntent } from './build-protocol.js';
import type {
  ChangeLifecycleSnapshot,
  ChangeLifecycleState,
  WorkDescriptor,
  RunStatus,
  ChangePhase,
} from './transition.js';
import { assertVerificationBinding, type HostReviewInput } from './verification-input.js';

type Digest = `sha256:${string}`;
export interface RepositoryRole {
  repositoryId: string;
  role: 'implementation' | 'requirements' | 'reference';
}
export interface TaskScope {
  requireIndependentReview?: boolean;
  repositories: readonly RepositoryRole[];
  constraints: readonly string[];
}
export interface ShapeScope extends TaskScope {
  intent: ExecutionWorkspaceIntent;
  binding: Pick<ExecutionWorkspaceBinding, 'intentDigest' | 'localDigest'> & {
    repositories: readonly { repositoryId: string; head: string; branch: string }[];
  };
  digest: Digest;
}

export function createShapeScope(
  input: Omit<ShapeScope, 'digest' | 'repositories'> & { repositories?: readonly RepositoryRole[] },
  protectedBranches: readonly string[],
  workspaceId?: string,
): ShapeScope {
  const { intent, binding, constraints } = input;
  if (
    (input.requireIndependentReview !== undefined &&
      typeof input.requireIndependentReview !== 'boolean') ||
    binding.intentDigest !== intent.semanticDigest ||
    !Array.isArray(input.constraints) ||
    constraints.some((value) => typeof value !== 'string' || !value.trim())
  )
    throw new Error('Invalid Shape isolation or constraints');
  const roles = new Map<string, RepositoryRole['role']>();
  if (input.repositories === undefined && binding.repositories.length !== 1)
    throw new Error('Specify repository roles for a multi-repository Shape');
  for (const { repositoryId, role } of input.repositories ?? []) {
    if (
      roles.has(repositoryId) ||
      !binding.repositories.some((r) => r.repositoryId === repositoryId)
    )
      throw new Error('Expected a unique registered repository: ' + repositoryId);
    if (
      !['implementation', 'requirements', 'reference'].includes(role) ||
      (role === 'requirements' && workspaceId !== undefined && repositoryId !== workspaceId) ||
      (role === 'reference' && repositoryId === workspaceId)
    )
      throw new Error('Invalid repository role for ' + repositoryId);
    roles.set(repositoryId, role);
  }
  const repositories = binding.repositories.map(({ repositoryId, branch }): RepositoryRole => {
    const role =
      roles.get(repositoryId) ??
      (input.repositories === undefined
        ? 'implementation'
        : repositoryId === workspaceId
          ? 'requirements'
          : 'reference');
    if (role !== 'reference' && isProtectedBranch(branch, protectedBranches))
      throw new Error('Shape cannot authorize writes on protected branch ' + branch);
    return { repositoryId, role };
  });
  // Keep local checkout paths out of the portable lifecycle and trajectory.
  const stable = {
    intent,
    binding: {
      intentDigest: binding.intentDigest,
      localDigest: binding.localDigest,
      repositories: binding.repositories.map(({ repositoryId, branch, head }) => ({
        repositoryId,
        branch,
        head,
      })),
    },
    repositories,
    constraints,
    ...(input.requireIndependentReview ? { requireIndependentReview: true } : {}),
  };
  const digest: Digest = `sha256:${createHash('sha256').update(canonicalJson(stable)).digest('hex')}`;
  return structuredClone({ ...stable, digest });
}

interface Proposal {
  requestId: string;
  proposalDigest: Digest;
  inputDigest: Digest;
}
export type { TaskCandidate } from './task-acceptance.js';
export type TaskObservation =
  | {
      kind: 'tasks-archived';
      expectedRevision: number;
      reviewId: string;
      archiveId: string;
      changedFiles: readonly string[];
      archiveMetrics: ArchiveChangeMetrics;
    }
  | (Proposal & {
      kind: 'shape-proposed';
      expectedRevision: number;
      scope: ShapeScope;
      tasks: readonly SpecificationTask[];
    })
  | (Proposal & {
      kind: 'shape-approved';
      evidenceIds: readonly string[];
      implementationBases?: TaskCandidate['commits'];
    })
  | { kind: 'shape-revision'; expectedRevision: number; reason: string }
  | {
      kind: 'tasks-submitted';
      expectedRevision: number;
      candidate: TaskCandidate;
      work: WorkDescriptor;
      verificationInput: HostReviewInput;
    }
  | {
      kind: 'tasks-reviewed';
      expectedRevision: number;
      inputDigest: Digest;
      workId: string;
      review: NonNullable<ChangeLifecycleState['hostReview']>;
    }
  | {
      kind: 'tasks-rework';
      expectedRevision: number;
      reason: string;
      attemptId?: string;
      affectedTaskIds?: readonly string[];
    };

export function completedTasks(tasks: readonly SpecificationTask[], candidate: TaskCandidate) {
  if (
    !Array.isArray(candidate.taskIds) ||
    candidate.taskIds.length !== tasks.length ||
    tasks.some((task) => !candidate.taskIds.includes(task.taskId))
  )
    throw new Error('Candidate must cover each approved Task exactly once');
  return tasks.map((task) => ({
    ...task,
    status: 'completed' as const,
    completion: task.completion ?? { source: 'imported-claim' as const },
  }));
}

/** The candidate records completion. A checkbox alone never proves acceptance. */
export function assertTaskProjection(
  lifecycle: ChangeLifecycleState,
  official: readonly SpecificationTask[],
) {
  const approved = lifecycle.tasks ?? [];
  const byId = new Map(official.map((task) => [task.taskId, task]));
  if (byId.size !== official.length || official.length !== approved.length)
    throw new Error('Official Tasks do not match the approved set');
  for (const accepted of approved) {
    const task = byId.get(accepted.taskId);
    if (!task || task.taskRevision !== accepted.taskRevision)
      throw new Error('Official Task revision changed: ' + accepted.taskId);
    if (lifecycle.protocol === 'tasks-v1') {
      if (
        lifecycle.phase !== 'build' &&
        (!lifecycle.candidate?.taskIds.includes(task.taskId) || accepted.status !== 'completed')
      )
        throw new Error('Missing candidate completion for ' + task.taskId);
      continue;
    }
    if (
      task.status !== accepted.status ||
      (task.status === 'completed' &&
        (task.completion?.source !== 'runtime-work' ||
          accepted.completion?.source !== 'runtime-work' ||
          task.completion.workId !== accepted.completion.workId))
    )
      throw new Error('Official Task completion is not backed by the current Run accepted facts');
  }
}

/** Read-only peers remain bound to the registered checkout, not to a particular revision. */
export function candidateRepositories(
  scope: ShapeScope,
  binding: ExecutionWorkspaceBinding,
  workspaceId?: string,
) {
  return binding.repositories.filter(
    (repo) =>
      repo.repositoryId === workspaceId ||
      scope.repositories.some(
        (w) => w.repositoryId === repo.repositoryId && w.role !== 'reference',
      ),
  );
}

export function assertCandidateHeads(
  scope: ShapeScope,
  candidate: TaskCandidate,
  binding: ExecutionWorkspaceBinding,
  workspaceId?: string,
) {
  if (binding.localDigest !== scope.binding.localDigest)
    throw new Error('Candidate changed the approved checkout, branch or isolation');
  const relevant = candidateRepositories(scope, binding, workspaceId);
  const commits: TaskCandidate['commits'] = Array.isArray(candidate.commits)
    ? candidate.commits
    : [];
  if (
    !Array.isArray(candidate.commits) ||
    new Set(commits.map((c) => c.repositoryId)).size !== commits.length ||
    relevant.some(
      (repo) => !commits.some((c) => c.repositoryId === repo.repositoryId && c.head === repo.head),
    ) ||
    commits.length !== relevant.length
  )
    throw new Error('Candidate must identify each approved repository HEAD exactly once');
}
export function reduceTasks(
  current: ChangeLifecycleSnapshot,
  observation: TaskObservation,
): ChangeLifecycleSnapshot {
  if (
    current.protocol !== 'tasks-v1' ||
    ('expectedRevision' in observation && current.revision !== observation.expectedRevision)
  )
    throw new Error('Stale or incompatible Tasks checkpoint');
  const next = (phase: ChangePhase, status: RunStatus = 'running'): ChangeLifecycleSnapshot => ({
    ...structuredClone(current),
    phase,
    status,
    revision: current.revision + 1,
    checkEpoch: current.checkEpoch + 1,
    currentWork: null,
    waitCondition: null,
    blocker: null,
  });
  switch (observation.kind) {
    case 'shape-proposed': {
      if (
        !['shape', 'build'].includes(current.phase) ||
        !['running', 'waiting'].includes(current.status) ||
        !observation.tasks.length
      )
        throw new Error('Shape requires current OpenSpec Tasks');
      assertSpecificationTaskAcceptance(observation.tasks);
      const { scope, tasks, requestId, proposalDigest, inputDigest } = observation;
      const pending = next('shape', 'waiting');
      delete pending.rework;
      delete pending.implementationBases;
      delete pending.workspaceIntent;
      delete pending.planningDigest;
      return {
        ...pending,
        scope,
        tasks,
        waitCondition: {
          schemaVersion: 1,
          kind: 'human-decision',
          waitId: 'shape-approval:' + requestId,
          requestId,
          proposalDigest,
          inputDigest,
          reason: 'Confirm Shape requirements, acceptance, isolation and write constraints',
        },
      };
    }
    case 'shape-approved': {
      const wait = current.waitCondition;
      if (
        current.phase !== 'shape' ||
        current.status !== 'waiting' ||
        !current.scope ||
        wait?.kind !== 'human-decision' ||
        wait.proposalDigest !== observation.proposalDigest ||
        wait.requestId !== observation.requestId ||
        wait.inputDigest !== observation.inputDigest ||
        !observation.evidenceIds.length
      )
        throw new Error('Shape approval does not match the pending proposal');
      return {
        ...next('build'),
        ...(observation.implementationBases?.length
          ? { implementationBases: observation.implementationBases }
          : {}),
        workspaceIntent: current.scope.intent,
        planningDigest: wait.inputDigest,
      };
    }
    case 'shape-revision': {
      if (
        !['shape', 'build', 'verify'].includes(current.phase) ||
        !['running', 'waiting'].includes(current.status) ||
        !observation.reason.trim()
      )
        throw new Error('Invalid Shape revision');
      const revised = next('shape');
      delete revised.legacyHandoff;
      delete revised.scope;
      delete revised.implementationBases;
      delete revised.workspaceIntent;
      delete revised.planningDigest;
      delete revised.verificationInput;
      delete revised.hostReview;
      delete revised.candidate;
      delete revised.rework;
      revised.tasks = [];
      return revised;
    }
    case 'tasks-submitted': {
      const { verificationInput, work, candidate } = observation;
      if (
        current.phase !== 'build' ||
        current.status !== 'running' ||
        !current.tasks ||
        !current.scope ||
        work.kind !== 'evidence.verify' ||
        work.inputDigest !== verificationInput.digest ||
        verificationInput.runId !== current.identity.runId ||
        verificationInput.checkEpoch !== current.checkEpoch + 1
      )
        throw new Error('Candidate does not match current Build');
      if (verificationInput.schemaVersion !== 'host-review-v1')
        throw new Error('Tasks require Verifier review');
      assertVerificationBinding(verificationInput);
      const tasks = completedTasks(current.tasks, candidate);
      assertCandidateChecks(tasks, candidate, current.scope.requireIndependentReview);
      const approved = approvedAcceptanceSet(tasks);
      if (
        verificationInput.candidateDigest !== evidenceInputDigest(candidate) ||
        verificationInput.acceptanceSetHash !== approved.acceptanceSetHash ||
        canonicalJson(verificationInput.acceptanceCriteria) !==
          canonicalJson(approved.acceptanceCriteria) ||
        verificationInput.taskRevisions.length !== tasks.length ||
        tasks.some(
          (task) =>
            !verificationInput.taskRevisions.some(
              (item) => item.taskId === task.taskId && item.taskRevision === task.taskRevision,
            ),
        )
      )
        throw new Error('Verification requires the original approved Tasks');
      const verify = next('verify');
      delete verify.rework;
      delete verify.hostReview;
      return { ...verify, candidate, tasks, verificationInput, currentWork: work };
    }
    case 'tasks-archived': {
      if (
        current.phase !== 'archive' ||
        current.status !== 'running' ||
        current.currentWork ||
        current.localArchive?.status !== 'pending' ||
        !current.hostReview ||
        current.hostReview.id !== observation.reviewId ||
        !observation.archiveId ||
        !observation.changedFiles.length
      )
        throw new Error('Local Archive requires the current accepted review');
      return {
        ...next('archive', 'completed'),
        localArchive: {
          status: 'archived',
          archiveId: observation.archiveId,
          changedFiles: observation.changedFiles,
        },
      };
    }
    case 'tasks-reviewed': {
      const work = current.currentWork;
      if (
        current.phase !== 'verify' ||
        current.status !== 'running' ||
        !current.candidate ||
        current.verificationInput?.schemaVersion !== 'host-review-v1' ||
        current.verificationInput.digest !== observation.inputDigest ||
        work?.kind !== 'evidence.verify' ||
        work.inputDigest !== observation.inputDigest ||
        work.workId !== observation.workId ||
        !observation.review.id.startsWith('review-') ||
        observation.review.id.length <= 7 ||
        observation.review.inputDigest !== observation.inputDigest
      )
        throw new Error('Review does not match active Verify task');
      return { ...next('archive'), hostReview: observation.review };
    }
    case 'tasks-rework': {
      if (
        !current.candidate ||
        current.phase !== 'verify' ||
        current.status !== 'running' ||
        !observation.reason.trim()
      )
        throw new Error('Only Verify can return a candidate for rework');
      const build = next('build');
      build.tasks = (current.tasks ?? []).map((task) => {
        if (!observation.affectedTaskIds?.includes(task.taskId)) return task;
        return { ...task, status: 'pending', completion: null };
      });
      build.rework = {
        ...(observation.attemptId ? { attemptId: observation.attemptId } : {}),
        reason: observation.reason,
        commits: current.candidate.commits,
        // Provide prior observations as context. Their applicability belongs to Verify.
        reusableChecks: current.candidate.checks,
      };
      delete build.verificationInput;
      delete build.candidate;
      return build;
    }
  }
}
