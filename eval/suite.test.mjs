import { assessChange, workflowReport, writeWorkflow } from './workflow.mjs';
import { reviewedAgain } from './skill-trial.mjs';
import { observeResponse } from './skill-observer.mjs';
import { friction } from './controls.mjs';
import { classify, recorder } from './operations.cjs';
import { clock } from './timing.cjs';
import { pairedJobs, phaseTimes } from './timing.mjs';
import test from 'node:test';
import { archives } from './collector.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  phaseOperations,
  summarizeOperations,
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
test('workflow decisions never trade quality for cost or infer a speedup from one trial', () => {
  const base = {
    identity: { harness: 'v1' },
    n: 3,
    passed: 3,
    gaps: [],
    metrics: { durationMs: 100, cli: 6 },
  };
  const verdict = (metrics, extra = {}) =>
    assessChange(base, { ...base, metrics: { ...base.metrics, ...metrics }, ...extra }).verdict;
  assert.equal(verdict({ durationMs: 30, cli: null }), '证据不足');
  assert.equal(verdict({ durationMs: 30 }, { passed: 2 }), '质量退化');
  assert.equal(verdict({ durationMs: 50, cli: 7 }), '有取舍');
  assert.equal(verdict({ durationMs: 50 }), '正优化');
  assert.equal(verdict({ durationMs: 140 }), '负优化');
  assert.equal(verdict({ durationMs: 105 }), '未见明显变化');
  assert.equal(verdict({ durationMs: 50 }, { gaps: ['partial-events'] }), '证据不足');
  assert.equal(verdict({ durationMs: 50 }, { identity: { harness: 'v2' } }), '证据不足');
  const one = { ...base, n: 1, passed: 1 };
  assert.equal(
    assessChange(one, { ...one, metrics: { durationMs: 40, cli: 6 } }).verdict,
    '单轮观察',
  );
  assert.equal(assessChange(base, null).verdict, '缺少复测');
  const wording = assessChange(
    { ...base, metrics: { cli: 6, responseBytes: 36467 } },
    { ...base, metrics: { cli: 6, responseBytes: 36647 } },
  );
  assert.equal(wording.verdict, '未见明显变化');
  assert.deepEqual(wording.maintenance, ['响应 B +180']);
  assert.equal(assessChange({ ...base, passed: 2 }, base).verdict, '质量改善');
});

test('workflow coverage keeps controlled cases, real agents and fixed runs distinct', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-workflow-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const fixture = (id, digest) => {
    const dir = path.join(root, id);
    fs.mkdirSync(dir);
    const result = summarize(
      { ...plan, ids: [id], harness: 'same', count: 1, candidate: { digest } },
      [{ id, passed: true, grade: {}, metrics: { cli: 6 } }],
    );
    save(path.join(dir, 'report.json'), result);
    save(path.join(dir, 'receipt.json'), { reportHash: hash(result) });
    return dir;
  };
  const a = fixture('default', 'a'),
    b = fixture('alias', 'a'),
    c = fixture('team', 'b');
  const r = workflowReport([a, b], [c]);
  assert(r.missing.includes('autonomous/default'));
  assert(r.missing.includes('autonomous/resume'));
  assert.equal(r.rows.find((row) => row.key === 'codex/alias').after.passed, 1);
  assert.equal(r.rows.find((row) => row.key === 'fixture/team').change.verdict, '缺少复测');
  assert.throws(() => workflowReport([a, c]), /different packages/);
  assert.throws(() => workflowReport([a, a]), /Duplicate/);
  writeWorkflow(root, r);
  assert.match(
    fs.readFileSync(path.join(root, 'workflow.md'), 'utf8'),
    /多仓功能 .*通过 1\/1 .*未测/,
  );
});

test('workflow medians preserve Git origins and uncached inputs without inferring historical splits', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-workflow-git-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  save(path.join(root, 'skill.json'), {
    candidate: 'build',
    scenario: 'team',
    passed: true,
    usage: { input_tokens: 120, cached_input_tokens: 75, output_tokens: 3 },
  });
  const tool = {
    server: 'trial',
    tool: 'shell',
    sequence: 1,
    steps: [{ command: 'git status', source: 'argv' }],
    processes: [{ tool: 'git', source: 'internal', operation: 'maintenance', step: 1 }],
  };
  for (const version of [1, undefined]) {
    fs.writeFileSync(
      path.join(root, 'tools.jsonl'),
      JSON.stringify({ ...tool, gitAttribution: version }) + '\n',
    );
    const row = workflowReport([root]).rows.find((r) => r.key === 'autonomous/team').after;
    assert.equal(row.metrics.agentGit, version ?? null);
    assert.equal(row.metrics.internalGit, version ?? null);
    assert.equal(row.metrics.observedGit, 2);
    assert.equal(row.metrics.uncachedTokens, 45);
  }
});

