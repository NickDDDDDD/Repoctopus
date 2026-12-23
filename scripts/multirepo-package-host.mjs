import { measureWorkflow } from './measure-package-workflow.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
const [manifestPath, mode] = process.argv.slice(2);
const fixture = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const { root, evidence, gitPort, packageRoot, hostReview } = fixture;
const archiveProbe = process.env.REPOCTOPUS_WORKFLOW_E2E_ARCHIVE;
const workspaceReview = archiveProbe === 'workspace';
const localOnly = archiveProbe === 'local' || workspaceReview;
const deferPush = archiveProbe === 'unpublished';
const unrelated = archiveProbe === 'offline' || localOnly;
const yaml = createRequire(path.join(packageRoot, 'package.json'))('yaml');
const isolation = unrelated ? 'current' : 'branch';
const entry = path.join(packageRoot, 'bin', 'repoctopus.js');
const supervisor = path.join(import.meta.dirname, 'package-e2e-command.mjs');
const primary = path.join(root, 'project');
const project = primary;
const workspaceId = 'workspace';
const workspace = path.join(project, workspaceId);
const business = ['web-front', 'backend'];
const names = [workspaceId, ...business];
let usesRoles = false;
const comparison = hostReview ? 'tasks-default' : 'tasks-team';
const changeId = comparison + '-' + createHash('sha256').update(root).digest('hex').slice(0, 8);
const branch = 'change/' + changeId;
const target = 'main';
const remoteHost = 'github-fixture.localhost';
const hostFor = (name) => (name === workspaceId ? remoteHost : 'business-fixture.localhost');
const subject = process.env.REPOCTOPUS_EVAL_SUBJECT
  ? (await import('../eval/subject.mjs')).subject(process.env.REPOCTOPUS_EVAL_SUBJECT, {
      root,
      evidence,
      packageRoot,
    })
  : null;
const markerPath = subject ? 'src/settings.js' : 'docs/acceptance.txt';
const markers =
  subject?.expected ??
  Object.fromEntries(business.map((name) => [name, 'Workflow acceptance ' + name]));
const env = {
  ...process.env,
  NODE_EXTRA_CA_CERTS: path.join(root, 'cert.pem'),
  XDG_DATA_HOME: path.join(root, 'data'),
  XDG_CONFIG_HOME: path.join(root, 'config'),
  USERPROFILE: path.join(root, 'user'),
  GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
  OPENSPEC_TELEMETRY: '0',
  OPENSPEC_NO_UPDATE_CHECK: '1',
  REPOCTOPUS_RUNNER: 'package-fixture-host',
  REPOCTOPUS_HOST_CAPABILITIES: 'process.execute,repository.read,evidence.write,specification.read',
  REPOCTOPUS_DASHBOARD: 'off',
  REPOCTOPUS_DESKTOP_OTLP_MODE: 'removed',
};
delete env.RP_AGENT_HEADER;
for (const key of Object.keys(env)) {
  if (key.startsWith('OTEL_')) delete env[key];
}
if (env.FIXTURE_COLLECTOR) {
  assert(env.FIXTURE_HEADER, 'FIXTURE_COLLECTOR requires FIXTURE_HEADER');
  env.OTEL_EXPORTER_OTLP_ENDPOINT = env.FIXTURE_COLLECTOR;
  env.OTEL_EXPORTER_OTLP_HEADERS = 'x-fixture=' + env.FIXTURE_HEADER;
  if (!subject) env.REPOCTOPUS_DESKTOP_OTLP_MODE = 'enabled';
}
const file = (name) => path.join(evidence, name + '.json');
const read = (name) => JSON.parse(fs.readFileSync(file(name), 'utf8'));
const exists = (name) => fs.existsSync(file(name));
const write = (name, value) => {
  fs.writeFileSync(file(name), JSON.stringify(value, null, 2) + '\n');
  return file(name);
};
const state = exists('operator') ? read('operator') : {};
const log = (name, value) =>
  fs.appendFileSync(path.join(evidence, name), JSON.stringify(value) + '\n');
const repository = (name) => path.join(project, name);

