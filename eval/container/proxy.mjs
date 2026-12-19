// Disposable sibling container. Its only interface is a loopback Responses endpoint.
import { createServer } from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { once } from 'node:events';

assert(fs.existsSync('/.dockerenv') && process.getuid() !== 0);
const key = fs.readFileSync(0, 'utf8').trim();
assert(key && !/\s/.test(key));
const offline =
  process.argv[2] === '--offline' ? (await import('./eval/container/offline.mjs')).respond : null;
if (offline) assert.equal(key, 'fixture-only-key');
const server = createServer((req, res) => {
  if (req.method !== 'POST' || req.url !== '/v1/responses') {
    res.writeHead(404).end();
    return;
  }
  if (offline) return offline(req, res);
  const upstream = https.request(
    'https://api.openai.com/v1/responses',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + key,
        Accept: 'text/event-stream',
      },
    },
    (reply) => {
      res.writeHead(reply.statusCode, {
        'Content-Type': reply.headers['content-type'] ?? 'application/json',
      });
      reply.pipe(res);
    },
  );
  res.on('close', () => upstream.destroy());
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.pipe(upstream);
});
server.listen(8787, '127.0.0.1');
await once(server, 'listening');
console.log('ready');
setTimeout(() => process.exit(1), 800000).unref();
