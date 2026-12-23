import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { root, read } from './metrics.mjs';
// One exact assertion per historical symptom. Additional package scenarios in cases.json.
const registry = {
  179: ['cli-task-flow', 'reports the approval baseline after an incidental advance'],
  180: ['run-guidance', 'recovers the recorded version without changing a historical Run'],
  181: ['run-guidance', 'redirects retired commands even when legacy flags are supplied'],
  146: [
    'local-archive',
    'recovers a partially projected archive without rerunning OpenSpec or overwriting conflicting edits',
  ],
  165: [
    'local-archive',
    'leaves the original tree untouched on a failed strict validation or out-of-scope output',
  ],
  167: [
    'dashboard-browser',
    'keeps the first read failure visible and recovers in place without spawning another host',
  ],
  169: [
    'cli-task-flow',
    'keeps details read-only and corrects invalid fields on the original command without writing',
  ],
  175: [
    'worktree-cleanup',
    'preflights distinct repository branches and persists checkout identities',
  ],
  170: [
    'task-flow-service',
    'starts end Shape and binds candidate checks through real approval and Run stores',
  ],
};
const ids = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(registry);
assert(
  ids.every((i) => Object.hasOwn(registry, i)),
  'Unknown issue',
);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-regression-'));
try {
  const output = path.join(dir, 'result.json');
  const files = [...new Set(ids.map((i) => 'test/' + registry[i][0] + '.test.ts'))];
  const r = spawnSync(
    process.execPath,
    [
      'node_modules/vitest/vitest.mjs',
      'run',
      ...files,
      '--reporter=json',
      '--outputFile=' + output,
    ],
    { cwd: root, stdio: 'inherit', windowsHide: true },
  );
  assert.equal(r.status, 0, 'Regression tests failed');
  const report = read(output);
  for (const id of ids) {
    const [name, title] = registry[id];
    const suite = report.testResults.find((s) =>
      s.name.replaceAll('\\', '/').endsWith('/test/' + name + '.test.ts'),
    );
    const tests = suite?.assertionResults.filter((a) => a.title === title);
    assert.equal(tests?.length, 1, 'Missing or duplicate regression #' + id);
    assert.equal(tests[0].status, 'passed', 'Skipped/failed #' + id);
    console.log('#' + id, title);
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