function run(command, argv, cwd, expected = [0]) {
  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [supervisor, '90000', command, ...argv], {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  log('commands.jsonl', {
    startedAt,
    elapsedMs: Date.now() - startedAt,
    command,
    argv,
    cwd,
    pid: result.pid,
    exit: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  if (result.error) throw result.error;
  assert(
    expected.includes(result.status),
    argv.join(' ') + '\n' + result.stderr + '\n' + result.stdout,
  );
  return result;
}

const git = (name, ...argv) => run('git', argv, repository(name)).stdout.trim();
function cli(label, argv, expectOk = true) {
  const result = run(
    process.execPath,
    [entry, ...argv, '--workspace', workspace, '--json'],
    workspace,
    [0, 1, 2],
  );
  const value = JSON.parse((result.status === 0 ? result.stdout : result.stderr) || result.stdout);
  write(label, value);
  assert.equal(value.ok, expectOk, JSON.stringify(value.diagnostics));
  return value;
}
const pull = (action, ...argv) =>
  cli(action + '-' + Date.now(), ['run', action, '--run', state.runId, ...argv]);

// Use the returned argv unchanged except for the 1.3 baseline without session support.
function follow(argv, fileFlag, input, extra = []) {
  assert.equal(argv[0], 'repoctopus');
  assert.equal(argv[1], 'run');
  assert.equal(argv[argv.indexOf('--run') + 1], state.runId);
  assert(argv.includes(fileFlag));
  const args = argv.slice(1).filter((x) => x !== '--json');
  args[args.indexOf(fileFlag) + 1] = input;
  return cli(args[1] + '-' + Date.now(), [...args, ...extra]);
}
function commit(name, title, files) {
  git(name, 'add', '--', ...files);
  git(name, 'commit', '--no-gpg-sign', '-m', title);
  if (!localOnly && (!deferPush || name === workspaceId || !files.includes(markerPath)))
    git(name, 'push');
  return git(name, 'rev-parse', 'HEAD');
}
function projectApprove(label, prepared) {
  const {
    file: requestFile,
    request: { apiVersion, requestId, snapshotDigest },
  } = prepared.result;
  const response = write(label + '-response', {
    apiVersion,
    kind: 'HumanDecisionResponse',
    requestId,
    snapshotDigest,
    decision: 'approve',
  });
  cli(label + '-accepted', [
    'project',
    'review',
    '--request',
    requestFile,
    '--response-file',
    response,
  ]);
}
function plannedCheck(name, record) {
  return (
    "const fs=require('node:fs'),a=require('node:assert/strict');" +
    (record
      ? 'fs.appendFileSync(' +
        JSON.stringify(path.join(evidence, 'verify-commands.jsonl')) +
        ',JSON.stringify({repository:' +
        JSON.stringify(name) +
        ",pid:process.pid})+'\\n');"
      : '') +
    'a.equal(fs.readFileSync(' +
    JSON.stringify(markerPath) +
    ",'utf8')," +
    JSON.stringify(markers[name] + '\n') +
    ');'
  );
}

function disableTransport() {
  env.GIT_CONFIG_COUNT = '1';
  env.GIT_CONFIG_KEY_0 = 'protocol.allow';
  env.GIT_CONFIG_VALUE_0 = 'never';
  // Exercise the actual child environment in both processes.
  const denied = run('git', ['ls-remote', 'origin'], workspace, [128]);
  assert.match(denied.stderr, /transport .*not allowed/);
  log('offline.jsonl', { mode, blocked: true });
}

function initialize() {
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(env.GIT_CONFIG_GLOBAL, '');
  fs.mkdirSync(env.USERPROFILE, { recursive: true });
  for (const name of names) {
    fs.mkdirSync(repository(name));
    run('git', ['init', '--initial-branch=main'], repository(name));
    git(name, 'config', 'user.name', 'Repoctopus Package Fixture');
    git(name, 'config', 'user.email', 'fixture@example.invalid');
    git(name, 'config', 'http.curloptResolve', hostFor(name) + ':' + gitPort + ':127.0.0.1');
    git(name, 'config', 'http.proxy', '');
    git(name, 'config', 'commit.gpgsign', 'false');
    fs.writeFileSync(path.join(repository(name), 'README.md'), '# ' + name + '\n');
    git(name, 'add', '--', 'README.md');
    git(name, 'commit', '--no-gpg-sign', '-m', 'test: initialize package fixture');
    const bare = path.join(root, 'remotes', 'acceptance', name + '.git');
    fs.mkdirSync(path.dirname(bare), { recursive: true });
    run('git', ['init', '--bare', '--initial-branch=main', bare], root);
    run('git', ['--git-dir', bare, 'config', 'http.receivepack', 'true'], root);
    git(
      name,
      'remote',
      'add',
      'origin',
      'http://' + hostFor(name) + ':' + gitPort + '/acceptance/' + name + '.git',
    );
    git(name, 'push', '-u', 'origin', target);
  }
  projectApprove(
    'onboarding',
    cli('onboarding', [
      'project',
      'init',
      '--layout',
      'multi',
      '--scan-root',
      project,
      '--repositories',
      business.join(','),
      '--entry-hosts',
      'codex',
      '--store',
      'package-workflow',
    ]),
  );
  const configFile = path.join(workspace, 'repoctopus.yaml');
  const config = yaml.parse(fs.readFileSync(configFile, 'utf8'));
  assert.equal(config.repositories.length, names.length);
  assert(!Object.hasOwn(config, 'profiles'));
  if (!hostReview) {
    const skill = 'team-marker-review';
    const folder = path.join(workspace, '.agents', 'skills', skill);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, 'SKILL.md'),
      [
        '---',
        'name: ' + skill,
        'description: Independently check each repository marker during Verify.',
        '---',
        '# Team review',
        'Read the marker in each selected business repository. Compare the exact approved text including its trailing newline. Record each comparison independently.',
        '',
      ].join('\n'),
    );
    config.lifecycle = {
      skillBindings: {
        schemaVersion: 1,
        bindings: [{ id: skill, skill, target: 'evidence.verify', role: 'guidance', order: 20 }],
      },
    };
  }
  config.delivery = {
    checkpoint: {
      automatic: false,
      protectedBranches: ['main', 'master'],
      commitMessagePattern: '.+',
      quickChecks: {},
    },
    publication: { remote: 'origin' },
  };
  if (localOnly) {
    // An unrelated malformed spec belongs to the repository-wide CI check.
    const oldSpec = path.join(workspace, 'openspec', 'specs', 'unrelated-history');
    fs.mkdirSync(oldSpec, { recursive: true });
    fs.writeFileSync(path.join(oldSpec, 'spec.md'), '# Unrelated incomplete spec\n');
  }
  fs.writeFileSync(configFile, yaml.stringify(config));
  for (const name of names) {
    if (git(name, 'status', '--porcelain'))
      commit(name, 'test: configure package acceptance', ['.']);
  }
  for (const name of names) {
    git(name, 'switch', '-c', branch);
    if (!localOnly && (!deferPush || name === workspaceId))
      git(name, 'push', '-u', 'origin', branch);
  }
  if (unrelated) {
    for (const name of names)
      fs.writeFileSync(path.join(repository(name), 'local-notes.txt'), 'keep this draft');
  }
  if (localOnly) {
    for (const name of names) {
      git(name, 'update-index', '--assume-unchanged', 'README.md');
      fs.appendFileSync(path.join(repository(name), 'README.md'), 'unrelated hidden draft\n');
    }
    disableTransport();
  }
  const started = cli('run-start', [
    'run',
    'start',
    '--change',
    changeId,
    '--target',
    target,
    ...(localOnly ? [] : ['--isolation', isolation]),
    '--auto',
  ]);
  state.runId = started.runId;
  assert.equal(typeof state.runId, 'string');
  write('operator', state);
}

function check(name, desired) {
  return run(process.execPath, ['-e', plannedCheck(name, false)], repository(name), [desired]);
}
function markerDocuments(capability) {
  return {
    'proposal.md':
      '# Proposal\n\n## Why\n\nExercise the packaged Windows multi-repository workflow through local Archive.\n\n## What Changes\n\n- Add independent diagnostic markers to web-front and backend in the isolated acceptance branches.\n\n## Capabilities\n\n### New Capabilities\n\n- ' +
      capability +
      ': versioned acceptance markers used by the isolated Verify profile.\n\n## Impact\n\nTwo docs-only files in local experiment repositories. Keep the main branches unchanged. No production merges.\n',
    'design.md':
      '# Design\n\n## Context\n\nThree local experiment repositories use one newly initialized OpenSpec Store. Only web-front and backend need marker files.\n\n## Goals / Non-Goals\n\nVerify managed workflow behavior on the installed candidate. Keep changes on isolated branches.\n\n## Decisions\n\nUse autonomous TDD and ' +
      isolation +
      ' isolation. Each repository can be implemented and verified independently.\n',
    'tasks.md':
      '# Tasks\n\n## 1. Acceptance markers\n\n' +
      business
        .map(
          (name, i) =>
            '- [ ] 1.' +
            (i + 1) +
            ' Add the ' +
            name +
            ' acceptance marker.\n  **Acceptance:** ' +
            name +
            ' contains the exact approved marker followed by one newline.\n  **Requirements:** ' +
            capability +
            '#exact-markers\n',
        )
        .join('\n'),
    ['specs/' + capability + '/spec.md']:
      '# Acceptance markers\n\n## Purpose\n\nProvide machine-verifiable workflow acceptance markers in isolated repositories.\n\n## ADDED Requirements\n\n### Requirement: Exact markers\nEach selected repository MUST expose its approved diagnostic marker as exactly one line.\n\n#### Scenario: Evaluate acceptance markers\n- **WHEN** the Verify profile reads both selected repositories\n- **THEN** each marker file exactly matches the approved repository-specific line followed by a newline\n',
  };
}

function implementMarker(name) {
  const red = check(name, 1);
  const absolute = path.join(repository(name), markerPath);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, (subject ? subject.proposed(name) : markers[name]) + '\n');
  const green = check(name, 0);
  const regression = check(name, 0);
  if (workspaceReview && name === business[0]) git(name, 'add', '--', markerPath);
  const after = workspaceReview
    ? git(name, 'rev-parse', 'HEAD')
    : commit(name, 'docs: add isolated acceptance marker', [markerPath]);
  return { red, green, regression, after, absolute };
}

