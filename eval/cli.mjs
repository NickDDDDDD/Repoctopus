import { pairedJobs } from './timing.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { modelRunner, invoke } from './docker.mjs';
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
import { contrast, inspectRun, writeInsights } from './insights.mjs';
import { report } from './report.mjs';
const workflow = process.argv[2] === 'workflow';
const {
  positionals: [command],
  values: o,
} = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(
    'package out cases count model baseline previous run issue prices control variant'
      .split(' ')
      .map((k) => [k, { type: 'string', multiple: workflow && ['run', 'baseline'].includes(k) }]),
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
function prepare(pkg, paired) {
  assert(process.env.npm_execpath, 'Start package scenarios with npm run eval -- run or bench');
  const ids = o.cases?.split(',') ?? ['default', 'team', 'unpublished', 'offline'];
  if (paired) {
    assert(
      !o.model && !o.prices && ids.every((id) => Object.hasOwn(cases, id) && !cases[id][4]),
      'bench only supports fixed fixtures',
    );
    assert(Number(o.count ?? 4) >= 2, 'bench needs multiple rounds');
  }
  const file = path.resolve(pkg);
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
    codex: model ? modelRunner() : null,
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
    count: Number(o.count ?? (paired ? 4 : 1)),
    candidate,
    model,
    environment,
    harness: harness(),
  };
  const jobs = matrix(plan);
  return { file, plan, jobs };
}
async function runSample({ plan, file, out }, { id, leaf }) {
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
    'CODEX_API_KEY',
    'OPENAI_API_KEY',
    'RP_AGENT_HEADER',
    'REPOCTOPUS_EVAL_SUBJECT',
    'REPOCTOPUS_WORKFLOW_E2E_DRIFT',
    'REPOCTOPUS_EXTERNAL_ARCHIVE',
    'FIXTURE_COLLECTOR',
    'FIXTURE_HEADER',
    'RP_EVAL_MODEL',
  ])
    delete env[k];
  if (agent) {
    const { model } = plan;
    env.REPOCTOPUS_EVAL_SUBJECT = agent;
    env.RP_EVAL_MODEL = model;
  }
  console.log(new Date().toISOString(), leaf);
  const r = await launch(
    process.execPath,
    ['scripts/windows-multirepo-package-e2e.mjs', file, '--' + scenario],
    { env, cwd: root, encoding: 'utf8', windowsHide: true },
    agent
      ? async (role, prompt) => {
          const { events, meta } = await invoke({
            runner: plan.environment.codex,
            role,
            prompt,
            model: plan.model,
            out: dir,
          });
          assert.equal(meta.exitCode, 0, 'Model session failed');
          assert(
            !events.invalidLines && !events.tools.length,
            'Invalid controlled response or unexpected tool',
          );
          return { usage: events.usage, thread: events.thread, answer: events.answer };
        }
      : undefined,
  );
  fs.writeFileSync(
    path.join(dir, 'result.log'),
    (r.stdout ?? '') + (r.stderr ?? '') + (r.error?.message ?? ''),
  );
  save(path.join(dir, 'execution.json'), { exit: r.status });
  console.log(sample(plan, id, dir).passed ? 'passed' : 'failed');
}
function finish({ plan, file, out }) {
  assert.equal(plan.harness, harness(), 'harness changed during experiment');
  assert.equal(plan.candidate.digest, digest(file));
  const r = collect(plan, out);
  report(out, r);
  save(path.join(out, 'receipt.json'), {
    verdict: r.passed ? 'passed' : 'failed',
    reportHash: hash(r),
  });
  const checked = verify(out);
  writeInsights(out, inspectRun(out));
  if (!checked.passed) process.exitCode = 1;
  return checked;
}
function compareReports(b, r, out, previous) {
  const comparison = compare(b, r);
  report(out, {
    ...r,
    ...(previous
      ? {
          previous: { ...previous.plan.candidate, reportHash: hash(previous), rows: previous.rows },
          previousComparison: compare(previous, r),
        }
      : {}),
    baseline: { ...b.plan.candidate, reportHash: hash(b), rows: b.rows },
    comparison,
  });
  console.table(comparison.map(({ id, verdict }) => ({ id, verdict })));
  if (!r.passed || comparison.some((c) => c.verdict === '质量退化')) process.exitCode = 1;
}
switch (command) {
  case 'workflow': {
    const { workflowReport, writeWorkflow } = await import('./workflow.mjs');
    assert(o.run?.length, 'Provide one or more --run directories');
    const summary = workflowReport(o.run, o.baseline);
    if (o.out) writeWorkflow(output(), summary);
    console.log(JSON.stringify(summary, null, 2));
    break;
  }
  case 'prompt-contrast': {
    assert(o.run && o.baseline, 'Use --run natural --baseline keep-main');
    const { promptContrast } = await import('./prompt-contrast.mjs');
    const summary = promptContrast(inspectRun(o.run), inspectRun(o.baseline));
    if (o.out) save(path.join(output(), 'prompt-contrast.json'), summary);
    console.log(JSON.stringify(summary, null, 2));
    break;
  }
  case 'contrast':
    assert(o.control && o.run && o.variant, 'Provide --control, --run and --variant directories');
    console.log(JSON.stringify(contrast(o.control, o.run, o.variant), null, 2));
    break;
  case 'diagnose':
  case 'coverage':
  case 'suggest': {
    assert(o.run, 'Provide --run <directory>');
    const report = inspectRun(o.run, o.baseline);
    if (o.out) writeInsights(output(), report);
    const view =
      command === 'coverage'
        ? report.coverage
        : command === 'diagnose'
          ? { passed: report.passed, quality: report.quality, findings: report.findings }
          : report;
    console.log(JSON.stringify(view, null, 2));
    break;
  }
  case 'run': {
    assert(!o.baseline && !o.previous, 'use bench for paired runs');
    const run = { ...prepare(o.package, false), out: output() };
    save(path.join(run.out, 'plan.json'), run.plan);
    for (const job of run.jobs) await runSample(run, job);
    finish(run);
    break;
  }
  case 'bench': {
    const experiments = {
      baseline: prepare(o.baseline, true),
      ...(o.previous ? { previous: prepare(o.previous, true) } : {}),
      candidate: prepare(o.package, true),
    };
    const out = output();
    for (const [side, run] of Object.entries(experiments)) {
      run.out = path.join(out, side);
      fs.mkdirSync(run.out);
      save(path.join(run.out, 'plan.json'), run.plan);
    }
    const { jobs, plan } = experiments.baseline;
    const schedule = pairedJobs(jobs, plan.ids.length, !!experiments.previous);
    save(path.join(out, 'schedule.json'), schedule);
    for (const job of schedule) {
      console.log(job.side);
      await runSample(experiments[job.side], job);
    }
    const baseline = finish(experiments.baseline),
      candidate = finish(experiments.candidate);
    const previous = experiments.previous && finish(experiments.previous);
    compareReports(baseline, candidate, out, previous);
    for (const r of [baseline, previous, candidate].filter(Boolean))
      for (const sample of r.samples)
        if (sample.passed && !['repair', 'shape'].includes(sample.id))
          assert(sample.metrics.timing, 'Incomplete phase timing for ' + sample.leaf);
    break;
  }
  case 'verify': {
    const r = verify(o.run);
    assert.equal(r.plan.harness, harness(), 'different harness');
    assert.equal(r.plan.candidate.digest, digest(o.package), 'different package');
    console.log('Matched', r.samples.length, 'samples', r.passed ? 'PASS' : 'FAIL');
    if (!r.passed) process.exitCode = 1;
    break;
  }
  case 'compare': {
    const b = verify(o.baseline),
      r = verify(o.run);
    assert.equal(r.plan.harness, harness(), 'different harness');
    compareReports(b, r, output(), o.previous && verify(o.previous));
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
      'npm run eval -- workflow --run dir [--run dir] [--baseline dir] [--out dir] | diagnose|coverage|suggest --run dir [--baseline dir] [--out dir] | list | bench --baseline tgz [--previous tgz] --package tgz --out dir | run --package tgz --out dir | verify --run dir --package tgz | compare --baseline dir --run dir --out dir',
    );
}
