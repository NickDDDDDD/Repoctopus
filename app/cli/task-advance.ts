import type { CommandRouter } from '../../services/command-router.js';
import type { RuntimeResult, RunStatusView } from '../../domains/runtime/types.js';
import { hostStep } from './host-step.js';

type Router = Pick<CommandRouter, 'execute'>;

export function readRun(router: Router, runId: string) {
  return router.execute<{ runId: string }, RunStatusView>('run.status', { runId });
}

// One invocation can accept a stored submission and settle its Verify gate.
// Stop at the first new Work, unchanged checkpoint or external decision.
export async function advanceTasks(router: Router, initial: RuntimeResult<RunStatusView>) {
  let { value } = initial;
  const diagnostics = [...initial.diagnostics];
  const original = value.changeLifecycle?.currentWork;
  const seen = new Set<string>();
  while (
    original &&
    value.changeLifecycle?.protocol === 'tasks-v1' &&
    value.changeLifecycle.status === 'running' &&
    hostStep(value)?.kind === 'advance'
  ) {
    const execution = value.state.workExecution;
    if (
      !execution ||
      execution.workId !== original.workId ||
      execution.checkEpoch !== original.checkEpoch ||
      value.changeLifecycle.currentWork?.workId !== original.workId ||
      value.changeLifecycle.checkEpoch !== original.checkEpoch ||
      !['submitted', 'outcome', 'validated'].includes(execution.status) ||
      seen.has(execution.status)
    )
      break;
    seen.add(execution.status);
    const result = await router.execute<unknown, RuntimeResult<RunStatusView>>('run.next', {
      runId: value.state.runId,
    });
    value = result.value;
    diagnostics.push(...result.diagnostics);
    if (result.diagnostics.some((d) => d.level !== 'info')) break;
  }
  return { value, diagnostics };
}
