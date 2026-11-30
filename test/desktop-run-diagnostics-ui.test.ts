import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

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
    let writeReport: (text: string) => Promise<void>;
    let written: string;
    const report = () => page.getByRole('textbox', { name: '诊断摘要 Markdown' });
    const copy = () => page.getByRole('button', { name: '复制诊断摘要' });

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
      await page.exposeFunction('writeReport', (text: string) => writeReport(text));
      // Exercise the real permission and IPC boundary without replacing the developer's OS clipboard.
      await app.evaluate(({ BrowserWindow, clipboard }) => {
        const contents = BrowserWindow.getAllWindows()[0]!.webContents;
        clipboard.writeText = async (text: string) => {
          await contents.executeJavaScript(`window.writeReport(${JSON.stringify(text)})`);
        };
      });
    });

    beforeEach(async () => {
      written = '';
      writeReport = (text) => {
        written = text;
        return Promise.resolve();
      };
      if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape');
      await publish(project());
      await openRun(0);
      expect(await copy().count()).toBe(1);
    });

    afterAll(async () => {
      await app?.close();
      if (profile) await rm(profile, { recursive: true, force: true });
    });

    it('copies by keyboard with preview closed and preserves those bytes across live updates', async () => {
      expect(await report().count()).toBe(0);
      await copy().press('Enter');
      await expect.poll(() => written).toMatch(/verify/i);
      expect(written).not.toContain('private-');
      await page.getByRole('status').filter({ hasText: '诊断摘要已复制' }).waitFor();
      await page.getByText('预览诊断摘要', { exact: true }).press('Enter');
      expect(await report().inputValue()).toBe(written);

      await publish(project('archive'));
      await page
        .getByRole('dialog')
        .locator('[aria-current="step"]')
        .filter({ hasText: 'Archive' })
        .waitFor();
      expect(await report().inputValue()).toBe(written);
      await copy().click();
      await expect.poll(() => written).toMatch(/archive/i);
      expect(await report().inputValue()).toBe(written);
    });

    it('opens the same selectable Markdown and announces manual copy on denied writes', async () => {
      writeReport = (text) => {
        written = text;
        return Promise.reject(new Error('denied'));
      };
      await copy().click();
      await page.getByRole('status').filter({ hasText: '手动复制' }).waitFor();
      expect(await report().inputValue()).toBe(written);
      expect(await report().getAttribute('readonly')).not.toBeNull();
      expect(await report().and(page.locator(':focus')).count()).toBe(1);
      expect(await page.evaluate<string>('window.getSelection().toString()')).toBe(written);
    });

    it('discards a delayed clipboard failure after switching to the same Run ID in another Workspace', async () => {
      let deny!: (error: Error) => void;
      writeReport = (text) => {
        written = text;
        return new Promise((_resolve, reject) => {
          deny = reject;
        });
      };
      await copy().click();
      await expect.poll(() => written).toMatch(/verify/i);
      await page.keyboard.press('Escape');
      await openRun(1);
      deny(new Error('late denial'));
      await page.getByText('预览诊断摘要', { exact: true }).click();
      const next = await report().inputValue();
      expect(next).toMatch(/build/i);
      expect(next).not.toBe(written);
      expect(await page.getByRole('status').filter({ hasText: '手动复制' }).count()).toBe(0);
    });

    it('rejects oversized or non-text writes and denies the same bridge to another local document', async () => {
      await expect(
        page.evaluate("window.repoctopusDesktop.copyRunDiagnostics('a'.repeat(100_000))"),
      ).rejects.toThrow(/invalid diagnostics/i);
      await expect(
        page.evaluate('window.repoctopusDesktop.copyRunDiagnostics({})'),
      ).rejects.toThrow(/invalid diagnostics/i);
      const otherFile = path.join(profile, 'other.html');
      await writeFile(otherFile, '<title>Other local document</title>');
      await app.evaluate(
        ({ BrowserWindow }, file) => BrowserWindow.getAllWindows()[0]!.loadFile(file),
        otherFile,
      );
      await expect(
        page.evaluate("window.repoctopusDesktop.copyRunDiagnostics('foreign write')"),
      ).rejects.toThrow(/untrusted desktop IPC sender/i);
      expect(written).toBe('');
    });
  },
);
