import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { serveDashboard, shouldOpenDashboard } from '../app/cli/dashboard.js';
import { ObservationPipeline } from '../services/observation-pipeline.js';
import { createWorkflowObservationEnvelopes } from '../domains/trajectory/observation.js';
import type { TrajectoryEvent } from '../domains/trajectory/types.js';

const root = path.resolve(import.meta.dirname, '..');

it('defaults to automatic browser activation only for graphical user sessions', () => {
  expect(shouldOpenDashboard({}, 'win32')).toBe(true);
  expect(shouldOpenDashboard({}, 'linux')).toBe(false);
  expect(shouldOpenDashboard({ DISPLAY: ':0' }, 'linux')).toBe(true);
  for (const environment of [
    { CI: '1' },
    { REPOCTOPUS_DASHBOARD: 'off' },
    { SSH_CONNECTION: 'host' },
    { VITEST: 'true' },
  ])
    expect(shouldOpenDashboard(environment, 'win32')).toBe(false);
});

async function fixture() {
  const workspace = await mkdtemp(path.join(tmpdir(), 'dashboard-'));
  const directory = path.join(workspace, '.repoctopus', 'telemetry');
  const pipeline = await ObservationPipeline.open(directory);
  const { server, connection } = await serveDashboard(workspace, root);
  const origin = 'http://127.0.0.1:' + connection.port;
  const headers = { Authorization: 'Bearer ' + connection.token };
  const snapshot = () => fetch(origin + '/snapshot', { headers });
  const close = async () => {
    server.close();
    server.closeAllConnections();
    await rm(workspace, { recursive: true, force: true });
  };
  return {
    pipeline,
    origin,
    headers,
    snapshot,
    close,
    file: ObservationPipeline.filePath(directory),
  };
}

it('serves a read-only local dashboard and replays retained history without touching delivery cursors', async () => {
  const { origin, headers, pipeline, snapshot, close, file } = await fixture();
  try {
    expect((await fetch(origin)).headers.get('content-security-policy')).toContain(
      "frame-ancestors 'none'",
    );
    expect((await fetch(origin + '/snapshot')).status).toBe(403);
    expect(
      (
        await fetch(origin + '/snapshot', {
          headers: { ...headers, origin: 'http://other.example' },
        })
      ).status,
    ).toBe(403);
    expect((await fetch(origin + '/snapshot', { headers, method: 'POST' })).status).toBe(405);
    expect((await fetch(origin + '/package.json', { headers })).status).toBe(404);
    expect(await (await snapshot()).json()).toMatchObject({ changes: [] });
    const event: TrajectoryEvent = {
      schemaVersion: 1,
      eventId: 'start',
      runId: 'run-demo',
      sequence: 1,
      stateVersion: 1,
      type: 'run.started',
      timestamp: '2026-12-15T01:00:00.000Z',
      compositionDigest: 'composition',
      data: { phase: 'build' },
    };
    await pipeline.append(
      createWorkflowObservationEnvelopes([event], [event], {
        workspaceId: 'team',
        changeId: 'demo',
      }),
    );
    const before = await readFile(file, 'utf8');
    const response = await snapshot();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      changes: [
        {
          runId: 'run-demo',
          phases: ['shape', 'build', 'verify', 'archive'].map((phase) => ({ phase })),
          buildActions: [],
        },
      ],
      seenEnvelopeIds: [],
      receivedSequences: {},
    });
    expect(await readFile(file, 'utf8')).toBe(before);
  } finally {
    await close();
  }
});

it('keeps the first read failure visible and recovers in place without spawning another host', async () => {
  const { snapshot, file, close } = await fixture();
  try {
    await writeFile(file, 'malformed private data');
    const response = await snapshot();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('private');
    await rm(file);
    expect((await snapshot()).status).toBe(200);
  } finally {
    await close();
  }
});
