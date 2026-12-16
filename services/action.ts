import { createHash } from 'node:crypto';

import { Service, type Context } from '@deepseek-ai/cordis';

import type { ActionAdapter, ActionStorePort } from '../domains/action/ports.js';
import type {
  ActionClaimInput,
  ActionIntent,
  ActionReceipt,
  ClaimedActionOutcome,
  ManualActionResult,
} from '../domains/action/types.js';
import type { EngineAction } from '../domains/engine/types.js';
import { matchesPreservedDesign } from '../domains/runtime/design-upgrade.js';
import { matchesSubmittedBuild } from '../domains/runtime/run-upgrade.js';
import { compareCompositions } from '../domains/composition/compatibility.js';
import type { CompositionIdentitySnapshot } from '../domains/composition/types.js';
import { canonicalJson } from '../domains/workflow-contract/canonical.js';

function identity(...parts: string[]): string {
  return createHash('sha256').update(parts.join('\0')).digest('hex');
}

export abstract class ActionStore extends Service implements ActionStorePort {
  protected abstract readonly port: ActionStorePort;

  constructor(context: Context) {
    super(context, 'actionStore');
  }

  saveIntent(intent: ActionIntent): Promise<ActionIntent> {
    return this.port.saveIntent(intent);
  }

  loadIntent(runId: string, workId: string, attempt = 1): Promise<ActionIntent> {
    return this.port.loadIntent(runId, workId, attempt);
  }

  loadLatestIntent(runId: string, workId: string): Promise<ActionIntent> {
    return this.port.loadLatestIntent(runId, workId);
  }

  saveReceipt(receipt: ActionReceipt): Promise<ActionReceipt> {
    return this.port.saveReceipt(receipt);
  }

  loadReceipt(runId: string, receiptId: string): Promise<ActionReceipt> {
    return this.port.loadReceipt(runId, receiptId);
  }
}

export class ActionDispatcher extends Service {
  static inject = ['actionStore', 'compositionIdentity', 'runStore'];

  private readonly adapters = new Map<string, ActionAdapter>();

  constructor(context: Context) {
    super(context, 'actionDispatcher');
  }

  register(adapter: ActionAdapter): () => void {
    if (this.adapters.has(adapter.id))
      throw new Error(`Action adapter already registered: ${adapter.id}`);
    this.adapters.set(adapter.id, adapter);
    return () => {
      if (this.adapters.get(adapter.id) === adapter) this.adapters.delete(adapter.id);
    };
  }

  async propose(
    runId: string,
    action: EngineAction,
    composition: CompositionIdentitySnapshot,
    adapter = 'manual',
  ): Promise<ActionIntent> {
    const inputDigest = `sha256:${identity(
      'generic-action-input',
      runId,
      action.id,
      canonicalJson(action),
      composition.compositionDigest,
      adapter,
    )}` as const;
    return this.claim({
      runId,
      workId: action.id,
      attempt: 1,
      checkEpoch: 0,
      inputDigest,
      composition,
      action,
      adapter,
    });
  }

  async claim(input: ActionClaimInput): Promise<ActionIntent> {
    await this.assertCompatibleComposition(input.composition);
    if (!input.runId.trim() || !input.workId.trim()) {
      throw new Error('Action claim requires Run and Work identities');
    }
    if (!Number.isSafeInteger(input.attempt) || input.attempt < 1) {
      throw new Error('Action claim attempt must be a positive safe integer');
    }
    if (!Number.isSafeInteger(input.checkEpoch) || input.checkEpoch < 0) {
      throw new Error('Action claim checkEpoch must be a non-negative safe integer');
    }
    if (!/^sha256:[a-f0-9]{64}$/u.test(input.inputDigest)) {
      throw new Error('Action claim input digest must be a SHA-256 digest');
    }
    const adapter = input.adapter ?? 'manual';
    const compositionDigest = input.composition.compositionDigest;
    const idempotencyKey = identity(
      input.runId,
      input.workId,
      String(input.attempt),
      String(input.checkEpoch),
      input.inputDigest,
      adapter,
    );
    return this.ctx.actionStore.saveIntent({
      schemaVersion: 3,
      intentId: identity('intent', idempotencyKey),
      idempotencyKey,
      runId: input.runId,
      workId: input.workId,
      attempt: input.attempt,
      checkEpoch: input.checkEpoch,
      claimToken: `sha256:${identity('claim', idempotencyKey)}`,
      inputDigest: input.inputDigest,
      compositionDigest,
      composition: structuredClone(input.composition),
      action: structuredClone(input.action),
      adapter,
      ...(input.executor ? { executor: structuredClone(input.executor) } : {}),
      ...(input.executionContext
        ? { executionContext: structuredClone(input.executionContext) }
        : {}),
      createdAt: new Date().toISOString(),
    });
  }

