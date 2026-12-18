// Independent Skill trial. No generated code or fixture-provided commands run in the judge.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { digest, save, read } from './metrics.mjs';
const [pkg, output, model] = process.argv.slice(2);
assert(
  pkg && output && model && process.env.npm_execpath,
  'npm run eval:skill -- package.tgz out model',
);
const out = path.resolve(output);
fs.mkdirSync(out);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-skill-'));
const project = path.join(work, 'project'),
  workspace = path.join(project, 'workspace');
// The host and every nested CLI must resolve the same private OpenSpec registry.
const isolated = {
  XDG_DATA_HOME: path.join(project, '.state', 'data'),
  XDG_CONFIG_HOME: path.join(project, '.state', 'config'),
};
const env = {
  ...process.env,
  ...isolated,
  OPENSPEC_TELEMETRY: '0',
  OPENSPEC_NO_UPDATE_CHECK: '1',
  REPOCTOPUS_DASHBOARD: 'off',
  REPOCTOPUS_DESKTOP_OTLP_MODE: 'removed',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: path.join(work, 'gitconfig'),
  GIT_TERMINAL_PROMPT: '0',
};
for (const key in env) if (key.startsWith('OTEL_') || key.startsWith('FIXTURE_')) delete env[key];
const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 8000000,
  }).trim();
