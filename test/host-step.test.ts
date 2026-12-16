import { describe, it, expect } from 'vitest';
import { hostStep } from '../app/cli/host-step.js';
import { classifyWorkContinuation } from '../domains/change-lifecycle/continuation.js';
import type { RunStatusView } from '../domains/runtime/types.js';

function observed(status: string, unknownKind?: string) {
  const execution = {
    schemaVersion: 3,
    workId: 'publish',
    checkEpoch: 14,
    attempt: 2,
    executionChainId: 'execution-chain:sha256:' + 'a'.repeat(64),
    retryPolicy: 'reconcile',
    receiptId: 'receipt',
    actionOutcome: { status: 'succeeded' },
    hostOutcome: { status: 'succeeded', invocationId: 'host' },
    hostInvocation: { invocationId: 'host' },
    status,
    unknownKind,
  };
  const lifecycle = {
    currentWork: { workId: 'publish', kind: 'delivery.publish' },
    nextActions: [],
    checkEpoch: 14,
    phase: 'archive',
    status: 'running',
  };
  const continuation = classifyWorkContinuation({
    runStatus: 'running',
    execution,
    lifecycle,
  } as unknown as Parameters<typeof classifyWorkContinuation>[0]);
  return {
    state: { runId: 'run-1', workExecution: execution },
    changeLifecycle: lifecycle,
    continuation,
  } as unknown as RunStatusView;
}
describe('host next command', () => {
  it.each(['outcome', 'validated', 'unknown'])(
    'binds %s publication to its exact attempt',
    (status) => {
      const view = observed(status, 'external-side-effect');
      expect(hostStep(view)?.argv).toEqual([
        'repoctopus',
        'run',
        'archive-publish',
        '--run',
        'run-1',
        '--work-attempt',
        '2',
        '--json',
      ]);
    },
  );
  it('does not retry an unknown Host or publish a pending result', () => {
    expect(hostStep(observed('unknown', 'host-result'))?.kind).toBe('reconcile');
    expect(hostStep(observed('submitted'))?.kind).toBe('advance');
  });
  it('continues an accepted Verify review through normal advancement', () => {
    const view = observed('validated');
    const changeLifecycle = {
      ...view.changeLifecycle!,
      phase: 'verify',
      currentWork: { ...view.changeLifecycle!.currentWork!, kind: 'evidence.verify' },
    } as NonNullable<typeof view.changeLifecycle>;
    expect(hostStep({ ...view, changeLifecycle })?.argv).toEqual([
      'repoctopus',
      'run',
      'next',
      '--run',
      'run-1',
      '--json',
    ]);
  });
  it('asks to fix unavailable inputs instead of repeating verify', () => {
    const view = observed('validated');
    expect(
      hostStep({
        ...view,
        continuation: {
          ...view.continuation!,
          continuation: 'reobserve',
          reason: 'evidence-observation-unavailable',
        },
      })?.kind,
    ).toBe('reobserve');
  });
});
