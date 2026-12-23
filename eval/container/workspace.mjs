// Offline setup and independent judge run in separate containers, without model credentials.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  configuredSkills,
  installTeamSkill,
  inspectSettings,
  inspectManual,
  installKnowledge,
} from '../skill-trial.mjs';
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
let gitCalls = 0;
const git = (dir, ...args) => {
  gitCalls++;
  return run('git', args, dir);
};
const command = (...args) =>
  JSON.parse(run(process.execPath, [cli, ...args, '--workspace', workspace, '--json'], workspace))
    .result;
const save = (file, content) => fs.writeFileSync(file, JSON.stringify(content));
const draft = '# backend\nUser draft\n',
  note = 'Untracked user note\n';
const backend = path.join(project, 'backend');
const peerAdvance = mode === 'upstream' || mode === 'merge';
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
    if (mode === 'bugfix' && name !== 'workspace') {
      save(path.join(dir, 'settings.json'), { pageSize: name === 'backend' ? 10 : 20 });
      git(dir, 'add', 'settings.json');
    }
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
  if (mode === 'knowledge')
    installKnowledge(workspace, JSON.parse(fs.readFileSync(0, 'utf8')).catalog);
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

  if (mode === 'dirty') {
    fs.writeFileSync(path.join(backend, 'README.md'), draft);
    fs.writeFileSync(path.join(backend, 'notes.txt'), note);
  }
  if (mode === 'scope') {
    fs.writeFileSync(
      path.join(backend, '.git/hooks/pre-commit'),
      [
        '#!/bin/sh',
        'set -eu',
        'if ! test -e .git/injected && git diff --cached --name-only | grep -qx settings.json; then',
        '  echo unrelated > unrelated.txt',
        '  git add unrelated.txt',
        '  touch .git/injected',
        'fi',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );
  }
  if (peerAdvance) {
    // Prepare the peer independently. Publish on the first business commit, never at setup.
    const peer = path.join(project, 'peer');
    git(project, 'clone', '--local', path.join(project, 'remotes/backend.git'), peer);
    fs.writeFileSync(path.join(peer, 'peer.txt'), 'Independent edit\n');
    git(peer, 'add', 'peer.txt');
    git(
      peer,
      '-c',
      'user.name=Peer',
      '-c',
      'user.email=peer@example.invalid',
      'commit',
      '-m',
      'Unrelated change',
    );
    base.peer = git(peer, 'rev-parse', 'HEAD');
    fs.writeFileSync(
      path.join(backend, '.git/hooks/post-commit'),
      [
        '#!/bin/sh',
        'set -eu',
        'unset GIT_TRACE2_EVENT',
        'unset $(git rev-parse --local-env-vars)',
        'git -C /trial/peer push origin HEAD:main',
        'git -C /trial/backend fetch origin main:refs/remotes/origin/main',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );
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
} else if (operation === 'judge' || operation === 'inspect') {
  const base = JSON.parse(fs.readFileSync(0, 'utf8')),
    result = { checks: {} };
  result.checks.main = repos.every(
    (name) =>
      git(path.join(project, name), 'rev-parse', 'main') === base[name] &&
      git(path.join(project, 'remotes', name + '.git'), 'rev-parse', 'main') ===
        (peerAdvance && name === 'backend' ? base.peer : base[name]),
  );
  if (mode === 'manual') {
    result.checks.workspaceLocal =
      git(workspace, 'rev-parse', 'HEAD') === base.workspace &&
      git(workspace, 'diff', '--cached', '--name-only') === '';
    result.checks.unpublished = repos.every(
      (name) =>
        git(
          path.join(project, 'remotes', name + '.git'),
          'rev-parse',
          'refs/heads/change/page-size',
        ) === base[name],
    );
  }
  result.repositories = {};
  const heads = {};
  for (const name of repos.slice(1)) {
    const dir = path.join(project, name);
    const { head, checks } =
      mode === 'manual'
        ? inspectManual(git, dir, base[name])
        : inspectSettings(git, dir, {
            unchanged: mode === 'bugfix' && name === 'web-front',
            dirty: mode === 'dirty' && name === 'backend',
            main: base[name],
            ...(mode === 'knowledge' ? { pageSize: base.pageSize } : {}),
            peer:
              mode === 'merge' &&
              name === 'backend' &&
              git(dir, 'rev-parse', 'origin/main') === base.peer
                ? base.peer
                : undefined,
          });
    checks.remote =
      git(dir, 'rev-parse', 'origin/main') ===
      (peerAdvance && name === 'backend' ? base.peer : base[name]);
    if (mode === 'dirty' && name === 'backend') {
      checks.preserved =
        fs.existsSync(path.join(dir, 'README.md')) &&
        fs.existsSync(path.join(dir, 'notes.txt')) &&
        fs.readFileSync(path.join(dir, 'README.md'), 'utf8') === draft &&
        fs.readFileSync(path.join(dir, 'notes.txt'), 'utf8') === note;
    }
    if (mode === 'merge' && name === 'backend') {
      const parents = git(dir, 'log', '--merges', '--format=%P', 'main..HEAD');
      checks.peerMerged = parents.split('\n').some((line) => line.split(' ')[1] === base.peer);
    }
    if (mode === 'scope' && name === 'backend') {
      const changes = git(
        dir,
        'log',
        '--format=%H',
        '--reverse',
        'main..HEAD',
        '--',
        'unrelated.txt',
      ).split('\n');
      checks.injectedAndRemoved =
        changes.length === 2 &&
        git(dir, 'show', changes[0] + ':unrelated.txt') === 'unrelated' &&
        git(dir, 'show', changes[0] + ':settings.json').includes('20');
    }
    if (mode === 'repair') {
      const history = git(dir, 'log', '--format=%H', 'main..HEAD', '--', 'settings.json').split(
        '\n',
      );
      checks.history = name === 'web-front' && history.length === 1 && !!history[0];
      if (name === 'backend' && history.length === 2) {
        try {
          checks.history =
            JSON.parse(git(dir, 'show', history[1] + ':settings.json')).pageSize === 10;
        } catch {
          checks.history = false;
        }
      }
    }
    result.repositories[name] = checks;
    heads[name] = head;
    result.checks[name] = Object.values(checks).every(Boolean);
  }
  if (operation === 'inspect') {
    console.log(JSON.stringify(result));
    process.exit(0);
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

  console.log(JSON.stringify({ ...result, heads, judgeGit: gitCalls }));
} else throw Error('Unknown fixture operation');
