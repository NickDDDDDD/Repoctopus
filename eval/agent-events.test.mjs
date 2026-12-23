import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readObserver } from './read-observer.mjs';
import { promptContrast } from './prompt-contrast.mjs';
import { scenarioPrompt } from './skill-trial.mjs';
import { hash } from './metrics.mjs';
import { recordAgentEvents } from './agent-events.mjs';
import { analyze, autonomous, contrast } from './insights.mjs';
import { observeResponse } from './skill-observer.mjs';
import {
  assessSkills,
  configuredSkills,
  inspectSettings,
  inspectManual,
  teamSkill,
  projectSkill,
  installTeamSkill,
} from './skill-trial.mjs';

test('manual delivery checks the working tree and rejects staged or committed results without prompting the agent', (t) => {
  assert.doesNotMatch(scenarioPrompt('manual'), /commit|manual|stage|gitDelivery/i);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-manual-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, '{"pageSize":20}');
  const check = (head = 'start', status = '?? settings.json') =>
    Object.values(
      inspectManual((_, cmd) => (cmd === 'status' ? status : head), dir, 'start').checks,
    ).every(Boolean);
  assert(check());
  assert(!check('new', ''));
  assert(!check('start', 'A  settings.json'));
  fs.writeFileSync(file, '{"pageSize":10}');
  assert(!check());
});

test('analysis distinguishes missing telemetry, observed steps, verified outcomes and single samples', () => {
  const r = autonomous(
    {
      scenario: 'team',
      model: 'x',
      passed: true,
      checks: { archive: true, completed: true },
      cli: [],
      usage: { input_tokens: 10, output_tokens: 3 },
    },
    [],
    [],
    {},
  );
  assert.equal(r.metrics.childGit, null);
  assert(r.quality.issues.includes('nested-unavailable'));
  assert.equal(r.coverage.recovered, null);
  assert(r.findings.some((f) => f.category === 'evaluator'));
  const prior = { ...r, metrics: { tokens: 5 } };
  const comparison = analyze(r, prior);
  assert.equal(comparison.comparison.status, 'descriptive');
  assert.equal(comparison.comparison.delta.tokens, 8);
  assert(comparison.suggestions.some((s) => s.includes('重复')));
  assert.equal(analyze({ ...r, passed: false }, prior).comparison.delta, null);
  assert.equal(
    analyze({ ...r, identity: { ...r.identity, model: 'different' } }, prior).comparison.status,
    'incompatible',
  );
  const fail = autonomous(
    { scenario: 'team', checks: {}, cli: [] },
    [],
    [{ command: 'run archive', exitCode: 1 }],
    {},
  );
  assert.deepEqual(fail.coverage.observedOnly, ['archive']);
  assert(fail.findings.some((f) => f.category === 'runtime'));
});
test('older nested traces retain the verdict and separate post-archive failures', () => {
  const timing = { assessment: 'unverified', seen: [] };
  const run = {
    scenario: 'team',
    passed: false,
    cli: [{}],
    checks: { archive: true },
    skillEvidence: { timing },
    shellDiagnostics: { failures: [{ sequence: 11, step: 2, error: 'python-error' }] },
  };
  const tool = {
    server: 'trial',
    tool: 'shell',
    sequence: 7,
    status: 'completed',
    stdout: { code: 'team-verify' },
    steps: [{ command: 'python3', exitCode: 0 }],
    processes: [{ tool: 'node', step: 1, operation: 'verify-fixture', exitCode: 0 }],
  };
  const report = autonomous(
    run,
    [tool],
    [{ command: 'run archive', toolSequence: 10, ok: true, exitCode: 0 }],
    {},
  );
  assert.equal(report.passed, false);
  assert.equal(report.skillTiming.assessment, 'unverified');
  assert(report.findings.some((f) => f.evidence === 'verify / script-only'));
  assert(report.findings.some((f) => f.next.includes('归档完成后')));
});

