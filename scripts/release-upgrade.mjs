// Windows-only release acceptance. Each leg installs the same candidate and a verified source.
import console from 'node:console';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { describeFile } from './release-policy.mjs';
import {
  upgradeCases,
  releases,
  assertUpgradeAcceptance,
  assertUpgradeCase,
} from './upgrade-policy.mjs';

const [input, localDir, ...extra] = process.argv.slice(2);
assert(
  input?.endsWith('.tgz') && !extra.length,
  'Usage: npm run test:release-upgrade -- <candidate.tgz> [download-directory]',
);
assert.equal(process.platform, 'win32', 'Run this acceptance on Windows');
const selected = process.env.RELEASE_UPGRADE_CASE;
const cases =
  selected === undefined ? upgradeCases : upgradeCases.filter(({ id }) => id === selected);
assert(cases.length, 'Unknown release upgrade case');
const archive = path.resolve(input);
const candidate = await describeFile(path.dirname(archive), path.basename(archive));
const receipt = path.resolve(
  process.env.RELEASE_UPGRADE_EVIDENCE ??
    path.join(os.tmpdir(), 'repoctopus-upgrades-' + Date.now(), 'upgrades.json'),
);
const dir = path.dirname(receipt);
await mkdir(dir, { recursive: true });
const scratch = await mkdtemp(path.join(os.tmpdir(), 'rp-upgrade-'));
const results = [];
async function download(version, name) {
  const url = 'https://github.com/NickDDDDDD/Repoctopus/releases/download/v' + version + '/' + name;
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await globalThis.fetch(url, { signal: globalThis.AbortSignal.timeout(60000) });
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
      await response.body?.cancel();
      throw new Error('Cannot fetch ' + name + ' (' + response.status + ')');
    } catch (cause) {
      const permanent =
        response && !response.ok && response.status < 500 && ![408, 429].includes(response.status);
      if (permanent || attempt >= 3) throw new Error('Failed to download ' + name, { cause });
      console.warn('Retrying download of ' + name);
      await delay(attempt * 2000);
    }
  }
}
async function source(version) {
  const name = 'repoctopus-' + version + '.tgz';
  const root = localDir ? path.resolve(localDir) : scratch;
  const file = path.join(root, name);
  if (!localDir) {
    await writeFile(file, await download(version, name), { flag: 'wx' });
  }
  assert.equal(
    (await describeFile(root, name)).digest,
    releases[version],
    'Historical package digest mismatch: ' + name,
  );
  return file;
}
try {
  const sources = new Map();
  for (const version of new Set(cases.flatMap(({ versions }) => versions))) {
    sources.set(version, await source(version));
  }
  for (const { id, versions } of cases) {
    const paths = versions.map((version) => sources.get(version));
    const proof = path.join(scratch, id, 'receipt.json');
    console.log('Running ' + id + ' with ' + versions.join(', '));
    try {
      const env = {
        ...process.env,
        REPOCTOPUS_WORKFLOW_E2E_EVIDENCE: proof,
        REPOCTOPUS_UPGRADE_ISOLATION: 'branch',
      };
      delete env.REPOCTOPUS_WORKFLOW_E2E_DRIFT;
      await promisify(execFile)(
        process.execPath,
        [
          path.join(import.meta.dirname, 'windows-multirepo-package-e2e.mjs'),
          archive,
          '--' + id,
          ...paths,
        ],
        {
          windowsHide: true,
          env,
        },
      );
    } finally {
      // The host logs can include paths, environment data and test credentials. Keep only the bounded receipt.
      const data = await readFile(proof, 'utf8').catch(() => null);
      if (data) {
        const parsed = JSON.parse(data);
        await writeFile(path.join(dir, id + '.json'), JSON.stringify(parsed, null, 2) + '\n');
        results.push(parsed);
      }
    }
  }
  if (selected !== undefined) {
    // A matrix job produces only its own bounded proof. Only seal can accept the full set.
    assertUpgradeCase(results[0], candidate, cases[0]);
    console.log('Verified Windows upgrade: ' + selected);
  } else {
    assertUpgradeAcceptance(results, candidate);
    await writeFile(receipt, JSON.stringify(results, null, 2) + '\n', { flag: 'wx' });
    console.log('Verified both Windows upgrade paths: ' + receipt);
  }
} finally {
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
