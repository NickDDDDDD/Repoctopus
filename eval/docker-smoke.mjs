import { createServer } from 'node:http';
import { once } from 'node:events';
import { respond } from './container/offline.mjs';
import { modelRunner, loginSession } from './docker.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { withEndpoint, buildRunner, withTrial, runChecked, codexArgs } from './docker.mjs';
import { recordAgentEvents, recordAutonomousEvents } from './agent-events.mjs';
import { summarizeShell } from './shell-diagnostics.mjs';
import { digest, save } from './metrics.mjs';
const [pkg, dir, mode] = process.argv.slice(2);
assert(pkg && dir, 'npm run eval:docker -- candidate.tgz new-directory');
fs.mkdirSync(dir);
const login = mode === '--login';
const runner = login ? modelRunner(pkg) : buildRunner(pkg);
let observations;
async function probe(volume) {
  assert.equal(runner.auth, 'login');
  const server = createServer((req, res) => {
    if (req.method !== 'POST' || !req.url.endsWith('/responses')) {
      res.writeHead(404).end();
      return;
    }
    respond(req, res, true).catch((err) => {
      console.error(err.message);
      res.writeHead(400).end();
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  process.env.RP_HOST_SENTINEL = randomUUID();
  try {
    const result = await loginSession({
      image: runner.image,
      volume,
      model: volume ? 'gpt-5' : 'offline-controlled',
      prompt: 'Isolation check',
      timeout: 65000,
      fixture: server.address().port,
    });
    assert.equal(result.status, 0);
    observations = result.observations;
    return result.stdout;
  } finally {
    delete process.env.RP_HOST_SENTINEL;
    server.close();
    server.closeAllConnections();
  }
}
const controlled = login ? null : buildRunner();
const threads = new Set();
for (const role of ['builder', 'reviewer']) {
  const output = login
    ? await probe()
    : await withEndpoint(runner.image, true, (network) =>
        runChecked(controlled.image, codexArgs('offline-controlled', false), {
          network,
          timeout: 60000,
          input: 'Offline check for ' + role,
        }),
      );
  const events = recordAgentEvents(output, path.join(dir, 'tools-' + role + '.jsonl'), role, {
    invocationId: randomUUID(),
  });
  assert(events.thread);
  threads.add(events.thread);
  assert.equal(events.answer, 'offline-finished');
  assert.equal(events.tools.length, 0);
}
assert.equal(threads.size, 2);
const invocationId = randomUUID();
await withTrial(async (volume) => {
  const fixture = (op, input) =>
    runChecked(runner.image, ['node', '/opt/eval/container/workspace.mjs', op, 'team'], {
      volume,
      input,
    });
  const base = JSON.parse(fixture('setup'));
  assert.equal(Object.keys(base).length, 3);
  const output = login
    ? await probe(volume)
    : await withEndpoint(runner.image, true, (network) =>
        runChecked(runner.image, codexArgs('gpt-5', true), {
          volume,
          network,
          timeout: 60000,
          input: 'Run the offline check.',
        }),
      );
  const events = recordAgentEvents(
    output,
    path.join(dir, 'tools.jsonl'),
    'offline',
    {
      invocationId,
    },
    observations,
  );
  assert.equal(events.answer, 'offline-finished');
  assert.equal(events.tools.length, login ? 8 : 1);
  assert.equal(events.tools[0].exitCode, 0);
  assert(events.tools[0].skillReadCandidates.includes('repoctopus'));
  const { checks } = JSON.parse(fixture('judge', JSON.stringify(base)));
  assert(checks.single && checks.main && !checks.completed && !checks.archive);

  const records = fixture('records').split('\n').map(JSON.parse);
  assert.equal(records[0].phase, 'shape');
  assert.equal(records[0].ok, true);
  assert(records[0].children.some((x) => x.tool === 'git'));
  assert(records[0].children.some((x) => x.tool === 'openspec'));
  if (login) {
    assert.deepEqual(
      records.map((r) => r.command),
      ['run start', 'spec create', 'run next', 'run next'],
    );
    for (const [i, expected] of ['ENOENT', 'change-already-exists'].entries()) {
      const call = events.tools[i + 1];
      assert.equal(call.error, expected);
      assert.equal(call.steps.length, 3);
      assert.equal(call.steps.at(-1).exitCode, 1);
      assert(!call.operations.some((command) => command.includes('run status')));
    }
    assert.equal(records[1].shellId, events.tools[2].shellId);
  }
  const cli = recordAutonomousEvents(dir, events.tools, invocationId, records);
  if (login) {
    assert.equal(cli[1].toolId, events.tools[2].id);
    for (const i of [3, 4]) {
      const call = events.tools[i];
      assert.equal(call.error, 'needs-correction');
      assert.match(call.errorSummary, /writeScopes\[0\]\.paths.*expected array/);
      assert.equal(cli[i - 1].diagnostic.fields[0].path, 'writeScopes[0].paths');
    }
    assert(events.tools[3].stderr.bytes > 0);
    assert.equal(events.tools[4].stderr.bytes, 0);
    const cases = events.tools.slice(5);
    assert.deepEqual(
      cases.map((tool) => summarizeShell([tool]).nonzero),
      [2, 1, 0],
    );
    for (const tool of cases) {
      const report = summarizeShell([tool]);
      assert.equal(report.controls, 3);
      assert.equal(report.gitCommands, 3);
      assert.equal(tool.exitCode, 0);
    }
    const recovery = summarizeShell([cases[0], cases[2]]);
    assert.equal(recovery.recovered, 2);
    assert.equal(recovery.retries, 2);
    assert.deepEqual(
      recovery.failures.map((f) => f.target),
      ['/trial/workspace/web-front', '/trial/workspace/backend'],
    );
    assert(recovery.failures.every((f) => f.error === 'ENOENT' && f.cwd === '/trial/workspace'));
  }
  const result = {
    offline: true,
    ...(login
      ? {
          pathControls: events.tools.slice(5).map((tool) => summarizeShell([tool])),
          pathRecovery: summarizeShell([events.tools[5], events.tools[7]]),
        }
      : {}),
    cli,
    failureControls: events.tools.filter((t) => t.status === 'failed').map((t) => t.errorSummary),
    modelInvocations: 0,
    isolatedControlledSessions: threads.size,
    negativeControl: 'incomplete workflow rejected',
    candidate: digest(pkg),
    runner,
    invocationId,
    phase: records[0].phase,
  };
  save(path.join(dir, 'smoke.json'), result);
  console.log(result);
});
