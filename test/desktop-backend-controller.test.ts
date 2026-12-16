import { describe, expect, it, vi } from 'vitest';
import { isDesktopShellState } from '../app/desktop/shared/renderer-contract.js';

import {
  DesktopBackendController,
  type DesktopBackendHost,
  type DesktopBackendState,
} from '../app/desktop/main/backend-controller.js';

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe('DesktopBackendController', () => {
  it('keeps the first failure visible and retries cleanup before replacing an unconfirmed Host', async () => {
    const stop = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('exit unknown'))
      .mockRejectedValueOnce(new Error('exit still unknown'))
      .mockResolvedValue(undefined);
    const create = vi
      .fn<() => DesktopBackendHost>()
      .mockReturnValueOnce({
        start: () => Promise.reject(new Error('receiver failed ' + 'x'.repeat(5000))),
        stop,
      })
      .mockReturnValue({ start: () => Promise.resolve(), stop: () => Promise.resolve() });
    const controller = new DesktopBackendController(create, () => {});
    const start = () => controller.start(() => Promise.resolve());
    await expect(start()).rejects.toThrow();
    expect(controller.state).toHaveProperty('phase', 'error');
    if (controller.state.phase === 'error')
      expect(controller.state.message).toMatch(/^receiver failed/u);
    expect(isDesktopShellState({ protocolVersion: 1, ...controller.state })).toBe(true);
    await expect(start()).rejects.toThrow('exit still unknown');
    expect(controller.state).toMatchObject({ phase: 'error', message: 'exit still unknown' });
    expect(create).toHaveBeenCalledTimes(1);
    const retry = start();
    expect(start()).toBe(retry);
    await retry;
    expect(stop).toHaveBeenCalledTimes(3);
    expect(create).toHaveBeenCalledTimes(2);
    expect(controller.state.phase).toBe('ready');
  });

  it('does not restart on close while the previous Host is still exiting', async () => {
    const exit = deferred<void>();
    let crash!: (error: Error) => void;
    const create = vi.fn((fail: (error: Error) => void) => {
      crash = fail;
      return { start: () => Promise.resolve(), stop: () => exit.promise };
    });
    const controller = new DesktopBackendController(create, () => {});
    await controller.start(() => Promise.resolve());
    crash(new Error('lost'));
    const retry = controller.start(() => Promise.resolve());
    const closed = controller.close();
    exit.resolve();
    await Promise.all([retry, closed]);
    expect(create).toHaveBeenCalledOnce();
    expect(controller.host).toBeUndefined();
  });

  it('shares concurrent startup and exposes only the ready host', async () => {
    const readiness = deferred<void>();
    const stop = vi.fn(() => Promise.resolve());
    const host: DesktopBackendHost = { start: () => readiness.promise, stop };
    const states: DesktopBackendState[] = [];
    const controller = new DesktopBackendController(
      () => host,
      (state) => states.push(state),
    );

    const first = controller.start(() => Promise.resolve());
    const second = controller.start(() => Promise.resolve());
    expect(second).toBe(first);
    expect(controller.host).toBeUndefined();

    readiness.resolve();
    await first;
    expect(controller.host).toBe(host);
    expect(states.map((state) => state.phase)).toEqual(['starting', 'ready']);

    await controller.close();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('keeps the Shell recoverable when a ready Host fails', async () => {
    let fail!: (error: Error) => void;
    const stop = vi.fn(() => Promise.resolve());
    const states: DesktopBackendState[] = [];
    const controller = new DesktopBackendController(
      (onFailure) => {
        fail = onFailure;
        return { start: () => Promise.resolve(), stop };
      },
      (state) => states.push(state),
    );

    await controller.start(() => Promise.resolve());
    fail(new Error('receiver crashed'));
    await vi.waitFor(() => {
      expect(controller.state).toMatchObject({ phase: 'error', message: 'receiver crashed' });
    });
    expect(stop).toHaveBeenCalledOnce();
    expect(states.map((state) => state.phase)).toEqual(['starting', 'ready', 'error']);
  });

  it('does not spawn a Host after close cancels pending preparation', async () => {
    const preparation = deferred<void>();
    const createHost = vi.fn(() => ({
      start: () => Promise.resolve(),
      stop: () => Promise.resolve(),
    }));
    const controller = new DesktopBackendController(createHost, () => undefined);

    const start = controller.start(() => preparation.promise);
    const close = controller.close();
    preparation.resolve();
    await Promise.all([start, close]);
    expect(createHost).not.toHaveBeenCalled();
  });
});