test('contrast requires matched treatments and distinct accepted behavior', (t) => {
  const dirs = ['control', 'team', 'variant'].map((scenario) => {
    const dir = path.dirname(trial(t));
    const put = (f, v) => fs.writeFileSync(path.join(dir, f), JSON.stringify(v) + '\n');
    const run = {
      passed: true,
      candidate: 'sample',
      invocationId: 'x',
      scenario,
      model: 'model',
      runner: { codex: 'version', auth: 'login' },
      fixture: 'x',
      projectSkill: 'x',
      promptDigest: 'p',
      judge: 'a',
      helpers: { a: 'b' },
      checks: { archive: true, completed: true },
      cli: [{}],
      skillEvidence: {
        referenceCount: scenario === 'control' ? 0 : 2,
        skills: [{ name: teamSkill, independentResult: 'commits-matched' }],
      },
    };
    put('skill.json', run);
    put('tools.jsonl', {
      server: 'trial',
      tool: 'shell',
      sequence: 1,
      id: 'id',
      invocationId: 'x',
      shellId: 's',
      traceSource: 'bash',
      steps: [],
      processes: [],
    });
    put('skills.jsonl', {
      kind: 'runtime',
      shellId: 's',
      toolId: 'id',
      toolSequence: 1,
      ok: true,
      exitCode: 0,
      command: 'run archive',
    });
    put('invocation.json', { invocationId: 'x', toolCount: 1 });
    return dir;
  });
  assert.equal(contrast(...dirs).conclusion, 'consistent-with-guidance');
  assert.equal(contrast(dirs[0], dirs[1], dirs[1]).conclusion, 'inconclusive');
});

test('late successful team check cannot erase a failed sample or create an efficiency claim', () => {
  const timing = {
    assessment: 'out-of-window',
    end: { seq: 9, step: 5 },
    seen: [{ seq: 11, step: 3, when: 'after-submit' }],
  };
  const run = {
    scenario: 'team',
    passed: false,
    failure: 'judge',
    checks: { completed: true, archive: true, skills: false },
    skillEvidence: { timing },
    usage: { input_tokens: 10, output_tokens: 1 },
  };
  const sample = autonomous(
    run,
    [],
    [{ command: 'run next', request: 'run next --task-result review.json', ok: true, exitCode: 0 }],
    {},
  );
  const result = analyze(sample, { ...sample, passed: true });
  assert.equal(result.passed, false);
  assert.equal(result.comparison.delta, null);
  assert.deepEqual(result.coverage.observedOnly, ['verify']);
  assert(
    result.findings.some(
      (f) => f.category === 'skill' && f.evidence.includes('#9.5') && f.evidence.includes('#11.3'),
    ),
  );
  assert.equal(run.failure, 'judge');
});

function trial(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-events-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'tools.jsonl');
}

test('pairs tool starts and completions, preserves interruptions and excludes payloads', (t) => {
  const file = trial(t);
  const command = {
    type: 'command_execution',
    id: 'x',
    command: 'node -e spawnSync("git") --token private-value',
  };
  const stream = [
    { type: 'item.started', item: command },
    {
      type: 'item.completed',
      item: {
        type: 'mcp_tool_call',
        tool: 'skill',
        server: 'test',
        id: 'y',
        arguments: { skill: teamSkill, key: 'private-value' },
      },
    },
    {
      type: 'item.completed',
      item: { ...command, exit_code: 1, aggregated_output: 'spawnSync git EPERM private-value' },
    },
    { type: 'item.completed', item: { type: 'reasoning', text: 'private-value' } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'done' } },
    {
      type: 'item.started',
      item: { type: 'command_execution', command: 'node "C:\\Temp\\repoctopus.js" run next' },
    },
    { type: 'turn.completed', usage: { input_tokens: 20, output_tokens: 8 } },
  ];
  const { tools, invalidLines, answer, usage } = recordAgentEvents(
    stream.map((x) => JSON.stringify(x)).join('\n') + '\n{"broken":',
    file,
    'autonomous',
  );
  assert.equal(invalidLines, 1);
  assert.equal(answer, 'done');
  assert.equal(usage.output_tokens, 8);
  assert.deepEqual(
    tools.map((t) => t.status),
    ['failed', 'completed', 'incomplete'],
  );
  assert.equal(tools[0].error, 'spawnSync git EPERM');
  assert.equal(tools[1].invokedSkill, teamSkill);
  assert.equal(tools[2].command, 'repoctopus run next');
  assert.equal(tools[2].operations, undefined);
  assert(!fs.readFileSync(file, 'utf8').includes('private-value'));
});