test('a repair can fail before measurement without breaking receipt replay', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-workflow-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  save(path.join(dir, 'execution.json'), { exit: 1 });
  save(path.join(dir, 'receipt.json'), { failure: { stage: 'candidate-input' } });
  const failed = sample(plan, 'repair', dir);
  assert.equal(failed.stage, 'candidate-input');
  assert.equal(failed.metrics.cliMs, null);
  assert.deepEqual(JSON.parse(JSON.stringify(failed)), failed);
});

test('autonomous repair requires the same Run, affected criterion and a fresh accepted action', () => {
  const first = 'sha256:' + 'a'.repeat(64),
    second = 'sha256:' + 'b'.repeat(64);
  const review = observeResponse(
    { ok: true, runId: 'change-test', result: { changeLifecycle: { phase: 'build' } } },
    { action: first, status: 'failed', entries: [{ criterion: 2, status: 'failed' }] },
    0,
  );
  const packet = {
    runId: 'change-test',
    ok: true,
    phase: 'verify',
    action: first,
    criterionCount: 2,
  };
  const retry = { ...packet, action: second };
  const done = { ...retry, phase: 'archive', review: { action: second, succeeded: true } };
  const pass = (rows) => reviewedAgain(rows, 'change-test');
  assert(pass([packet, review, retry, done]));
  const third = 'sha256:' + 'c'.repeat(64);
  const again = { ...review, review: { ...review.review, action: second } };
  const offered = { ...packet, action: third };
  const accepted = { ...done, review: { ...done.review, action: third } };
  const twice = [packet, review, retry, again];
  assert(pass([...twice, offered, accepted]));
  assert(!pass([...twice, offered, done]));
  assert(!pass([...twice, retry, done]));
  assert(!pass([...twice, accepted]));
  assert(
    !pass([
      packet,
      review,
      retry,
      { ...again, review: { ...again.review, rejectedCriteria: [1] } },
      offered,
      accepted,
    ]),
  );
  assert(!pass([packet, retry, done]));
  assert(!pass([packet, review, done]));
  assert(!pass([packet, { ...review, runId: 'other' }, retry, done]));
  assert(
    !pass([
      packet,
      { ...review, review: { ...review.review, rejectedCriteria: [1, 2] } },
      retry,
      done,
    ]),
  );
  assert(!pass([packet, review, retry, { ...done, review: { action: first, succeeded: true } }]));
});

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
test('following more recommendations with no extra steps is an improvement', () => {
  const a = experiment(3, 200),
    b = experiment(3, 200);
  Object.assign(a.rows[0].metrics, { guided: 4, suggestions: 5 });
  Object.assign(b.rows[0].metrics, { guided: 5, suggestions: 5 });
  assert.equal(compare(a, b)[0].verdict, '成本下降');
  assert.equal(compare(b, a)[0].verdict, '成本上升');
  b.rows[0].metrics.suggestions = 6;
  assert.equal(compare(a, b)[0].verdict, '未见明显变化');
});
test('different models, harnesses, matrixes and missing runs rejected', () => {
  const a = experiment(3, 200);
  for (const key of ['model', 'harness', 'environment', 'ids', 'count'])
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
    scenario: 'tasks-default',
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
    cmds.map((x, i) => ({
      argv: ['bin/repoctopus.js', 'run', x],
      exit: 0,
      startedAt: i * 12,
      elapsedMs: 10,
    })),
  );
  rows(
    'trace.jsonl',
    cmds.map((command) => ({ command, git: 1, openspec: 1, gitMs: 3, openspecMs: 4, childMs: 6 })),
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
  const html = fs.readFileSync(path.join(dir, 'report.html'), 'utf8');
  assert(!html.includes('<script>'));
  assert.match(html, /<th>Verify<\/th><td>12<\/td><td>10<\/td>/);
  assert.match(html, /命令用途未采集/);
  assert.equal(data.rows[0].timing.at(-1).childMs, 36);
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

test('child clocks take the union within and across tools', () => {
  let ms = 0;
  const timers = clock(() => ms);
  const a = timers.start('git');
  ms = 2;
  const b = timers.start('git');
  ms = 5;
  const c = timers.start('openspec');
  ms = 8;
  a();
  assert.equal(timers.read().gitMs, null);
  ms = 10;
  b();
  ms = 13;
  c();
  assert.deepEqual(timers.read(), { gitMs: 10, openspecMs: 8, childMs: 13 });
});
test('paired rounds alternate by case, never start a model and reject a single round', () => {
  const jobs = ['x', 'y', 'x', 'y'].map((id) => ({ id }));
  assert.deepEqual(
    pairedJobs(jobs, 2).map((j) => j.side[0] + j.id),
    ['bx', 'cx', 'by', 'cy', 'cx', 'bx', 'cy', 'by'],
  );
  for (const [id, n, msg] of [
    ['alias', 2, /fixed fixtures/],
    ['default', 1, /multiple rounds/],
  ]) {
    const result = spawnSync(
      process.execPath,
      ['eval/cli.mjs', 'bench', '--cases', id, '--count', String(n)],
      { cwd: root, encoding: 'utf8', windowsHide: true },
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, msg);
  }
});
test('phase medians exclude failures, setup and replay and keep external work distinct', () => {
  const commands = ['init', 'start', 'next', 'decide', 'next', 'next', 'archive', 'archive'];
  const trace = commands.map((command) => ({
    command,
    git: 2,
    openspec: 1,
    gitMs: 1,
    openspecMs: 2,
    childMs: 2,
  }));
  const rows = commands.map((c, i) => ({
    argv: ['bin/repoctopus.js', 'run', c],
    startedAt: i * 20,
    elapsedMs: 10,
  }));
  rows.splice(
    5,
    0,
    { argv: ['status'], command: 'git', startedAt: 90, elapsedMs: 4 },
    { argv: ['-e'], startedAt: 95, elapsedMs: 3 },
  );
  const t = phaseTimes(rows, trace);
  assert.equal(t.length, 6);
  assert.equal(
    t.reduce((sum, x) => sum + x.wallMs, 0),
    110,
  );
  assert.deepEqual(t[4], {
    phase: 'Verify',
    wallMs: 20,
    cliMs: 10,
    externalGitMs: 4,
    nodeCheckMs: 3,
    gapMs: 3,
    git: 2,
    openspec: 1,
    gitMs: 1,
    openspecMs: 2,
    childMs: 2,
  });
  assert.equal(phaseTimes(rows, trace.slice(0, 6)), null);
  const group = summarize(
    plan,
    [10, 30, 600].map((ms) => ({
      id: 'default',
      passed: ms < 600,
      metrics: { timing: t.map((x) => ({ ...x, cliMs: ms })) },
    })),
  );
  assert.equal(group.rows[0].timing[4].cliMs, 20);
  assert.equal(group.rows[0].timing.at(-1).cliMs, 120);
});

test('three packages take each position in each scenario over three rounds', () => {
  const jobs = Array.from({ length: 3 }, () => [{ id: 'a' }, { id: 'b' }]).flat();
  const schedule = pairedJobs(jobs, 2, true);
  for (const id of ['a', 'b'])
    assert.equal(
      schedule
        .filter((x) => x.id === id)
        .map((x) => x.side[0])
        .join(''),
      'bpcpcbcbp',
    );
});
test('friction includes rejected submissions, excludes replay and distinguishes missing data', () => {
  const call = (step, data, exit = 0) => ({
    argv: ['cli', 'run', step],
    stdout: JSON.stringify(data),
    exit,
  });
  const rejected = call('next', { ok: false, diagnostics: [{ level: 'error' }] }, 1);
  const run = [
    call('start', {
      ok: true,
      result: { hostStep: { resultTemplate: { skillsRead: false, entries: [{ criterion: 1 }] } } },
    }),
    rejected,
    call('archive', { ok: true }),
    rejected,
  ];
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(friction(run)).filter(([key]) =>
        ['failedCalls', 'blocks', 'protocolErrors', 'templateFields', 'skillDeclarations'].includes(
          key,
        ),
      ),
    ),
    {
      failedCalls: 1,
      blocks: 0,
      protocolErrors: 1,
      templateFields: 3,
      skillDeclarations: 1,
    },
  );
  assert.equal(friction([rejected]).templateFields, null);
  assert.deepEqual(friction([]), {});
});

