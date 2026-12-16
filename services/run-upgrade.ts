import type { Context } from '@deepseek-ai/cordis';
import { executionOrigin, planRunUpgrade } from '../domains/runtime/run-upgrade.js';
import { UPGRADE } from '../domains/runtime/design-upgrade.js';
import { prepareDesignUpgrade, type UpgradeCheckpoint } from './design-upgrade.js';

const handlers = { [UPGRADE]: prepareDesignUpgrade };
type Receipt = { runId: string; adopted: boolean; stateVersion: number };

// Inspection never takes the transition lock or recovers an interrupted journal.
// A plan is advisory. On write we select and validate again against the locked state.
export async function inspectRunUpgrade(
  ctx: Context,
  root: string,
  runId: string,
  reviewedHeads?: string,
  reviewedTargets?: string,
) {
  const { state, checkpoint, trajectory, pendingTransition } = await ctx.runStore.inspect(runId);
  if (
    !state ||
    state.runId !== runId ||
    pendingTransition ||
    checkpoint?.stateVersion !== state.stateVersion ||
    checkpoint.trajectoryOffset !== trajectory.length
  )
    throw new Error(
      'Cannot preview upgrade: missing Run or unsettled transition. Use doctor --run to inspect the checkpoint.',
    );
  const plan = planRunUpgrade(state, ctx.compositionIdentity.current());
  const origin = executionOrigin(state);
  if (plan.kind !== 'convert') return { runId, origin, ...plan };
  try {
    const workflow = await ctx.runStore.loadWorkflow(runId);
    const { event } = await handlers[plan.adapter](
      ctx,
      root,
      runId,
      { state, trajectory, workflow },
      reviewedHeads,
      reviewedTargets,
    );
    return { runId, origin, ...plan, invalidatedPackages: event.data.invalidatedPackages ?? [] };
  } catch (error) {
    if (!(error instanceof Error) || !error.message.startsWith('migration_required:')) throw error;
    return {
      runId,
      origin,
      kind: 'blocked' as const,
      adapter: plan.adapter,
      reason: error.message,
    };
  }
}

export async function prepareRunUpgrade(
  ctx: Context,
  root: string,
  runId: string,
  reviewedHeads?: string,
  explicit = false,
  reviewedTargets?: string,
): Promise<Receipt | undefined> {
  const target = ctx.compositionIdentity.current();
  const initial = await ctx.runStore.loadRun(runId);
  const plan = planRunUpgrade(initial, target);
  // Unchanged and compatible patches follow the existing coordinator, including
  // terminal recovery and contributor checks. A conversion cannot skip these guards.
  if (
    !explicit &&
    plan.kind !== 'convert' &&
    reviewedHeads === undefined &&
    reviewedTargets === undefined
  )
    return;
  return ctx.runStore.commitGuarded<Receipt>(runId, async (current: UpgradeCheckpoint) => {
    const { state, trajectory } = current;
    if (state.runId !== runId) throw new Error('migration_required: Run identity changed.');
    const selected = planRunUpgrade(state, target);
    if (selected.kind !== 'convert') {
      const adopted =
        state.composition.compositionDigest === target.compositionDigest &&
        trajectory.some(
          (e) =>
            e.type === 'composition.changed' &&
            e.runId === runId &&
            e.data.upgrade === UPGRADE &&
            e.compositionDigest === target.compositionDigest,
        );
      if (adopted) return { value: { adopted: false, runId, stateVersion: state.stateVersion } };
      throw new Error(
        'migration_required: no matching conversion. Check run upgrade-check and remove stale --reviewed-heads.',
      );
    }
    if (
      state.stateVersion !== initial.stateVersion ||
      state.composition.compositionDigest !== initial.composition.compositionDigest
    )
      throw new Error('migration_required: Run changed while preparing upgrade. Inspect again.');
    const update = await handlers[selected.adapter](
      ctx,
      root,
      runId,
      current,
      reviewedHeads,
      reviewedTargets,
      true,
    );
    update.event.data.executionOrigin = executionOrigin(state);
    return { ...update, value: { adopted: true, runId, stateVersion: update.state.stateVersion } };
  });
}
