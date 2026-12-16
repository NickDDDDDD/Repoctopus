import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcess, spawn } from 'node:child_process';

import {
  decodeDesktopLaunchContext,
  desktopLaunchContextArgument,
  desktopLaunchContextFromArguments,
  desktopLaunchContextFromUrl,
  desktopLaunchContextUrl,
  encodeDesktopLaunchContext,
} from '../app/desktop/shared/launch-context.js';
import {
  isDesktopHostEvent,
  isDesktopShellCommand,
  MAX_DESKTOP_PROJECTION_CHARS,
} from '../app/desktop/shared/host-protocol.js';
import { createEmptyChangeProjection } from '../domains/trajectory/projection.js';
import { DesktopBackendController } from '../app/desktop/main/backend-controller.js';
import {
  isDesktopShellState,
  isDesktopProjectionUpdate,
} from '../app/desktop/shared/renderer-contract.js';
import {
  claimDesktopSingleInstance,
  type DesktopSecondInstanceListener,
} from '../app/desktop/main/single-instance.js';
import { DesktopHostProcess } from '../app/desktop/main/host-process.js';

const context = {
  schemaVersion: 1 as const,
  workspaceId: 'team-platform',
  changeId: 'add-dashboard',
  runId: 'change-add-dashboard-1234',
};

