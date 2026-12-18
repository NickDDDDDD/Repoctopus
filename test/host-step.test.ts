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
  it.each(['outcome', 'validated', 'unknown', 'submitted'])(
    'never resumes a historical %s publication',
    (status) => {
      expect(hostStep(observed(status, 'external-side-effect'))).toMatchObject({
        kind: 'read-only',
        argv: null,
      });
    },
  );
  it('continues an accepted Verify review through normal advancement', () => {
    const view = observed('validated');
    const changeLifecycle = {
      ...view.changeLifecycle!,
      protocol: 'tasks-v1',
      phase: 'verify',
      currentWork: { ...view.changeLifecycle!.currentWork!, kind: 'evidence.verify' },
    } as NonNullable<typeof view.changeLifecycle>;
    expect(hostStep({ ...view, changeLifecycle })?.argv).toEqual([
      'repoctopus',
      'run',
      'next',
      '--run',
      'run-1',
      '--auto',
      '--json',
    ]);
  });
  it('asks to fix unavailable inputs instead of repeating verify', () => {
    const view = observed('validated');
    expect(
      hostStep({
        ...view,
        changeLifecycle: { ...view.changeLifecycle!, protocol: 'tasks-v1' },
        continuation: {
          ...view.continuation!,
          continuation: 'reobserve',
          reason: 'evidence-observation-unavailable',
        },
      })?.kind,
    ).toBe('reobserve');
  });
});
