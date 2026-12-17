import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launch } from './collector.mjs';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import {
  read,
  save,
  hash,
  digest,
  root,
  cases,
  harness,
  sample,
  summarize,
  compare,
} from './metrics.mjs';
import { report } from './report.mjs';
const {
  positionals: [command],
  values: o,
} = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(
    'package out cases count legacy model baseline run issue prices'
      .split(' ')
      .map((k) => [k, { type: 'string' }]),
  ),
});
function output() {
  const out = path.resolve(o.out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.mkdirSync(out);
  return out;
}
function matrix(plan) {
  assert(Number.isInteger(plan.count) && plan.count > 0 && plan.count <= 20);
  assert(
    plan.ids.length &&
      new Set(plan.ids).size === plan.ids.length &&
      plan.ids.every((k) => Object.hasOwn(cases, k)),
  );
  return Array.from({ length: plan.count }, (_, i) =>
    plan.ids.map((id) => ({ id, leaf: id + '-' + (i + 1) })),
  ).flat();
}
function collect(plan, dir) {
  const samples = matrix(plan).map(({ id, leaf }) => ({
    ...sample(plan, id, path.join(dir, leaf)),
    leaf,
  }));
  return summarize(plan, samples);
}
function verify(dir) {
  const plan = read(path.join(dir, 'plan.json'));
  assert.equal(plan.harness, harness(), 'different harness');
  const r = collect(plan, dir);
  const folders = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isDirectory())
    .map((f) => f.name);
  assert.deepEqual(folders.sort(), r.samples.map((s) => s.leaf).sort(), 'Unexpected samples');
  assert.deepEqual(read(path.join(dir, 'report.json')), r, 'report mismatch');
  const receipt = read(path.join(dir, 'receipt.json'));
  assert.equal(receipt.reportHash, hash(r), 'invalid receipt');
  assert.equal(receipt.verdict, r.passed ? 'passed' : 'failed');
  return r;
}
async function execute() {
  const ids = o.cases?.split(',') ?? ['default', 'team', 'unpublished', 'offline'];
  const file = path.resolve(o.package);
  const legacy = ids.some((id) => cases[id]?.[0]?.startsWith('recover-'))
    ? path.resolve(o.legacy)
    : null;
  const model = ids.some((id) => cases[id]?.[4]) ? o.model : null;
  if (model !== null)
    assert(model && /^[a-zA-Z0-9._-]+$/.test(model), 'Model cases require explicit --model');
  const candidate = { name: path.basename(file), digest: digest(file) };
  const environment = {
    node: process.version,
    os: os.platform(),
    arch: os.arch(),
    release: os.release(),
    git: execFileSync('git', ['--version'], { encoding: 'utf8' }).trim(),
    codex: model ? execFileSync('codex', ['--version'], { encoding: 'utf8' }).trim() : null,
  };
  const prices = o.prices ? read(o.prices) : null;
  if (o.prices)
    assert(
      model &&
        prices?.model === model &&
        ['input', 'cached', 'output'].every((k) => Number.isFinite(prices[k]) && prices[k] >= 0),
      'Supply matching USD rates per million tokens',
    );
  const plan = {
    prices: prices ? { input: prices.input, cached: prices.cached, output: prices.output } : null,
    ids,
    count: Number(o.count ?? 1),
    candidate,
    legacy: legacy ? digest(legacy) : null,
    model,
    environment,
    harness: harness(),
  };
  const jobs = matrix(plan);
  const out = output();
  save(path.join(out, 'plan.json'), plan);
  for (const { id, leaf } of jobs) {
    const dir = path.join(out, leaf);
    fs.mkdirSync(dir);
    const [scenario, mode, , , agent] = cases[id];
    const env = {
      ...process.env,
      REPOCTOPUS_WORKFLOW_E2E_EVIDENCE: path.join(dir, 'receipt.json'),
      REPOCTOPUS_WORKFLOW_E2E_ARCHIVE: mode,
      NODE_OPTIONS:
        '--require="' + path.join(import.meta.dirname, 'trace.cjs').replaceAll('\\', '/') + '"',
      RP_EVAL_TRACE: path.join(dir, 'trace.jsonl'),
    };
    for (const k of [
      'REPOCTOPUS_EVAL_SUBJECT',
      'REPOCTOPUS_WORKFLOW_E2E_DRIFT',
      'REPOCTOPUS_EXTERNAL_ARCHIVE',
      'FIXTURE_COLLECTOR',
      'FIXTURE_HEADER',
      'RP_EVAL_MODEL',
    ])
      delete env[k];
    if (agent) {
      env.REPOCTOPUS_EVAL_SUBJECT = agent;
      env.RP_EVAL_MODEL = model;
    }
    console.log(new Date().toISOString(), leaf);
    const r = await launch(
      process.execPath,
      [
        'scripts/windows-multirepo-package-e2e.mjs',
        file,
        ...(scenario === 'legacy' ? [] : ['--' + scenario]),
        ...(scenario.startsWith('recover-') ? [legacy] : []),
      ],
      { env, cwd: root, encoding: 'utf8', windowsHide: true },
    );
    fs.writeFileSync(
      path.join(dir, 'result.log'),
      (r.stdout ?? '') + (r.stderr ?? '') + (r.error?.message ?? ''),
    );
    save(path.join(dir, 'execution.json'), { exit: r.status });
    console.log(sample(plan, id, dir).passed ? 'passed' : 'failed');
  }
  assert.equal(plan.harness, harness(), 'harness changed during experiment');
  assert.equal(candidate.digest, digest(file));
  if (legacy) assert.equal(plan.legacy, digest(legacy));
  const r = collect(plan, out);
  report(out, r);
  save(path.join(out, 'receipt.json'), {
    verdict: r.passed ? 'passed' : 'failed',
    reportHash: hash(r),
  });
  if (!verify(out).passed) process.exitCode = 1;
}
switch (command) {
  case 'run':
    await execute();
    break;
  case 'verify': {
    const r = verify(o.run);
    assert.equal(r.plan.harness, harness(), 'different harness');
    assert.equal(r.plan.candidate.digest, digest(o.package), 'different package');
    if (r.plan.legacy) assert.equal(r.plan.legacy, digest(o.legacy), 'different legacy package');
    console.log('Matched', r.samples.length, 'samples', r.passed ? 'PASS' : 'FAIL');
    if (!r.passed) process.exitCode = 1;
    break;
  }
  case 'compare': {
    const b = verify(o.baseline),
      r = verify(o.run);
    assert.equal(r.plan.harness, harness(), 'different harness');
    const comparison = compare(b, r);
    report(output(), {
      ...r,
      baseline: { ...b.plan.candidate, reportHash: hash(b), rows: b.rows },
      comparison,
    });
    console.table(comparison.map(({ id, verdict }) => ({ id, verdict })));
    if (!r.passed || comparison.some((c) => c.verdict === '质量退化')) process.exitCode = 1;
    break;
  }
  case 'list':
    console.table(
      Object.entries(cases)
        .filter(([, v]) => !o.issue || v[3] === Number(o.issue))
        .map(([id, [scenario, mode, goal, issue]]) => ({
          id,
          scenario,
          mode,
          goal,
          issue,
        })),
    );
    break;
  default:
    throw Error(
      'npm run eval -- list | run --package tgz --out dir | verify --run dir --package tgz | compare --baseline dir --run dir --out dir',
    );
}