describe('Desktop versioned protocol', () => {
  const ready = {
    protocolVersion: 1,
    type: 'ready',
    snapshot: {
      apiVersion: 'repoctopus.desktop/v1alpha1',
      protocolVersion: 1,
      phase: 'ready',
      activeContext: null,
      selectedContext: null,
    },
    projection: createEmptyChangeProjection(),
    receiver: {
      schemaVersion: 1,
      endpoint: 'http://127.0.0.1:12345',
      sessionToken: 's'.repeat(32),
    },
  };

  it('limits history separately from control fields and still validates its schema', () => {
    expect(isDesktopHostEvent(ready)).toBe(true);
    expect(
      isDesktopHostEvent({
        ...ready,
        snapshot: { ...ready.snapshot, activeContext: { sessionToken: 'private' } },
      }),
    ).toBe(false);
    expect(
      isDesktopHostEvent({
        protocolVersion: 1,
        type: 'projection-updated',
        snapshot: { ...ready.projection, version: 2 },
        delta: { schemaVersion: 1, previousVersion: 0, version: 1, eventId: 'event', runId: 'run' },
      }),
    ).toBe(false);
    expect(
      isDesktopHostEvent({
        ...ready,
        receiver: { ...ready.receiver, sessionToken: 's'.repeat(65536) },
      }),
    ).toBe(false);
    expect(isDesktopHostEvent({ ...ready, projection: { ...ready.projection, version: -1 } })).toBe(
      false,
    );
    expect(
      isDesktopHostEvent({
        ...ready,
        projection: {
          ...ready.projection,
          seenEnvelopeIds: ['a'.repeat(MAX_DESKTOP_PROJECTION_CHARS)],
        },
      }),
    ).toBe(false);
  });

  it('rejects incomplete Run data before a card can render on startup or update', () => {
    const projection = {
      ...ready.projection,
      version: 1,
      changes: [{ phases: [], buildActions: [] }],
    };
    const update = {
      protocolVersion: 1,
      type: 'projection-updated',
      snapshot: projection,
      delta: { schemaVersion: 1, previousVersion: 0, version: 1, eventId: 'event', runId: 'run' },
    };
    expect(isDesktopHostEvent({ ...ready, projection })).toBe(false);
    expect(
      isDesktopShellState({
        protocolVersion: 1,
        phase: 'ready',
        snapshot: ready.snapshot,
        projection,
      }),
    ).toBe(false);
    expect(isDesktopHostEvent(update)).toBe(false);
    expect(isDesktopProjectionUpdate(update)).toBe(false);
  });

  it('recovers from repeated unacknowledged exits and ignores failed Host events', async () => {
    const onReady = vi.fn();
    const send = vi.fn();
    const children: ChildProcess[] = [];
    const controller = new DesktopBackendController(
      (onFailure) => {
        const child = Object.assign(new EventEmitter(), {
          connected: true,
          stderr: new PassThrough(),
          kill: vi.fn(() => true),
          send,
        }) as unknown as ChildProcess;
        children.push(child);
        return new DesktopHostProcess({
          executable: 'electron.exe',
          entry: 'host.mjs',
          productRoot: '.',
          onFailure,
          onReady,
          spawnChild: (() => child) as typeof spawn,
        });
      },
      () => {},
    );
    const start = () => controller.start(() => Promise.resolve());
    const first = start();
    await vi.waitFor(() => expect(children).toHaveLength(1));
    children[0]!.stderr!.emit('data', 'secret diagnostic');
    children[0]!.emit('close', 1, null);
    await expect(first).rejects.toThrow(/意外退出/u);
    expect(controller.state.phase).toBe('error');
    if (controller.state.phase === 'error')
      expect(controller.state.message).not.toContain('secret');
    const second = start();
    await vi.waitFor(() => expect(children).toHaveLength(2));
    children[1]!.emit('message', { ...ready, protocolVersion: 0 });
    children[1]!.emit('close', 1, null);
    await expect(second).rejects.toThrow(/消息格式/u);
    expect(controller.state.phase).toBe('error');
    const retry = start();
    expect(start()).toBe(retry);
    await vi.waitFor(() => expect(children).toHaveLength(3));
    children[2]!.emit('message', ready);
    await retry;
    children[0]!.emit('message', ready);
    children[1]!.emit('message', { protocolVersion: 1, type: 'fatal', message: 'stale' });
    expect(onReady).toHaveBeenCalledOnce();
    expect(controller.state.phase).toBe('ready');
    send.mockClear();
    const close = controller.close();
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    children[2]!.emit('message', { protocolVersion: 1, type: 'shutdown-complete' });
    children[2]!.emit('close', 0, null);
    await close;
  });

  it('settles an in-flight start even if shutdown arrives before ready', async () => {
    const child = Object.assign(new EventEmitter(), {
      connected: true,
      send: vi.fn(),
    }) as unknown as ChildProcess;
    const host = new DesktopHostProcess({
      executable: 'electron.exe',
      entry: 'host.mjs',
      productRoot: '.',
      spawnChild: (() => child) as typeof spawn,
    });
    const start = host.start();
    const stop = host.stop();
    child.emit('message', { protocolVersion: 1, type: 'shutdown-complete' });
    child.emit('close', 0, null);
    await stop;
    await expect(start).rejects.toThrow('cancelled');
  });
  it('round-trips a bounded launch context through second-instance arguments', () => {
    const encoded = encodeDesktopLaunchContext(context);
    expect(decodeDesktopLaunchContext(encoded)).toEqual(context);
    expect(desktopLaunchContextFromArguments([desktopLaunchContextArgument(context)])).toEqual(
      context,
    );
    expect(() =>
      decodeDesktopLaunchContext(
        Buffer.from(JSON.stringify({ ...context, schemaVersion: 2 })).toString('base64url'),
      ),
    ).toThrow(/version/u);
    expect(() => encodeDesktopLaunchContext({ ...context, runId: 'r'.repeat(300) })).toThrow(
      /runId/u,
    );
  });

  it('round-trips the same context through the installed protocol URL', () => {
    const url = desktopLaunchContextUrl(context);
    expect(url).toMatch(/^repoctopus:\/\/activate\//u);
    expect(desktopLaunchContextFromUrl(url)).toEqual(context);
    expect(() => desktopLaunchContextFromUrl('https://activate.invalid/context')).toThrow(
      /protocol/u,
    );
    expect(() => desktopLaunchContextFromUrl('repoctopus://other/context')).toThrow(/host/u);
    expect(() => desktopLaunchContextFromUrl(`${url}?command=secret`)).toThrow(/query/u);
    expect(() =>
      desktopLaunchContextFromUrl(
        `repoctopus://activate/${Buffer.from(
          JSON.stringify({ ...context, schemaVersion: 2 }),
        ).toString('base64url')}`,
      ),
    ).toThrow(/version/u);
  });

  it('fails closed for unknown, oversized, or malformed Host and Renderer payloads', () => {
    expect(isDesktopHostEvent({ type: 'ready', protocolVersion: 2, snapshot: {} })).toBe(false);
    expect(
      isDesktopHostEvent({ type: 'fatal', protocolVersion: 1, message: 'x'.repeat(65_537) }),
    ).toBe(false);
    expect(isDesktopShellCommand({ type: 'activate-context', protocolVersion: 1, context })).toBe(
      true,
    );
    expect(isDesktopShellCommand({ type: 'activate-context', protocolVersion: 9, context })).toBe(
      false,
    );
    expect(
      isDesktopShellCommand({ type: 'select-change', protocolVersion: 1, selection: context }),
    ).toBe(true);
    expect(
      isDesktopShellCommand({
        type: 'select-change',
        protocolVersion: 1,
        selection: { ...context, runId: 'r'.repeat(300) },
      }),
    ).toBe(false);
    expect(isDesktopShellState({ protocolVersion: 1, phase: 'starting' })).toBe(true);
    expect(isDesktopShellState({ protocolVersion: 1, phase: 'unknown' })).toBe(false);
  });

  it('forwards only a validated launch context from the transient second instance', () => {
    let listener: DesktopSecondInstanceListener | undefined;
    const activate = vi.fn();
    const requestSingleInstanceLock = vi.fn(() => true);
    const owns = claimDesktopSingleInstance(
      {
        requestSingleInstanceLock,
        quit: vi.fn(),
        on: (_event, registered) => {
          listener = registered;
        },
      },
      context,
      activate,
    );

    expect(owns).toBe(true);
    expect(requestSingleInstanceLock).toHaveBeenCalledWith(
      expect.objectContaining({ repoctopusLaunchContext: encodeDesktopLaunchContext(context) }),
    );
    listener?.({}, [desktopLaunchContextArgument(context)], '.', {});
    expect(activate).toHaveBeenCalledWith(context);
    listener?.({}, [desktopLaunchContextUrl(context)], '.', {});
    expect(activate).toHaveBeenLastCalledWith(context);
    listener?.({}, ['--repoctopus-launch=not-base64'], '.', {});
    expect(activate).toHaveBeenLastCalledWith(null);
  });

  it('fails a Host that misses the bounded readiness deadline', async () => {
    vi.useFakeTimers();
    try {
      const kill = vi.fn(() => true);
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        connected: true,
        send: vi.fn(),
        kill,
      }) as unknown as ChildProcess;
      const host = new DesktopHostProcess({
        executable: 'electron.exe',
        entry: 'host.mjs',
        productRoot: 'C:\\repoctopus',
        readyDeadlineMs: 10,
        spawnChild: vi.fn(() => child) as unknown as typeof spawn,
      });

      const started = host.start();
      const rejected = expect(started).rejects.toThrow(/readiness deadline/u);
      await vi.advanceTimersByTimeAsync(11);
      await rejected;
      expect(kill).toHaveBeenCalledWith('SIGTERM');
    } finally {
      vi.useRealTimers();
    }
  });
});