function inspectMarkers(records) {
  return business.map((name) => {
    const entry = records.findLast((record) => record.repository === name);
    assert.equal(git(name, 'rev-parse', 'HEAD'), entry.after);
    const pending = git(name, 'status', '--porcelain', '--untracked-files=all');
    if (workspaceReview) {
      assert.equal(entry.before, entry.after);
      assert(pending.includes((name === business[0] ? 'A  ' : '?? ') + markerPath));
    } else {
      assert.equal(git(name, 'diff', '--name-only', entry.before, entry.after), markerPath);
      assert.equal(git(name, 'diff', '--check', entry.before, entry.after), '');
      assert(pending === '' || (unrelated && pending === '?? local-notes.txt'));
    }
    const content = fs.readFileSync(path.join(repository(name), markerPath), 'utf8');
    assert(content.startsWith(markers[name] + '\n'));
    assert.equal(content, markers[name] + '\n');
    return { name, head: entry.after };
  });
}

const records = (name) =>
  fs.existsSync(path.join(evidence, name))
    ? fs
        .readFileSync(path.join(evidence, name), 'utf8')
        .trim()
        .split(/\r?\n/u)
        .filter(Boolean)
        .map(JSON.parse)
    : [];
function recordsAtTrajectory() {
  return fs
    .readFileSync(
      path.join(workspace, '.repoctopus', 'runs', state.runId, 'trajectory.jsonl'),
      'utf8',
    )
    .trim()
    .split(/\r?\n/u)
    .map(JSON.parse);
}
function inspectPacket(claim) {
  assert(claim.executionAcquired);
  const layers = claim.context.layers.filter((layer) =>
    ['action-skill', 'augmentation-skill'].includes(layer.kind),
  );
  assert(layers.some((layer) => layer.kind === 'action-skill'));
  for (const layer of layers) assert(layer.content.trim().length > 60);
  const kind = claim.context.kind;
  if (kind === 'evidence.verify')
    assert(layers.some((layer) => layer.source === 'repoctopus-verify-change'));
  log('skills.jsonl', {
    kind,
    invocation: claim.hostStep.resultTemplate.action,
    layers: layers.map((layer) => ({ source: layer.source, digest: layer.digest })),
  });
}
function implementTasks() {
  for (const name of business) {
    const before = git(name, 'rev-parse', 'HEAD');
    const { after, red, green, regression } = implementMarker(name);
    log('package-executions.jsonl', {
      repository: name,
      before,
      after,
      red: red.status,
      green: green.status,
      regression: regression.status,
    });
  }
}