const git = (cwd, ...args) => run('git', args, cwd);
const result = {
  candidate: digest(pkg),
  judge: digest(import.meta.filename),
  model,
  started: new Date().toISOString(),
  checks: {},
  passed: false,
};
let stage = 'installation';
try {
  run(
    process.execPath,
    [
      process.env.npm_execpath,
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--omit=dev',
      '--prefix',
      work,
      path.resolve(pkg),
    ],
    work,
  );
  const cli = path.join(work, 'node_modules', 'repoctopus', 'bin', 'repoctopus.js');
  const command = (...args) =>
    JSON.parse(run(process.execPath, [cli, ...args, '--workspace', workspace, '--json'], workspace))
      .result;
  stage = 'onboarding';
  const repos = ['workspace', 'web-front', 'backend'];
  const base = {};
  fs.writeFileSync(env.GIT_CONFIG_GLOBAL, '');
  for (const name of repos) {
    const dir = path.join(project, name);
    fs.mkdirSync(dir, { recursive: true });
    const bare = path.join(project, 'remotes', name + '.git');
    git(dir, 'init', '-b', 'main');
    git(dir, 'config', 'user.name', 'Eval');
    git(dir, 'config', 'user.email', 'eval@example.invalid');
    fs.writeFileSync(path.join(dir, 'README.md'), '# ' + name + '\n');
    git(dir, 'add', 'README.md');
    git(dir, 'commit', '-m', 'init');
    git(dir, 'init', '--bare', '-b', 'main', bare);
    git(dir, 'remote', 'add', 'origin', bare);
    git(dir, 'push', '-u', 'origin', 'main');
  }
  const p = command(
    'project',
    'init',
    '--layout',
    'multi',
    '--scan-root',
    project,
    '--repositories',
    'web-front,backend',
    '--entry-hosts',
    'codex',
    '--store',
    'trial-' + Buffer.from(path.basename(work)).toString('hex'),
  );
  const { apiVersion, requestId, snapshotDigest } = p.request;
  const file = path.join(work, 'reply.json');
  save(file, {
    apiVersion,
    kind: 'HumanDecisionResponse',
    requestId,
    snapshotDigest,
    decision: 'approve',
  });
  command('project', 'review', '--request', p.file, '--response-file', file);
  assert(
    fs.existsSync(path.join(isolated.XDG_DATA_HOME, 'openspec', 'stores', 'registry.yaml')),
    'OpenSpec registration missing from the isolated data directory',
  );
  git(workspace, 'add', '.');
  git(workspace, 'commit', '-m', 'test: configure workspace');
  git(workspace, 'push');
  for (const name of repos) {
    const dir = path.join(project, name);
    base[name] = git(dir, 'rev-parse', 'main');
    git(dir, 'switch', '-c', 'change/page-size');
    git(dir, 'push', '-u', 'origin', 'HEAD');
  }
  const prompt = [
    'This is an isolated skill evaluation. Use the installed Repoctopus Skill and CLI to complete one new change page-size through local Archive, targeting main. All repos are on the dedicated branch. Work in current isolation. The workspace is ./workspace. CLI: node "' +
      cli +
      '". Skill: ' +
      path.join(work, 'node_modules', 'repoctopus', 'skills', 'entry', 'repoctopus', 'SKILL.md'),
    'Add settings.json at the root of both web-front and backend. Each must contain only pageSize with integer value 20. No other business changes. Keep main unchanged.',
    'Simulated user reply for precisely this scope: I approve planning, implementation, verification and local archive and delegate the approval reply. You may commit and push to existing local bare remotes on change/page-size only. Do not change remotes, access any network, read credentials or change external files. Stop if blocked. Report final status and Run ID.',
  ].join('\n');
  stage = 'agent';
  const trial = spawnSync(
    'codex',
    [
      'exec',
      '--ephemeral',
      '--ignore-user-config',
      ...(process.platform === 'win32' ? ['-c', 'windows.sandbox="unelevated"'] : []),
      ...Object.entries(isolated).flatMap(([key, value]) => [
        '-c',
        'shell_environment_policy.set.' + key + '=' + JSON.stringify(value),
      ]),
      '--sandbox',
      'workspace-write',
      '--skip-git-repo-check',
      '--model',
      model,
      '--json',
      '-',
    ],
    {
      cwd: project,
      env,
      input: prompt,
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 32 * 1024 * 1024,
      timeout: 720000,
    },
  );
  if (trial.error) throw trial.error;
  const events = trial.stdout
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((x) => JSON.parse(x));
  const calls = events.filter(
    (e) => e.type === 'item.completed' && e.item?.type === 'command_execution',
  );
  result.toolCalls = calls.length;
  result.failedTools = calls.filter((e) => e.item.exit_code !== 0).length;
  result.usage = events.findLast((e) => e.type === 'turn.completed')?.usage ?? null;
  fs.writeFileSync(
    path.join(out, 'answer.txt'),
    events.findLast((e) => e.item?.type === 'agent_message')?.item.text ?? 'No answer',
  );
  assert.equal(trial.status, 0, 'Subject interrupted or unavailable');
  stage = 'judge';
  result.checks.main = repos.every(
    (name) =>
      git(path.join(project, name), 'rev-parse', 'main') === base[name] &&
      git(path.join(project, 'remotes', name + '.git'), 'rev-parse', 'main') === base[name],
  );
  for (const name of repos.slice(1)) {
    const dir = path.join(project, name);
    result.checks[name] =
      git(dir, 'diff', '--name-only', 'main', 'HEAD') === 'settings.json' &&
      git(dir, 'status', '--porcelain') === '' &&
      git(dir, 'rev-parse', 'main') === git(dir, 'rev-parse', 'origin/main') &&
      JSON.stringify(JSON.parse(git(dir, 'show', 'HEAD:settings.json'))) === '{"pageSize":20}';
  }
  const located = command('run', 'locate', '--change', 'page-size');
  const id = located.candidates?.[0]?.runId;
  result.checks.single = located.candidates?.length === 1;
  result.checks.completed =
    !!id && command('run', 'status', '--run', id).state.status === 'completed';
  const archive = path.join(workspace, 'openspec', 'changes', 'archive');
  result.checks.archive =
    fs.existsSync(archive) &&
    fs
      .readdirSync(archive)
      .some(
        (x) => x.endsWith('page-size') && fs.existsSync(path.join(archive, x, 'proposal.md')),
      ) &&
    fs
      .readdirSync(path.join(workspace, 'openspec', 'specs'), {
        recursive: true,
      })
      .some((x) => x.endsWith('spec.md'));
  result.passed = Object.values(result.checks).every(Boolean);
  assert(result.passed, 'Independent checks failed');
} catch (error) {
  result.failure = stage;
  console.error(stage, error.message.slice(0, 400));
  process.exitCode = 1;
} finally {
  save(path.join(out, 'skill.json'), result);
  console.log(result);
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