  async completeManual(input: ManualActionResult): Promise<ActionReceipt> {
    const intent = await this.ctx.actionStore.loadLatestIntent(input.runId, input.actionId);
    return this.complete({
      schemaVersion: 2,
      outcomeId: input.eventId,
      runId: intent.runId,
      workId: intent.workId,
      attempt: intent.attempt,
      checkEpoch: intent.checkEpoch,
      claimToken: intent.claimToken,
      inputDigest: intent.inputDigest,
      status: input.status,
      summary: input.summary,
    });
  }

  async complete(input: ClaimedActionOutcome): Promise<ActionReceipt> {
    const intent = await this.ctx.actionStore.loadIntent(input.runId, input.workId, input.attempt);
    if (
      input.claimToken !== intent.claimToken ||
      input.inputDigest !== intent.inputDigest ||
      input.runId !== intent.runId ||
      input.workId !== intent.workId ||
      input.attempt !== intent.attempt ||
      input.checkEpoch !== intent.checkEpoch
    ) {
      throw new Error('Action Outcome does not match its claimed Work');
    }
    const current = this.ctx.compositionIdentity.current();
    await this.assertCompatibleComposition(intent.composition, { intent, outcome: input });
    const adapter = this.adapters.get(intent.adapter);
    if (!adapter) throw new Error(`Action adapter is not active: ${intent.adapter}`);
    const receiptId = identity('receipt', intent.intentId, input.outcomeId);
    try {
      return await this.ctx.actionStore.loadReceipt(input.runId, receiptId);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const receipt = await adapter.complete(intent, {
      ...structuredClone(input),
      receiptId,
      compositionDigest: current.compositionDigest,
    });
    if (
      receipt.receiptId !== receiptId ||
      receipt.intentId !== intent.intentId ||
      receipt.runId !== input.runId ||
      receipt.workId !== input.workId ||
      receipt.attempt !== input.attempt ||
      receipt.checkEpoch !== input.checkEpoch ||
      receipt.claimToken !== input.claimToken ||
      receipt.inputDigest !== input.inputDigest ||
      receipt.outcomeId !== input.outcomeId
    ) {
      throw new Error('Action Adapter returned a Receipt for another claim or Outcome');
    }
    return this.ctx.actionStore.saveReceipt(receipt);
  }

  // A new Host submission cannot consume an adoption receipt. Only complete()
  // may finish a result that was explicitly preserved during the handoff.
  assertSubmissionCompatible(intent: ActionIntent): Promise<void> {
    return this.assertCompatibleComposition(intent.composition);
  }

  private async assertCompatibleComposition(
    expected: CompositionIdentitySnapshot,
    completion?: { intent: ActionIntent; outcome: ClaimedActionOutcome },
  ): Promise<void> {
    const current = this.ctx.compositionIdentity.current();
    const compatibility = compareCompositions(expected, current);
    if (compatibility.status === 'migration_required') {
      if (completion && this.ctx.runStore) {
        const { intent, outcome } = completion;
        const state = await this.ctx.runStore.loadRun(intent.runId);
        if (
          state.changeLifecycle?.currentWork?.kind === 'build.execute' &&
          matchesSubmittedBuild(
            state,
            await this.ctx.runStore.loadTrajectory(intent.runId),
            intent,
            outcome,
            current,
          )
        )
          return;
        if (
          state.changeLifecycle?.currentWork?.kind === 'specification.plan' &&
          state.workExecution?.status === 'submitted' &&
          matchesPreservedDesign(
            state,
            await this.ctx.runStore.loadTrajectory(intent.runId),
            intent,
            outcome,
            current.compositionDigest,
          )
        )
          return;
      }
      throw new Error(
        `Action requires composition ${expected.compositionDigest}; current composition ${current.compositionDigest} is migration_required: ${compatibility.reason}`,
      );
    }
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    actionStore: ActionStore;
    actionDispatcher: ActionDispatcher;
  }
}