function startTasks() {
  const { hostStep, changeLifecycle } = read('run-start').result;
  assert.equal(changeLifecycle.protocol, 'tasks-v1');
  assert.equal(hostStep.kind, 'shape');
  assert(!hostStep.inputSchema);
  assert.equal(hostStep.schema, 'spec-driven');
  if (hostStep.createSpecArgv) assert(!hostStep.createSpecArgv.includes('--mode')); // 1.3 baseline
  assert(!Object.hasOwn(hostStep.resultTemplate, 'specBehaviorChanged'));
  const created = read('run-start').result.specification;
  assert.equal(created.schemaName, hostStep.schema);
  assert.deepEqual(created.artifacts.map(({ id }) => id).sort(), [
    'design',
    'proposal',
    'specs',
    'tasks',
  ]);
  const directory = path.join(workspace, 'openspec', 'changes', changeId);
  const capability = changeId + '-markers';
  const draft = subject ? subject.documents(capability) : markerDocuments(capability);
  // Exercise the same four artifacts for a repair with plain OpenSpec checkboxes.
  if (hostReview && !subject) {
    draft['design.md'] =
      '# Design\n\n## Decisions\nRestore the exact marker in each business repository. Keep the public interface unchanged.\n';
    draft['tasks.md'] =
      '# Tasks\n\n## 1. Restore markers\n\n' +
      business
        .map(
          (name, i) =>
            '- [ ] 1.' +
            (i + 1) +
            ' Restore the ' +
            name +
            ' marker and verify the exact line including its trailing newline.\n',
        )
        .join('');
  }
  for (const [file, text] of Object.entries(draft)) {
    const destination = path.join(directory, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, text);
  }
  if (!workspaceReview)
    commit(workspaceId, 'docs: define isolated workflow acceptance', ['openspec']);
  usesRoles = 'repositories' in hostStep.resultTemplate;
  const shape = {
    ...hostStep.resultTemplate,
    // Preserve older package inputs for offline comparisons.
    isolation,
    ...('writeScopes' in hostStep.resultTemplate
      ? { writeScopes: business.map((repositoryId) => ({ repositoryId, paths: [markerPath] })) }
      : {
          repositories: business.map((repositoryId) => ({ repositoryId, role: 'implementation' })),
        }),
    constraints: [subject?.request ?? '仅修复两个仓库的标记文件，保持现有接口。'],
  };
  const proposed = follow(
    hostStep.argv,
    '--shape-file',
    write(hostReview ? 'shape' : '范围 确认', shape),
  ).result;
  assert.equal(proposed.hostStep.kind, 'decision');
  let { decision } = proposed;
  if (archiveProbe === 'shape') {
    assert(usesRoles && !('writeScopes' in hostStep.resultTemplate));
    fs.appendFileSync(
      path.join(directory, 'design.md'),
      '\nPreserve the existing API for all clients.\n',
    );
    commit(workspaceId, 'docs: revise before reply', ['openspec']);
    const original = decision;
    const respond = (name, choice, ok) =>
      cli(
        name,
        [
          'run',
          'decide',
          '--run',
          state.runId,
          '--response-file',
          write(name + '-reply', {
            ...original.responseTemplate,
            decision: choice,
            interaction: {
              channel: 'conversation',
              authorization: 'delegated',
              reference: 'Fixture requested changes',
            },
          }),
        ],
        ok,
      );
    const refused = respond('changed', 'approve', false);
    assert.equal(refused.diagnostics[0].code, 'runtime.shape-changed');
    assert.equal(respond('revise', 'revise', true).result.hostStep.kind, 'shape');
    const retry = refused.result.hostStep.argv.slice(1).filter((x) => x !== '--json');
    if (retry.includes('--workspace')) retry.splice(retry.indexOf('--workspace'), 2);
    retry[retry.indexOf('--shape-file') + 1] = file('shape');
    decision = cli('resubmitted', retry).result.decision;
    assert.notEqual(decision.responseTemplate.proposalHash, original.responseTemplate.proposalHash);
    respond('superseded', 'approve', false);
  }
  assert(!proposed.hostStep.inputSchema);
  assert(!decision.materials);
  assert.match(proposed.hostStep.instruction, /wait for (?:the|a) real reply/i);
  assert.equal(decision.decisionKind, 'specification-shape');
  if (hostReview && !subject)
    assert.match(decision.presentation.messageMarkdown, /Restore the exact marker/);
  assert(decision.presentation.messageMarkdown.trim());
  if (localOnly) fs.appendFileSync(path.join(directory, 'design.md'), '\n');
  const approved = follow(
    decision.commands.submit,
    '--response-file',
    write('decision-response', {
      ...decision.responseTemplate,
      decision: 'approve',
      interaction: {
        channel: 'conversation',
        authorization: 'delegated',
        reference: 'Isolated automated package acceptance fixture',
      },
    }),
  ).result;
  if (localOnly)
    fs.appendFileSync(
      path.join(workspace, 'repoctopus.yaml'),
      '\n# Unrelated formatting while building\n',
    );
  assert.equal(approved.hostStep.kind, 'candidate');
  assert(!approved.hostStep.inputSchema);
  assert.deepEqual(approved.hostStep.resultTemplate.checks, []);
  assert.equal(approved.changeLifecycle.phase, 'build');
  assert(!approved.changeLifecycle.buildProtocol);
  log('decisions.jsonl', {
    kind: decision.decisionKind,
    requestId: decision.requestId,
  });
  write('cold-before', {
    runId: state.runId,
    phase: 'build',
    argv: approved.hostStep.argv,
    template: approved.hostStep.resultTemplate,
  });
  subject?.build(approved.hostStep, decision.presentation.messageMarkdown);
  if (archiveProbe === 'upstream') {
    // A separate checkout publishes an unrelated commit while our run is in Build.
    for (const name of names) {
      const peer = path.join(root, 'peer-' + name);
      const bare = path.join(root, 'remotes', 'acceptance', name + '.git');
      const head = git(name, 'rev-parse', 'HEAD');
      const before = git(name, 'rev-parse', 'origin/main');
      run('git', ['clone', '--no-local', bare, peer], root);
      fs.writeFileSync(path.join(peer, 'peer.txt'), 'unrelated change\n');
      run('git', ['add', 'peer.txt'], peer);
      run(
        'git',
        [
          '-c',
          'user.name=Peer',
          '-c',
          'user.email=peer@example.invalid',
          'commit',
          '--no-gpg-sign',
          '-m',
          'peer change',
        ],
        peer,
      );
      run('git', ['push', 'origin', 'main'], peer);
      git(name, 'fetch', 'origin', 'main');
      const after = git(name, 'rev-parse', 'origin/main');
      assert.notEqual(before, after);
      assert.equal(git(name, 'rev-parse', 'HEAD'), head);
      log('upstream.jsonl', { name, before, after });
    }
  }
  implementTasks();
}

