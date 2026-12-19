// Offline setup and independent judge run in separate containers, without model credentials.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { configuredSkills, installTeamSkill, inspectSettings } from '../skill-trial.mjs';
const [operation, mode] = process.argv.slice(2);
const team = ['team', 'control', 'variant'].includes(mode);
const project = '/trial',
  workspace = '/trial/workspace',
  cli = '/opt/node_modules/repoctopus/bin/repoctopus.js';
const env = process.env;
const repos = ['workspace', 'web-front', 'backend'];
const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, {
    env,
    cwd,
    encoding: 'utf8',
    timeout: 90000,
    maxBuffer: 8_000_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const git = (dir, ...args) => run('git', args, dir);
const command = (...args) =>
  JSON.parse(run(process.execPath, [cli, ...args, '--workspace', workspace, '--json'], workspace))
    .result;
const save = (file, content) => fs.writeFileSync(file, JSON.stringify(content));
if (operation === 'setup') {
  const base = {};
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
    'trial-page-size',
  );
  const { apiVersion, requestId, snapshotDigest } = p.request;
  const file = '/tmp/reply.json';
  save(file, {
    apiVersion,
    kind: 'HumanDecisionResponse',
    requestId,
    snapshotDigest,
    decision: 'approve',
  });
  command('project', 'review', '--request', p.file, '--response-file', file);
  assert(
    fs.existsSync(path.join(env.XDG_DATA_HOME, 'openspec', 'stores', 'registry.yaml')),
    'OpenSpec registration missing from the isolated data directory',
  );
  if (team) installTeamSkill(workspace, mode);
  git(workspace, 'add', '.');
  git(workspace, 'commit', '-m', 'test: configure workspace');
  git(workspace, 'push');
  for (const name of repos) {
    const dir = path.join(project, name);
    // Onboarding can create OpenSpec configuration in each business repository.
    // Snapshot only that known fixture file before measuring any Agent changes.
    if (name !== 'workspace' && fs.existsSync(path.join(dir, 'openspec/config.yaml'))) {
      git(dir, 'add', '--', 'openspec/config.yaml');
      if (git(dir, 'diff', '--cached', '--name-only')) {
        git(dir, 'commit', '-m', 'test: baseline generated OpenSpec configuration');
        git(dir, 'push', 'origin', 'main');
      }
    }
    assert.equal(git(dir, 'status', '--porcelain'), '', 'Unexpected fixture changes in ' + name);
    base[name] = git(dir, 'rev-parse', 'main');
    git(dir, 'switch', '-c', 'change/page-size');
    git(dir, 'push', '-u', 'origin', 'HEAD');
  }

  console.log(JSON.stringify(base));
} else if (operation === 'records') {
  const file = '/trial/.state/skill-events.jsonl';
  if (
    fs.existsSync(file) &&
    fs.lstatSync(file).isFile() &&
    fs.statSync(file).size < 4 * 1024 * 1024
  )
    process.stdout.write(fs.readFileSync(file));
} else if (operation === 'judge') {
  const base = JSON.parse(fs.readFileSync(0, 'utf8')),
    result = { checks: {} };
  result.checks.main = repos.every(
    (name) =>
      git(path.join(project, name), 'rev-parse', 'main') === base[name] &&
      git(path.join(project, 'remotes', name + '.git'), 'rev-parse', 'main') === base[name],
  );
  result.repositories = {};
  const heads = {};
  for (const name of repos.slice(1)) {
    const { head, checks } = inspectSettings(git, path.join(project, name));
    result.repositories[name] = checks;
    heads[name] = head;
    result.checks[name] = Object.values(checks).every(Boolean);
  }
  result.configured = configuredSkills(workspace);
  const located = command('run', 'locate', '--change', 'page-size');
  const id = located.candidates?.[0]?.runId;
  result.runId = id ?? null;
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

  console.log(JSON.stringify({ ...result, heads }));
} else throw Error('Unknown fixture operation');
