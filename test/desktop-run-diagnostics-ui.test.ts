import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  DESKTOP_BACKEND_STATE_CHANNEL,
  type DesktopShellState,
} from '../app/desktop/shared/renderer-contract.js';
import {
  createEmptyChangeProjection,
  reduceChangeProjection,
} from '../domains/trajectory/projection.js';

function project(firstPhase: 'verify' | 'archive' = 'verify') {
  let projection = createEmptyChangeProjection();
  for (const [index, phase] of ([firstPhase, 'build'] as const).entries()) {
    projection = reduceChangeProjection(projection, {
      schemaVersion: 1,
      envelopeId: `sha256:${String(index + 1).repeat(64)}`,
      digest: `sha256:${String(index + 3).repeat(64)}`,
      observedAt: new Date().toISOString(),
      eventType: 'change.lifecycle.transitioned',
      identity: { eventId: `event-${index}`, sequence: 1, runId: 'private-run' },
      correlation: { workspaceId: `private-team-${index}`, changeId: 'private-change', phase },
      attributes: { toStatus: 'running' },
    }).snapshot;
  }
  return projection;
}

describe.runIf(process.platform === 'win32')(
  'selected Run diagnostics in the desktop renderer',
  () => {
    let app: ElectronApplication;
    let page: Page;
    let profile: string;
    async function openRun(index: number) {
      await page.getByRole('button', { name: new RegExp(`放大.*private-team-${index}`) }).click();
      await page.getByText('运行与诊断详情', { exact: true }).click();
    }

    async function publish(projection: ReturnType<typeof project>) {
      const state: DesktopShellState = {
        protocolVersion: 1,
        phase: 'ready',
        projection,
        snapshot: {
          apiVersion: 'repoctopus.desktop/v1alpha1',
          protocolVersion: 1,
          phase: 'ready',
          activeContext: null,
          selectedContext: null,
        },
      };
      await app.evaluate(
        ({ BrowserWindow }, { channel, state }) => {
          BrowserWindow.getAllWindows()[0]!.webContents.send(channel, state);
        },
        { channel: DESKTOP_BACKEND_STATE_CHANNEL, state },
      );
    }

    beforeAll(async () => {
      profile = await mkdtemp(path.join(os.tmpdir(), 'repoctopus-diagnostics-ui-'));
      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          (entry): entry is [string, string] =>
            entry[0] !== 'ELECTRON_RUN_AS_NODE' && entry[1] !== undefined,
        ),
      );
      app = await _electron.launch({
        executablePath: createRequire(import.meta.url)('electron') as string,
        args: [
          `--user-data-dir=${profile}`,
          path.resolve(import.meta.dirname, '../dist/desktop/main.js'),
        ],
        env: { ...env, REPOCTOPUS_DESKTOP_DISCOVERY_ROOT: path.join(profile, 'discovery') },
      });
      page = await app.firstWindow();
      await page.getByText('本地接收已连接', { exact: true }).waitFor();
    });

    afterAll(async () => {
      await app?.close();
      if (profile) await rm(profile, { recursive: true, force: true });
    });

    it('keeps Run details without sharing controls or clipboard IPC', async () => {
      await publish(project());
      await openRun(0);
      expect(await page.getByText(/复制诊断摘要|预览诊断摘要|复制给 Agent/).count()).toBe(0);
      expect(await page.evaluate("'copyRunDiagnostics' in window.repoctopusDesktop")).toBe(false);
    });
  },
);