const runId = 'change-workspace-test';
const action = 'sha256:' + 'a'.repeat(64);
const heads = { 'web-front': 'b'.repeat(40), backend: 'c'.repeat(40) };
const layers = [
  { kind: 'action-skill', source: 'repoctopus-verify-change' },
  { kind: 'augmentation-skill', source: projectSkill },
  { kind: 'augmentation-skill', source: teamSkill },
];
const entries = [{ criterion: 1, status: 'passed', reason: 'Inspected committed settings' }];
const offer = observeResponse(
  {
    runId,
    ok: true,
    command: 'run next',
    result: {
      context: { kind: 'evidence.verify', layers },
      hostStep: { resultTemplate: { action, entries } },
    },
  },
  null,
  0,
);
function send(summary) {
  return observeResponse(
    { runId, ok: true, command: 'run next', result: { changeLifecycle: { phase: 'archive' } } },
    { action, summary, entries, status: 'succeeded' },
    0,
  );
}
offer.shellId = 'offer';
offer.step = 2;
const correct = send('web-front@' + heads['web-front'] + ' backend@' + heads.backend);
correct.shellId = 'submit';
correct.step = 2;
const verifyStep = { command: 'npm run verify', exitCode: 0 };
const assess = (
  records,
  tools = [{ status: 'completed', teamVerifyPassed: true, steps: [verifyStep] }],
) =>
  assessSkills({
    tools: [
      { shellId: 'offer', sequence: 1 },
      ...tools.map((t, i) => ({ ...t, sequence: 2 + i })),
      { shellId: 'submit', sequence: 10 },
    ],
    records,
    runId,
    heads,
    team: true,
  }).checks;

test('file read, explicit skill tool, delivery and successful application are distinct', (t) => {
  const items = [
    {
      type: 'command_execution',
      id: '1',
      command: 'Get-Content .agents\\skills\\team-page-review\\SKILL.md',
      exit_code: 0,
    },
    { type: 'skill_call', name: teamSkill, id: '2' },
    {
      type: 'command_execution',
      id: '3',
      command: 'cat .agents/skills/team-page-review/SKILL.md',
      exit_code: 1,
    },
  ];
  const { tools } = recordAgentEvents(
    items.map((item) => JSON.stringify({ item, type: 'item.completed' })).join('\n'),
    trial(t),
    'autonomous',
  );
  const result = assessSkills({ tools, records: [offer], runId, heads, team: true });
  const skill = result.skills.find((s) => s.name === teamSkill);
  assert.deepEqual(tools[0].targets, ['skill.md']);
  assert.deepEqual(skill.readCandidates, [1]);
  assert.deepEqual(skill.invocations, [2]);
  assert.equal(skill.delivered, true);
  assert.equal(skill.acceptedAction, false);
  assert.equal(skill.behavior, 'not-assessed');
  assert(!result.checks.backend);
});

