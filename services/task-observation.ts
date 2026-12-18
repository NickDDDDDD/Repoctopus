import { AsyncLocalStorage } from 'node:async_hooks';

// A single high-level command can dispatch several service calls. Never persist
// these observations or grant reuse to a separate CLI invocation.
interface TaskObservation {
  reads: Map<string, Promise<unknown>>;
  handoff?: { runId: string; stateVersion: number; workId: string };
}
const local = new AsyncLocalStorage<TaskObservation>();
export function withTaskObservation<T>(operation: () => Promise<T>): Promise<T> {
  return local.run({ reads: new Map() }, operation);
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
