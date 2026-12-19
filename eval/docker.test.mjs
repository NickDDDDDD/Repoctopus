import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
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
