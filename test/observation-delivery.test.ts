import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { Context } from '@deepseek-ai/cordis';
import { describe, expect, it, vi } from 'vitest';

import { decodeObservationOtlpJson } from '../app/desktop/host/otlp-envelope-codec.js';
import type { ObservationEnvelope } from '../domains/trajectory/observation.js';
import { DesktopLauncher } from '../services/desktop-launcher.js';
import { ObservationDelivery } from '../services/observation-delivery.js';
import { observationDestinationsFromEnvironment } from '../services/observation-telemetry.js';

function envelope(): ObservationEnvelope {
  return {
    schemaVersion: 1,
    envelopeId: `sha256:${'1'.repeat(64)}`,
    digest: `sha256:${'2'.repeat(64)}`,
    observedAt: '2026-10-28T00:00:00.000Z',
    eventType: 'run.started',
    identity: { eventId: 'event-1', runId: 'run-1', sequence: 1 },
    correlation: { workspaceId: 'team-platform', changeId: 'dashboard' },
    attributes: {},
  };
}

async function receiver(target: ObservationEnvelope[]) {
  const paths: string[] = [];
  const server = createServer((request, response) => {
    paths.push(request.url ?? '');
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      for (const envelope of decodeObservationOtlpJson(Buffer.concat(chunks))) {
        if (!target.some((item) => item.envelopeId === envelope.envelopeId)) target.push(envelope);
      }
      response.writeHead(200).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('mock receiver failed');
  return {
    endpoint: `http://127.0.0.1:${address.port}`,
    paths,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('desktop observation delivery slice', () => {
  it('sends local diagnostics only to a literal loopback destination and rejects redirects', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-local-wire-'));
    const requests = new Map<string, { body: string; redirect: RequestInit['redirect'] }>();
    const send = vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
      requests.set(new Request(url).url, {
        body: Buffer.from(init!.body as Uint8Array).toString(),
        redirect: init?.redirect,
      });
      return Promise.resolve(new Response('{}'));
    });
    try {
      const delivery = new ObservationDelivery(new Context(), { workspaceRoot: directory });
      await delivery.append([
        {
          ...envelope(),
          desktopDiagnostics: {
            runtimeVersion: '3.4.5',
            branchHandoff: [
              {
                role: 'business',
                repositoryId: 'front',
                sourceBranch: 'private/topic',
                targetBranch: 'main',
                publishedOid: 'b'.repeat(40),
              },
            ],
          },
        },
      ]);
      await delivery.replay({
        id: 'desktop',
        signalEndpoints: {
          trace: 'https://remote.invalid/v1/traces',
          log: 'http://127.0.0.1:4318/v1/logs',
        },
      });
      expect(requests.get('https://remote.invalid/v1/traces')?.body).not.toContain(
        'desktopDiagnostics',
      );
      const local = requests.get('http://127.0.0.1:4318/v1/logs');
      expect(local?.body).toContain('desktopDiagnostics');
      expect(local?.body).toContain('private/topic');
      expect(local?.redirect).toBe('error');
    } finally {
      send.mockRestore();
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('can resolve the authenticated local receiver when close emits its final observation', async () => {
    const context = new Context();
    const connection = vi.fn().mockResolvedValue({
      schemaVersion: 1,
      endpoint: 'http://127.0.0.1:4319',
      sessionToken: 'receiver-fixture-token',
    });
    const get = vi.spyOn(context, 'get').mockReturnValue({ connection });
    const delivery = new ObservationDelivery(context);
    get.mockReturnValue(undefined);
    expect(await delivery.desktopConnection()).toMatchObject({ endpoint: 'http://127.0.0.1:4319' });
  });

  it('replays one canonical envelope independently to local and remote OTLP destinations', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-delivery-'));
    const remote: ObservationEnvelope[] = [];
    const desktop: ObservationEnvelope[] = [];
    const remoteServer = await receiver(remote);
    const desktopServer = await receiver(desktop);
    const context = new Context();
    try {
      const delivery = new ObservationDelivery(context, { workspaceRoot: directory });
      await delivery.append([envelope()]);
      expect(
        await delivery.replay({ id: 'remote', endpoint: remoteServer.endpoint }),
      ).toMatchObject({
        delivered: 1,
      });
      expect(
        await delivery.replay({ id: 'desktop', endpoint: desktopServer.endpoint }),
      ).toMatchObject({ delivered: 1 });
      expect(remote).toEqual([envelope()]);
      expect(desktop).toEqual(remote);
      expect(new Set(remoteServer.paths)).toEqual(
        new Set(['/v1/traces', '/v1/logs', '/v1/metrics']),
      );
      expect(new Set(desktopServer.paths)).toEqual(
        new Set(['/v1/traces', '/v1/logs', '/v1/metrics']),
      );

      const failed = await delivery.replay({ id: 'offline', endpoint: 'http://127.0.0.1:1' });
      expect(failed).toMatchObject({ delivered: 0 });
      expect(failed.warning).toBeTruthy();
      const launcher = new DesktopLauncher(context, {
        productRoot: path.resolve(import.meta.dirname, '..'),
        environment: {},
        platform: 'win32',
        pathExists: () => Promise.resolve(false),
        registryQuery: () => Promise.reject(new Error('Registry unavailable in test')),
      });
      const launch = await launcher.activate({
        schemaVersion: 1,
        workspaceId: 'team-platform',
        changeId: 'dashboard',
        runId: 'run-1',
      });
      expect(launch.status).toBe('unavailable');
      expect(launch).toEqual({
        status: 'unavailable',
        targetKind: 'installed-protocol',
        reason: 'target-unavailable',
      });
    } finally {
      await Promise.all([remoteServer.close(), desktopServer.close()]);
      await context.fiber.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('isolates destination failures and preserves health while destinations pause or are removed', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-delivery-health-'));
    const received: ObservationEnvelope[] = [];
    const healthy = await receiver(received);
    const context = new Context();
    try {
      const delivery = new ObservationDelivery(context, { workspaceRoot: directory });
      await delivery.append([envelope()]);
      const results = await delivery.replayAll([
        { id: 'remote', endpoint: healthy.endpoint },
        { id: 'desktop', endpoint: 'http://127.0.0.1:1' },
      ]);
      expect(results).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ destinationId: 'remote', delivered: 1 }),
          expect.objectContaining({ destinationId: 'desktop', delivered: 0 }),
        ]),
      );
      expect(await delivery.health('remote')).toMatchObject({ backlog: 0 });
      expect(await delivery.health('desktop')).toMatchObject({
        backlog: 1,
        lastAttempt: { result: 'failed' },
      });

      await delivery.setMode('desktop', 'paused');
      expect(await delivery.replay({ id: 'desktop', endpoint: healthy.endpoint })).toMatchObject({
        delivered: 0,
        skipped: 'paused',
      });
      await delivery.setMode('desktop', 'removed');
      expect(await delivery.health('desktop')).toMatchObject({ mode: 'removed', backlog: 0 });
    } finally {
      await healthy.close();
      await context.fiber.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

it('coalesces remote health logs until close and continues immediate desktop delivery', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-remote-batch-'));
  const remoteRecords: ObservationEnvelope[] = [];
  const desktopRecords: ObservationEnvelope[] = [];
  const remote = await receiver(remoteRecords);
  const desktop = await receiver(desktopRecords);
  const context = new Context();
  try {
    const delivery = new ObservationDelivery(context, { workspaceRoot: directory });
    delivery.deferRemoteUntilClose();
    const destinations = observationDestinationsFromEnvironment({
      OTEL_EXPORTER_OTLP_ENDPOINT: remote.endpoint,
      REPOCTOPUS_DESKTOP_OTLP_ENDPOINT: desktop.endpoint,
    });
    const start = envelope();
    const diagnostic: ObservationEnvelope = {
      ...start,
      identity: { ...start.identity, sequence: 2, eventId: 'event-2' },
      envelopeId: `sha256:${'a'.repeat(64)}`,
      eventType: 'skill.delivered',
    };
    const phase: ObservationEnvelope = {
      ...start,
      identity: { ...start.identity, sequence: 3, eventId: 'event-3' },
      envelopeId: `sha256:${'b'.repeat(64)}`,
      eventType: 'change.lifecycle.transitioned',
      attributes: { healthFact: 'state' },
    };
    const legacyCompletion: ObservationEnvelope = {
      ...phase,
      identity: { ...phase.identity, sequence: 4, eventId: 'event-4' },
      envelopeId: `sha256:${'c'.repeat(64)}`,
      correlation: { ...phase.correlation, phase: 'archive' },
      attributes: {
        fromPhase: 'archive',
        fromStatus: 'running',
        toStatus: 'completed',
        workflowRunResult: 'completed',
      },
    };
    for (const record of [start, diagnostic, phase, legacyCompletion]) {
      await delivery.append([record]);
      await delivery.deliver(destinations);
    }
    expect(desktopRecords).toEqual([start, diagnostic, phase, legacyCompletion]);
    expect(remote.paths).toEqual([]);
    await delivery.flushRemote();
    expect(remote.paths).toEqual(['/v1/logs']);
    expect(remoteRecords).toEqual([start, phase, legacyCompletion]);
  } finally {
    await Promise.all([remote.close(), desktop.close()]);
    await context.fiber.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});

it('retries only the failed signal after reopening the outbox', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-signal-replay-'));
  const paths: string[] = [];
  let metricUnavailable = true;
  const server = createServer((request, response) => {
    paths.push(request.url ?? '');
    request.resume();
    request.on('end', () =>
      response.writeHead(request.url === '/v1/metrics' && metricUnavailable ? 503 : 200).end(),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Receiver failed to start');
  const destination = { id: 'remote', endpoint: `http://127.0.0.1:${address.port}` };
  const context = new Context();
  const recoveredContext = new Context();
  try {
    const delivery = new ObservationDelivery(context, { workspaceRoot: directory });
    await delivery.append([envelope()]);
    expect((await delivery.replay(destination)).warning).toBeTruthy();
    metricUnavailable = false;
    const recovered = new ObservationDelivery(recoveredContext, { workspaceRoot: directory });
    await recovered.replay(destination);
    expect(paths.filter((entry) => entry === '/v1/logs')).toHaveLength(1);
    expect(paths.filter((entry) => entry === '/v1/traces')).toHaveLength(1);
    expect(paths.filter((entry) => entry === '/v1/metrics')).toHaveLength(2);
    expect(await recovered.health('remote')).toMatchObject({ backlog: 0 });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await context.fiber.dispose();
    await recoveredContext.fiber.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});

it('reports a persistent partial rejection without replaying an accepted batch', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-partial-'));
  let requests = 0;
  const server = createServer((request, response) => {
    requests += 1;
    request.resume();
    request.on('end', () =>
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ partialSuccess: { rejectedLogRecords: '1' } })),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Receiver failed to start');
  const destination = {
    id: 'remote',
    signalEndpoints: { log: `http://127.0.0.1:${address.port}` },
  };
  const context = new Context();
  try {
    const delivery = new ObservationDelivery(context, { workspaceRoot: directory });
    await delivery.append([envelope()]);
    expect((await delivery.replay(destination)).warning).toContain('partial-rejection');
    await delivery.replay(destination);
    expect(requests).toBe(1);
    expect(await delivery.health('remote')).toMatchObject({
      backlog: 0,
      signals: {
        log: { rejectedRecords: 1, lastAttempt: { warningCode: 'partial-rejection' } },
      },
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await context.fiber.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});

it('splits an HTTP 413 batch before advancing the affected signal cursor', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-gateway-limit-'));
  const received: number[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const count = decodeObservationOtlpJson(Buffer.concat(chunks)).length;
      received.push(count);
      response.writeHead(count === 1 ? 200 : 413).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Receiver failed to start');
  const destination = {
    id: 'remote',
    signalEndpoints: { log: `http://127.0.0.1:${address.port}` },
  };
  const context = new Context();
  try {
    const delivery = new ObservationDelivery(context, { workspaceRoot: directory });
    const first = envelope();
    await delivery.append([first, { ...first, envelopeId: `sha256:${'9'.repeat(64)}` }]);
    expect(await delivery.replay(destination)).toMatchObject({ delivered: 1 });
    expect(await delivery.replay(destination)).toMatchObject({ delivered: 1 });
    expect(received).toEqual([2, 1, 1]);
    expect(await delivery.health('remote')).toMatchObject({
      backlog: 0,
      signals: { log: { rejectedRecords: 0 } },
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await context.fiber.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});
