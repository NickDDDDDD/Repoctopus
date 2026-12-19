// Static Responses fixture for the offline Docker check. There is no model or real API credential.
import assert from 'node:assert/strict';
const command =
  'test -z "$CODEX_API_KEY" && cat /opt/node_modules/repoctopus/skills/entry/repoctopus/SKILL.md && node /opt/node_modules/repoctopus/bin/repoctopus.js run start --workspace /trial/workspace --change page-size --target main --isolation current --auto --json';
let round = 0;
export async function respond(req, res) {
  let body = '';
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  const names = request.tools.map((tool) => tool.name);
  const name = ['exec_command', 'shell_command', 'shell'].find((n) => names.includes(n));
  assert(name, 'No shell tool in offline request');
  const args =
    name === 'exec_command'
      ? { cmd: command, yield_time_ms: 30000 }
      : { command: name === 'shell' ? ['sh', '-c', command] : command };
  const item =
    round === 0 && request.model !== 'offline-controlled'
      ? {
          type: 'function_call',
          id: 'fc_trial',
          call_id: 'call_trial',
          name,
          arguments: JSON.stringify(args),
        }
      : {
          type: 'message',
          role: 'assistant',
          id: 'msg_trial',
          status: 'completed',
          content: [{ type: 'output_text', text: 'offline-finished', annotations: [] }],
        };
  const id = 'resp_' + ++round;
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const send = (data) => res.write('data: ' + JSON.stringify(data) + '\n\n');
  send({ type: 'response.created', response: { id, status: 'in_progress', output: [] } });
  send({ type: 'response.output_item.done', output_index: 0, item });
  send({ type: 'response.completed', response: { id, status: 'completed', output: [item] } });
  res.end();
}
