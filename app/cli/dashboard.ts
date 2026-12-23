import { fork, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';

import { withRecoverableFileLock } from '../../platform/runtime/recoverable-file-lock.js';
import { PRODUCT_VERSION } from '../../platform/product/version.js';
import { ObservationPipeline } from '../../services/observation-pipeline.js';
import {
  changeProjectionView,
  replayChangeProjection,
} from '../../domains/trajectory/projection.js';
import { isDesktopProjectionSnapshot } from '../desktop/shared/renderer-contract.js';
import { personalPreferences, type DashboardPreference } from './preferences.js';

function dashboardOverride(environment: NodeJS.ProcessEnv) {
  const mode = environment.REPOCTOPUS_DASHBOARD?.trim().toLowerCase();
  return mode === 'on' || mode === 'off' ? mode : undefined;
}

export function shouldOpenDashboard(
  environment: NodeJS.ProcessEnv,
  platform = process.platform,
  preference: DashboardPreference = 'auto',
) {
  const mode = dashboardOverride(environment) ?? preference;
  if (mode === 'off' || environment.VITEST) return false;
  if (mode === 'on') return true;
  if (
    (environment.CI && !/^(false|0|no|off)$/iu.test(environment.CI.trim())) ||
    environment.SSH_CONNECTION ||
    environment.SSH_TTY
  )
    return false;
  return (
    platform === 'win32' ||
    platform === 'darwin' ||
    !!(environment.DISPLAY || environment.WAYLAND_DISPLAY)
  );
}

export async function personalSettings(value?: string, delivery?: string) {
  const { dashboard, git } = await personalPreferences(value, delivery);
  return {
    dashboard,
    git,
    autoOpen: shouldOpenDashboard(process.env, process.platform, dashboard),
    environmentOverride: dashboardOverride(process.env),
  };
}

export async function autoOpenDashboard(workspace: string, productRoot: string) {
  // A process override (including headless Eval) needs no personal file.
  if (process.env.VITEST) return;
  const preference = dashboardOverride(process.env) ?? (await personalPreferences()).dashboard;
  if (shouldOpenDashboard(process.env, process.platform, preference)) {
    await launchDashboard(workspace, productRoot, 'auto');
  }
}

export function dashboardActivity(command: string, details: boolean, result: unknown) {
  if (details || !['run start', 'run resume', 'run next', 'run decide'].includes(command))
    return false;
  const view = result as {
    changeLifecycle?: { status?: string };
    executionAcquired?: boolean;
  } | null;
  const status = view?.changeLifecycle?.status;
  if (!status)
    return command === 'run start' || command === 'run resume' || view?.executionAcquired === true;
  return !['completed', 'failed', 'manually_ended', 'migration_required'].includes(status);
}

async function openBrowser(url: string) {
  const [program, args] =
    process.platform === 'win32'
      ? ([
          path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'rundll32.exe'),
          ['url.dll,FileProtocolHandler', url],
        ] as const)
      : ([process.platform === 'darwin' ? 'open' : 'xdg-open', [url]] as const);
  const child = spawn(program, args, {
    cwd: homedir(),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  // Launchers can spawn successfully and still fail (e.g. no URL handler).
  try {
    const exit: unknown[] = await once(child, 'exit', { signal: AbortSignal.timeout(750) });
    if (exit[0] !== 0) throw new Error('Browser launcher failed');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ABORT_ERR') throw error;
  } finally {
    child.unref();
  }
}

function dashboardReader(workspace: string) {
  const directory = path.join(workspace, '.repoctopus', 'telemetry');
  let revision = '';
  let body = '';
  let pending: Promise<string> | undefined;
  async function read() {
    const stamp = await stat(ObservationPipeline.filePath(directory), { bigint: true }).catch(
      (e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return null;
        throw e;
      },
    );
    const next = stamp ? [stamp.mtimeNs, stamp.ino, stamp.size].join('-') : 'empty';
    if (revision !== next) {
      const records = await ObservationPipeline.history(directory);
      const projection = changeProjectionView(replayChangeProjection(records));
      if (!isDesktopProjectionSnapshot(projection)) throw new Error('Invalid dashboard snapshot');
      body = JSON.stringify(projection);
      revision = next;
    }
    return body;
  }
  return () =>
    (pending ??= read().finally(() => {
      pending = undefined;
    }));
}

export async function serveDashboard(workspace: string, productRoot: string) {
  const root = path.join(productRoot, 'dist', 'dashboard', 'renderer');
  const index = await readFile(path.join(root, 'index.html'));
  const token = randomBytes(32).toString('hex');
  const snapshot = dashboardReader(workspace);
  let origin = '';
  const startedAt = Date.now();
  let lastView: number | undefined;
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    const reject = (status: number) => {
      res.writeHead(status).end();
    };
    if (req.method !== 'GET') return reject(405);
    if (
      'http://' + req.headers.host !== origin ||
      (req.headers.origin && req.headers.origin !== origin)
    )
      return reject(403);
    const route = req.url ?? '';
    if (route === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(index);
      return;
    }
    if (/^\/assets\/[\w-]+\.(?:js|css)$/u.test(route)) {
      const type = route.endsWith('.css') ? 'text/css' : 'text/javascript';
      void readFile(path.join(root, route)).then(
        (data) => res.writeHead(200, { 'Content-Type': type }).end(data),
        () => reject(404),
      );
      return;
    }
    if (route !== '/snapshot' && route !== '/health') return reject(404);
    if (req.headers.authorization !== 'Bearer ' + token) return reject(403);
    res.setHeader('Content-Type', 'application/json');
    if (route === '/health') {
      res.end(JSON.stringify({ recent: lastView !== undefined && Date.now() - lastView < 15000 }));
      return;
    }
    lastView = Date.now();
    void snapshot().then(
      (body) => res.end(body),
      () => reject(503),
    );
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No loopback port available');
  origin = 'http://127.0.0.1:' + address.port;
  // A background worker should not survive an abandoned or closed tab indefinitely.
  const idle = setInterval(() => {
    if (Date.now() - (lastView ?? startedAt) > 120000) server.close();
  }, 15000);
  idle.unref();
  server.on('close', () => clearInterval(idle));
  return { server, connection: { port: address.port, token } };
}

type Connection = { port: number; token: string; openedAt?: number };
function connection(value: unknown): Connection {
  const { port, token, openedAt } = value as Connection;
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    typeof token !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(token)
  )
    throw new Error('Invalid dashboard connection');
  return { port, token, ...(typeof openedAt === 'number' ? { openedAt } : {}) };
}
function originOf(info: Connection) {
  return 'http://127.0.0.1:' + info.port;
}

async function worker(workspace: string, productRoot: string) {
  const child = fork(
    path.join(productRoot, 'dist', 'repoctopus.mjs'),
    ['--dashboard-worker', workspace],
    {
      detached: true,
      stdio: 'ignore',
      execArgv: [],
    },
  );
  const timeout = AbortSignal.timeout(5000);
  try {
    const [info] = (await once(child, 'message', { signal: timeout })) as unknown[];
    return connection(info);
  } catch (error) {
    child.kill();
    throw error;
  } finally {
    if (child.connected) child.disconnect();
    child.unref();
  }
}

export async function launchDashboard(
  workspace: string,
  productRoot: string,
  mode: 'auto' | 'open' | 'url',
) {
  const root = await realpath(workspace);
  const directory = path.join(homedir(), '.repoctopus', 'dashboard');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const key = createHash('sha256').update(root).update(PRODUCT_VERSION).digest('hex');
  const file = path.join(directory, key + '.json');
  return withRecoverableFileLock(
    file + '.lock',
    async () => {
      let info: Connection;
      let recent = false;
      try {
        info = connection(JSON.parse(await readFile(file, 'utf8')));
        const response = await fetch(originOf(info) + '/health', {
          headers: { Authorization: 'Bearer ' + info.token },
          redirect: 'error',
          signal: AbortSignal.timeout(750),
        });
        if (!response.ok) throw new Error('Dashboard offline');
        recent =
          ((await response.json()) as { recent: boolean }).recent ||
          (info.openedAt !== undefined && Date.now() - info.openedAt < 5000);
      } catch {
        info = await worker(root, productRoot);
        await writeFile(file, JSON.stringify(info), { mode: 0o600 });
      }
      const url = originOf(info) + '/#' + info.token;
      const open = mode === 'open' || (mode === 'auto' && !recent);
      const opened =
        open &&
        (await openBrowser(url).then(
          () => true,
          () => false,
        ));
      if (opened)
        await writeFile(file, JSON.stringify({ ...info, openedAt: Date.now() }), { mode: 0o600 });
      if (open && !opened && mode === 'auto') throw new Error('Browser launcher failed');
      return { url, opened };
    },
    { timeoutMs: 6000 },
  );
}
