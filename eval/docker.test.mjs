import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { splitShell, projectCommand, projectCli, streamInfo } from './shell-diagnostics.mjs';
import { withShell } from './login.mjs';
import { runArgs, codexArgs } from './docker.mjs';
import { launch } from './collector.mjs';
import { recordAgentEvents, recordSkillEvents } from './agent-events.mjs';

const image = 'sha256:' + 'd'.repeat(64),
  name = 'rp-eval-' + randomUUID();
const volume = 'rp-trial-' + randomUUID();
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-docker-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('containers have non-root identity and isolated writable storage, without host bindings', () => {
  const args = runArgs(image, name, volume);
  for (const option of [
    '--rm',
    '1000:1000',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    'none',
  ])
    assert(args.includes(option));
  assert.equal(args.at(-1), image);
  assert(!args.includes('--env'));
  assert(!args.join(' ').includes('bind'));
  assert(!runArgs(image, name, undefined, true).includes('--mount'));
  assert.throws(() => runArgs(image, name, '/host'));
  assert.throws(() => runArgs('--privileged', name, volume));
  assert.throws(() => codexArgs('--config', true));
  for (const autonomous of [true, false]) {
    const cli = codexArgs('model', autonomous);
    assert(cli.includes('--yolo') && cli.includes('--ephemeral') && !cli.includes('--sandbox'));
    assert.equal(cli.join(' ').includes('RP_TRIAL_ENTRY'), autonomous);
    assert(!cli.join(' ').includes('CODEX_API_KEY'));
  }
});

test('capture keeps invocation and timing provenance and distinguishes interruptions from tool errors', (t) => {
  const file = path.join(scratch(t), 'tools.jsonl');
  const item = (id, kind, ms, fields = {}) =>
    JSON.stringify({
      type: 'item.' + kind,
      observedMs: ms,
      item: { type: 'command_execution', id, ...fields },
    });
  const data = [
    item('a', 'started', 10),
    item('a', 'completed', 25, { exit_code: 0 }),
    item('b', 'completed', 32, { exit_code: 1, duration_ms: 4 }),
    item('c', 'started', 35),
    JSON.stringify({ type: 'item.completed', item: { type: 'error', message: 'EPERM secret' } }),
  ].join('\n');
  const { tools, diagnostics } = recordAgentEvents(data, file, 'builder', {
    invocationId: 'trial',
    error: 'ETIMEDOUT',
  });
  assert.equal(tools.length, 3);
  assert.equal(diagnostics[0].code, 'EPERM');
  assert(tools.every((r) => r.invocationId === 'trial'));
  assert.equal(tools[0].durationMs, 15);
  assert.equal(tools[0].timeSource, 'capture');
  assert.equal(tools[1].timeSource, 'agent');
  assert.equal(tools[2].status, 'interrupted');
  assert(!fs.readFileSync(file, 'utf8').includes('secret'));
});

test('controlled bridge rejects missing credentials, repeated and out-of-order role calls', async (t) => {
  const dir = scratch(t);
  const roles = [];
  const code = `
    const send=async(role,key)=>fetch(process.env.FIXTURE_COLLECTOR+'/agent',{
      method:'POST',headers:{'x-fixture':process.env.FIXTURE_HEADER,'x-agent':key},
      body:JSON.stringify({role,prompt:'test'})
    }).then(r=>r.text());
    const key=process.env.RP_AGENT_HEADER;
    await send('builder','wrong');
    for(const role of ['reviewer','builder','builder','reviewer','reviewer']) await send(role,key);
  `;
  const result = await launch(
    process.execPath,
    ['--input-type=module', '-e', code],
    {
      env: { REPOCTOPUS_EVAL_SUBJECT: 'test', RP_EVAL_TRACE: path.join(dir, 'trace.jsonl') },
      encoding: 'utf8',
      windowsHide: true,
    },
    (role) => {
      roles.push(role);
      return { ok: true };
    },
  );
  assert.equal(result.status, 0);
  assert.deepEqual(roles, ['builder', 'reviewer']);
});
test('provisioning, a possible read, explicit use and Runtime responses stay separate', (t) => {
  const file = path.join(scratch(t), 'skills.jsonl');
  recordSkillEvents(
    file,
    [
      { sequence: 1, id: 'c1', skillReadCandidates: ['team'], status: 'failed' },
      { sequence: 2, id: 'c2', invokedSkill: 'team', status: 'completed' },
    ],
    'run',
    [{ offered: ['team'] }],
    ['repoctopus'],
  );
  const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['provided', 'read-candidate', 'invocation', 'runtime'],
  );
  assert.equal(rows[1].status, 'failed');
  assert.equal(rows[2].toolId, 'c2');
  assert(rows.every((r) => r.invocationId === 'run'));
});
test('login shell accepts only its private route and one named tool', async () => {
  const commands = [];
  await withShell(
    (command) => {
      commands.push(command);
      return { status: 3, stdout: 'controlled failure' };
    },
    async (url) => {
      const send = (at, name, headers = {}) =>
        fetch(at, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'tools/call',
            id: 1,
            params: { name, arguments: { command: 'echo example' } },
          }),
        });
      assert.equal((await send(url + 'wrong', 'shell')).status, 403);
      assert.equal((await send(url, 'shell', { Origin: 'http://localhost' })).status, 403);
      assert.equal((await (await send(url, 'other')).json()).error.code, -32601);
      const { result } = await (await send(url, 'shell')).json();
      assert(result.isError);
      assert.equal(result.content[0].text, 'exit=3\ncontrolled failure');
    },
  );
  assert.deepEqual(commands, ['echo example']);
});

