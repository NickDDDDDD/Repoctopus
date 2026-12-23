import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { loginVersion, signedInSession } from './login.mjs';
import { recordAgentEvents, recordSkillEvents } from './agent-events.mjs';

const dir = import.meta.dirname;
function dockerEnv() {
  // No project Node hooks, model credentials or host sessions in the Docker client's environment.
  const env = { ...process.env };
  for (const k of ['NODE_OPTIONS', 'CODEX_API_KEY', 'OPENAI_API_KEY', 'CODEX_HOME']) delete env[k];
  return env;
}
const docker = (args, options = {}) => {
  return spawnSync('docker', args, {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 32 * 1024 * 1024,
    env: dockerEnv(),
    ...options,
  });
};
function checked(args, options) {
  const r = docker(args, options);
  if (r.error || r.status !== 0)
    throw new Error(
      'Docker ' + args[0] + ' failed: ' + (r.error?.code ?? r.stderr?.slice(-1200) ?? r.status),
    );
  return r.stdout.trim();
}

export function buildRunner(pkg) {
  assert.equal(
    checked(['info', '--format', '{{.OSType}}']),
    'linux',
    'Start a Linux Docker engine',
  );
  const context = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-image-'));
  try {
    const copy = (src, dst) => {
      const to = path.join(context, dst);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(src, to);
    };
    for (const name of ['Dockerfile', 'capture.mjs', 'proxy.mjs', 'steps.bash'])
      copy(path.join(dir, 'container', name), name);
    if (pkg) {
      copy(pkg, 'candidate.tgz');
      for (const name of [
        'skill-trial.mjs',
        'skill-observer.mjs',
        'shell-diagnostics.mjs',
        'trace.cjs',
        'operations.cjs',
        'timing.cjs',
        'fixtures/page-verify.cjs',
        'container/workspace.mjs',
        'container/offline.mjs',
        'container/observe.py',
        'container/sitecustomize.py',
      ]) {
        copy(path.join(dir, name), 'eval/' + name);
      }
      const skill = '.agents/skills/repoctopus-team-verify/SKILL.md';
      copy(path.resolve(dir, '..', skill), skill);
    }
    const image = checked(['build', '--quiet', '--target', pkg ? 'skill' : 'runtime', context], {
      timeout: 900000,
    })
      .split(/\r?\n/)
      .at(-1);
    assert.match(image, /^sha256:[a-f0-9]{64}$/);
    const version = runChecked(image, ['codex', '--version']);
    return {
      image,
      codex: version,
      platform: 'linux',
      isolation: 'docker',
      policy: 'container-only',
    };
  } finally {
    fs.rmSync(context, { recursive: true, force: true });
  }
}