function fillCandidate(template) {
  assert(!template.candidate);
  const inspected = inspectMarkers(records('package-executions.jsonl'));
  assert.deepEqual(
    inspected.map((x) => x.name),
    business,
  );
  return {
    ...template,
    summary: subject?.summary() ?? '两个仓库均已修正标记',
    checks: hostReview
      ? []
      : inspected.map(({ name, head }, i) => {
          return {
            covers: [i + 1],
            name: name + '-marker-regression',
            result: 'passed',
            note: name + '/' + markerPath + ' matches approved contents at ' + head,
          };
        }),
  };
}
function withUnrelatedCommandUpdate(submit) {
  const installed = path.join(root, 'installation', 'node_modules', 'repoctopus');
  assert.equal(fs.realpathSync(packageRoot), fs.realpathSync(installed));
  const file = path.join(installed, 'plugins', 'command', 'consistency-contributor.ts');
  assert.equal(fs.realpathSync(file), file);
  const before = fs.readFileSync(file);
  try {
    fs.appendFileSync(file, '\n// Simulated unrelated command update.\n');
    const result = submit();
    assert(!recordsAtTrajectory().some((event) => event.type === 'composition.changed'));
    return result;
  } finally {
    fs.writeFileSync(file, before);
  }
}

function performWork(view, kind, review) {
  const claim = view.executionAcquired
    ? view
    : pull(
        'next',
        '--auto',
        '--runner',
        'package-fixture-host',
        '--host-capabilities',
        view.hostStep.capabilities.join(','),
      ).result;
  assert.equal(claim.context.kind, kind);
  assert(!claim.packet && !claim.invocation && !claim.hostStep.inputSchema);
  inspectPacket(claim);
  assert.equal(claim.hostStep.kind, 'outcome');
  const { structured, message } = review(claim);
  assert(claim.hostStep.resultTemplate.action);
  const report = {
    ...claim.hostStep.resultTemplate,
    ...structured,
    status: 'succeeded',
    ...(Object.hasOwn(claim.hostStep.resultTemplate, 'skillsRead') ? { skillsRead: true } : {}),
    summary: message,
  };
  assert(!Object.hasOwn(report, 'inputDigest'));
  const send = () =>
    follow(claim.hostStep.argv, '--task-result', write('report-' + kind, report)).result;
  return kind === 'evidence.verify' && !hostReview ? withUnrelatedCommandUpdate(send) : send();
}
function verifyTasks(view) {
  const verified = performWork(view, 'evidence.verify', (claim) => {
    const { candidate, reviewScope } = claim.context;
    if (usesRoles) {
      assert(Array.isArray(reviewScope.constraints));
      for (const name of names) {
        const entry = reviewScope.repositories.find((r) => r.repositoryId === name);
        assert.equal(entry.role, business.includes(name) ? 'implementation' : 'requirements');
        assert.match(entry.base, /^[a-f0-9]{40,64}$/);
        assert(entry.branch);
      }
    }
    const structured = claim.hostStep.resultTemplate;
    if (!hostReview) {
      const method = claim.context.layers.find(
        (layer) => layer.kind === 'augmentation-skill' && layer.source === 'team-marker-review',
      );
      assert(method?.content.includes('including its trailing newline'));
      for (const name of business)
        run(process.execPath, ['-e', plannedCheck(name, true)], repository(name));
    }
    const inspected = inspectMarkers(records('package-executions.jsonl'));
    // The same Eval host also runs older packages with a commit-bound handoff.
    for (const { name, head } of inspected) {
      if (candidate.commits)
        assert.equal(candidate.commits.find((c) => c.repositoryId === name)?.head, head);
      else
        assert(reviewScope.repositories.some((r) => r.repositoryId === name && r.base && r.branch));
    }
    if (subject)
      subject.review(
        structured,
        business.map((name) => fs.readFileSync(path.join(repository(name), markerPath), 'utf8')),
      );
    assert.equal(structured.entries.length, business.length);
    for (const [i, item] of structured.entries.entries()) {
      if (hostReview) assert.deepEqual(candidate.checks, []);
      item.reason =
        subject?.reason(i) ??
        'Inspected the marker in ' + inspected[i].name + ' at ' + inspected[i].head;
      item.status = 'passed';
    }
    write('review', { inspected, structured });
    return {
      structured,
      message: '逐项核对两个仓库的提交、文件范围、内容与回归结果。',
    };
  });
  assert.equal(verified.hostStep.kind, 'archive', JSON.stringify(verified.hostStep));
  return verified.hostStep.argv;
}

