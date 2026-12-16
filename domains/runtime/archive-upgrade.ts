import type { RunState } from '../engine/types.js';
import type { TrajectoryEvent } from '../trajectory/types.js';
import type { ArchiveDeliveryInput } from '../change-lifecycle/archive-input.js';
import { assertVerificationInput } from '../change-lifecycle/verification-input.js';
import type { WorkDescriptor } from '../change-lifecycle/transition.js';
import { canonicalJson } from '../workflow-contract/canonical.js';
import { createHash } from 'node:crypto';

export const archiveRepair = 'issue146/verified-published-archive-v1';
export function archiveDigest(value: unknown): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(canonicalJson(value)).digest('hex')}`;
}

export function acceptedClosureWork(state: RunState, trajectory: readonly TrajectoryEvent[]) {
  const l = state.changeLifecycle;
  const build = l?.buildProtocol;
  if (
    !l ||
    !build?.checkEvidence?.accepted ||
    !l.currentWork ||
    state.status !== 'running' ||
    state.reconciliationRequired ||
    l.waitCondition ||
    l.blocker ||
    l.specificationClosure ||
    l.publicationReceipt ||
    l.mode
  )
    throw new Error('Expected a running, unpublished Change with accepted Build Check');
  const events = trajectory
    .filter((e) => e.type === 'change.lifecycle.transitioned')
    .map((e) => ({
      seq: e.sequence,
      transition: e.data.changeLifecycleTransition as {
        transitionId: string;
        workId: string;
        to: { checkEpoch: number };
      },
      observation: e.data.observation as Record<string, unknown> | undefined,
      retired: e.data.executionRetirement as { retiredWorkId: string } | undefined,
    }));
  const drift = l.phase === 'design' ? events.pop() : undefined;
  const preflight = events.pop();
  const gate = events.pop();
  const check = events.pop();
  const archive = preflight?.observation?.archiveInput as ArchiveDeliveryInput | undefined;
  const work = preflight?.observation?.work as WorkDescriptor | undefined;
  const verification = check?.observation?.verificationInput;
  assertVerificationInput(verification);
  if (
    check?.transition.transitionId !== 'build.validated' ||
    check.observation?.buildCheckEvidenceId !== build.checkEvidence.evidenceId ||
    gate?.transition.transitionId !== 'verify.satisfied' ||
    gate.observation?.inputDigest !== verification.digest ||
    preflight?.transition.transitionId !== 'archive.preflight-ready' ||
    !archive ||
    !work ||
    work.kind !== 'specification.close' ||
    archive.changeId !== l.identity.changeId ||
    archive.runId !== state.runId ||
    verification.runId !== state.runId ||
    archive.verificationInputDigest !== verification.digest ||
    gate.observation?.bundleId !== archive.evidenceBundleId ||
    !state.acceptedEvidenceBundleIds?.includes(archive.evidenceBundleId) ||
    !trajectory.some(
      (e) =>
        e.sequence > preflight.seq &&
        (!drift || e.sequence < drift.seq) &&
        e.type === 'work.outcome-accepted' &&
        e.data.workId === work.workId &&
        e.data.checkEpoch === work.checkEpoch &&
        e.data.result === 'succeeded',
    )
  )
    throw new Error('Missing matching Build, Verify, Archive preflight or accepted close Outcome');
  const { digest, ...facts } = archive;
  if (digest !== archiveDigest(facts)) throw new Error('Invalid archived preflight digest');
  if (drift) {
    if (
      drift.transition.transitionId !== 'archive.planning-drift' ||
      drift.retired?.retiredWorkId !== work.workId ||
      drift.transition.workId !== l.currentWork.workId ||
      l.currentWork.kind !== 'specification.plan' ||
      build.status !== 'suspended-for-design' ||
      build.suspension?.reasonCode !== 'semantic-drift' ||
      build.suspension.supersededPlanningDigest !== build.planningDigest ||
      l.checkEpoch !== work.checkEpoch + 1 ||
      l.planningDigest ||
      l.verificationInput ||
      l.archiveDeliveryInput
    )
      throw new Error('Refusing to supersede an unrelated planning revision');
  } else if (
    l.phase !== 'archive' ||
    l.currentWork.workId !== work.workId ||
    l.checkEpoch !== work.checkEpoch ||
    build.status !== 'ready-for-verify' ||
    l.planningDigest !== build.planningDigest ||
    l.verificationInput?.digest !== verification.digest ||
    l.archiveDeliveryInput?.digest !== archive.digest
  )
    throw new Error('Change is no longer at the accepted Archive Work');
  const execution = state.workExecution;
  if (
    (!execution && !drift) ||
    (execution &&
      (execution.workId !== l.currentWork.workId ||
        execution.checkEpoch !== l.checkEpoch ||
        !['outcome', 'validated'].includes(execution.status) ||
        execution.actionOutcome?.status !== 'succeeded' ||
        execution.hostOutcome?.status !== 'succeeded' ||
        !execution.receiptId))
  )
    throw new Error('Cannot retire an unresolved Work invocation');
  return { archive, verification, build, lifecycle: l };
}