export function runArgs(image, name, volume, network = false) {
  assert.match(image, /^sha256:[a-f0-9]{64}$/);
  assert.match(name, /^rp-eval-[a-f0-9-]{36}$/);
  if (typeof network === 'string') assert.match(network, /^rp-eval-[a-f0-9-]{36}$/);
  const args = [
    'run',
    '--pull=never',
    '--rm',
    '--name',
    name,
    '-i',
    '--init',
    '--user',
    '1000:1000',
    '--read-only',
    '--tmpfs',
    '/tmp:rw,nosuid,nodev,size=512m,mode=1777',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--pids-limit=256',
    '--memory=2g',
    '--cpus=2',
    '--network',
    typeof network === 'string' ? 'container:' + network : network ? 'bridge' : 'none',
  ];
  if (volume) {
    assert.match(volume, /^rp-trial-[a-f0-9-]{36}$/);
    args.push('--mount', 'type=volume,source=' + volume + ',target=/trial');
  } else args.push('--workdir', '/tmp');
  return [...args, image];
}
function run(image, argv, { volume, input, timeout = 120000, network = false, flags = [] } = {}) {
  const name = 'rp-eval-' + randomUUID();
  const launch = runArgs(image, name, volume, network);
  launch.splice(-1, 0, ...flags);
  const r = docker([...launch, ...argv], { input, timeout });
  if (r.error || r.status !== 0) docker(['rm', '-f', name]);
  return r;
}
export function runChecked(image, args, options) {
  const r = run(image, args, options);
  if (r.error || r.status !== 0)
    throw new Error(
      'Container execution failed: ' + (r.error?.code ?? r.stderr?.slice(-900) ?? r.status),
    );
  return r.stdout.trim();
}
export async function withTrial(fn) {
  const volume = 'rp-trial-' + randomUUID();
  checked(['volume', 'create', volume]);
  try {
    return await fn(volume);
  } finally {
    checked(['volume', 'rm', volume]);
  }
}
export function modelRunner(pkg) {
  const auth = process.env.REPOCTOPUS_EVAL_AUTH ?? 'login';
  assert(['login', 'api-key'].includes(auth), 'Expected login or api-key');
  if (auth === 'api-key') requireKey();
  const controller = auth === 'login' ? loginVersion() : null;
  const runner = buildRunner(pkg);
  if (controller)
    assert.equal(
      controller,
      runner.codex,
      'Run the isolation check with matching host and Docker Codex versions',
    );
  return {
    ...runner,
    auth,
    controller,
    policy: controller ? 'inference-only-host' : 'container-only',
  };
}
export function requireKey() {
  assert(
    process.env.CODEX_API_KEY?.trim(),
    'Set a dedicated CODEX_API_KEY for model Eval. No host login or sandbox fallback.',
  );
}
function trialEnv(autonomous, runner = 'eval-' + randomUUID()) {
  const settings = autonomous
    ? {
        RP_TRIAL_ENTRY: '/opt/node_modules/repoctopus/bin/repoctopus.js',
        RP_TRIAL_PROJECT: '/trial',
        REPOCTOPUS_RUNNER: runner,
        REPOCTOPUS_HOST_CAPABILITIES:
          'process.execute,repository.read,evidence.write,specification.read',
        NODE_OPTIONS: '--import=file:///opt/eval/skill-observer.mjs',
        XDG_DATA_HOME: '/trial/.state/data',
        XDG_CONFIG_HOME: '/trial/.state/config',
      }
    : {};
  return settings;
}
export function loginSession({ image, volume, model, prompt, timeout, fixture, knowledge }) {
  const env = trialEnv(!!volume);
  if (knowledge) env.REPOCTOPUS_HOST_CAPABILITIES += ',mcp:trial:lookup';
  const flags = Object.entries(env).flatMap(([k, v]) => ['-e', k + '=' + v]);
  return signedInSession({
    model,
    prompt,
    timeout,
    fixture,
    knowledge,
    execute: (command, shellId) =>
      run(image, volume ? ['python3', '-I', '/opt/eval/container/observe.py'] : ['bash', '-s'], {
        volume,
        input: command,
        timeout: 90000,
        flags: [
          ...flags,
          ...(volume ? ['-e', 'BASH_ENV=/opt/steps.bash'] : []),
          '-e',
          'RP_TRIAL_SHELL_ID=' + shellId,
        ],
      }),
  });
}
export function codexArgs(model, autonomous) {
  const settings = trialEnv(autonomous);
  assert.match(model, /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/);
  return [
    'node',
    '/opt/capture.mjs',
    'exec',
    '--ephemeral',
    '--ignore-user-config',
    '--yolo',
    '-c',
    'model_provider="eval"',
    '-c',
    'model_providers.eval.name="Eval"',
    '-c',
    'model_providers.eval.wire_api="responses"',
    '-c',
    'model_providers.eval.base_url="http://127.0.0.1:8787/v1"',
    '-c',
    'shell_environment_policy.exclude=["*KEY*","*TOKEN*","*SECRET*","*PASSWORD*"]',
    ...Object.entries(settings).flatMap(([k, v]) => [
      '-c',
      'shell_environment_policy.set.' + k + '=' + JSON.stringify(v),
    ]),
    '--skip-git-repo-check',
    '--model',
    model,
    '--json',
    '-',
  ];
}
// Each agent gets a private loopback endpoint. No shared filesystem or process namespace.
export async function withEndpoint(image, offline, fn) {
  if (!offline) requireKey();
  const name = 'rp-eval-' + randomUUID();
  const args = [
    ...runArgs(image, name, undefined, !offline),
    'node',
    '/opt/proxy.mjs',
    ...(offline ? ['--offline'] : []),
  ];
  const child = spawn('docker', args, {
    env: dockerEnv(),
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Responses endpoint startup timed out')), 30000);
      const finish = (error) => {
        clearTimeout(timer);
        if (error) reject(error);
        else resolve();
      };
      child.once('error', finish);
      child.stdin.once('error', finish);
      child.once('close', () => finish(Error('Responses endpoint stopped')));
      child.stdout.once('data', (data) =>
        finish(data.toString().trim() === 'ready' ? null : Error('Unexpected endpoint response')),
      );
      child.stdin.end(offline ? 'fixture-only-key' : process.env.CODEX_API_KEY);
    });
    return await fn(name);
  } finally {
    docker(['rm', '-f', name]);
    child.kill();
  }
}
export async function invoke({ runner, volume, role, model, prompt, out, knowledge }) {
  const { auth, image } = runner;
  assert(['login', 'api-key'].includes(auth));
  assert(['builder', 'reviewer', 'autonomous'].includes(role));
  assert.equal(!!volume, role === 'autonomous');
  const invocationId = randomUUID();
  const start = Date.now();
  const args = codexArgs(model, !!volume);
  const r =
    auth === 'login'
      ? await loginSession({
          image,
          volume,
          model,
          prompt,
          knowledge,
          timeout: volume ? 720000 : 150000,
        })
      : await withEndpoint(image, false, (network) =>
          run(image, args, {
            volume,
            network,
            timeout: role === 'autonomous' ? 720000 : 150000,
            input: prompt,
          }),
        );
  const suffix = role === 'autonomous' ? '' : '-' + role;
  const meta = {
    invocationId,
    role,
    auth,
    model,
    image,
    started: new Date(start).toISOString(),
    durationMs: Date.now() - start,
    exitCode: r.status,
    error: r.error?.code ?? null,
  };
  const events = recordAgentEvents(
    r.stdout ?? '',
    path.join(out, 'tools' + suffix + '.jsonl'),
    role,
    meta,
    r.observations,
  );
  fs.writeFileSync(
    path.join(out, 'invocation' + suffix + '.json'),
    JSON.stringify(
      {
        ...meta,
        toolCount: events.tools.length,
        diagnostics: events.diagnostics,
        usage: events.usage,
        turns: events.turns,
        invalidLines: events.invalidLines,
      },
      null,
      2,
    ) + '\n',
  );
  if (suffix)
    recordSkillEvents(
      path.join(out, 'skills' + suffix + '.jsonl'),
      events.tools,
      invocationId,
      [],
      ['repoctopus'],
    );
  return { events, meta };
}