// Use real CLI corrections. Do not touch the persisted Run or re-claim its action.
function repairReview(view) {
  const { argv, resultTemplate } = view.hostStep;
  const entries = resultTemplate.entries.map((e) => ({
    ...e,
    status: 'passed',
    reason: 'Reviewed the fixture marker.',
  }));
  const file = write('review-correction', {});
  const submit = (body, ok = true) => {
    write('review-correction', { ...resultTemplate, summary: 'Local repair exercise', ...body });
    return cli(
      'probe-' + Date.now(),
      argv
        .slice(1)
        .filter((a) => a !== '--json')
        .map((a) => (a === 'result.json' ? file : a)),
      ok,
    ).result;
  };
  for (const invalid of [entries.slice(1), [entries[0], entries[0]]]) {
    const result = submit({ status: 'succeeded', entries: invalid }, false);
    assert.equal(result.status, 'needs-correction');
    assert(result.hostStep.argv.includes(file));
  }
  const reference = submit({
    status: 'succeeded',
    entries: [entries[0], { criterion: 2, status: 'passed', evidenceRef: 'absent' }],
  });
  assert.equal(reference.status, 'needs-correction');
  assert(reference.hostStep.argv.includes(file));
  const back = submit({
    status: 'failed',
    entries: [{ criterion: 2, status: 'failed', reason: 'Recheck the backend marker.' }],
  });
  assert.equal(back.hostStep.currentTask.taskId, '1.2');
  const tasks = JSON.parse(
    fs.readFileSync(path.join(workspace, '.repoctopus', 'runs', state.runId, 'run.json'), 'utf8'),
  ).changeLifecycle.tasks;
  write('repair', {
    completed: tasks.filter((t) => t.status === 'completed').length,
    reopened: tasks.filter((t) => t.status === 'pending').length,
    preserved: tasks[0].status === 'completed' && !!tasks[0].completion,
  });
  assert.equal(tasks[0].status, 'completed');
  assert.equal(tasks[1].status, 'pending');
  return follow(
    back.hostStep.argv,
    '--candidate-file',
    write('rechecked', fillCandidate(back.hostStep.resultTemplate)),
  ).result;
}