test('counts approvals, template edits and corrections even on successful CLI exits', () => {
  const call = (result, argv = []) => ({
    argv: ['cli', 'run', 'next', ...argv],
    exit: 0,
    stdout: JSON.stringify({ ok: true, result }),
  });
  const correction = call({ status: 'awaiting-correction', hostStep: { kind: 'correct' } }, [
    '--runner',
    'x',
  ]);
  const stats = friction([
    call({
      decision: {
        responseTemplate: { id: 'a', decision: '<reply>' },
        commands: { submit: ['cli', 'run', 'next'] },
      },
    }),
    correction,
    correction,
  ]);
  assert.equal(stats.corrections, 2);
  assert.equal(stats.correctionLoops, 1);
  assert.equal(stats.extraParameters, 1);
  assert.equal(stats.templateFields, 2);
  assert.equal(stats.placeholders, 1);
  assert.equal(stats.guided, 0);
  assert.equal(stats.responseStages.length, 3);
  assert(stats.responseBytes > stats.templateBytes);
});

test('operation labels are bounded and never include branch names, paths or credentials', () => {
  const secret = 'private-repo';
  assert.equal(
    classify('git', [
      '-C',
      secret,
      '-c',
      'url=' + secret,
      '--no-optional-locks',
      'ls-files',
      '-v',
      '--',
      secret,
    ]),
    'ls-files -v',
  );
  assert.equal(classify('git', ['diff', '--', '--numstat']), 'diff');
  assert.equal(classify('git', ['remote', 'get-url', secret]), 'remote get-url');
  assert.equal(
    classify('openspec', ['validate', secret, '--type', 'spec', '--strict']),
    'validate spec',
  );
  assert.equal(classify('openspec', ['instructions', secret]), 'other');
  assert.equal(
    classify('openspec', ['instructions', 'proposal', '--change', secret]),
    'instructions proposal',
  );
  for (const command of [secret, 'constructor', '__proto__', 'toString', 'remote get-url'])
    assert.equal(classify('git', [command]), 'other');
});