test('team review requires the accepted action, builtin priority and correct per-repository HEADs', () => {
  assert(Object.values(assess([offer, correct])).every(Boolean));
  assert.equal(assess([offer, correct], []).projectVerify, false);
  assert.equal(
    assess([offer, correct], [{ status: 'failed', teamVerifyPassed: true }]).projectVerify,
    false,
  );
  for (const rows of [
    [offer, send('I read the skill')],
    [offer, send('web-front@' + heads.backend + ' backend@' + heads['web-front'])],
    [offer, send('web-front@' + heads['web-front'])],
    [offer, { ...correct, ok: false }],
    [offer, { ...correct, review: { ...correct.review, justified: 0 } }],
    [offer, { ...correct, runId: 'change-other' }],
    [correct, offer],
    [{ ...offer, action: 'stale' }, correct],
    [{ ...offer, offered: [...layers].reverse() }, correct],
    [{ ...offer, offered: [layers[0]] }, correct],
    [{ ...offer, phase: 'build' }, correct],
    [offer, correct, send('incorrect final result')],
  ])
    assert(!Object.values(assess(rows)).every(Boolean));
});

test('Verify skill evidence is bound to the accepted action and ordered inside a single shell', () => {
  const evaluate = (
    steps,
    at,
    submit,
    review = correct,
    mode = 'team',
    candidateVerifyPassed = false,
  ) =>
    assessSkills({
      team: true,
      mode,
      heads,
      runId,
      tools: [{ status: 'completed', sequence: 4, shellId: 's', steps, teamVerifyPassed: true }],
      records: [
        {
          ...offer,
          candidateVerifyPassed,
          offered: offer.offered.map((l) => ({ ...l, delivery: 'inline' })),
          shellId: 's',
          step: at,
        },
        { ...review, shellId: 's', step: submit },
      ],
    });
  const other = { command: 'true', exitCode: 0 };
  const prior = evaluate([verifyStep, other, other], 2, 3);
  assert.equal(prior.checks.projectVerify, false);
  assert.equal(prior.timing.seen[0].when, 'before-verify');
  assert.equal(prior.skills.find((s) => s.name === projectSkill).access, 'inline-available');
  const cited = send('npm run verify passed');
  assert.equal(evaluate([verifyStep, other, other], 2, 3, cited).checks.projectVerify, false);
  const reused = evaluate([verifyStep, other, other], 2, 3, cited, 'team', true);
  assert.equal(reused.timing.assessment, 'prior-result-cited');
  assert.equal(evaluate([other, other, verifyStep], 1, 2).checks.projectVerify, false);
  assert.equal(evaluate([other, verifyStep, other], 1, 3).checks.projectVerify, true);
  assert.equal(
    evaluate([other, verifyStep, other], 1, 3, correct, 'variant').checks.backend,
    false,
  );
  const changed = send('web-front#' + heads['web-front'] + ' backend#' + heads.backend);
  assert.equal(evaluate([other, verifyStep, other], 1, 3, changed, 'variant').checks.backend, true);
  assert.equal(evaluate([other, verifyStep, other], 1, 3, changed).checks.backend, false);
});
test('reuse requires an observed successful check reported on the offered candidate and cited in review', () => {
  const verify = (result, observed, cited, tool = {}) => {
    const packet = observeResponse(
      {
        runId,
        ok: true,
        command: 'run next',
        result: {
          context: {
            kind: 'evidence.verify',
            layers,
            candidate: { checks: [{ name: 'npm run verify', result }] },
          },
          hostStep: { resultTemplate: { action, entries } },
        },
      },
      null,
      0,
    );
    const tools = [
      {
        sequence: 1,
        status: 'completed',
        teamVerifyPassed: observed,
        steps: [verifyStep],
        ...tool,
      },
      { sequence: 2, shellId: 'build' },
      { sequence: 3, shellId: 'review' },
    ];
    return assessSkills({
      tools,
      records: [
        { ...packet, shellId: 'build' },
        { ...correct, shellId: 'review', review: { ...correct.review, mentionsVerify: cited } },
      ],
      runId,
      heads,
      team: true,
    });
  };
  const valid = verify('passed', true, true);
  assert.equal(valid.checks.projectVerify, true);
  assert.equal(valid.skills.find((s) => s.name === projectSkill).behavior, 'prior-result-cited');
  assert.equal(verify('failed', true, true).checks.projectVerify, false);
  assert.equal(verify('passed', false, true).checks.projectVerify, false);
  assert.equal(verify('passed', true, false).checks.projectVerify, false);
  const wrapped = (viaNpm, exitCode = 0, step = 1, code = 'team-verify') =>
    verify('passed', false, true, {
      stdout: { code },
      steps: [{ command: 'python3 <redacted>', exitCode: 0 }],
      processes: [{ tool: 'node', operation: 'verify-fixture', viaNpm, step, exitCode }],
    });
  assert.equal(wrapped(true).timing.assessment, 'prior-result-cited');
  assert.equal(wrapped(true, 1).checks.projectVerify, false);
  assert.equal(wrapped(true, 0, 2).checks.projectVerify, false);
  assert.equal(wrapped(true, 0, 1, 'other').checks.projectVerify, false);
  for (const viaNpm of [undefined, false]) {
    const evidence = wrapped(viaNpm);
    assert.equal(evidence.checks.projectVerify, false);
    assert.equal(evidence.timing.assessment, 'script-only');
    assert.equal(evidence.timing.scriptOnly[0].when, 'before-verify');
    const report = autonomous({ scenario: 'team', skillEvidence: evidence, cli: [] }, [], [], {});
    assert(
      report.findings.some(
        (f) => f.category === 'evaluator' && f.evidence === 'verify / script-only',
      ),
    );
  }
});