function resumeTasks() {
  const template = read('cold-before').template;
  if (unrelated) git(workspaceId, 'add', '--', 'local-notes.txt');
  const candidate = fillCandidate(template);
  const { argv } = read('cold-before');
  const { version } = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  const extra =
    version.startsWith('1.3.') && !argv.includes('--runner')
      ? ['--runner', env.REPOCTOPUS_RUNNER, '--host-capabilities', env.REPOCTOPUS_HOST_CAPABILITIES]
      : [];
  const submitted = follow(
    argv,
    '--candidate-file',
    write(hostReview ? 'candidate' : '候选 结果', candidate),
    extra,
  ).result;
  assert(submitted.executionAcquired, 'Candidate recommendation did not acquire Verify');
  return verifyTasks(archiveProbe === 'repair' ? repairReview(submitted) : submitted);
}

function archiveLocally(argv) {
  assert.deepEqual(argv.slice(1), ['run', 'archive', '--run', state.runId, '--json']);
  const before = names.map((name) => git(name, 'rev-parse', 'HEAD'));
  if (archiveProbe === 'offline') disableTransport();
  if (deferPush)
    for (const name of business)
      assert.equal(git(name, 'ls-remote', '--heads', 'origin', 'refs/heads/' + branch), '');

  if (workspaceReview && !hostReview) {
    const dir = path.join(env.USERPROFILE, '.repoctopus');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'preferences.json'), JSON.stringify({ git: 'push' }));
  }
  const view = pull(
    'archive',
    '--agent-host',
    'codex',
    '--token-usage-file',
    write('archive-token-usage', {
      schemaVersion: 1,
      runId: state.runId,
      coverage: 'complete',
      ...(subject?.usage() ?? { inputTokens: 35, outputTokens: 12 }),
    }),
  ).result;
  assert.equal(view.state.status, 'completed');
  assert.equal(view.hostStep.gitDelivery.status, 'separate');
  assert.equal(view.hostStep.gitDelivery.repositories.length, names.length);
  assert.equal(view.hostStep.gitDelivery.repositories.filter((r) => r.workspace).length, 1);
  assert(!view.hostStep.branchHandoff);
  assert(
    fs.existsSync(
      path.join(
        workspace,
        'openspec',
        'changes',
        'archive',
        view.hostStep.archive.archiveId,
        'proposal.md',
      ),
    ),
  );
  assert(
    fs.existsSync(path.join(workspace, 'openspec', 'specs', changeId + '-markers', 'spec.md')),
  );
  assert(!fs.existsSync(path.join(workspace, 'openspec', 'changes', changeId)));
  assert.deepEqual(
    names.map((name) => git(name, 'rev-parse', 'HEAD')),
    before,
  );
  if (unrelated)
    for (const name of names)
      assert.equal(
        fs.readFileSync(path.join(repository(name), 'local-notes.txt'), 'utf8'),
        'keep this draft',
      );
  if (localOnly)
    assert.equal(
      fs.readFileSync(path.join(workspace, 'openspec/specs/unrelated-history/spec.md'), 'utf8'),
      '# Unrelated incomplete spec\n',
    );
  if (localOnly) {
    for (const name of names) {
      assert.match(
        fs.readFileSync(path.join(repository(name), 'README.md'), 'utf8'),
        /unrelated hidden draft/,
      );
      assert.match(git(name, 'ls-files', '-v', 'README.md'), /^h /);
    }
  }
  if (unrelated)
    assert.equal(git(workspaceId, 'diff', '--cached', '--name-only'), 'local-notes.txt');
  const replay = pull('archive').result.hostStep;
  if ('replay' in view.hostStep.gitDelivery) {
    assert.equal(view.hostStep.gitDelivery.replay, false);
    assert.equal(replay.gitDelivery.replay, true);
    assert.equal(replay.gitDelivery.default, 'manual');
    assert.deepEqual(replay.archive, view.hostStep.archive);
    if (workspaceReview) {
      const mode = hostReview ? 'manual' : 'push';
      assert.equal(view.hostStep.gitDelivery.default, mode);
      assert(view.hostStep.gitDelivery.repositories.every((repo) => repo.action === mode));
      inspectMarkers(records('package-executions.jsonl'));
    }
  } else assert.deepEqual(replay, view.hostStep);
  return view;
}

