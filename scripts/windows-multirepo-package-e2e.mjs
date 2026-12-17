import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { setTimeout, clearTimeout } from 'node:timers';
import { runProcess, stopProcessTree } from './package-e2e-process.mjs';

import { upgradeCases, releases as trustedReleases } from './upgrade-policy.mjs';
import { describeFile, assertWorkflowAcceptance } from './release-policy.mjs';

const scriptRoot = path.dirname(fileURLToPath(import.meta.url));
const started = Date.now();
const evidenceFile = path.resolve(
  process.env.REPOCTOPUS_WORKFLOW_E2E_EVIDENCE ??
    path.join(os.tmpdir(), 'repoctopus-workflow-evidence-' + started, 'receipt.json'),
);
const evidenceDirectory = path.dirname(evidenceFile);
const receipt = {
  kind: 'WindowsMultirepoPackageE2E',
  status: 'running',
  startedAt: new Date(started).toISOString(),
  checks: [],
};
await mkdir(evidenceDirectory, { recursive: true });
const output = createWriteStream(path.join(evidenceDirectory, 'driver.log'));
let root;
let server;
let stage = 'candidate-input';
let active;

function execute(file, args, options = {}) {
  const remaining = 900_000 - (Date.now() - started);
  if (remaining <= 0) throw new Error('Acceptance exceeded its 15 minute budget');
  return runProcess(file, args, {
    ...options,
    timeout: Math.min(options.timeout ?? 120_000, remaining),
    label: stage,
    onSpawn: (child) => {
      active = child;
    },
    onOutput: (chunk) => {
      output.write(chunk);
    },
  })
    .then((result) => result.stdout)
    .finally(() => {
      active = null;
    });
}
async function openssl() {
  const paths = (await execute('where.exe', ['git'])).trim().split(/\r?\n/u);
  for (const git of paths) {
    const executable = path.resolve(path.dirname(git), '..', 'usr', 'bin', 'openssl.exe');
    if (
      await access(executable).then(
        () => true,
        () => false,
      )
    )
      return executable;
  }
  throw new Error('Git for Windows OpenSSL is required for the local HTTPS fixture');
}