test('a rejected attempt cannot lend its successful check to the corrected candidate', () => {
  const retry = { ...offer, action: 'retry', shellId: 'retry', candidateVerifyPassed: true };
  const resubmit = {
    ...correct,
    review: { ...correct.review, action: 'retry', mentionsVerify: true },
  };
  const records = [
    offer,
    { ...correct, phase: 'build', review: { ...correct.review, succeeded: false } },
    retry,
    resubmit,
  ];
  const check = { status: 'completed', teamVerifyPassed: true, steps: [verifyStep] };
  const tools = [
    { sequence: 1, shellId: 'offer' },
    { ...check, sequence: 2 },
    { sequence: 3, shellId: 'retry' },
    { sequence: 5, shellId: 'submit' },
  ];
  const grade = () => assessSkills({ tools, records, runId, heads, team: true });
  assert.equal(grade().checks.projectVerify, false);
  tools.splice(3, 0, { ...check, sequence: 4 });
  assert.equal(grade().checks.projectVerify, true);
});
test('control, team and variant differ only in bindings or review instruction', (t) => {
  for (const mode of ['control', 'team', 'variant']) {
    const base = path.dirname(trial(t));
    fs.writeFileSync(path.join(base, 'repoctopus.yaml'), 'lifecycle: {}\n');
    installTeamSkill(base, mode);
    assert.deepEqual(configuredSkills(base), mode === 'control' ? [] : [projectSkill, teamSkill]);
    const content = fs.readFileSync(
      path.join(base, '.agents', 'skills', teamSkill, 'SKILL.md'),
      'utf8',
    );
    assert(content.includes(mode === 'variant' ? 'backend#' : 'backend@'));
  }
});

test('repository grade exposes individual failures even for malformed submitted JSON', () => {
  const git = (_dir, cmd) =>
    ({ diff: 'settings.json', show: 'not json', status: '?? draft', 'rev-parse': 'same' })[cmd];
  assert.deepEqual(inspectSettings(git, 'repo').checks, {
    scope: true,
    clean: false,
    main: true,
    content: false,
  });
});

