// Static Responses fixture for the offline Docker check. There is no model or real API credential.
import assert from 'node:assert/strict';
const command =
  'test -z "$CODEX_API_KEY" && cat /opt/node_modules/repoctopus/skills/entry/repoctopus/SKILL.md && command -v python3 jq openspec repoctopus && test -n "$REPOCTOPUS_RUNNER" && test -n "$REPOCTOPUS_HOST_CAPABILITIES" && repoctopus run start --workspace /trial/workspace --change page-size --target main --isolation current --auto --json > /trial/start.json && cat /trial/start.json';
let round = 0;
export async function respond(req, res, login = false) {
  let body = '';
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  const names = request.tools.map((tool) => tool.name);
  if (login) {
    assert(names.includes('mcp__trial'));
    assert(
      names.every((n) =>
        [
          'list_mcp_resources',
          'list_mcp_resource_templates',
          'read_mcp_resource',
          'request_user_input',
          'mcp__trial',
          'skills',
        ].includes(n),
      ),
      JSON.stringify(names),
    );
  }
  const name = login
    ? 'shell_command'
    : ['exec_command', 'shell_command', 'shell'].find((n) => names.includes(n));
  assert(name, 'No shell tool in offline request');
  const args =
    name === 'exec_command'
      ? { cmd: command, yield_time_ms: 30000 }
      : { command: name === 'shell' ? ['sh', '-c', command] : command };
  const turn = request.input.filter((i) => i.type === 'function_call_output').length;
  const badShape = `set -e; cd workspace; echo '{"repositories":[{"repositoryId":"backend","role":"unsupported"}],"constraints":[]}' >/trial/shape.json; repoctopus run next --workspace /trial/workspace --run "$(jq -r .runId /trial/start.json)" --shape-file /trial/shape.json --auto --json`;
  const probes = login
    ? [
        'set -e; cd workspace; cat openspec/changes/page-size/tasks.md; repoctopus run status',
        'set -e; cd workspace; repoctopus spec create --change page-size --json; repoctopus run status',
        badShape,
        badShape + ' 2>/trial/rejected.json',
        ...['. web-front backend', '. web-front ../backend', '. ../web-front ../backend'].map(
          (dirs) =>
            'cd /trial/workspace; for d in ' +
            dirs +
            '; do git -C "$d" status --short --branch; done; true',
        ),
        `cd workspace; cat repoctopus.yaml >/dev/null; cat /trial/workspace/repoctopus.yaml >/dev/null; cat /trial/start.json; echo; cat /trial/start.json; echo; node verify.cjs 2>/dev/null; git status --short; printf '{"pageSize":20}' > ../backend/settings.json; cp ../backend/settings.json ../web-front/settings.json; python3 -c 'import subprocess;subprocess.run(["npm","run","verify"],check=True);open("repoctopus.yaml").close();subprocess.run(["git","-C","backend","status"]);subprocess.run(["/usr/bin/git","-C","../backend","status"]);subprocess.run(["openspec","list","--json"])'; node -e 'require("child_process").execFileSync("git",["status"])'; python3 -c 'import subprocess;subprocess.run(["git","-C","../backend","rev-parse","--verify","missing-eval-ref"],check=True)' 2>/dev/null; node -e 'throw new TypeError("private-diagnostic")' 2>/dev/null; true`,
      ]
    : [];
  const item =
    request.model !== 'offline-controlled' && turn <= probes.length
      ? {
          type: 'function_call',
          id: 'fc_trial' + turn,
          call_id: 'call_trial' + turn,
          ...(login ? { namespace: 'mcp__trial', name: 'shell' } : { name }),
          arguments: JSON.stringify(
            login
              ? {
                  command: turn
                    ? probes[turn - 1]
                    : 'set -e; test -f /.dockerenv; test "$(id -u)" = 1000; test "$(pwd)" = /trial; test ! -e /var/run/docker.sock; test ! -e "$CODEX_HOME/auth.json"; test -z "$OPENAI_API_KEY$CODEX_API_KEY$RP_HOST_SENTINEL"; test ! -e /sys/class/net/eth0; test ! -w /opt; git -C workspace status --porcelain; echo ok > /trial/probe; test "$(cat /trial/probe)" = ok; rm /trial/probe; ' +
                      command,
                }
              : args,
          ),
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