test('Docker shell events retain only recognized operations, exit codes and team signals', (t) => {
  const file = path.join(scratch(t), 'tools.jsonl');
  const call = (id, command, text) =>
    JSON.stringify({
      type: 'item.completed',
      item: {
        id,
        server: 'trial',
        tool: 'shell',
        type: 'mcp_tool_call',
        arguments: { command },
        result: { content: [{ type: 'text', text }] },
        status: 'completed',
      },
    });
  const log = [
    call('first', 'cat /private/entry/SKILL.md', 'exit=1\nEPERM private-output'),
    call(
      'second',
      'npm run verify',
      'exit=0\nteam-verify: web-front=20 backend=20\nprivate-output',
    ),
  ].join('\n');
  const { tools } = recordAgentEvents(log, file, 'autonomous');
  assert.equal(tools[0].error, 'EPERM');
  assert.equal(tools[0].exitCode, 1);
  assert.deepEqual(tools[0].skillReadCandidates, ['entry']);
  assert.equal(tools[1].teamVerifyPassed, true);
  assert(!fs.readFileSync(file, 'utf8').includes('private'));
});

test('Bash ties actual steps to one tool and keeps literals, secrets and skipped work off disk', (t) => {
  const dir = scratch(t),
    file = path.join(dir, 'tools.jsonl'),
    skills = path.join(dir, 'skills.jsonl');
  const id = 'trial-A';
  const frame = (status, line, statement, pipeline = status) =>
    '\x1e' + [id, status, line, pipeline, statement].join('\t') + '\x1f';
  const last = 'repoctopus spec create --change page-size --json';
  const stderr =
    frame(0, 1, 'set -e') +
    frame(0, 2, 'echo secret-value') +
    frame(0, 3, last) +
    'OpenSpec change already exists: page-size secret-value\n' +
    frame(1, 3, last) +
    frame(1, 0, '');
  const { stderr: clean, observation } = splitShell(
    { status: 1, stdout: 'secret-value', stderr },
    id,
  );
  assert.equal(clean, 'OpenSpec change already exists: page-size secret-value\n');
  const item = {
    id: 'tool-1',
    server: 'trial',
    tool: 'shell',
    type: 'mcp_tool_call',
    arguments: {
      command: 'set -e; echo secret-value; ' + last + '; npm run verify; cat hidden/SKILL.md',
    },
    result: { content: [{ text: 'exit=1\neval-shell=' + id + '\nsecret-value' }] },
  };
  const { tools } = recordAgentEvents(
    JSON.stringify({ type: 'item.completed', item }),
    file,
    'autonomous',
    {},
    new Map([[id, observation]]),
  );
  const [row] = tools;
  assert.deepEqual(row.operations, ['set -e', 'echo <redacted>', last]);
  assert.equal(row.steps[2].stderr.code, 'change-already-exists');
  assert.equal(row.stdout.bytes, 12);
  assert.equal(row.errorSummary, last + ' | OpenSpec change already exists | exit=1');
  assert.equal(row.skillReadCandidates, undefined);
  const cli = recordSkillEvents(skills, tools, 'session', [
    { shellId: id, command: 'spec create', exitCode: 1 },
    { shellId: 'other', command: 'run next' },
  ]);
  assert.equal(cli[0].toolId, item.id);
  assert.equal(cli[1].toolId, undefined);
  assert(!/secret-value|hidden|npm run verify/.test(fs.readFileSync(file, 'utf8')));
  for (const request of [
    'TOKEN=secret-value git push https://user:secret-value@example.invalid',
    'node -e "secret-value"',
    'cat <<EOF\nsecret-value',
    'repoctopus run next --task-result=secret-value',
  ])
    assert(!projectCommand(request).includes('secret-value'));
});