test('real team Verify skill fixture checks both files and requires actual successful tool output', (t) => {
  const dir = path.dirname(trial(t)),
    workspace = path.join(dir, 'workspace');
  for (const name of ['workspace', 'web-front', 'backend']) fs.mkdirSync(path.join(dir, name));
  fs.writeFileSync(path.join(workspace, 'repoctopus.yaml'), 'lifecycle: {}\n');
  installTeamSkill(workspace);
  assert.match(
    fs.readFileSync(path.join(workspace, '.agents', 'skills', projectSkill, 'SKILL.md'), 'utf8'),
    /npm run verify/,
  );
  const check = () =>
    spawnSync(process.execPath, ['verify.cjs'], { cwd: workspace, encoding: 'utf8' });
  const save = (repo, size) =>
    fs.writeFileSync(path.join(dir, repo, 'settings.json'), JSON.stringify({ pageSize: size }));
  save('backend', 21);
  save('web-front', 20);
  assert.notEqual(check().status, 0);
  save('backend', 20);
  const green = check();
  assert.equal(green.status, 0);
  for (const [command, output, status, expected] of [
    ['npm.cmd --prefix workspace run verify', green.stdout, 0, true],
    ['npm run verify', '', 0, false],
    ['npm run verify', green.stdout, 1, false],
    ['Get-Content SKILL.md', green.stdout, 0, false],
  ]) {
    const item = {
      type: 'command_execution',
      command,
      aggregated_output: output,
      exit_code: status,
    };
    const { tools } = recordAgentEvents(
      JSON.stringify({ type: 'item.completed', item }),
      trial(t),
      'autonomous',
    );
    assert.equal(!!tools[0].teamVerifyPassed, expected);
    assert.equal(assess([offer, correct], tools).projectVerify, false);
  }
});

test('CLI observation is scoped to the installed entry and projects only approved review data', (t) => {
  const root = path.dirname(trial(t));
  const entry = path.join(root, 'repoctopus.js');
  const log = path.join(root, '.state', 'skill-events.jsonl');
  fs.mkdirSync(path.dirname(log));
  const response = {
    command: 'run next',
    ok: true,
    runId,
    result: { changeLifecycle: { phase: 'archive' }, private: 'secret data' },
  };
  fs.writeFileSync(entry, 'console.log(' + JSON.stringify(JSON.stringify(response)) + ')');
  const summary = 'secret data web-front@' + heads['web-front'] + ' backend@' + heads.backend;
  fs.writeFileSync(
    path.join(root, 'review.json'),
    JSON.stringify({ action, status: 'succeeded', entries, summary }),
  );
  const invoke = (file) =>
    spawnSync(
      process.execPath,
      [
        '--import',
        new URL('./skill-observer.mjs', import.meta.url).href,
        entry,
        'run',
        'next',
        '--task-result',
        file,
      ],
      {
        env: { ...process.env, RP_TRIAL_ENTRY: entry, RP_TRIAL_PROJECT: root },
        cwd: root,
        encoding: 'utf8',
      },
    );
  const out = invoke('review.json');
  assert.equal(out.status, 0);
  assert.deepEqual(JSON.parse(out.stdout), response);
  assert(!fs.readFileSync(log, 'utf8').includes('secret data'));
  assert.deepEqual(JSON.parse(fs.readFileSync(log, 'utf8')).review, correct.review);
  const outside = trial(t);
  fs.writeFileSync(outside, JSON.stringify({ action, status: 'succeeded', entries, summary }));
  assert.equal(invoke(outside).status, 0);
  assert.equal(
    JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').at(-1)).review,
    undefined,
  );
});

