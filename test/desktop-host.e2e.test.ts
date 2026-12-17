import { execFile, fork, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { describe, expect, it, vi } from 'vitest';

import { isDesktopHostEvent } from '../app/desktop/shared/host-protocol.js';
import {
  isDesktopProjectionUpdate,
  isDesktopShellState,
} from '../app/desktop/shared/renderer-contract.js';
import { DesktopBackendController } from '../app/desktop/main/backend-controller.js';
import {
  DesktopHostProcess,
  type DesktopHostProjectionUpdate,
} from '../app/desktop/main/host-process.js';
import { encodeObservationOtlpJson } from '../app/desktop/host/otlp-envelope-codec.js';
import type { ObservationEnvelope } from '../domains/trajectory/observation.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const productRoot = path.resolve(import.meta.dirname, '..');
const hostEntry = path.join(productRoot, 'dist', 'desktop', 'host.mjs');
const smokeEntry = path.join(productRoot, 'scripts', 'smoke-desktop.mjs');
const electronExecutable = require('electron') as string;

function nextMessage(child: ChildProcess): Promise<unknown> {
  return new Promise((resolve, reject) => {
    child.once('message', resolve);
    child.once('error', reject);
  });
}

describe('Desktop Host process', () => {
  it('retries a real failed Host after its history directory becomes available', async () => {
    const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-retry-'));
    const unavailable = path.join(dataRoot, 'projection');
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      REPOCTOPUS_DESKTOP_DATA_ROOT: dataRoot,
    };
    delete environment.REPOCTOPUS_DESKTOP_DISCOVERY_ROOT;
    const phases: string[] = [];
    const controller = new DesktopBackendController(
      (onFailure) =>
        new DesktopHostProcess({
          executable: process.execPath,
          entry: hostEntry,
          productRoot,
          environment,
          onFailure,
        }),
      (state) => phases.push(state.phase),
    );
    const start = () => controller.start(() => Promise.resolve());
    try {
      await writeFile(unavailable, 'occupied');
      await expect(start()).rejects.toThrow('恢复本地观测历史');
      expect(controller.state.phase).toBe('error');
      if (controller.state.phase === 'error')
        expect(controller.state.message).not.toContain(dataRoot);
      await rm(unavailable);
      await start();
      expect(phases).toEqual(['starting', 'error', 'starting', 'ready']);
      expect(controller.host).toBeDefined();
    } finally {
      try {
        await controller.close();
      } finally {
        await rm(dataRoot, { recursive: true, force: true });
      }
    }
  }, 20000);

  it('restores a large projection and keeps receiving updates after a restart', async () => {
    const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-host-recovery-'));
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      REPOCTOPUS_DESKTOP_DATA_ROOT: dataRoot,
    };
    delete environment.REPOCTOPUS_DESKTOP_DISCOVERY_ROOT;
    const updates: DesktopHostProjectionUpdate[] = [];
    const createHost = () =>
      new DesktopHostProcess({
        executable: process.execPath,
        entry: hostEntry,
        productRoot,
        environment,
        onProjection: (update) => updates.push(update),
      });
    const observation = (id: number): ObservationEnvelope => ({
      schemaVersion: 1,
      envelopeId: `sha256:${String(id).padStart(64, '0')}`,
      digest: `sha256:${String(id + 100).padStart(64, '0')}`,
      observedAt: '2026-10-28T00:00:00.000Z',
      eventType: 'work.created',
      identity: { eventId: `event-${id}`, runId: `run-${id}`, sequence: 1 },
      correlation: { workspaceId: 'team', changeId: `change-${id}`, phase: 'build' },
      attributes: {},
    });
    const post = async (host: DesktopHostProcess, batch: ObservationEnvelope[]) => {
      const { receiver } = await host.start();
      const response = await fetch(`${receiver.endpoint}/v1/logs`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${receiver.sessionToken}`,
          'content-type': 'application/json',
        },
        body: encodeObservationOtlpJson(batch, 'log'),
      });
      expect(response.status).toBe(200);
    };
    let host = createHost();
    try {
      await post(
        host,
        Array.from({ length: 40 }, (_, i) => observation(i)),
      );
      await vi.waitFor(() => expect(updates).toHaveLength(1));
      const before = updates[0]!.snapshot;
      expect(isDesktopProjectionUpdate(updates[0])).toBe(true);
      const invalidChanges = [
        { runId: undefined },
        { phases: [null] },
        { phases: [{ ...before.changes[0]!.phases[0], phase: '__proto__' }] },
        { displayState: 'unknown-status' },
        { health: {} },
        { phases: [{ phase: 'open' }] },
        { delegations: [{}] },
        { health: { transition: { reasons: [null] } } },
        { evidence: [{}] },
      ];
      expect(JSON.stringify(before).length).toBeGreaterThan(65536);
      await host.stop();
      host = createHost();
      const restored = await host.start();
      expect(restored.projection).toEqual(before);
      for (const projection of [
        ...invalidChanges.map((invalid) => ({
          ...before,
          changes: [{ ...before.changes[0], ...invalid }],
        })),
        { ...before, freshness: [] },
        { ...before, pendingEnvelopes: {} },
        { ...before, seenEnvelopeIds: ['private'] },
        { ...before, receivedSequences: { run: [1] } },
      ]) {
        const update = { ...updates[0], snapshot: projection };
        expect(
          isDesktopHostEvent({ ...restored, type: 'ready', protocolVersion: 1, projection }),
        ).toBe(false);
        expect(
          isDesktopShellState({
            snapshot: restored.snapshot,
            phase: 'ready',
            protocolVersion: 1,
            projection,
          }),
        ).toBe(false);
        expect(
          isDesktopHostEvent({ ...update, type: 'projection-updated', protocolVersion: 1 }),
        ).toBe(false);
        expect(isDesktopProjectionUpdate(update)).toBe(false);
      }
      await post(host, [observation(40)]);
      await vi.waitFor(() => expect(updates).toHaveLength(2));
      expect(updates[1]!.snapshot.changes).toHaveLength(41);
      expect(updates[1]!.delta.previousVersion).toBe(before.version);
      expect(updates[1]!.snapshot.version).toBe(before.version + 1);
    } finally {
      try {
        await host.stop();
      } finally {
        await rm(dataRoot, { recursive: true, force: true });
      }
    }
  }, 20000);

  it('boots the Cordis desktop composition and acknowledges graceful shutdown', async () => {
    const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-desktop-data-'));
    const child = fork(hostEntry, [productRoot], {
      cwd: productRoot,
      silent: true,
      env: { ...process.env, REPOCTOPUS_DESKTOP_DATA_ROOT: dataRoot },
    });
    try {
      const ready = await nextMessage(child);
      expect(isDesktopHostEvent(ready)).toBe(true);
      expect(ready).toMatchObject({
        type: 'ready',
        protocolVersion: 1,
        snapshot: {
          apiVersion: 'repoctopus.desktop/v1alpha1',
          protocolVersion: 1,
          phase: 'ready',
          activeContext: null,
        },
        receiver: { schemaVersion: 1 },
        projection: { schemaVersion: 1, version: 0 },
      });

      const connection = (
        ready as {
          receiver: { endpoint: string; sessionToken: string };
        }
      ).receiver;
      const observation: ObservationEnvelope = {
        schemaVersion: 1,
        envelopeId: `sha256:${'1'.repeat(64)}`,
        digest: `sha256:${'2'.repeat(64)}`,
        observedAt: '2026-10-28T00:00:00.000Z',
        eventType: 'work.created',
        identity: { eventId: 'desktop-event-1', runId: 'desktop-run-1', sequence: 1 },
        correlation: {
          workspaceId: 'team-platform',
          changeId: 'desktop-dashboard',
          phase: 'build',
          buildAction: 'execute',
        },
        attributes: {},
      };
      const secondObservation: ObservationEnvelope = {
        ...observation,
        envelopeId: `sha256:${'3'.repeat(64)}`,
        digest: `sha256:${'4'.repeat(64)}`,
        observedAt: '2026-10-28T00:00:01.000Z',
        eventType: 'skill.delivered',
        identity: { eventId: 'desktop-event-2', runId: 'desktop-run-1', sequence: 2 },
        correlation: {
          ...observation.correlation,
          workId: 'build.execute:desktop',
          skillName: 'tdd',
          skillRole: 'augmentation',
        },
        attributes: { skillState: 'delivered' },
      };
      const projectionUpdate = nextMessage(child);
      const accepted = await fetch(`${connection.endpoint}/v1/logs`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${connection.sessionToken}`,
          'content-type': 'application/json',
        },
        body: encodeObservationOtlpJson([observation, secondObservation], 'log'),
      });
      expect(accepted.status).toBe(200);
      expect(await projectionUpdate).toMatchObject({
        type: 'projection-updated',
        delta: { previousVersion: 1, version: 2, eventId: 'desktop-event-2' },
        snapshot: {
          version: 2,
          changes: [
            {
              phase: 'build',
              buildAction: 'execute',
              skills: [{ name: 'tdd', state: 'delivered' }],
            },
          ],
        },
      });

      const exited = new Promise<void>((resolve) => {
        child.once('close', () => resolve());
      });
      child.send({ protocolVersion: 1, type: 'shutdown' });
      const stopped = await nextMessage(child);
      expect(stopped).toEqual({ protocolVersion: 1, type: 'shutdown-complete' });
      await exited;
      expect(child.exitCode).toBe(0);

      const restarted = fork(hostEntry, [productRoot], {
        cwd: productRoot,
        silent: true,
        env: { ...process.env, REPOCTOPUS_DESKTOP_DATA_ROOT: dataRoot },
      });
      try {
        await expect(nextMessage(restarted)).resolves.toMatchObject({
          type: 'ready',
          projection: {
            version: 2,
            changes: [
              {
                changeId: 'desktop-dashboard',
                buildAction: 'execute',
                skills: [{ name: 'tdd', state: 'delivered' }],
              },
            ],
          },
        });
        const restartedExit = new Promise<void>((resolve) =>
          restarted.once('close', () => resolve()),
        );
        restarted.send({ protocolVersion: 1, type: 'shutdown' });
        await expect(nextMessage(restarted)).resolves.toEqual({
          protocolVersion: 1,
          type: 'shutdown-complete',
        });
        await restartedExit;
      } finally {
        if (restarted.exitCode === null) restarted.kill('SIGKILL');
      }
    } finally {
      if (child.exitCode === null) child.kill('SIGKILL');
      await rm(dataRoot, { recursive: true, force: true });
    }
  }, 20_000);

  it.runIf(process.platform === 'win32')(
    'renders the isolated desktop shell from a real Electron process',
    async () => {
      const profile = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-desktop-e2e-'));
      const environment = { ...process.env };
      delete environment.ELECTRON_RUN_AS_NODE;
      try {
        await execFileAsync(electronExecutable, [`--user-data-dir=${profile}`, smokeEntry], {
          cwd: productRoot,
          env: environment,
          windowsHide: true,
          timeout: 25_000,
        });
      } finally {
        await rm(profile, { recursive: true, force: true });
      }
    },
    30_000,
  );
});
