import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describeFile } from '../../scripts/release-policy.mjs';
import { exerciseRun, marker } from './multirepo-runs.mjs';
import { chromium } from 'playwright-core';

export async function checkCopyAction(port, pid) {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
  try {
    const [page] = browser.contexts()[0].pages();
    await page.getByRole('button', { name: 'installed-e2e-initial', exact: true }).click();
    const detail = page.getByRole('dialog').locator('details.run-details');
    await detail.locator('summary').first().click();
    const copy = detail.getByRole('button', { name: '复制诊断摘要', exact: true });
    assert.equal(
      await copy.count(),
      1,
      'Installed Run details must offer the one-click diagnostic copy action',
    );
    const markdown = await readClipboardAfter(
      page,
      detail,
      copy,
      detail.getByRole('textbox', { name: '诊断摘要 Markdown' }),
      false,
      pid,
    );
    assert(
      markdown.includes('Runtime 版本：未知'),
      'A partial Run must retain unknown Runtime coverage',
    );
    await page.keyboard.press('Escape');
  } finally {
    await browser.close();
  }
}

async function readClipboardAfter(page, detail, copy, preview, keyboard, pid) {
  const toggle = detail.getByRole('button', { name: '预览诊断摘要' });
  await toggle.click();
  const expected = await preview.inputValue();
  await toggle.click();
  const powershell = path.join(
    process.env.SystemRoot,
    'System32/WindowsPowerShell/v1.0/powershell.exe',
  );
  const child = spawn(
    powershell,
    [
      '-NoProfile',
      '-STA',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(import.meta.dirname, 'clipboard-scope.ps1'),
      createHash('sha256').update(expected).digest('hex'),
      String(pid),
    ],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] },
  );
  // A preflight refusal closes PowerShell before the parent finishes its protocol.
  // Its exit status carries the failure; a closed stdin must not crash the NSIS cleanup.
  let inputError;
  child.stdin.on('error', (error) => {
    inputError = error;
  });
  const exited = once(child, 'exit');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  try {
    assert.equal((await lines.next()).value, 'ready', 'Original clipboard backup failed');
    if (keyboard) await copy.focus();
    child.stdin.write('check\n');
    assert.equal((await lines.next()).value, 'unchanged', 'Clipboard changed before activation');
    if (keyboard) {
      await page.keyboard.press('Enter');
    } else await copy.click();
    await detail.getByText('诊断摘要已复制').waitFor();
    child.stdin.write('read\n');
    const line = (await lines.next()).value;
    assert(
      line?.startsWith('verified '),
      'Independent Windows clipboard must match the report preview',
    );
    const markdown = Buffer.from(line.slice('verified '.length), 'base64').toString('utf8');
    await toggle.click();
    assert.equal(await preview.inputValue(), markdown);
    return markdown;
  } finally {
    if (!child.stdin.destroyed) child.stdin.end();
    const restored = (await lines.next()).value;
    const [code] = await exited;
    assert.equal(code, 0, 'Clipboard scope failed');
    if (inputError) throw inputError;
    assert(['restored', 'superseded', 'unmodified'].includes(restored));
  }
}

