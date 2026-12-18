import test from 'node:test';
import { archives } from './collector.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  compare,
  cost,
  score,
  median,
  summarize,
  harness,
  root,
  save,
  hash,
  digest,
  sample,
} from './metrics.mjs';
import { line } from './subject.mjs';
import { report } from './report.mjs';
const plan = {
  harness: harness(),
  ids: ['default'],
  count: 3,
  model: null,
  environment: { node: 'test' },
  candidate: { name: 'test' },
};
function experiment(passes, time, cli = 6) {
  return summarize(
    plan,
    Array.from({ length: 3 }, (_, i) => ({
      id: 'default',
      passed: i < passes,
      metrics: { wallMs: time, cli },
    })),
  );
}
test('capability and consistency diverge', () => {
  assert.equal(score(3, 2).passAtK, 1);
  assert.equal(score(3, 2).passAll, 0);
  assert.equal(score(3, 3).passAll, 1);
  assert.equal(score(4, 2, 2).passAtK, 1 - 1 / 6);
  assert.throws(() => score(2, 1, 3));
  assert.equal(median([0, null]), null);
  assert.equal(median([0, 4, 3, 5]), 3.5);
});
test('quality first, conflicting costs and unavailable dimensions', () => {
  const a = experiment(3, 200);
  assert.equal(compare(a, experiment(2, 100, 4))[0].verdict, '质量退化');
  assert.equal(compare(a, experiment(3, 100, 8))[0].verdict, '成本权衡');
  assert.equal(compare(a, experiment(3, 100))[0].verdict, '成本下降');
  assert.equal(compare(a, experiment(3, 300))[0].verdict, '成本上升');
  assert(!Object.hasOwn(compare(a, a)[0].deltas, 'tokens'));
});
test('different models, harnesses, matrixes and missing runs rejected', () => {
  const a = experiment(3, 200);
  for (const key of ['model', 'harness', 'environment', 'ids', 'count', 'legacy'])
    assert.throws(() => compare(a, { ...a, plan: { ...a.plan, [key]: 'other' } }));
  assert.throws(() => summarize(plan, a.samples.slice(1)));
});
test('strict settings representation', () => {
  assert.equal(line({ z: 1, a: 3 }), 'export default {"a":3,"z":1};');
  assert.throws(() => line([]));
});
test('verify reloads input files, rejects forged results, stale packages and missing samples', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-eval-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const leaf = 'default-1',
    d = path.join(dir, leaf);
  fs.mkdirSync(d);
  const f = path.join(dir, 'pkg.tgz');
  fs.writeFileSync(f, 'fixture');
  const p = {
    ...plan,
    count: 1,
    candidate: { name: '<script>', digest: digest(f) },
  };
  save(path.join(dir, 'plan.json'), p);
  save(path.join(d, 'execution.json'), { exit: 0 });
  const r = {
    status: 'passed',
    scenario: 'tasks-hotfix',
    candidate: p.candidate,
    finalStatus: 'completed',
    runId: 'id',
    checks: [{ id: 'local-archive', status: 'passed' }],
    measurement: { throughLocalArchive: true, cliCalls: 6, failedCliCalls: 0 },
    archiveHostClaims: 0,
  };
  save(path.join(d, 'receipt.json'), r);
  assert.equal(sample(p, 'default', d).passed, false);
  const cmds = ['start', 'next', 'decide', 'next', 'next', 'archive', 'archive'];
  const rows = (file, items) =>
    fs.writeFileSync(path.join(d, file), items.map((x) => JSON.stringify(x)).join('\n') + '\n');
  rows(
    'commands.jsonl',
    cmds.map((x) => ({ argv: ['bin/repoctopus.js', 'run', x], exit: 0 })),
  );
  rows(
    'trace.jsonl',
    cmds.map((command) => ({ command, git: 1, openspec: 1 })),
  );
  const names = ['web-front', 'backend'];
  rows(
    'package-executions.jsonl',
    names.map((repository) => ({
      repository,
      before: 'old',
      after: 'new',
      red: 1,
      green: 0,
      regression: 0,
    })),
  );
  save(path.join(d, 'cold-recovery.json'), {
    before: { runId: 'id' },
    firstPID: 1,
    secondPID: 2,
  });
  save(path.join(d, 'review.json'), {
    inspected: names.map((name) => ({ name, head: 'new' })),
    structured: {
      entries: names.map((reason) => ({ status: 'passed', reason })),
    },
  });
  save(path.join(d, 'transitions.json'), ['archive.completed']);
  const data = summarize(p, [{ ...sample(p, 'default', d), leaf }]);
  report(dir, data);
  assert(!fs.readFileSync(path.join(dir, 'report.html'), 'utf8').includes('<script>'));
  save(path.join(dir, 'receipt.json'), {
    reportHash: hash(data),
    verdict: 'passed',
  });
  const verify = () =>
    spawnSync(process.execPath, ['eval/cli.mjs', 'verify', '--package', f, '--run', dir], {
      cwd: root,
      windowsHide: true,
    }).status;
  assert.equal(verify(), 0);
  fs.writeFileSync(f, 'new');
  assert.notEqual(verify(), 0);
  fs.writeFileSync(f, 'fixture');
  save(path.join(dir, 'report.json'), { ...data, passed: false });
  assert.notEqual(verify(), 0);
  report(dir, data);
  save(path.join(d, 'receipt.json'), { ...r, scenario: 'legacy' });
  assert.notEqual(verify(), 0);
  fs.unlinkSync(path.join(d, 'execution.json'));
  assert.notEqual(verify(), 0);
});
test('count cache discounts once and leave missing prices unknown', () => {
  const usage = { input: 1000, cached: 200, output: 40 };
  assert.equal(cost(null, usage), null);
  assert.equal(cost({ input: 5, cached: 1, output: 10 }, usage), 0.0046);
  assert.throws(() => cost({}, { ...usage, cached: 5000 }));
});
test('extract archive OTLP data only, including reported zeros', () => {
  const attributes = Object.entries({
    'repoctopus.run.id': 'run',
    'repoctopus.event.id': 'evt',
    'repoctopus.observation.attribute.archive_agent_host': 'codex',
    'repoctopus.observation.attribute.archive_tokens_total': 0,
    private: 'secret',
  }).map(([key, x]) => ({
    key,
    value: typeof x === 'string' ? { stringValue: x } : { intValue: String(x) },
  }));
  assert.deepEqual(
    archives({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ attributes }] }] }] }),
    [{ run: 'run', event: 'evt', agent: 'codex', tokens: 0, lines: null }],
  );
});
