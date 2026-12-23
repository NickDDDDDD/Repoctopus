import { judgeKnowledge, scenarioPrompt } from './skill-trial.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import {
  summarizeShell,
  splitShell,
  projectCommand,
  projectCli,
  streamInfo,
} from './shell-diagnostics.mjs';
import { withShell } from './login.mjs';
import { runArgs, codexArgs } from './docker.mjs';
import { launch } from './collector.mjs';
import { recordAgentEvents, recordSkillEvents } from './agent-events.mjs';

test('interpreter failures keep bounded metadata, never source or private exception details', () => {
  const read = (item, exit = 1) => {
    const frame = (status, cmd) => '\x1ex\t' + status + '\t1\t' + status + '\t' + cmd + '\x1f';
    const stderr =
      frame(0, 'python3 secret.py') +
      frame(exit, 'true') +
      '\x1ex\tprocesses\t' +
      JSON.stringify([{ step: 1, tool: 'python', ...item }]) +
      '\x1f';
    return splitShell({ stderr }, 'x').observation;
  };
  const details = {
    exception: 'CalledProcessError',
    line: 7,
    child: 'git',
    childExit: 128,
    message: 'secret',
  };
  const evidence = read(details);
  const failure = summarizeShell([{ ...evidence, traceSource: 'bash', sequence: 3 }]).failures[0];
  assert.equal(failure.error, 'CalledProcessError');
  assert.deepEqual(failure.interpreter, {
    exception: 'CalledProcessError',
    line: 7,
    child: 'git',
    childExit: 128,
  });
  assert(!JSON.stringify(evidence).includes('secret'));
  assert(
    !JSON.stringify(
      read({ ...details, exception: 'PrivateError', child: 'private', line: 'private' }),
    ).includes('private'),
  );
  assert(!read(details, 0).steps[0].interpreter);
  assert(!read({ ...details, step: 99 }).steps[0].interpreter);
  assert(!read({ ...details, tool: 'node' }).steps[0].interpreter);
});

test('loop headers carry no exit status and git targets use observed arguments only', () => {
  const frame = (status, command) =>
    '\x1ex\t' + status + '\t5\t' + status + '\t@cwd\t/trial/workspace\t' + command + '\x1f';
  const git = (dir) => '\x1ex\tgit\t-C\t' + dir + '\tstatus\t--short\x1f';
  const loop = 'for d in secret-value';
  const failure =
    frame(0, loop) +
    frame(0, 'git -C "$d" status --short') +
    git('backend') +
    "fatal: cannot change to 'backend': No such file or directory\n" +
    frame(128, loop) +
    frame(128, 'git -C "$d" status --short') +
    git('../backend') +
    frame(0, 'true');
  const {
    observation: { steps },
    stderr,
  } = splitShell({ stderr: failure }, 'x');
  assert.equal(steps[2].kind, 'loop');
  assert.equal(steps[2].exitCode, null);
  assert.equal(steps[1].target, '/trial/workspace/backend');
  assert.equal(steps[1].stderr.code, 'ENOENT');
  assert.equal(steps[3].target, '/trial/backend');
  assert.equal(steps[3].command, 'git -C ../backend status --short');
  assert(!JSON.stringify(steps).includes('secret-value'));
  assert.equal(stderr, "fatal: cannot change to 'backend': No such file or directory\n");
  const report = summarizeShell([{ sequence: 1, steps, status: 'completed', traceSource: 'bash' }]);
  assert.equal(report.nonzero, 1);
  assert.equal(report.recovered, 1);
  assert.equal(report.retries, 1);
  assert.equal(report.unresolved, 0);
  assert.equal(report.failures[0].recoveredBy.step, 4);
});
test('private paths, unrelated operations and missing trace cannot imply recovery', () => {
  const frame = (status, command) =>
    '\x1ex\t' + status + '\t5\t' + status + '\t@cwd\t/trial/secret-value\t' + command + '\x1f';
  const {
    observation: { steps },
  } = splitShell(
    {
      stderr:
        frame(0, 'TOKEN=secret-value') +
        frame(0, '[[ -f /secret-value ]]') +
        frame(1, 'git status') +
        '\x1ex\tgit\t-C\t/secret-value\tstatus\t--short\x1f' +
        frame(128, 'true'),
    },
    'x',
  );
  assert.equal(steps[0].kind, 'assignment');
  assert.equal(steps[1].kind, 'condition');
  assert.equal(steps[2].cwd, null);
  assert.equal(steps[2].target, null);
  assert(!JSON.stringify(steps).includes('secret-value'));
  const op = {
    kind: 'command',
    command: 'git status',
    operation: 'status',
    repository: 'backend',
    target: '/trial/backend',
    exitCode: 128,
  };
  const report = summarizeShell([
    { sequence: 1, steps: [...steps, op], traceSource: 'bash' },
    {
      sequence: 2,
      traceSource: 'bash',
      steps: [
        { ...op, operation: 'diff', exitCode: 0 },
        { ...op, repository: 'web-front', exitCode: 0 },
      ],
    },
  ]);
  assert.equal(report.recovered, 0);
  assert.equal(report.unresolved, 3);
  assert.equal(summarizeShell([{ sequence: 1, traceSource: 'request-only' }]).observedRequests, 0);
});