test('parallel child costs are cumulative per operation, while the wall clock uses a union', () => {
  let now = 0;
  const timer = clock(() => now);
  const log = recorder(timer);
  const a = log.start('git', ['status', '--', 'private-file']);
  now = 3;
  const b = log.start('git', ['status']);
  now = 5;
  a();
  a();
  now = 9;
  b();
  assert.deepEqual(log.operations, [{ tool: 'git', command: 'status', count: 2, ms: 11 }]);
  assert.equal(timer.read().childMs, 9);
});

test('phase counts reconcile, missing traces differ from zero and sporadic calls include zeroes', () => {
  const span = Array.from({ length: 6 }, () => ({ git: 0, openspec: 0, operations: [] }));
  span[3] = {
    git: 2,
    openspec: 0,
    operations: [{ tool: 'git', command: 'status', count: 2, ms: 32 }],
  };
  const ops = phaseOperations(span);
  assert.equal(ops[0].phase, 'Build');
  const sample = (operations) => ({ metrics: { operations } });
  const [row] = summarizeOperations([sample(ops), sample([])]);
  assert.deepEqual([row.count, row.ms, row.samples], [1, 16, 1]);
  assert.equal(summarizeOperations([sample(ops), sample(null)]), null);
  assert.equal(phaseOperations(span.slice(1)), null);
  span[3].git = 3;
  assert.throws(() => phaseOperations(span), /mismatch/);
  span[3].operations[0].command = 'not-a-label';
  assert.throws(() => phaseOperations(span), /unknown operation/);
});

test('the real preload traces sync and async children without including private values', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-trace-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cli = path.join(dir, 'repoctopus.js'),
    trace = path.join(dir, 'trace.jsonl');
  fs.writeFileSync(path.join(dir, 'openspec.js'), 'process.exitCode=0');
  fs.writeFileSync(
    cli,
    `
 const cp=require('node:child_process');
 cp.spawnSync(process.execPath,['openspec.js','instructions','design','--change','never-record-this']);
 cp.spawn(process.execPath,['openspec.js','validate','never-record-this','--type','change','--strict']);
 cp.spawnSync('git',['check-ref-format','--branch','never-record-this']);
 `,
  );
  const result = spawnSync(
    process.execPath,
    ['--require', path.join(import.meta.dirname, 'trace.cjs'), cli, 'run', 'next'],
    { cwd: dir, env: { ...process.env, RP_EVAL_TRACE: trace }, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
  const text = fs.readFileSync(trace, 'utf8');
  assert(!text.includes('never-record-this') && !text.includes('rp-trace-'));
  const row = JSON.parse(text);
  assert.deepEqual([row.git, row.openspec, row.strictValidations], [1, 2, 1]);
  assert.deepEqual(
    row.operations.map((o) => o.command),
    ['instructions design', 'validate change', 'check-ref-format'],
  );
});
