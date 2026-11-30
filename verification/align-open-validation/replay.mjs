import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const [trialRoot, packageRoot, expected] = process.argv.slice(2);
assert.ok(
  trialRoot && packageRoot && ['red', 'green'].includes(expected),
  'Usage: node replay.mjs <original-trials-directory> <installed-package> red|green',
);
const results = [];
for (const scenario of ['small', 'medium', 'large']) {
  const root = path.resolve(trialRoot, scenario);
  const changeId = JSON.parse(readFileSync(path.join(root, 'manifest.json'))).scenario.id;
  const runId = JSON.parse(readFileSync(path.join(root, 'evidence', 'operator.json'))).runId;
  const workspace = path.join(root, 'project', 'workspace');
  const state = path.join(workspace, '.repoctopus', 'runs', runId);
  const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
  const files = ['run.json', 'checkpoint.json', 'trajectory.jsonl'].map((name) =>
    path.join(state, name),
  );
  const before = files.map(digest);
  const result = spawnSync(
    process.execPath,
    [
      path.resolve(packageRoot, 'bin', 'repoctopus.js'),
      'spec',
      'validate',
      '--change',
      changeId,
      '--run',
      runId,
      '--json',
    ],
    {
      cwd: workspace,
      encoding: 'utf8',
      windowsHide: true,
      env: {
        ...process.env,
        USERPROFILE: path.join(root, 'user'),
        XDG_DATA_HOME: path.join(root, 'data'),
        XDG_CONFIG_HOME: path.join(root, 'config'),
        GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'),
        OPENSPEC_TELEMETRY: '0',
        OPENSPEC_NO_UPDATE_CHECK: '1',
        REPOCTOPUS_DESKTOP_OTLP_MODE: 'removed',
      },
    },
  );
  const response = JSON.parse((result.stdout || result.stderr).trim());
  assert.equal(result.status, expected === 'red' ? 0 : 1, JSON.stringify(response));
  if (expected === 'green') assert.match(JSON.stringify(response.diagnostics), /Purpose.*brief/i);
  assert.deepEqual(files.map(digest), before);
  results.push({
    scenario,
    changeId,
    runId,
    exit: result.status,
    diagnostics: response.diagnostics,
  });
}
console.log(JSON.stringify(results, null, 2));
