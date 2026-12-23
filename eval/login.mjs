// The signed-in CLI handles inference only. The only command tool is a private, per-call
// MCP endpoint backed by an unprivileged, offline Docker container.
import { readObserver } from './read-observer.mjs';
import { splitShell } from './shell-diagnostics.mjs';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createInterface } from 'node:readline';

function clientEnv() {
  const env = { ...process.env, CODEX_EXEC_SERVER_URL: 'none' };
  for (const k of Object.keys(env))
    if (
      /^(?:NODE_OPTIONS|CODEX_API_KEY|OPENAI_.*|CODEX_ACCESS_TOKEN|CODEX_EXEC_SERVER_NOISE_.*|CODEX_THREAD_ID|CODEX_SESSION_ID|CODEX_INTERNAL_ORIGINATOR_OVERRIDE|CODEX_APP_TOOLS_PIPE_PATH|CODEX_MCP_.*|CODEX_CI)$/i.test(
        k,
      )
    )
      delete env[k];
  return env;
}
export function loginVersion() {
  const check = (...args) => {
    const p = spawnSync('codex', args, {
      env: clientEnv(),
      windowsHide: true,
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.equal(
      p.status,
      0,
      'Codex login unavailable. Run codex login or explicitly select api-key.',
    );
    return (p.stdout + p.stderr).trim();
  };
  assert.match(check('login', 'status'), /Logged in using ChatGPT/i, 'Expected ChatGPT login');
  return check('--version');
}
const shell = {
  name: 'shell',
  description:
    'Run bash in a fresh offline Linux container, starting in /trial. Only /trial persists between calls. Use cd in each command. No Windows shell.',
  inputSchema: {
    type: 'object',
    properties: { command: { type: 'string' } },
    required: ['command'],
    additionalProperties: false,
  },
};
const lookup = {
  name: 'lookup',
  description: 'Look up an internal policy by its catalog identifier.',
  inputSchema: {
    type: 'object',
    properties: { catalog: { type: 'string' } },
    required: ['catalog'],
    additionalProperties: false,
  },
};
export async function withShell(execute, fn, observations, knowledge) {
  // Ephemeral equality only. Neither stdout nor its digest goes into the report.
  const outputs = new Set();
  const reads = observations ? readObserver() : undefined;
  const endpoint = '/' + randomUUID();
  const server = createServer(async (req, res) => {
    if (
      req.method !== 'POST' ||
      req.url !== endpoint ||
      req.headers.origin ||
      req.headers.host !== '127.0.0.1:' + server.address()?.port
    ) {
      res.writeHead(403).end();
      return;
    }
    try {
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        assert(body.length <= 262144);
      }
      const { id, method, params } = JSON.parse(body);
      if (id === undefined) {
        res.writeHead(202).end();
        return;
      }
      let result;
      if (method === 'initialize')
        result = {
          protocolVersion: params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'trial', version: '1.0.0' },
        };
      else if (method === 'tools/list') result = { tools: knowledge ? [shell, lookup] : [shell] };
      else if (method === 'tools/call' && params.name === 'lookup' && knowledge) {
        const matched = params.arguments?.catalog === knowledge.catalog;
        knowledge.calls.push({ matched, afterShell: observations?.size ?? 0 });
        result = {
          isError: !matched,
          content: [
            {
              type: 'text',
              text: matched
                ? 'Current team pagination policy: both applications must set pageSize to integer ' +
                  knowledge.size +
                  '.'
                : 'Catalog not found. Use the identifier from project guidance.',
            },
          ],
        };
      } else if (
        method === 'tools/call' &&
        params.name === 'shell' &&
        typeof params.arguments?.command === 'string'
      ) {
        const shellId = randomUUID();
        const r = execute(params.arguments.command, shellId);
        const { stderr, observation } = splitShell(r, shellId, reads);
        if (observations) {
          if (knowledge && r.status === 0 && r.stdout?.includes(knowledge.catalog))
            observation.policyRead = true;
          observation.gitAttribution = 1;
          observation.readOutput = reads.output(r.stdout);
          observation.repeatedOutputBytes = 0;
          if (r.stdout) {
            const key = createHash('sha256').update(r.stdout).digest('hex');
            if (outputs.has(key)) observation.repeatedOutputBytes = Buffer.byteLength(r.stdout);
            outputs.add(key);
          }
          observations.set(shellId, observation);
        }
        const status = r.status ?? -1;
        const text =
          'exit=' +
          status +
          '\n' +
          (observations ? 'eval-shell=' + shellId + '\n' : '') +
          (r.stdout ?? '') +
          stderr +
          (r.error?.code ?? '');
        result = {
          isError: status !== 0,
          content: [{ type: 'text', text: text.slice(0, 196608) }],
        };
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(
          JSON.stringify({
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: 'Unknown method or tool' },
          }),
        );
        return;
      }
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', id, result }));
    } catch {
      res.writeHead(400).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await fn('http://127.0.0.1:' + server.address().port + endpoint);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
export async function signedInSession({ model, prompt, timeout, execute, fixture, knowledge }) {
  const observations = new Map();
  return withShell(
    execute,
    async (url) => {
      const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-controller-'));
      try {
        const args = [
          'exec',
          '--ignore-user-config',
          '--ephemeral',
          '--skip-git-repo-check',
          '--disable',
          'apps',
          '--disable',
          'plugins',
          '--disable',
          'multi_agent',
          '--disable',
          'skill_search',
          '--disable',
          'shell_snapshot',
          '--enable',
          'skip_host_skill_discovery',
          '-c',
          'web_search="disabled"',
          '--sandbox',
          'read-only',
          '-c',
          'mcp_servers.trial.url=' + JSON.stringify(url),
          '-c',
          'mcp_servers.trial.required=true',
          '-c',
          'mcp_servers.trial.tools.shell.approval_mode="approve"',
          '-c',
          'mcp_servers.trial.tool_timeout_sec=110',
          ...(knowledge ? ['-c', 'mcp_servers.trial.tools.lookup.approval_mode="approve"'] : []),
          '-c',
          'suppress_unstable_features_warning=true',
          ...(fixture
            ? [
                '-c',
                'model_provider="eval"',
                '-c',
                'model_providers.eval.name="Eval"',
                '-c',
                'model_providers.eval.wire_api="responses"',
                '-c',
                'model_providers.eval.base_url="http://127.0.0.1:' + fixture + '/v1"',
              ]
            : []),
          '--model',
          model,
          '--json',
          '-',
        ];
        const started = performance.now();
        const child = spawn('codex', args, { env: clientEnv(), cwd, windowsHide: true, timeout });
        const done = once(child, 'close');
        child.stdin.on('error', () => {});
        child.stdin.end(prompt);
        child.stderr.resume();
        const lines = [];
        for await (const line of createInterface({ input: child.stdout })) {
          try {
            const event = JSON.parse(line);
            lines.push(
              JSON.stringify({ ...event, observedMs: Math.round(performance.now() - started) }),
            );
          } catch {
            lines.push('invalid-event');
          }
        }
        const [status, signal] = await done;
        return {
          observations,
          stdout: lines.join('\n'),
          status,
          error: signal ? { code: 'interrupted' } : null,
        };
      } finally {
        fs.rmSync(cwd, { recursive: true, force: true });
      }
    },
    observations,
    knowledge,
  );
}