try {
  await writeFile(evidenceFile, JSON.stringify(receipt, null, 2) + '\n');
  const input = process.argv[2];
  const hotfixUpgrade = process.argv[3] === '--hotfix-upgrade';
  const scenario = process.argv[3];
  const tasks = ['--tasks-full', '--tasks-hotfix'].includes(scenario);
  const recover = [
    '--recover-verify',
    '--recover-archive',
    '--recover-end',
    '--recover-submitted',
  ].includes(scenario)
    ? scenario.slice('--recover-'.length)
    : null;
  const hotfix = ['--hotfix', '--tasks-hotfix'].includes(scenario) || hotfixUpgrade || !!recover;
  const archiveUpgrade = process.argv[3] === '--archive-upgrade';
  const gitPublication = process.argv[3] === '--git-publication';
  const upgrade = process.argv[3] === '--design-upgrade';
  const buildUpgrade = process.argv[3] === '--build-upgrade';
  const revisedDesign = process.argv[3] === '--revised-design';
  assert(
    input && input.endsWith('.tgz'),
    'Usage: npm run test:windows-multirepo-package-e2e -- <candidate.tgz> [--tasks-full|--tasks-hotfix|--recover-verify <v1.2.0.tgz>|--recover-archive <v1.2.0.tgz>|--recover-end <v1.2.0.tgz>|--recover-submitted <v1.2.0.tgz>|--archive-upgrade <v1.1.0.tgz>|--worktree|--hotfix|--hotfix-upgrade|--git-publication|--revised-design|--host-review|--build-upgrade <v1.0.1.tgz>|--design-upgrade <v0.1.10.tgz> <v1.0.0.tgz>]',
  );
  assert.equal(process.platform, 'win32', 'Run this acceptance on Windows');
  const archive = path.resolve(input);
  receipt.candidate = await describeFile(path.dirname(archive), path.basename(archive));
  const npm = process.env.npm_execpath;
  assert(npm, 'Start this test through npm run');
  root = await mkdtemp(path.join(os.tmpdir(), 'rpwm-'));
  await mkdir(path.join(root, 'evidence'));
  async function installPackage(directory, archive) {
    const installation = path.join(root, directory);
    stage = 'install-candidate';
    await execute(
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
      { cwd: root, timeout: 180_000 },
    );
    const packageRoot = path.join(installation, 'node_modules', 'repoctopus');
    await access(path.join(packageRoot, 'bin', 'repoctopus.js'));
    return packageRoot;
  }
  const bridgeRoot = await installPackage('installation', archive);
  let packageRoot = bridgeRoot;
  let releaseRoot;
  if (recover) {
    assert(process.argv[4]?.endsWith('.tgz'), 'Supply the official repoctopus 1.2.0 tarball');
    const old = path.resolve(process.argv[4]);
    const source = await describeFile(path.dirname(old), path.basename(old));
    assert.notEqual(source.digest, receipt.candidate.digest);
    packageRoot = await installPackage('legacy', old);
    const pkg = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'repoctopus');
    assert.equal(pkg.version, '1.2.0');
    receipt.releases = [source];
  }
  if (archiveUpgrade) {
    const old = path.resolve(process.argv[4]);
    const source = await describeFile(path.dirname(old), path.basename(old));
    assert.equal(
      source.digest,
      'sha256:79b6146e968dec758ace79c71e82e726b6a8e537864a99499d5bde5cf85ace7b',
    );
    packageRoot = await installPackage('archived-cli', old);
    receipt.releases = [source];
  }
  if (upgrade || buildUpgrade) {
    const versions = upgradeCases.find((c) => c.id === process.argv[3].slice(2)).versions;
    const releases = await Promise.all(
      process.argv.slice(4).map((file) => describeFile(path.dirname(file), path.basename(file))),
    );
    assert.deepEqual(
      releases.map((r) => r.digest),
      versions.map((version) => trustedReleases[version]),
      'Pass the verified historical release packages in order',
    );
    receipt.releases = releases;
    packageRoot = await installPackage('legacy', path.resolve(process.argv[4]));
    if (upgrade) releaseRoot = await installPackage('release', path.resolve(process.argv[5]));
  }
  stage = 'start-fixture';
  await execute(await openssl(), [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    path.join(root, 'key.pem'),
    '-out',
    path.join(root, 'cert.pem'),
    '-days',
    '2',
    '-subj',
    '/CN=127.0.0.1',
    '-addext',
    'subjectAltName=IP:127.0.0.1',
  ]);
  server = spawn(process.execPath, [path.join(scriptRoot, 'multirepo-package-server.mjs'), root], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  server.stdout.pipe(output, { end: false });
  server.stderr.pipe(output, { end: false });
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Fixture startup timed out')), 20_000);
    server.once('message', (message) => {
      clearTimeout(timer);
      resolve(message);
    });
    server.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    server.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error('Fixture exited ' + code));
    });
  });
  const manifest = path.join(root, 'manifest.json');
  await writeFile(
    manifest,
    JSON.stringify({
      root,
      evidence: path.join(root, 'evidence'),
      packageRoot,
      tasks,
      ...(recover ? { recover, candidateRoot: bridgeRoot } : {}),
      ...(upgrade ? { bridgeRoot, releaseRoot } : {}),
      ...(archiveUpgrade ? { archiveRoot: bridgeRoot } : {}),
      ...(buildUpgrade ? { resumeRoot: bridgeRoot } : {}),
      worktree: process.argv[3] === '--worktree',
      hotfix,
      hotfixUpgrade,
      gitPublication,
      revisedDesign,
      hostReview:
        process.argv[3] === '--tasks-hotfix' ||
        process.argv[3] === '--host-review' ||
        recover === 'archive',
      ...ready,
    }),
  );
  stage = 'init-and-first-package';
  await execute(
    process.execPath,
    [path.join(scriptRoot, 'multirepo-package-host.mjs'), manifest, 'first'],
    { cwd: root, timeout: 900_000 },
  );
  if (hotfixUpgrade) {
    stage = 'verify-hotfix-upgrade';
    receipt.upgrade = JSON.parse(
      await readFile(path.join(root, 'evidence', 'hotfix-upgrade.json'), 'utf8'),
    );
    receipt.runId = receipt.upgrade.runId;
    receipt.finalStatus = 'waiting-for-design';
    receipt.checks = ['hotfix-scope-guard', 'same-run-full-design'].map((id) => ({
      id,
      status: 'passed',
    }));
    receipt.status = 'passed';
  } else {
    stage = 'cold-recovery-and-archive';
    await execute(
      process.execPath,
      [path.join(scriptRoot, 'multirepo-package-host.mjs'), manifest, 'finish'],
      { cwd: root, timeout: 900_000 },
    );
    stage = 'verify-receipt';
    if (tasks || recover) {
      const result = JSON.parse(
        await readFile(path.join(root, 'evidence', 'comparison.json'), 'utf8'),
      );
      assert.equal(result.scenario, scenario.slice(2));
      assert.equal(
        result.finalStatus,
        recover === 'end' || recover === 'submitted' ? 'manually_ended' : 'completed',
      );
      assert.deepEqual(
        await describeFile(path.dirname(archive), path.basename(archive)),
        receipt.candidate,
      );
      Object.assign(receipt, result, { status: 'passed' });
    } else if (revisedDesign) {
      const reviewed = JSON.parse(
        await readFile(path.join(root, 'evidence', 'design-revision.json'), 'utf8'),
      );
      receipt.runId = reviewed.runId;
      receipt.finalStatus = 'waiting-for-design';
      receipt.checks = [{ id: 'precommitted-design-revision', status: 'passed' }];
      receipt.status = 'passed';
    } else {
      for (const file of ['cold-recovery.json', 'publication-recovery.json', 'terminal.json']) {
        await access(path.join(root, 'evidence', file));
      }
      const terminal = JSON.parse(
        await readFile(path.join(root, 'evidence', 'terminal.json'), 'utf8'),
      );
      receipt.runId = terminal.runId;
      receipt.finalStatus = terminal.status;
      receipt.checks = [
        'init-to-archive',
        'build-cold-recovery',
        gitPublication ? 'git-branch-handoff' : 'git-push-response-loss',
        'terminal-recovery',
      ].map((id) => ({ id, status: 'passed' }));
      assert.deepEqual(
        await describeFile(path.dirname(archive), path.basename(archive)),
        receipt.candidate,
        'Candidate changed during acceptance',
      );
      receipt.status = 'passed';
      if (process.argv[3] === '--worktree') {
        await access(path.join(root, 'evidence', 'worktree-recovery.json'));
        receipt.checks.push({ id: 'worktree-recovery', status: 'passed' });
      } else if (upgrade) receipt.checks.push({ id: 'design-upgrade', status: 'passed' });
      else if (buildUpgrade) receipt.checks.push({ id: 'build-upgrade', status: 'passed' });
      else if (archiveUpgrade) receipt.checks.push({ id: 'archive-upgrade', status: 'passed' });
      else if (!gitPublication) assertWorkflowAcceptance(receipt, receipt.candidate);
    }
  }
} catch (error) {
  receipt.status = 'failed';
  receipt.failure = { stage, message: error instanceof Error ? error.stack : String(error) };
  process.stderr.write(receipt.failure.message + '\n');
  process.exitCode = 1;
} finally {
  await stopProcessTree(active);
  if (server?.connected) {
    const exited = once(server, 'exit');
    server.send('stop');
    const timer = setTimeout(() => {
      void stopProcessTree(server);
    }, 5_000);
    await exited;
    clearTimeout(timer);
  } else {
    await stopProcessTree(server);
  }
  if (root) {
    await cp(path.join(root, 'evidence'), evidenceDirectory, { recursive: true });
    const temporaryBase = path.resolve(os.tmpdir());
    assert(path.dirname(root) === temporaryBase && path.basename(root).startsWith('rpwm-'));
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  receipt.durationMs = Date.now() - started;
  await writeFile(evidenceFile, JSON.stringify(receipt, null, 2) + '\n');
  output.end();
  process.stdout.write(
    receipt.status.toUpperCase() +
      ' Windows multirepo package acceptance\n' +
      'Evidence: ' +
      evidenceFile +
      '\n',
  );
}