async function copyReports(port, runs, version, pid) {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
  try {
    const [page] = browser.contexts()[0].pages();
    await page.bringToFront();
    const httpRequests = [];
    page.on('request', (request) => {
      if (/^https?:/u.test(request.url())) httpRequests.push(request.url());
    });
    const reports = [];
    for (const run of runs) {
      await page
        .getByRole('button', {
          name: '放大 ' + run.changeId + '，Workspace ' + run.workspaceId + '，Run ' + run.runId,
          exact: true,
        })
        .click();
      const detail = page.getByRole('dialog').locator('details.run-details');
      if (!(await detail.evaluate((element) => element.open)))
        await detail.locator('summary').first().click();
      const preview = detail.getByRole('textbox', { name: '诊断摘要 Markdown' });
      assert.equal(await preview.count(), 0, 'Selection must clear the previous preview');
      assert.equal(
        await detail.getByText('诊断摘要已复制').count(),
        0,
        'Selection must clear the previous copy feedback',
      );
      const copy = detail.getByRole('button', { name: '复制诊断摘要', exact: true });
      const markdown = await readClipboardAfter(
        page,
        detail,
        copy,
        preview,
        reports.length > 0,
        pid,
      );
      assert(markdown.includes('Runtime 版本：' + version));
      assert(markdown.includes('阶段：' + run.phase));
      assert(markdown.includes('Run 状态：' + run.status));
      for (const raw of [
        ...runs.flatMap((r) => [r.workspaceId, r.changeId, r.runId]),
        marker,
        'src/value.txt',
        'fixture/command-output',
        'Consumed every delivered Skill layer',
      ])
        assert(!markdown.includes(raw), 'Raw fixture data appeared in clipboard');
      assert.doesNotMatch(
        markdown,
        /(?:[A-Z]:[\\/]|https?:\/\/|sha256:|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|Bearer\s|--workspace)/iu,
      );
      const history = markdown.split('### 近期变化')[1]?.trim().split('\n') ?? [];
      assert(
        history.length > 0 && history.length <= 8,
        'Recent history must be bounded to eight events',
      );
      assert(Buffer.byteLength(markdown) < 8192);
      if (run.blockedGates.length) {
        const first = markdown.split('\n').find((line) => line.startsWith('- 首个已知异常：'));
        const latest = markdown.split('\n').find((line) => line.startsWith('- Evidence：'));
        const firstIds = /(?:Attempt-(\d+)).*(?:Gate-(\d+))/u.exec(first);
        const latestIds = /(?:Attempt-(\d+)).*(?:Gate-(\d+))/u.exec(latest);
        assert(
          firstIds && latestIds,
          'Both known blocked Gates must carry Attempt and Gate aliases',
        );
        assert.notEqual(firstIds[1], latestIds[1]);
        assert.notEqual(firstIds[2], latestIds[2]);
        assert(
          first.includes('checkEpoch ' + run.blockedGates[0].epoch) && first.includes('blocked'),
          'First failed gate must retain its source epoch',
        );
        const lastGate = [...history, latest].find(
          (line) =>
            line.includes('checkEpoch ' + run.blockedGates[1].epoch) &&
            line.includes('Attempt-' + latestIds[1]) &&
            line.includes('Gate-' + latestIds[2]) &&
            line.includes('blocked'),
        );
        assert(lastGate, 'Latest failed Gate must identify its own epoch and references');
        assert(
          !history.includes(first.replace('- 首个已知异常：', '- ')),
          'Primacy must survive recent-window eviction',
        );
        for (const gate of run.blockedGates)
          assert(!markdown.includes(gate.attemptId) && !markdown.includes(gate.gateId));
        assert.match(markdown, /已批准策略：autonomous · tdd · branch/u);
        assert.match(markdown, /当前 Work：Work-\d+/u);
        assert(history.some((line) => /fallback|recovery/u.test(line)));
      } else {
        assert(
          markdown
            .split('\n')
            .find((line) => line.startsWith('- 当前阻塞或等待：'))
            ?.includes(run.waitingReason),
          'Waiting reason must match the installed CLI',
        );
        assert.match(markdown, /首个已知异常：未观测到/u);
        assert.doesNotMatch(
          markdown,
          /Attempt-\d|Gate-\d|implementation-fail|revise-implementation/u,
        );
      }
      reports.push(markdown);
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(httpRequests, [], 'Copy must remain local');
    return reports;
  } finally {
    await browser.close();
  }
}

export async function verifyInstalledRuns({ archive, installer, sandbox, withDesktop }) {
  const candidate = await describeFile(path.dirname(archive), path.basename(archive));
  const installation = path.join(sandbox, 'npm');
  const npm =
    process.env.npm_execpath ??
    path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
  execFileSync(
    process.execPath,
    [
      npm,
      'install',
      '--ignore-scripts',
      '--omit=dev',
      '--no-audit',
      '--no-fund',
      '--prefix',
      installation,
      archive,
    ],
    { cwd: sandbox, windowsHide: true, timeout: 180000 },
  );
  const pkg = path.join(installation, 'node_modules/repoctopus');
  const { version } = JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf8'));
  assert.equal(candidate.name, 'repoctopus-' + version + '.tgz');
  assert.equal(path.basename(installer), 'Repoctopus-Desktop-' + version + '-x64-Setup.exe');
  const entry = path.join(pkg, 'bin/repoctopus.js');
  const before = await withDesktop(async ({ port, discovery, pid }) => {
    const env = {
      ...process.env,
      REPOCTOPUS_DESKTOP_OTLP_ENDPOINT: discovery.endpoint,
      REPOCTOPUS_DESKTOP_OTLP_TOKEN: discovery.sessionToken,
    };
    for (const key of Object.keys(env)) if (key.startsWith('OTEL_')) delete env[key];
    delete env.REPOCTOPUS_DESKTOP_OTLP_MODE;
    const secondary = exerciseRun(
      path.join(sandbox, 'second'),
      entry,
      'private-secondary-workspace',
      env,
      false,
    );
    const primary = exerciseRun(
      path.join(sandbox, 'first'),
      entry,
      'private-primary-workspace',
      env,
      true,
    );
    const runs = [primary, secondary];
    return { pid, runs, reports: await copyReports(port, runs, version, pid) };
  });
  const after = await withDesktop(async ({ port, pid }) => ({
    pid,
    reports: await copyReports(port, before.runs, version, pid),
  }));
  assert.notEqual(before.pid, after.pid, 'Cold recovery must use another installed process');
  assert.deepEqual(
    after.reports,
    before.reports,
    'Cold-start clipboard must retain the exact reports',
  );
  assert.deepEqual(await describeFile(path.dirname(archive), path.basename(archive)), candidate);
  return {
    candidate,
    version,
    repositoriesPerWorkspace: 5,
    selectedRuns: before.runs.map(({ phase, status, blockedGates, recoveredEpochs }, i) => ({
      phase,
      status,
      blockedGateEpochs: blockedGates.map((gate) => gate.epoch),
      recoveredEpochs,
      clipboard: after.reports[i],
    })),
    distinctProcesses: true,
    coldReportsIdentical: true,
    mouseAndKeyboard: true,
    rendererHttpRequests: 0,
  };
}