test('recovery matches the same read check across requests and counts actual retries once', () => {
  const tool = (sequence, exitCode, args, durationMs) => {
    const start = '\x1ex\t0\t1\t0\t@time\t1.000\t@cwd\t/trial/workspace\tgit ...\x1f';
    const end =
      '\x1ex\t' +
      exitCode +
      '\t2\t' +
      exitCode +
      '\t@time\t1.' +
      String(durationMs).padStart(3, '0') +
      '\t@cwd\t/trial/workspace\ttrue\x1f';
    const stderr = start + '\x1ex\tgit\t' + args.join('\t') + '\x1f' + end;
    return { sequence, traceSource: 'bash', ...splitShell({ stderr }, 'x').observation };
  };
  const correct = ['-C', '../backend', 'rev-parse', 'main'];
  const mixed = [
    tool(1, 128, ['-C', 'backend', 'rev-parse', 'main'], 12),
    tool(2, 0, ['-C', '../web-front', 'rev-parse', 'main'], 22),
    tool(3, 0, ['-C', '../backend', 'status'], 11),
    tool(4, 128, correct, 13),
    tool(5, 0, correct, 17),
    tool(6, 0, correct, 19),
    tool(7, 1, ['-C', '../backend', 'commit'], 7),
    tool(8, 0, ['-C', '../backend', 'commit'], 9),
  ];
  const report = summarizeShell(mixed);
  assert.equal(report.nonzero, 3);
  assert.equal(report.recovered, 2);
  assert.equal(report.unresolved, 1);
  assert.equal(report.retries, 2);
  assert.equal(report.retryMs, 30);
  assert.deepEqual(
    report.failures.map((f) => f.recoveredBy?.sequence),
    [5, 5, undefined],
  );
  assert.equal(report.failures[0].durationMs, 12);
});

test('known project files are readable but credentials and unrelated paths remain masked', () => {
  for (const file of [
    'repoctopus.yaml',
    '/trial/workspace/repoctopus.yaml',
    '.agents/skills/repoctopus-team-verify/SKILL.md',
    '/trial/workspace/.agents/skills/team-page-review/SKILL.md',
  ])
    assert.equal(projectCommand('cat ' + file), 'cat ' + file);
  for (const file of [
    '.env',
    '/home/user/auth.json',
    '/trial/workspace/.env',
    '/trial/private-note.md',
    '../../private-key.pem',
  ])
    assert.equal(projectCommand('cat ' + file), 'cat <redacted>');
});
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

test('deduplicates direct argv even on early Git failures and preserves safe nested purposes', () => {
  const rows = [
    { step: 1, tool: 'git', exit: 128 },
    {
      step: 1,
      tool: 'git',
      origin: 'internal',
      operation: 'maintenance',
      purpose: 'private-value',
    },
    { step: 2, tool: 'git', origin: 'project', operation: 'rev-parse', purpose: 'HEAD' },
  ];
  const frame = (cmd) => '\x1ex\t0\t1\t0\t' + cmd + '\x1f';
  const stderr =
    frame('git diff --name-only') +
    '\x1ex\tgit\tdiff\t--name-only\x1f' +
    frame('npm run verify') +
    '\x1ex\tprocesses\t' +
    JSON.stringify(rows) +
    '\x1f';
  const r = splitShell({ stderr }, 'x').observation;
  assert.equal(r.steps[0].purpose, 'names');
  assert.deepEqual(
    r.processes.map((p) => [p.source, p.operation, p.purpose]),
    [
      ['internal', 'maintenance', undefined],
      ['project', 'rev-parse', 'HEAD'],
    ],
  );
  assert(!JSON.stringify(r).includes('private-value'));
});

test('knowledge prompt gives no hints and a tool name or a correct guess cannot earn credit', () => {
  const prompt = scenarioPrompt('knowledge', 'specialized');
  assert.doesNotMatch(prompt, /skill|mcp|page-policy|knowledge|lookup|catalog/i);
  const sample = {
    records: [
      { ok: true, team: { step: 'shape', skills: ['page-policy'], mcp: ['trial'] } },
      { decisionRequested: true },
    ],
    cli: [
      { toolSequence: 1 },
      { toolSequence: 4, command: 'run next', phase: 'shape', exitCode: 0 },
    ],
    tools: [
      { sequence: 2, status: 'completed', policyRead: true },
      { sequence: 3, status: 'completed', tool: 'lookup', server: 'trial' },
    ],
    calls: [{ matched: true }],
    repositories: { backend: { content: true }, 'web-front': { content: true } },
  };
  assert(Object.values(judgeKnowledge(sample).checks).every(Boolean));
  for (const change of [
    { calls: [] },
    { calls: [{ matched: false }] },
    { repositories: {} },
    { tools: sample.tools.slice(1) },
    { tools: [sample.tools[0], { ...sample.tools[1], sequence: 5 }] },
    { records: [] },
  ]) {
    assert(!Object.values(judgeKnowledge({ ...sample, ...change }).checks).every(Boolean));
  }
});

test('private lookup is opt-in, requires the issued catalog and records no query text', async () => {
  const knowledge = { catalog: randomUUID(), size: 59, calls: [] };
  await withShell(
    () => assert.fail('not a shell call'),
    async (url) => {
      const request = async (catalog) =>
        (
          await (
            await fetch(url, {
              method: 'POST',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                method: 'tools/call',
                params: { name: 'lookup', arguments: { catalog } },
              }),
            })
          ).json()
        ).result;
      assert.equal((await request('wrong')).isError, true);
      assert.match((await request(knowledge.catalog)).content[0].text, /59/);
    },
    new Map(),
    knowledge,
  );
  assert.deepEqual(
    knowledge.calls.map((c) => c.matched),
    [false, true],
  );
  assert(!JSON.stringify(knowledge.calls).includes(knowledge.catalog));
});