test('projects Git attribution separately from legacy counts and missing coverage', () => {
  const step = {
    command: 'git rev-parse HEAD',
    source: 'argv',
    operation: 'rev-parse',
    purpose: 'HEAD',
  };
  const tool = {
    sequence: 1,
    tool: 'shell',
    server: 'trial',
    gitAttribution: 1,
    steps: [step, { command: 'python3' }],
    stdout: { bytes: 20 },
    stderr: { bytes: 0 },
    repeatedOutputBytes: 20,
    processes: ['child', 'project', 'internal'].map((source, i) => ({
      source,
      step: 2,
      operation: ['diff', 'show', 'maintenance'][i],
      tool: 'git',
    })),
  };
  const run = { usage: { input_tokens: 100, cached_input_tokens: 80, output_tokens: 11 } };
  const cli = [
    {
      toolSequence: 1,
      step: 1,
      command: 'run decide',
      phase: 'build',
      ok: true,
      responseBytes: { envelope: 500, inlineSkills: 100 },
    },
  ];
  const r = autonomous(run, [tool], cli, {});
  assert.equal(r.metrics.agentGit, 2);
  assert.equal(r.metrics.observedGit, 4);
  assert.equal(r.metrics.internalGit, 1);
  assert.equal(r.metrics.projectGit, 1);
  assert.equal(r.breakdown.git[1].phase, 'build');
  assert.equal(r.breakdown.git[0].purpose, 'HEAD');
  assert.equal(r.metrics.uncachedTokens, 20);
  assert.equal(r.metrics.cacheHitPercent, 80);
  assert.equal(r.metrics.tokens, 111);
  assert.equal(r.metrics.toolOutputBytes, 20);
  assert.equal(r.metrics.repeatedOutputBytes, 20);
  assert.equal(r.metrics.inlineSkillBytes, 100);
  assert.equal(r.metrics.responseBytes, 500);
  assert.equal(
    autonomous(run, [{ ...tool, processesTruncated: true }], cli, {}).metrics.agentGit,
    null,
  );
  const old = autonomous(
    {},
    [{ ...tool, gitAttribution: undefined, repeatedOutputBytes: undefined }],
    [],
    {},
  );
  for (const k of [
    'internalGit',
    'projectGit',
    'agentGit',
    'uncachedTokens',
    'repeatedOutputBytes',
    'inlineSkillBytes',
  ])
    assert.equal(old.metrics[k], null);
});

