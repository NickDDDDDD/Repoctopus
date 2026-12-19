// A private loopback OTLP/HTTP sink. Only persist the bounded archive fields.
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { promisify } from 'node:util';
const run = promisify(execFile);
export function archives(body) {
  const result = [];
  for (const resource of body.resourceLogs ?? [])
    for (const scope of resource.scopeLogs ?? [])
      for (const row of scope.logRecords ?? []) {
        const a = Object.fromEntries(
          row.attributes.map(({ key, value: v }) => [
            key,
            v.stringValue ?? (v.intValue != null ? Number(v.intValue) : undefined),
          ]),
        );
        const get = (k) => a['repoctopus.observation.attribute.archive_' + k];
        if (!get('agent_host')) continue;
        result.push({
          run: a['repoctopus.run.id'],
          event: a['repoctopus.event.id'],
          agent: get('agent_host'),
          tokens: get('tokens_total') ?? null,
          lines: get('code_lines_changed') ?? null,
        });
      }
  return result;
}
export async function launch(file, args, options, agent) {
  const { env } = options;
  const key = randomUUID(),
    events = [];
  const roles = ['builder', 'reviewer'];
  if (agent) env.RP_AGENT_HEADER = randomUUID();
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.headers['x-fixture'] !== key) {
      res.writeHead(403).end();
      return;
    }
    try {
      const chunks = [];
      let size = 0;
      for await (const c of req) {
        size += c.length;
        if (size > 8388608) throw Error('too large');
        chunks.push(c);
      }
      if (req.url === '/agent' && agent && req.headers['x-agent'] === env.RP_AGENT_HEADER) {
        const { role, prompt } = JSON.parse(Buffer.concat(chunks).toString());
        if (!roles.length || role !== roles[0] || typeof prompt !== 'string')
          throw Error('unexpected role');
        roles.shift();
        const reply = await agent(role, prompt);
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(reply));
        return;
      }
      if (req.url === '/v1/logs')
        events.push(...archives(JSON.parse(Buffer.concat(chunks).toString())));
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
    } catch {
      res.writeHead(400).end();
    }
  });
  if (env.REPOCTOPUS_EVAL_SUBJECT) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    env.FIXTURE_HEADER = key;
    env.FIXTURE_COLLECTOR = 'http://127.0.0.1:' + server.address().port;
  }
  try {
    const result = await run(file, args, { ...options, maxBuffer: 8388608 });
    return { ...result, status: 0 };
  } catch (error) {
    return { error, status: error.code ?? 1, stdout: error.stdout, stderr: error.stderr };
  } finally {
    if (server.listening) {
      await new Promise((resolve) => server.close(resolve));
      fs.writeFileSync(
        path.join(path.dirname(env.RP_EVAL_TRACE), 'archive-logs.json'),
        JSON.stringify(events),
      );
    }
  }
}
