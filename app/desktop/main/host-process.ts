import { spawn, type ChildProcess } from 'node:child_process';

import type { DesktopApplicationSnapshot } from '../../../services/desktop-application.js';
import type { DesktopLaunchContext } from '../shared/launch-context.js';
import { DESKTOP_HOST_PROTOCOL_VERSION, isDesktopHostEvent } from '../shared/host-protocol.js';
import type {
  ChangeProjectionDelta,
  ChangeProjectionSnapshot,
} from '../../../domains/trajectory/projection.js';
import type { DesktopReceiverConnection } from '../../../services/desktop-receiver.js';
import { desktopNodeEnvironment } from './node-environment.js';

const GRACEFUL_STOP_MS = 10_000;
const TERMINATION_STOP_MS = 5_000;
const READY_DEADLINE_MS = 15_000;

async function exitsWithin(exit: Promise<void>, milliseconds: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
    }, milliseconds);
    timer.unref();
  });
  try {
    return await Promise.race([exit.then(() => true), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export interface DesktopHostReady {
  snapshot: DesktopApplicationSnapshot;
  receiver: DesktopReceiverConnection;
  projection: ChangeProjectionSnapshot;
}

export interface DesktopHostProjectionUpdate {
  snapshot: ChangeProjectionSnapshot;
  delta: ChangeProjectionDelta;
}

export interface DesktopHostProcessOptions {
  executable: string;
  entry: string;
  productRoot: string;
  environment?: NodeJS.ProcessEnv;
  onReady?: (ready: DesktopHostReady) => void;
  onSnapshot?: (ready: DesktopHostReady) => void;
  onProjection?: (update: DesktopHostProjectionUpdate) => void;
  onFailure?: (error: Error) => void;
  readyDeadlineMs?: number;
  spawnChild?: typeof spawn;
}

/** One Cordis Desktop Host running under the Electron executable in Node mode. */
export class DesktopHostProcess {
  private child: ChildProcess | undefined;
  private readyResolve!: (ready: DesktopHostReady) => void;
  private readyReject!: (error: Error) => void;
  private readonly readyPromise = new Promise<DesktopHostReady>((resolve, reject) => {
    this.readyResolve = resolve;
    this.readyReject = reject;
  });
  private exitPromise: Promise<void> | undefined;
  private failureReported = false;
  private stopping = false;
  private shutdownCompleted = false;
  private readyTimer: ReturnType<typeof setTimeout> | undefined;
  private readyState: DesktopHostReady | undefined;

  constructor(private readonly options: DesktopHostProcessOptions) {}

  async start(): Promise<DesktopHostReady> {
    if (this.child !== undefined) return this.readyPromise;
    const child = (this.options.spawnChild ?? spawn)(
      this.options.executable,
      [this.options.entry, this.options.productRoot],
      {
        cwd: this.options.productRoot,
        env: desktopNodeEnvironment(this.options.environment),
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        windowsHide: true,
      },
    );
    this.child = child;
    this.readyTimer = setTimeout(() => {
      this.fail(new Error('Repoctopus Desktop Host readiness deadline exceeded'));
      child.kill('SIGTERM');
    }, this.options.readyDeadlineMs ?? READY_DEADLINE_MS);
    this.readyTimer.unref();
    child.stdout?.pipe(process.stdout);
    // Drain the pipe without copying arbitrary process diagnostics into the renderer.
    child.stderr?.resume();
    child.on('message', (message: unknown) => {
      if (this.stopping || this.failureReported) {
        if (this.stopping && isDesktopHostEvent(message) && message.type === 'shutdown-complete')
          this.shutdownCompleted = true;
        return;
      }
      if (!isDesktopHostEvent(message)) {
        this.fail(new Error('Desktop Host 消息格式无效或超过传输上限。'));
        child.kill('SIGTERM');
        return;
      }
      if (message.type === 'ready') {
        this.clearReadyTimer();
        const ready = {
          snapshot: message.snapshot,
          receiver: message.receiver,
          projection: message.projection,
        };
        this.readyState = ready;
        try {
          this.options.onReady?.(ready);
          this.readyResolve(ready);
        } catch (error) {
          this.fail(
            error instanceof Error ? error : new Error('Desktop Host ready listener failed'),
          );
          child.kill('SIGTERM');
        }
      } else if (message.type === 'snapshot-updated') {
        if (this.readyState !== undefined) {
          this.readyState = { ...this.readyState, snapshot: message.snapshot };
          this.options.onSnapshot?.(this.readyState);
        }
      } else if (message.type === 'projection-updated') {
        if (this.readyState !== undefined) {
          this.readyState = { ...this.readyState, projection: message.snapshot };
        }
        this.options.onProjection?.({ snapshot: message.snapshot, delta: message.delta });
      } else if (message.type === 'fatal') {
        this.fail(new Error(message.message));
      } else {
        this.fail(new Error('Repoctopus Desktop Host acknowledged an unrequested shutdown'));
      }
    });
    child.once('error', (error) => {
      this.fail(error);
    });
    this.exitPromise = new Promise<void>((resolve) => {
      child.once('close', (code, signal) => {
        this.clearReadyTimer();
        if (!this.stopping) {
          this.fail(
            new Error(`Desktop Host 意外退出（退出码 ${String(code)}，信号 ${String(signal)}）。`),
          );
        }
        resolve();
      });
    });
    return this.readyPromise;
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (child === undefined) return;
    this.stopping = true;
    this.clearReadyTimer();
    // Cancelling before ready must also settle the controller's in-flight start.
    this.readyReject(new Error('Desktop Host startup cancelled'));
    if (child.connected) {
      child.send({ protocolVersion: DESKTOP_HOST_PROTOCOL_VERSION, type: 'shutdown' }, (error) => {
        if (error !== null) this.fail(error);
      });
    }
    const exited = this.exitPromise ?? Promise.resolve();
    const graceful = await exitsWithin(exited, GRACEFUL_STOP_MS);
    if (!graceful) child.kill('SIGTERM');
    if (!(await exitsWithin(exited, TERMINATION_STOP_MS))) {
      child.kill('SIGKILL');
      if (!(await exitsWithin(exited, TERMINATION_STOP_MS))) {
        throw new Error('Repoctopus Desktop Host did not exit after SIGKILL');
      }
    }
    this.child = undefined;
    this.readyState = undefined;
    // A failed Host can no longer acknowledge shutdown. Its close event proves exit.
    if (graceful && !this.shutdownCompleted && !this.failureReported) {
      throw new Error('Repoctopus Desktop Host exited without acknowledging shutdown');
    }
  }

  activate(context: DesktopLaunchContext): void {
    const child = this.child;
    if (child?.connected) {
      child.send({
        protocolVersion: DESKTOP_HOST_PROTOCOL_VERSION,
        type: 'activate-context',
        context,
      });
    }
  }

  select(selection: DesktopLaunchContext): void {
    const child = this.child;
    if (child?.connected) {
      child.send({
        protocolVersion: DESKTOP_HOST_PROTOCOL_VERSION,
        type: 'select-change',
        selection,
      });
    }
  }

  private clearReadyTimer(): void {
    if (this.readyTimer !== undefined) clearTimeout(this.readyTimer);
    this.readyTimer = undefined;
  }

  private fail(error: Error): void {
    this.readyReject(error);
    if (!this.failureReported && !this.stopping) {
      this.failureReported = true;
      try {
        this.options.onFailure?.(error);
      } catch (listenerError) {
        console.error('desktop host failure listener failed', listenerError);
      }
    }
  }
}