test('counts reported Codex turns without attributing tokens to individual tool steps', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-turns-'));
  try {
    const raw = [1, 2]
      .map((n) =>
        JSON.stringify({
          type: 'turn.completed',
          usage: {
            input_tokens: n * 100,
            output_tokens: n,
            secret: 'omit',
            ...(n === 1 ? { cached_input_tokens: 4 } : {}),
          },
        }),
      )
      .join('\n');
    const events = recordAgentEvents(raw, path.join(dir, 'events.jsonl'), 'agent');
    assert.deepEqual(events.usage, { input_tokens: 300, output_tokens: 3 });
    assert.equal(events.turns.length, 2);
    assert(!JSON.stringify(events.turns).includes('omit'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('identifies repeated reads without leaking paths or conflating identical basenames', () => {
  const observer = readObserver();
  const step = (cwd, path, exitCode = 0) => {
    const command = { cwd, command: 'cat <redacted>', exitCode };
    observer.cat(command, [path]);
    return command;
  };
  const hidden = 'sensitive-file-002.txt';
  const tool = {
    tool: 'shell',
    server: 'trial',
    sequence: 1,
    readOutput: observer.output(''),
    processes: [],
    steps: [
      step('/trial/workspace', './README.md'),
      step('/trial/backend', 'README.md'),
      step('/trial', 'workspace/README.md'),
      step('/trial', hidden, 1),
      step('/trial', hidden),
    ],
  };
  const r = autonomous({}, [tool], [], {});
  assert.equal(r.metrics.fileReads, 4);
  assert.equal(r.metrics.repeatedFileReads, 1);
  assert.equal(r.breakdown.files[2].id, r.breakdown.files[0].id);
  assert(!JSON.stringify([tool, r]).includes(hidden));
  assert.equal(
    autonomous({}, [{ ...tool, readOutput: undefined }], [], {}).metrics.repeatedFileReads,
    null,
  );
  assert.equal(
    autonomous({}, [{ ...tool, steps: [step('/trial', '?')] }], [], {}).metrics.fileReads,
    null,
  );
});
test('tracks identical individual envelopes and full instruction text inside differing output', () => {
  const observer = readObserver();
  const instruction = 'private-guidance\n'.repeat(20);
  const envelope = JSON.stringify({
    protocolVersion: 1,
    command: 'run start',
    ok: true,
    result: { specification: { artifacts: [{ instruction }] } },
  });
  const initial = observer.output('first\n' + envelope + '\n');
  assert.equal(initial.repeatedEnvelopes, 0);
  assert.equal(initial.repeatedInstructions, 0);
  const next = observer.output(envelope + '\nsecond\n' + instruction);
  assert.equal(next.repeatedEnvelopes, 1);
  assert.equal(next.repeatedInstructions, 2);
  assert.equal(next.repeatedInstructionBytes, 2 * Buffer.byteLength(instruction));
  assert(!JSON.stringify(next).includes('private-guidance'));
  assert.equal(observer.output('{"protocolVersion":xxxx}').envelopes, 0);
  assert.equal(readObserver().output(envelope).repeatedEnvelopes, 0);
});
test('same-phase ref counts include direct and nested Git while excluding unrelated repositories and project checks', () => {
  const git = {
    command: 'git rev-parse main',
    source: 'argv',
    operation: 'rev-parse',
    purpose: 'main',
    exitCode: 0,
    repository: 'backend',
  };
  const tool = {
    tool: 'shell',
    server: 'trial',
    sequence: 1,
    gitAttribution: 1,
    steps: [
      git,
      { command: 'python3' },
      { ...git, repository: 'web-front' },
      { command: 'repoctopus run start --auto' },
      git,
    ],
    processes: ['child', 'project', 'internal'].map((source) => ({
      tool: 'git',
      source,
      step: 2,
      operation: 'rev-parse',
      purpose: 'main',
      target: '/trial/backend',
      exitCode: 0,
    })),
  };
  const sample = autonomous(
    { judgeGit: 12 },
    [tool],
    [{ command: 'run start', step: 4, toolSequence: 1, ok: true }],
    {},
  );
  assert.equal(sample.metrics.repeatedRefQueries, 1);
  assert.equal(sample.metrics.mainQueries, 4);
  assert.equal(sample.metrics.preGit, 3);
  assert.equal(sample.metrics.judgeGit, 12);
  assert.equal(sample.metrics.agentGit, 4);
});
test('prompt contrast controls one clause and refuses mismatched evidence', () => {
  const natural = scenarioPrompt('team', 'natural');
  const restricted = scenarioPrompt('team', 'keep-main');
  assert.equal(restricted.replace(' Keep main unchanged.', ''), natural);
  assert(!natural.includes('Keep main unchanged'));
  assert.match(
    natural,
    /Commit the authorized business changes locally .* before Verify\. Do not push\./,
  );
  assert.match(scenarioPrompt('merge', 'specialized'), /keep local main unchanged/);
  const sample = (profile, text) => ({
    candidate: 'pkg',
    identity: {
      scenario: 'team',
      judge: 'v',
      model: 'm',
      helpers: 'h',
      auth: 'login',
      codex: 'cli',
      prompt: hash(text),
      promptProfile: profile,
    },
    quality: { issues: [] },
    metrics: { agentGit: profile === 'natural' ? 20 : 29 },
    passed: true,
  });
  const a = sample('natural', natural),
    b = sample('keep-main', restricted);
  assert.equal(promptContrast(a, b).naturalMinusConstrained.agentGit, -9);
  assert.throws(() => promptContrast(a, { ...b, candidate: 'other' }));
  assert.throws(() => promptContrast(a, sample('keep-main', 'other')));
  assert.equal(promptContrast(a, { ...b, passed: false }).status, 'inconclusive');
});