test('CLI keeps the public verb and flag boundaries on errors outside run', () => {
  assert.deepEqual(
    projectCli(['spec', 'approval', 'status', '--workspace', 'secret path --runner']),
    {
      command: 'spec approval status',
      request: 'repoctopus spec approval status --workspace <redacted>',
    },
  );
  assert.equal(projectCli(['project', 'detect']).command, 'project detect');
  assert.equal(projectCli(['skill', 'preview']).command, 'skill preview');
  assert.equal(projectCli(['run', 'diagnose']).command, 'run diagnose');
  assert.equal(projectCli(['unknown-private']).command, 'other');
});

test('Bash preserves per-process pipeline status, repeated statements and missing completion', () => {
  const frame = (code, statement, pipeline = code) =>
    '\x1ex\t' + code + '\t1\t' + pipeline + '\t' + statement + '\x1f';
  const { observation } = splitShell(
    { stderr: frame(0, 'false') + frame(0, 'true') + frame(0, 'true', '1 0') },
    'x',
  );
  assert.deepEqual(
    observation.steps.map((s) => s.exitCode),
    [1, 0, null],
  );
  assert.equal(observation.stdout, null);
  const long = splitShell({ stderr: frame(0, 'true').repeat(140) }, 'x').observation;
  assert.equal(long.steps.length, 128);
  assert(long.truncated);
});

test('project CLI corrections by public field and reason without saving supplied values', () => {
  const packet = {
    protocolVersion: 1,
    command: 'run next',
    ok: false,
    diagnostics: [{ level: 'error', code: 'cli.command-failed', message: 'secret value' }],
    result: {
      status: 'needs-correction',
      errors: [
        { path: 'writeScopes[0].paths', message: 'Too small: expected array to have >=1 items' },
        {
          path: 'constraints[1]',
          code: 'invalid_type',
          message: 'Invalid input: expected string, received object',
          allowed: ['secret'],
        },
        { path: 'secret-key', code: 'secret', message: 'Unrecognized key: "secret"' },
      ],
    },
  };
  const info = streamInfo('warning\n' + JSON.stringify(packet) + '\n');
  assert.equal(info.code, 'needs-correction');
  assert.equal(info.diagnostic.code, 'cli.command-failed');
  assert.deepEqual(
    info.diagnostic.fields.map((f) => f.path),
    ['writeScopes[0].paths', 'constraints[1]', '$'],
  );
  assert.match(info.excerpt, /expected nonempty array/);
  assert.match(info.excerpt, /expected string, received object/);
  assert(!JSON.stringify(info).includes('secret'));
  const other = streamInfo(
    JSON.stringify({
      ...packet,
      result: null,
      diagnostics: [
        { level: 'error', code: 'runtime.workspace-binding-conflict', message: 'secret' },
      ],
    }),
  );
  const missing = (name) =>
    streamInfo(
      JSON.stringify({
        ...packet,
        result: null,
        diagnostics: [
          {
            level: 'error',
            code: 'cli.command-failed',
            message: 'Missing required option: --' + name,
          },
        ],
      }),
    );
  assert.equal(missing('runner').excerpt, '--runner required');
  assert(!JSON.stringify(missing('secret')).includes('secret'));
  assert.equal(other.code, 'runtime.workspace-binding-conflict');
  assert(!JSON.stringify(other).includes('secret'));
  assert(!streamInfo('{"ok":false,"message":"secret"}').diagnostic);
});
