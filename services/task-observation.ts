import { isDeepStrictEqual } from 'node:util';
import { assertVerificationReview } from '../domains/change-lifecycle/verification-review.js';
import {
  assertTaskReviewer,
  type TaskCandidate,
} from '../domains/change-lifecycle/task-acceptance.js';
import { AsyncLocalStorage } from 'node:async_hooks';

// A single high-level command can dispatch several service calls. Never persist
// these observations or grant reuse to a separate CLI invocation.
interface TaskObservation {
  accepted?: ReviewInput;
  reads: Map<string, Promise<unknown>>;
  handoff?: { runId: string; stateVersion: number; workId: string };
}
const local = new AsyncLocalStorage<TaskObservation>();
export function withTaskObservation<T>(operation: () => Promise<T>): Promise<T> {
  return local.run({ reads: new Map() }, operation);
}
export function hasTaskObservation() {
  return !!local.getStore();
}
export function invalidateTaskReads(prefix: string) {
  const reads = local.getStore()?.reads;
  if (reads) for (const key of reads.keys()) if (key.startsWith(prefix)) reads.delete(key);
}
export function resetTaskReads() {
  const current = local.getStore();
  if (current) {
    current.reads.clear();
    delete current.handoff;
  }
}
export async function readOnce<T>(
  key: string,
  signal: AbortSignal | undefined,
  read: () => Promise<T>,
): Promise<T> {
  signal?.throwIfAborted();
  const reads = local.getStore()?.reads;
  if (!reads) return read();
  let pending = reads.get(key) as Promise<T> | undefined;
  if (!pending) {
    pending = read();
    reads.set(key, pending);
    void pending.catch(() => {
      if (reads.get(key) === pending) reads.delete(key);
    });
  }
  const result = await pending;
  signal?.throwIfAborted();
  return structuredClone(result);
}
export function offerReview(runId: string, stateVersion: number, workId: string) {
  const task = local.getStore();
  if (task) task.handoff = { runId, stateVersion, workId };
}
export function takeReview(runId: string, stateVersion: number, workId: string) {
  const task = local.getStore();
  const offer = task?.handoff;
  if (task) delete task.handoff;
  return offer?.runId === runId && offer.stateVersion === stateVersion && offer.workId === workId;
}

// A high-level claim/submission persists many execution transitions. The
// trajectory and its durable cursor, not this queue, own event recovery.
const workExports = new AsyncLocalStorage<Map<string, () => Promise<void>>>();
export async function batchWorkTelemetry<T>(operation: () => Promise<T>): Promise<T> {
  const pending = new Map<string, () => Promise<void>>();
  try {
    return await workExports.run(pending, operation);
  } finally {
    await Promise.allSettled([...pending.values()].map((flush) => flush()));
  }
}
export async function requestWorkTelemetry(runId: string, flush: () => Promise<void>) {
  const pending = workExports.getStore();
  if (!pending) return flush();
  pending.set(runId, flush);
}

// The handoff is only a shortcut for the exact report checked during this
// submission. Recovery or changes to any input always take the normal path.
interface ReviewInput {
  digest: string;
  criteria: readonly string[];
  result: unknown;
  candidate: TaskCandidate | undefined;
  independent: boolean;
  runner: string | undefined;
}
export function checkReview(input: ReviewInput) {
  const task = local.getStore();
  if (task?.accepted && isDeepStrictEqual(task.accepted, input)) return;
  if (input.candidate) assertTaskReviewer(input.independent, input.candidate, input.runner);
  assertVerificationReview(input.result, input.digest, input.criteria, input.candidate?.checks);
  if (task) task.accepted = structuredClone(input);
}
