import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordAgentEvents } from './agent-events.mjs';
import { observeResponse } from './skill-observer.mjs';
import {
  assessSkills,
  inspectSettings,
  teamSkill,
  projectSkill,
  installTeamSkill,
} from './skill-trial.mjs';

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
const correct = send('web-front@' + heads['web-front'] + ' backend@' + heads.backend);
const assess = (records, tools = [{ status: 'completed', teamVerifyPassed: true }]) =>
  assessSkills({ tools, records, runId, heads, team: true }).checks;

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
    assert.equal(assess([offer, correct], tools).projectVerify, expected);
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