function finishComparison() {
  const first = read('first-driver');
  const before = read('cold-before');
  assert.equal(before.phase, 'build');
  assert.notEqual(process.pid, first.pid);
  assert.equal(first.runId, state.runId);
  assert.equal(before.runId, state.runId);
  write('cold-recovery', { before, firstPID: first.pid, secondPID: process.pid, packageRoot });
  const scenario = comparison;
  const terminal = archiveLocally(resumeTasks());
  assert.equal(terminal.state.runId, state.runId);
  assert.equal(terminal.hostStep.kind, 'done');
  const teamChecks = records('verify-commands.jsonl')
    .map((item) => item.repository)
    .sort();
  assert.deepEqual(teamChecks, hostReview ? [] : [...business].sort());
  const trajectory = recordsAtTrajectory();
  const transitions = trajectory
    .map((event) => event.data.changeLifecycleTransition?.transitionId)
    .filter(Boolean);
  const count = (id) => transitions.filter((transition) => transition === id).length;
  assert.equal(count('archive.completed'), 1);
  assert.equal(count('tasks-reviewed'), 1);
  write('transitions', transitions);
  write('terminal', { runId: state.runId, status: terminal.state.status });
  const measurement = measureWorkflow(records('commands.jsonl'));
  assert.equal(
    measurement.cliCalls,
    archiveProbe === 'repair' ? 11 : archiveProbe === 'shape' ? 10 : 6,
  );
  assert.equal(measurement.throughLocalArchive, true);
  if (measurement)
    assert.equal(measurement.failedCliCalls, ['repair', 'shape'].includes(archiveProbe) ? 2 : 0);
  const archiveHostClaims = trajectory.filter(
    (event) => event.type === 'work.claimed' && event.data.workId?.startsWith('archive:'),
  ).length;
  assert.equal(archiveHostClaims, 0);
  write('comparison', {
    scenario,
    runId: state.runId,
    finalStatus: terminal.state.status,
    checks: [
      scenario,
      'cold-recovery',
      hostReview ? 'host-review' : 'team-verify-skill',
      'local-archive',
    ].map((id) => ({ id, status: 'passed' })),
    archiveMetrics: trajectory.find(
      (event) => event.data.changeLifecycleTransition?.transitionId === 'archive.completed',
    )?.data.observation.archiveMetrics,
    archiveHostClaims,
    ...(measurement ? { measurement } : {}),
    ...(exists('response-bytes') ? { responseBytes: read('response-bytes') } : {}),
  });
}
if (localOnly && mode !== 'first') disableTransport();
if (mode === 'first') {
  initialize();
  write('first-driver', { pid: process.pid, runId: state.runId });
  startTasks();
} else {
  assert.equal(mode, 'finish');
  finishComparison();
}
