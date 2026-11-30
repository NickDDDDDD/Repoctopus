import { createHash } from 'node:crypto';
import type { RunStorePort } from '../domains/runtime/types.js';
import type { TrajectoryEvent } from '../domains/trajectory/types.js';
import type { PlanningReviewDocument } from '../domains/specification/types.js';
import type { WorkExecutionCheckpoint } from '../domains/work-execution/types.js';

export function codeArtsPlanningHost(execution: WorkExecutionCheckpoint | undefined): boolean {
  const invocation = execution?.hostInvocation;
  return (
    !!execution?.acceptedSubmission &&
    invocation?.executor?.source === 'cli' &&
    invocation.executor.authenticated &&
    invocation.host.id === `external:cli:${invocation.executor.runnerId}` &&
    (invocation.skillReferenceHost === 'codearts' ||
      (!invocation.skillReferenceHost && invocation.executor.runnerId === 'codearts'))
  );
}

export function planningDocumentDigest(documents: readonly PlanningReviewDocument[]): string {
  return createHash('sha256')
    .update(JSON.stringify(documents.map((file) => [file.absolutePath, file.digest])))
    .digest('hex');
}
interface Identity {
  runId: string;
  requestId: string;
  proposalHash: string;
  documentDigest: string;
}
type DisplayState = 'pending' | 'opening' | 'opened' | 'failed';

export function currentPresentationState(
  events: readonly TrajectoryEvent[],
  identity: Identity,
): DisplayState {
  const status = events.findLast(
    (event) =>
      event.type === 'planning.review-presentation' &&
      event.runId === identity.runId &&
      event.data.requestId === identity.requestId &&
      event.data.proposalHash === identity.proposalHash &&
      event.data.documentDigest === identity.documentDigest,
  )?.data.status;
  return status === 'opening' || status === 'opened' || status === 'failed' ? status : 'pending';
}

export type PlanningPresentationMode = 'editor' | 'terminal' | 'automatic';

export async function presentCodeArtsFiles(
  store: Pick<RunStorePort, 'commitGuarded'>,
  identity: Identity,
  open: () => Promise<void>,
  mode: PlanningPresentationMode,
): Promise<void> {
  const terminal = mode === 'terminal';
  const record = (status: Exclude<DisplayState, 'pending'>) =>
    store.commitGuarded(identity.runId, async ({ state, trajectory }) => {
      const wait = state.changeLifecycle?.waitCondition;
      if (
        wait?.kind !== 'human-decision' ||
        wait.requestId !== identity.requestId ||
        wait.proposalDigest !== identity.proposalHash
      )
        throw new Error(
          'The CodeArts presentation request has changed; read the current decision.',
        );
      const previous = currentPresentationState(trajectory, identity);
      // Explicit terminal review always prints the documents, including after closing the IDE.
      if (terminal) await open();
      if (mode === 'automatic' && status === 'opening' && previous !== 'pending')
        return { value: false };
      if (previous === 'opened' || (status === 'opening' && previous === 'opening'))
        return { value: false };
      if (!terminal && status !== 'opening' && previous !== 'opening')
        throw new Error('CodeArts presentation has no current opening intent');
      const timestamp = new Date().toISOString();
      const nextState = { ...state, stateVersion: state.stateVersion + 1, updatedAt: timestamp };
      const sequence = trajectory.length + 1;
      return {
        state: nextState,
        event: {
          schemaVersion: 1,
          sequence,
          eventId: createHash('sha256')
            .update(JSON.stringify([identity, status, sequence]))
            .digest('hex'),
          timestamp,
          type: 'planning.review-presentation',
          runId: state.runId,
          stateVersion: nextState.stateVersion,
          compositionDigest: state.composition.compositionDigest,
          data: { ...identity, status, host: terminal ? 'interactive-terminal' : 'codearts' },
        },
        value: true,
      };
    });
  if (terminal) {
    await record('opened');
    return;
  }
  if (!(await record('opening'))) return;
  try {
    await open();
  } catch (error) {
    // An explicit failure allows a corrected installation to retry. A process interruption
    // leaves the opening intent, so recovering readers never relaunch an uncertain action.
    if (
      !(
        error instanceof Error &&
        (('killed' in error && error.killed) || ('signal' in error && error.signal))
      )
    )
      await record('failed');
    throw error;
  }
  await record('opened');
}
