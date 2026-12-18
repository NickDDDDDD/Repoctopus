import { measureWorkflow } from './measure-package-workflow.mjs';
import { recoverDesignRevision } from './design-upgrade-acceptance.mjs';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import { URL } from 'node:url';

const [manifestPath, mode] = process.argv.slice(2);
const fixture = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const { root, evidence, gitPort, apiPort } = fixture;
const packageRoot =
  mode === 'finish'
    ? (fixture.candidateRoot ?? fixture.resumeRoot ?? fixture.packageRoot)
    : fixture.packageRoot;
const hotfix = fixture.hotfix === true;
// Optional package probes keep the normal six-call comparison fixture unchanged.
const archiveProbe = fixture.tasks ? process.env.REPOCTOPUS_WORKFLOW_E2E_ARCHIVE : undefined;
const deferPush = archiveProbe === 'unpublished';
const unrelated = archiveProbe === 'offline';
const gitPublication = fixture.gitPublication === true;
const yaml = createRequire(path.join(packageRoot, 'package.json'))('yaml');
const upgrade = Boolean(fixture.releaseRoot);
const isolation = fixture.worktree
  ? 'worktree'
  : unrelated || (upgrade && process.env.REPOCTOPUS_UPGRADE_ISOLATION === 'current')
    ? 'current'
    : 'branch';
let entry = path.join(packageRoot, 'bin', 'repoctopus.js');
const supervisor = path.join(import.meta.dirname, 'package-e2e-command.mjs');
const primary = path.join(root, 'project');
let project = primary;
const workspaceId = 'workspace';
let workspace = path.join(project, workspaceId);
const driftScenario = process.env.REPOCTOPUS_WORKFLOW_E2E_DRIFT;
const externalArchive = process.env.REPOCTOPUS_EXTERNAL_ARCHIVE === '1';
assert(
  [
    undefined,
    'readonly-sync',
    'external-commit',
    'future-backend',
    'read-input',
    'active-read-input',
    'completed-read-input',
  ].includes(driftScenario),
);
const readConsumer =
  driftScenario === 'completed-read-input'
    ? 'web-front'
    : ['read-input', 'active-read-input'].includes(driftScenario)
      ? 'backend'
      : null;
const observer =
  readConsumer || driftScenario === 'readonly-sync'
    ? 'web-plugins'
    : driftScenario === 'external-commit'
      ? 'backend'
      : null;
const business = ['web-front', observer === 'backend' ? 'framework' : 'backend'];
const participants = observer ? [...business, observer] : business;
const expectedDecisions = [
  'specification-open',
  ...(hotfix ? [] : ['specification-design']),
  ...(readConsumer ? ['build-plan-risk'] : []),
];
const names = [workspaceId, ...participants];
// The Run ID derives from workspace and change. Isolate repeated runs on shared OTLP sinks.
const comparison = fixture.tasks
  ? hotfix
    ? 'tasks-hotfix'
    : 'tasks-full'
  : fixture.recover
    ? 'recover-' + fixture.recover
    : null;
const changeId = comparison
  ? comparison + '-' + createHash('sha256').update(root).digest('hex').slice(0, 8)
  : 'verify-package-workflow';
const branch = (gitPublication ? 'TempBranch_' : 'change/') + changeId;
const target = 'main';
const remoteHost = 'github-fixture.localhost';
const hostFor = (name) =>
  name === workspaceId || upgrade || fixture.resumeRoot ? remoteHost : 'business-fixture.localhost';
const subject =
  fixture.tasks && process.env.REPOCTOPUS_EVAL_SUBJECT
    ? (await import('../eval/subject.mjs')).subject(process.env.REPOCTOPUS_EVAL_SUBJECT, {
        root,
        evidence,
        packageRoot,
      })
    : null;
const markerPath = subject ? 'src/settings.js' : 'docs/acceptance.txt';
const externalPath = 'external-team.txt';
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
  REPOCTOPUS_DESKTOP_OTLP_MODE: 'removed',
  ...(fixture.archiveRoot || upgrade || fixture.resumeRoot
    ? { REPOCTOPUS_GITHUB_TOKEN: 'local-fixture-only' }
    : {}),
};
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
const hash = (value) => 'sha256:' + createHash('sha256').update(value).digest('hex');
const state = exists('operator') ? read('operator') : {};
if (fixture.worktree && mode === 'finish') {
  workspace = state.workspace;
  project = path.dirname(workspace);
}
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

const git = (name, ...argv) =>
  run(
    'git',
    argv,
    fixture.worktree && !fs.existsSync(repository(name))
      ? path.join(primary, name)
      : repository(name),
  ).stdout.trim();
let interruptSubmission = false;
function cli(label, argv, expectOk = true) {
  if (interruptSubmission && argv[1] === 'work-outcome') {
    interruptSubmission = false;
    run(
      process.execPath,
      [
        '--import',
        new URL('./interrupt-design-submission.mjs', import.meta.url).href,
        entry,
        ...argv,
        '--workspace',
        workspace,
        '--json',
      ],
      workspace,
      [86],
    );
    return;
  }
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
const status = () => pull('status').result;
const lifecycle = (view) => view.state.changeLifecycle;
function commit(name, title, files) {
  git(name, 'add', '--', ...files);
  git(name, 'commit', '--no-gpg-sign', '-m', title);
  if (!deferPush || name === workspaceId || !files.includes(markerPath)) git(name, 'push');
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
      participants.join(','),
      '--entry-hosts',
      'codex',
      '--store',
      'package-workflow',
    ]),
  );
  const configFile = path.join(workspace, 'repoctopus.yaml');
  const config = yaml.parse(fs.readFileSync(configFile, 'utf8'));
  assert.equal(config.repositories.length, names.length);
  if (fixture.tasks) {
    assert(!Object.hasOwn(config, 'profiles'));
    if (!fixture.hostReview) {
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
  } else if (!fixture.hostReview) {
    // Historical fixture, including released packages that predate Tasks.
    const profile = {
      id: 'verify',
      nodes: business.map((name, index) => ({
        id: name + '-marker',
        repository: name,
        type: 'command',
        dependsOn: [],
        required: true,
        covers: ['task:1.' + (index + 1)],
        executable: process.execPath,
        args: ['-e', plannedCheck(name, true)],
        cwd: '.',
        timeoutMs: 30_000,
        cache: true,
        cacheTtlMs: 3_600_000,
        inputs: {
          schemaVersion: 1,
          repositories: [{ repository: name, files: [markerPath], outputs: [] }],
          git: 'none',
          env: [],
          taskCheckboxes: 'ignore',
        },
      })),
    };

    config.profiles = [profile];
  } else if (!config.profiles?.length) {
    config.profiles = [
      {
        id: 'verify',
        nodes: [
          {
            id: 'host-review',
            type: 'host-review',
            repository: workspaceId,
            covers: ['*'],
            required: true,
          },
        ],
      },
    ];
  }
  config.delivery = {
    checkpoint: {
      automatic: false,
      protectedBranches: ['main', 'master'],
      commitMessagePattern: '.+',
      quickChecks: {},
    },
    publication:
      !fixture.archiveRoot && !upgrade && !fixture.resumeRoot
        ? {
            remote: 'origin',
            ...(gitPublication ? { archiveBranchPrefix: 'TempBranch_repoctopus-archive-' } : {}),
          }
        : gitPublication
          ? {
              remote: 'origin',
              provider: 'git',
              archiveBranchPrefix: 'TempBranch_repoctopus-archive-',
            }
          : {
              remote: 'origin',
              provider: 'github',
              githubApiBaseUrl: 'https://127.0.0.1:' + apiPort + '/api',
              mrTitleTemplate: '[Package test] {{changeId}}',
              mrBodyTemplate: '{{verificationReport}}',
              apiCredential: { provider: 'environment', variable: 'REPOCTOPUS_GITHUB_TOKEN' },
            },
  };
  fs.writeFileSync(configFile, yaml.stringify(config));
  for (const name of names) {
    if (git(name, 'status', '--porcelain'))
      commit(name, 'test: configure package acceptance', ['.']);
  }
  if (fixture.worktree) {
    const prepared = cli('managed-prepare', [
      'worktree',
      'prepare',
      '--change',
      changeId,
      '--branch',
      branch,
    ]).result;
    state.workspace = workspace = prepared.workspace;
    project = path.dirname(workspace);
    assert.equal(prepared.checkouts.length, names.length);
  }
  for (const name of names) {
    if (!fixture.worktree) git(name, 'switch', '-c', branch);
    if (!deferPush || name === workspaceId) git(name, 'push', '-u', 'origin', branch);
  }
  if (unrelated) {
    for (const name of names)
      fs.writeFileSync(path.join(repository(name), 'local-notes.txt'), 'keep this draft');
  }
  const started = cli('run-start', [
    'run',
    'start',
    // Released 1.2 packages already use the legacy flow and predate --protocol.
    ...(!fixture.tasks &&
    !fixture.recover &&
    fs.existsSync(path.join(packageRoot, 'domains', 'change-lifecycle', 'task-flow.ts'))
      ? ['--protocol', 'legacy']
      : []),
    '--change',
    changeId,
    '--target',
    target,
    ...(fixture.worktree ? ['--isolation', 'worktree'] : []),
    ...(hotfix && !fixture.tasks
      ? ['--mode', 'hotfix', '--isolation', 'branch']
      : fixture.tasks
        ? ['--isolation', isolation, '--auto']
        : ['--execution-mode', 'autonomous', '--tdd-mode', 'tdd']),
  ]);
  state.runId = started.runId;
  assert.equal(typeof state.runId, 'string');
  write('operator', state);
}

function claimCurrent(view = status()) {
  const l = view.state?.changeLifecycle ?? view.changeLifecycle;
  assert(l.currentWork, 'No current Work');
  const key = 'claim-' + l.checkEpoch + '-' + l.currentWork.kind;
  let claim;
  if (exists(key)) claim = read(key).result;
  else {
    claim = cli(key, [
      'run',
      'work-claim',
      '--run',
      state.runId,
      '--runner',
      'package-fixture-host',
      '--adapter',
      'manual',
      '--attempt',
      '1',
      '--host-capabilities',
      [
        ...new Set([
          ...l.currentWork.capabilities,
          'build.autonomous',
          'evidence.write',
          'git.publish',
          'process.execute',
          'repository.read',
          'repository.write',
          'specification.read',
          'specification.write',
        ]),
      ].join(','),
    ]).result;
  }
  state.claim = key;
  write('operator', state);
  assert(
    claim.executionAcquired === true && claim.packet && claim.invocation,
    JSON.stringify(Object.keys(claim)),
  );
  return claim;
}
function check(name, desired) {
  return run(process.execPath, ['-e', plannedCheck(name, false)], repository(name), [desired]);
}
function inputFor(claim) {
  if (claim.context) return claim.context;
  const layer = claim.packet.context.layers.find((x) => x.kind === 'change-inputs');
  return JSON.parse(layer.content);
}
function submit(claim, structured, message, outcomeStatus = 'succeeded', submission = '1') {
  const i = claim.invocation;
  const layers = claim.packet.context.layers.filter((x) =>
    ['action-skill', 'augmentation-skill'].includes(x.kind),
  );
  assert(layers.every((x) => typeof x.content === 'string'));
  const filename = structured
    ? write('result-' + i.invocationId.replaceAll(':', '-'), structured)
    : null;
  return pull(
    'work-outcome',
    '--submission-id',
    i.invocationId + ':' + submission,
    '--invocation-id',
    i.invocationId,
    '--host-id',
    i.host.id,
    '--packet-digest',
    claim.packet.identity.packetDigest,
    '--status',
    outcomeStatus,
    '--summary',
    message,
    '--consumed-layers',
    layers.map((x) => x.digest).join(','),
    ...(filename ? ['--result-file', filename] : []),
    ...(comparison && mode === 'finish' ? ['--auto'] : []),
  );
}
function markerDocuments(capability) {
  return {
    'proposal.md':
      '# Proposal\n\n## Why\n\nExercise the packaged Windows multi-repository workflow through isolated Git publication and a local GitHub-compatible API.\n\n## What Changes\n\n- Add independent diagnostic markers to web-front and backend in the isolated acceptance branches.\n\n## Capabilities\n\n### New Capabilities\n\n- ' +
      capability +
      ': versioned acceptance markers used by the isolated Verify profile.\n\n## Impact\n\nTwo docs-only files in local experiment repositories. Hand off three Git branches for manual review against the isolated acceptance baseline. No production merges.\n',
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
  const after = commit(name, 'docs: add isolated acceptance marker', [markerPath]);
  return { red, green, regression, after, absolute };
}

function inspectMarkers(records) {
  return business.map((name) => {
    const entry = records.findLast((record) => record.repository === name);
    assert.equal(git(name, 'rev-parse', 'HEAD'), entry.after);
    assert.equal(git(name, 'diff', '--name-only', entry.before, entry.after), markerPath);
    assert.equal(git(name, 'diff', '--check', entry.before, entry.after), '');
    const pending = git(name, 'status', '--porcelain');
    assert(pending === '' || (unrelated && pending === '?? local-notes.txt'));
    const content = fs.readFileSync(path.join(repository(name), markerPath), 'utf8');
    assert(content.startsWith(markers[name] + '\n'));
    assert.equal(content, markers[name] + '\n');
    return { name, head: entry.after, digest: hash(content) };
  });
}

function reviewArchive(input, kind) {
  const archive = input.archiveDeliveryInput;
  assert(archive && archive.changeId === changeId);
  assert.equal(archive.changeBranch.targetBranch, target);
  assert.deepEqual(
    archive.businessDeliveries.map((delivery) => delivery.repositoryId).sort(),
    [...business].sort(),
  );
  assert(
    archive.businessDeliveries.every(
      (delivery) => delivery.sourceBranch === branch && delivery.targetBranch === target,
    ),
  );
  const externalClose = externalArchive && kind === 'specification.close';
  assert.equal(
    archive.changeBranch.remoteOid,
    git(workspaceId, 'rev-parse', externalClose ? 'HEAD^' : 'HEAD'),
  );
  for (const name of names) assert.equal(git(name, 'status', '--porcelain'), '');
  return kind === 'specification.close'
    ? 'Reviewed the accepted Verify evidence and current Archive packet. The Provider may close the approved Change in the isolated checkout using the frozen publication coordinates.'
    : 'Reviewed the executed specification Closure and the published source OIDs. Verify both business heads and the archived specification head. Hand off the approved branches for manual review.';
}

function commitTaskProgress() {
  const task = 'openspec/changes/' + changeId + '/tasks.md';
  if (git(workspaceId, 'diff', '--name-only') === task) {
    const normalize = (text) =>
      text
        .trim()
        .replaceAll('\r\n', '\n')
        .replace(/^(\s*-\s*)\[[xX ]\]/gmu, '$1[ ]');
    assert.equal(
      normalize(git(workspaceId, 'show', 'HEAD:' + task)),
      normalize(fs.readFileSync(path.join(workspace, task), 'utf8')),
    );
    commit(workspaceId, 'docs: record task completion', [task]);
  }
}

function archiveIntent() {
  const oid = git(workspaceId, 'rev-parse', 'HEAD');
  return {
    schemaVersion: 3,
    changeId,
    changeBranch: {
      repositoryId: workspaceId,
      remoteIdentity: remoteHost + '/acceptance/' + workspaceId,
      sourceBranch: branch,
      targetBranch: target,
      remoteOid: oid,
    },
    businessDeliveries: business.map((repositoryId) => ({
      deliveryId: repositoryId,
      repositoryId,
      sourceBranch: branch,
      targetBranch: target,
      commitMessage: 'docs: acceptance marker',
      ...(fixture.archiveRoot ? { actions: ['push', 'merge_request'] } : {}),
    })),
    businessSplitReason: {
      kind: 'multi_repository',
      summary: 'Independent markers in two repositories.',
    },
  };
}

function build(claim) {
  const input = inputFor(claim);
  const l = lifecycle(status());
  const kind = l.currentWork.kind;
  let result;
  let message;
  if (kind === 'change.intake') {
    const spec = path.join(workspace, 'openspec', 'changes', changeId);
    const relative = 'openspec/changes/' + changeId;
    const capability = changeId + '-markers';
    assert.deepEqual(
      business.map((name) => fs.existsSync(path.join(repository(name), markerPath))),
      [false, false],
    );
    for (const name of business) assert(fs.existsSync(path.join(repository(name), 'README.md')));
    result = {
      schemaVersion: 1,
      kind: 'open-clarification',
      mode: 'no-questions',
      facts: business.map((name) => ({
        reference: name + '/README.md',
        finding:
          'The repository is present and ' + markerPath + ' is available for its approved marker.',
      })),
    };
    fs.mkdirSync(path.join(spec, 'specs', capability), { recursive: true });
    const draft = markerDocuments(capability);
    if (l.currentWork.openRepair) {
      assert.equal(l.currentWork.openRepair.source, 'strict-validation');
      assert.equal(l.currentWork.openRepair.reasonCode, 'strict-validation-invalid');
      for (const submission of ['unchanged-1', 'unchanged-2']) {
        submit(
          claim,
          result,
          'Unchanged invalid tasks, submitting the same repair evidence.',
          'succeeded',
          submission,
        );
        const repeated = pull('next').result;
        assert.equal(repeated.continuation.continuation, 'awaiting-correction');
        assert.equal(
          repeated.state.workExecution.hostInvocation.invocationId,
          claim.invocation.invocationId,
        );
        assert.equal(repeated.state.changeLifecycle.checkEpoch, l.checkEpoch);
        assert.equal(repeated.state.changeLifecycle.currentWork.workId, l.currentWork.workId);
        assert.equal(repeated.state.workExecution.acceptedSubmission, undefined);
        assert.equal(
          repeated.state.workExecution.rejectedSubmissions.at(-1).submissionId,
          claim.invocation.invocationId + ':' + submission,
        );
      }
      assert.deepEqual(l.currentWork.openRepair.validateArgv, [
        'repoctopus',
        'spec',
        'validate',
        '--workspace',
        '.',
        '--change',
        changeId,
        '--run',
        state.runId,
        '--json',
      ]);
    } else {
      draft['tasks.md'] = draft['tasks.md']
        .replaceAll('  **Acceptance:**', '  - **Acceptance:**')
        .replaceAll('  **Requirements:**', '  - **Requirements:**');
    }
    for (const [filename, text] of Object.entries(draft))
      fs.writeFileSync(path.join(spec, filename), text);
    cli(
      'open-spec-validation',
      ['spec', 'validate', '--change', changeId],
      !!l.currentWork.openRepair,
    );
    commit(workspaceId, 'docs: define isolated workflow acceptance', [relative]);
    message =
      'Read the delivered Open Action and method. Confirmed the Store and both repositories; README files exist and the marker paths are unused. Created and strictly validated the four OpenSpec artifact types.';
  } else if (kind === 'specification.plan') {
    result = {
      schemaVersion: 1,
      kind: 'build-strategy-candidate',
      executionMode: 'autonomous',
      tddMode: 'tdd',
      rationale: {
        execution: {
          summary: 'Two bounded marker packages execute sequentially in this single managed Host.',
          refs: ['tasks.md'],
        },
        tdd: {
          summary:
            'Each marker has an executable exact-value check that fails before implementation.',
          refs: ['design.md'],
        },
      },
    };
    const relative = 'openspec/changes/' + changeId + '/design.md';
    const text =
      '\n## Verification and recovery\n\nUse independent marker packages with real RED/GREEN checks. Resume the same Run after the first completed package. Verify exact contents and recover a lost specification push response.\n';
    if (!exists('design-revision-start')) fs.appendFileSync(path.join(workspace, relative), text);
    cli('design-spec-validation', ['spec', 'validate', '--change', changeId]);

    message =
      'Read the Design Action and method. Reviewed the exact Verify argv, file ownership and separate target branches. Documented independent packages, Verify checks, and cold recovery in the existing Design.';
  } else if (kind === 'build.configure') {
    result = {
      schemaVersion: 1,
      kind: 'execution-binding-candidate',
      strategyDigest: input.build.strategy.semanticDigest,
    };
    message =
      'Confirmed each of the three isolated repositories is attached to the same published source branch with the approved target; use the Runtime strategy.';
    for (const name of names) {
      assert.equal(git(name, 'branch', '--show-current'), branch);
      assert.equal(git(name, 'rev-parse', '@{upstream}'), git(name, 'rev-parse', 'HEAD'));
    }
  } else if (kind === 'build.plan') {
    assert.equal(input.tasks.length, 2);
    result = {
      schemaVersion: 1,
      kind: 'build-plan-candidate',
      packages: input.tasks.map((task, i) => {
        const name = business[i];
        return {
          packageKey: name,
          taskIds: [task.taskId],
          repositoryIds: name === readConsumer ? [name, observer] : [name],
          writeScopes: [
            {
              repositoryId: name,
              paths: fixture.recover === 'submitted' && i === 1 ? [] : [markerPath],
            },
          ],
          acceptanceRefs: task.acceptanceCriteria.map((x) => x.acceptanceId),
          expectedOutcomes: [name + ' diagnostic marker'],
          validatorProfile: 'build.package-valid',
          dependsOn: [],
          sideEffectClass: 'repository-write',
          completionContract: {
            schemaVersion: 1,
            behaviorSlice: name + '-marker',
            requiredEvidence: hotfix
              ? ['acceptance', 'implementation', 'test', 'regression']
              : ['acceptance', 'implementation', 'red', 'green', 'regression'],
          },
        };
      }),
    };
    message =
      'Planned two independent repository-scoped packages from the approved tasks. Confirmed visibility of both exact machine checks and recorded one write scope per task.';
  } else if (kind === 'build.execute') {
    const selected = input.build.currentPackage;
    const [name] = selected.repositoryIds;
    assert(business.includes(name));
    const before = git(name, 'rev-parse', 'HEAD');
    if (driftScenario === 'future-backend' && name === 'web-front') {
      assert.equal(input.build.packageCompletions.length, 0);
      const previousHead = git('backend', 'rev-parse', 'HEAD');
      fs.writeFileSync(
        path.join(repository('backend'), externalPath),
        'independent backend work\n',
      );
      git('backend', 'add', '--', externalPath);
      git('backend', 'commit', '--no-gpg-sign', '-m', 'docs: independent backend change');
      const head = git('backend', 'rev-parse', 'HEAD');
      git('backend', 'push', 'origin', head + ':refs/heads/' + target);
      write('future-backend-drift', { activePackage: selected.packageId, previousHead, head });
    }
    if (
      driftScenario === 'active-read-input' &&
      name === readConsumer &&
      !exists('stale-execute')
    ) {
      observeOutsideChange();
      const stopped = pull('resume').result;
      assert.equal(stopped.state.reconciliationRequired, false);
      assert.equal(lifecycle(stopped).currentWork.workId, claim.packet.work.workId);
      const outcome = submit(
        claim,
        null,
        'Read input advanced during this invocation. No repository writes occurred.',
        'failed',
      ).result;
      assert.equal(outcome.hostOutcome.status, 'failed');
      const stored = status().state.workExecution;
      assert.equal(stored.status, 'outcome');
      assert.equal(stored.hostInvocation.invocationId, claim.invocation.invocationId);
      assert.equal(stored.hostOutcome.status, 'failed');
      write('stale-execute', {
        originalWorkId: claim.packet.work.workId,
        invocation: claim.invocation.invocationId,
        outcome: stored.hostOutcome.status,
      });
      return;
    }
    if (name === readConsumer) {
      const observedPath = path.join(repository(observer), externalPath);
      const current = fs.existsSync(observedPath);
      const bytes = fs.readFileSync(
        current ? observedPath : path.join(repository(observer), 'README.md'),
        'utf8',
      );
      assert.equal(bytes, current ? 'frontend team sync\n' : '# ' + observer + '\n');
      log('used-read-input.jsonl', { packageId: selected.packageId, hash: hash(bytes), current });
    }
    if (input.build.revalidateCompletion) {
      const previous = input.build.revalidateCompletion;
      assert.equal(driftScenario, 'completed-read-input');
      assert.equal(previous.packageId, selected.packageId);
      const green = check(name, 0);
      const regression = check(name, 0);
      assert.equal(git(name, 'rev-parse', 'HEAD'), before);
      assert.equal(git(name, 'status', '--porcelain'), '');
      const invocation = claim.invocation.invocationId;
      result = {
        schemaVersion: 1,
        kind: 'build-package-completion',
        packageId: selected.packageId,
        acceptanceEvidenceIds: [invocation + '-green'],
        testEvidenceIds: [invocation + '-regression'],
        tddEvidence: {
          redEvidenceId: previous.tddEvidence.redEvidenceId,
          greenEvidenceId: invocation + '-green',
          regressionEvidenceId: invocation + '-regression',
        },
        implementationDigest: hash(fs.readFileSync(path.join(repository(name), markerPath))),
      };
      write('input-revalidation', {
        packageId: selected.packageId,
        previous,
        result,
        unchangedHead: before,
        green: { pid: green.pid, code: green.status },
        regression: { pid: regression.pid, code: regression.status },
      });
      return submit(
        claim,
        result,
        'Revalidated the affected package with fresh GREEN and regression on the new read input.',
      );
    }
    const { red, green, regression, after, absolute } = implementMarker(name);
    const invocation = claim.invocation.invocationId;
    const recorded = {
      repository: name,
      invocation,
      before,
      after,
      red: { pid: red.pid, code: red.status },
      green: { pid: green.pid, code: green.status },
      regression: { pid: regression.pid, code: regression.status },
    };
    log('package-executions.jsonl', recorded);
    result = {
      schemaVersion: 1,
      kind: 'build-package-completion',
      packageId: selected.packageId,
      acceptanceEvidenceIds: [invocation + '-green'],
      testEvidenceIds: [invocation + '-regression'],
      ...(hotfix
        ? {}
        : {
            tddEvidence: {
              redEvidenceId: invocation + '-red',
              greenEvidenceId: invocation + '-green',
              regressionEvidenceId: invocation + '-regression',
            },
          }),
      implementationDigest: hash(fs.readFileSync(absolute)),
    };
    message =
      'Executed the assigned package only. Real RED=1, GREEN=0 and regression=0, then pushed the checked commit. ' +
      'Checks used the precise approved marker.';
  } else if (kind === 'build.check' || kind === 'evidence.verify') {
    assert.equal(input.build.packageCompletions.length, 2);
    const records = fs
      .readFileSync(path.join(evidence, 'package-executions.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    const inspected = inspectMarkers(records);
    write('review-' + l.checkEpoch, {
      inspected,
      invocationId: claim.invocation.invocationId,
      kind,
    });
    if (kind === 'build.check') {
      result = {
        schemaVersion: 1,
        kind: 'build-check-candidate',
        completedPackageIds: input.build.plan.packages.map((p) => p.packageId),
        acceptedTaskIds: input.tasks.map((task) => task.taskId),
        testEvidenceIds: input.build.packageCompletions.flatMap((c) => c.testEvidenceIds),
        implementationDigest: hash(JSON.stringify(inspected)),
        reviewerExecutionId: claim.invocation.invocationId,
      };
    } else {
      cli('verify-spec-validation-' + l.checkEpoch, ['spec', 'validate', '--change', changeId]);
      if (!upgrade || exists('upgrade-result'))
        result = {
          schemaVersion: 1,
          kind: 'verification-review',
          inputDigest: input.inputDigest,
          entries: input.tasks.flatMap((t) =>
            t.acceptanceCriteria.map(({ acceptanceId }) => ({
              acceptanceId,
              status: 'passed',
              evidenceRef: 'review-' + l.checkEpoch + '#' + acceptanceId,
            })),
          ),
        };
    }
    message =
      'Reviewed actual Git diffs, exact scopes, clean heads, and current task/completion identities. ' +
      'Machine evidence remains the authority for acceptance.';
  } else if (kind === 'specification.close' || kind === 'delivery.publish') {
    message = reviewArchive(input, kind);
  } else throw new Error('Unsupported Work ' + kind);
  if (kind === 'evidence.verify' && fixture.hostReview && !exists('review-correction')) {
    assert(result.entries.length > 1);
    const missing = result.entries.at(-1).acceptanceId;
    submit(
      claim,
      { ...result, entries: result.entries.slice(0, -1) },
      'First review omitted one criterion.',
      'succeeded',
      'incomplete',
    );
    const rejected = pull('next').result;
    assert.equal(rejected.continuation.continuation, 'awaiting-correction');
    assert.equal(
      rejected.state.workExecution.hostInvocation.invocationId,
      claim.invocation.invocationId,
    );
    assert.equal(lifecycle(rejected).checkEpoch, l.checkEpoch);
    assert.equal(lifecycle(rejected).currentWork.workId, l.currentWork.workId);
    assert(!exists('accepted-verify'));
    write('review-correction', {
      runId: state.runId,
      missing,
      workId: l.currentWork.workId,
      invocationId: claim.invocation.invocationId,
    });
  }
  return submit(claim, result, message);
}
function checkPlanningReview(decision) {
  const open = decision.decisionKind === 'specification-open';
  // Windows can expose the temporary Workspace through its 8.3 alias.
  const root = fs.realpathSync.native(path.join(workspace, 'openspec', 'changes', changeId));
  const files = [
    'proposal.md',
    'design.md',
    'tasks.md',
    'specs/' + changeId + '-markers/spec.md',
  ].map((file) => path.join(root, file));
  const documents = decision.materials.documents;
  assert.deepEqual(documents.map((doc) => path.normalize(doc.absolutePath)).sort(), files.sort());
  const review = decision.presentation.review.join('\n');
  const links = [...review.matchAll(/\]\((?:<([^>]+)>|([^()]+))\)/gu)].map(([, quoted, plain]) =>
    path.normalize(decodeURI(quoted ?? plain).replace(/^\/(?=[a-z]:\/)/iu, '')),
  );
  for (const document of documents) {
    assert(fs.statSync(document.absolutePath).isFile());
    assert(
      links.includes(path.normalize(document.absolutePath)),
      'Review link missing: ' + document.path,
    );
    assert(
      document.summary.trim() && review.includes(document.summary),
      'Missing document summary',
    );
    assert.equal(
      document.changeSinceOpen,
      open
        ? null
        : path.basename(document.absolutePath) === 'design.md' ||
            (upgrade &&
              exists('upgrade-result') &&
              path.basename(document.absolutePath) === 'tasks.md')
          ? 'changed'
          : 'unchanged',
    );
  }
  if (open) {
    assert.equal(decision.materials.clarification.mode, 'no-questions');
    for (const fact of decision.materials.clarification.facts)
      assert(review.includes(fact.finding), 'Approval omitted clarification evidence');
    if (hotfix) {
      const message = decision.presentation.messageMarkdown;
      assert(message.includes('Hotfix') && /continue to Build|进入 Build/i.test(message));
    }
  }
}

function snapshot(view) {
  const current = lifecycle(view);
  return {
    runId: view.state.runId,
    phase: current.phase,
    status: view.state.status,
    planId: current.buildProtocol?.plan?.planId,
    completions: current.buildProtocol?.packageCompletions,
    checkpoint: current.buildProtocol?.workspaceCheckpoint,
    workId: current.currentWork?.workId,
    checkEpoch: current.checkEpoch,
    attempt: view.changeLifecycle.evidence.latestAttemptId,
    bundleIds: view.state.acceptedEvidenceBundleIds,
    gate: view.changeLifecycle.evidence.gateStatus,
  };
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
const writes = () =>
  records('requests.jsonl').filter(
    (item) =>
      item.method === 'POST' && (item.service === 'api' || item.route === 'git-receive-pack'),
  );
const pulls = () => JSON.parse(fs.readFileSync(path.join(evidence, 'pulls.json'), 'utf8'));

function prepareArchive() {
  const accepted = snapshot(status());
  assert.equal(accepted.gate, 'satisfied');
  if (upgrade && exists('upgrade-result')) {
    const previous = read('upgrade-result').original;
    assert.equal(accepted.runId, previous.runId);
    assert(accepted.attempt && accepted.attempt !== previous.attempt);
    assert.notDeepEqual(accepted.bundleIds, previous.bundleIds);
  }
  write('accepted-verify', accepted);
  commitTaskProgress();
  const resumed = snapshot(pull('resume').result);
  for (const key of [
    'runId',
    'phase',
    'status',
    'planId',
    'completions',
    'attempt',
    'bundleIds',
    'gate',
  ]) {
    assert.deepEqual(resumed[key], accepted[key], key);
  }
  const intent = archiveIntent();
  if (driftScenario === 'external-commit') {
    const before = writes();
    const unauthorized = {
      ...intent,
      businessDeliveries: [
        ...intent.businessDeliveries,
        {
          deliveryId: observer,
          repositoryId: observer,
          sourceBranch: branch,
          targetBranch: target,
          commitMessage: 'docs: separate backend work',
          actions: ['push', 'merge_request'],
        },
      ],
    };
    const response = cli(
      'archive-outside-scope',
      [
        'run',
        'archive-prepare',
        '--run',
        state.runId,
        '--evidence-attempt',
        accepted.attempt,
        '--intent',
        write('outside-publication-intent', unauthorized),
      ],
      false,
    );
    assert.match(JSON.stringify(response.diagnostics), /unaccepted Business revision/u);
    assert.deepEqual(
      writes(),
      before,
      'Invalid Archive intent must have no publication side effects',
    );
    assert.equal(lifecycle(status()).currentWork, null);
  }
  // Simulate an operator with a stale, formerly valid workspace OID on the original CLI.
  const blocked = fixture.recover === 'end';
  if (blocked) intent.changeBranch.remoteOid = git(workspaceId, 'rev-parse', 'HEAD^');
  const response = cli(
    'archive-prepare',
    [
      'run',
      'archive-prepare',
      '--run',
      state.runId,
      '--evidence-attempt',
      accepted.attempt,
      '--intent',
      write('intent', intent),
    ],
    !blocked,
  );
  if (blocked) assert.match(JSON.stringify(response.diagnostics), /remoteOid|remote OID/iu);
  write('archive-write-baseline', writes());
}

function publishStep() {
  return pull(
    'archive-publish',
    ...(fixture.archiveRoot && entry.startsWith(fixture.archiveRoot)
      ? ['--confirm-git-handoff']
      : []),
    '--work-attempt',
    '1',
    '--agent-host',
    'codex',
    '--token-usage-file',
    write('archive-token-usage', {
      schemaVersion: 1,
      runId: state.runId,
      coverage: 'complete',
      inputTokens: 35,
      outputTokens: 12,
    }),
  ).result;
}
const publish = () => publishStep().value;
function recoverPublication() {
  if (gitPublication) {
    const accepted = publish();
    assert.equal(accepted.run.state.status, 'completed');
    assert(accepted.receipt.items.every(({ mergeRequest }) => mergeRequest === null));
    assert(
      accepted.receipt.items
        .find(({ role }) => role === 'specification')
        .sourceBranch.startsWith('TempBranch_repoctopus-archive-'),
    );
    assert.deepEqual(pulls(), []);
    const effects = writes();
    write('published-receipt', accepted.receipt);
    write('publication-recovery', { runId: state.runId, mode: 'git', effects });
    return;
  }
  const baseline = writes();
  const args = ['run', 'archive-publish', '--run', state.runId, '--work-attempt', '1'];
  if (fixture.archiveRoot) {
    const old = cli('archive-legacy-failure', args, false);
    assert.match(old.diagnostics[0].message, /Unsupported GitHub remote identity/u);
    entry = path.join(fixture.archiveRoot, 'bin', 'repoctopus.js');
    const denied = cli('archive-without-confirmation', args, false);
    assert.match(denied.diagnostics[0].message, /confirm-git-handoff/u);
    assert.deepEqual(writes(), baseline);
    args.push('--confirm-git-handoff');
  }
  fs.writeFileSync(path.join(root, 'interrupt-push'), 'armed');
  const lost = cli('lost-response', args, false);
  assert.equal(lost.ok, false);
  assert(
    records('requests.jsonl').some(
      (r) => r.service === 'fault' && r.route === 'response-disconnected-after-push',
    ),
  );
  const afterCreate = writes();
  assert.deepEqual(
    afterCreate.slice(baseline.length).map((r) => r.repository),
    [workspaceId],
  );
  fs.writeFileSync(path.join(root, 'reveal-ref'), 'visible');
  const unknown = status();
  assert.equal(unknown.state.workExecution.continuation, 'reconcile');
  assert.equal(unknown.hostStep.kind, 'archive-publish');
  for (const mode of ['resume', 'next']) {
    const view = pull(mode).result;
    if (mode === 'resume') assert.equal(view.skillCompatibility.status, 'same');
    assert.equal(view.state.runId, state.runId);
    assert.deepEqual(
      view.state.workExecution.hostInvocation,
      unknown.state.workExecution.hostInvocation,
    );
  }
  assert.deepEqual(writes(), afterCreate);
  if (fixture.worktree)
    run('git', ['worktree', 'lock', repository('backend')], path.join(primary, 'backend'));
  const accepted = publish();
  if (fixture.worktree) write('automatic-cleanup', accepted.worktreeCleanup ?? null);
  assert.equal(accepted.run.state.status, 'completed');
  const completed = recordsAtTrajectory().filter(
    (event) => event.data.changeLifecycleTransition?.transitionId === 'archive.completed',
  );
  assert.equal(completed.length, 1);
  assert.deepEqual(completed[0].data.observation.archiveMetrics, {
    agentHost: 'codex',
    codeLines: { added: 0, deleted: 0, changed: 0 },
    totalTokens: 47,
  });
  assert.deepEqual(pulls(), []);
  assert.deepEqual(accepted.branchHandoff, accepted.receipt.items);
  assert.equal(records('requests.jsonl').filter((r) => r.service === 'api').length, 0);
  assert.deepEqual(writes(), afterCreate);
  // The Run keeps the entire history. Only the current gate authorizes publication.
  const authorized = lifecycle(unknown).archiveDeliveryInput.evidenceBundleId;
  assert.deepEqual(accepted.receipt.evidenceBundleIds, [authorized]);
  assert(snapshot(unknown).bundleIds.includes(authorized));
  if (upgrade) {
    const prior = read('upgrade-result').original.bundleIds;
    assert(!prior.includes(authorized));
    assert.deepEqual(snapshot(unknown).bundleIds, [...prior, authorized]);
  }
  const spec = accepted.receipt.items.find((item) => item.role === 'specification');
  assert.equal(spec.mergeRequest, null);
  write('published-receipt', accepted.receipt);
  write('publication-recovery', {
    runId: state.runId,
    invocation: unknown.state.workExecution.hostInvocation,
    writesBefore: baseline,
    writesAfterCreate: afterCreate,
    writesAfterRecovery: writes(),
    branchHandoff: accepted.branchHandoff,
  });
}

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

function verifyTerminal() {
  assert.deepEqual(
    records('skills.jsonl').map((item) => item.kind),
    [
      'change.intake',
      'change.intake',
      ...(hotfix ? [] : ['specification.plan']),
      'build.configure',
      'build.plan',
      'build.execute',
      'build.execute',
      ...(['active-read-input', 'completed-read-input'].includes(driftScenario)
        ? ['build.execute']
        : []),
      'build.check',
      'evidence.verify',
      ...(upgrade
        ? [
            'specification.plan',
            'specification.plan',
            'specification.plan',
            'build.plan',
            'build.execute',
            'build.check',
            'evidence.verify',
          ]
        : []),
      'specification.close',
      'delivery.publish',
    ],
    'Expected the complete approved workflow without skipped or repeated Work',
  );
  assert.deepEqual(
    records('decisions.jsonl').map((item) => item.kind),
    upgrade ? [...expectedDecisions, 'specification-design'] : expectedDecisions,
  );
  if (driftScenario === 'active-read-input') {
    const stale = read('stale-execute');
    assert.equal(stale.outcome, 'failed');
    const recovered = recordsAtTrajectory().find(
      (event) =>
        event.data?.changeLifecycleTransition?.transitionId === 'build.read-inputs-reobserved',
    );
    assert(recovered, 'Build read-input recovery must leave a persisted transition');
    assert.notEqual(recovered.data.changeLifecycleTransition.workId, stale.originalWorkId);
  }
  if (driftScenario === 'completed-read-input') {
    const verification = read('input-revalidation');
    assert.equal(
      verification.previous.tddEvidence.redEvidenceId,
      verification.result.tddEvidence.redEvidenceId,
    );
    assert.notEqual(
      verification.previous.tddEvidence.greenEvidenceId,
      verification.result.tddEvidence.greenEvidenceId,
    );
  }
  const receipt = read('published-receipt');
  assert.equal(receipt.items.length, 3);
  for (const item of receipt.items) {
    const matches = pulls().filter(
      (pr) =>
        pr.repository === item.repositoryId &&
        pr.head.ref === item.sourceBranch &&
        pr.base.ref === item.targetBranch,
    );
    assert.equal(matches.length, 0);
    assert.equal(item.mergeRequest, null);
    assert.equal(
      git(
        item.repositoryId,
        'ls-remote',
        '--heads',
        'origin',
        'refs/heads/' + item.sourceBranch,
      ).split(/\s/u)[0],
      item.publishedOid,
    );
    if (driftScenario && item.role === 'business') {
      const base = git(
        item.repositoryId,
        'ls-remote',
        '--heads',
        'origin',
        'refs/heads/' + item.targetBranch,
      ).split(/\s/u)[0];
      const diff = git(item.repositoryId, 'diff', '--name-only', base + '...' + item.publishedOid);
      assert.equal(diff, markerPath);
      if (observer) assert(!pulls().some((pr) => pr.repository === observer));
      log('publication-diffs.jsonl', {
        repositoryId: item.repositoryId,
        base,
        head: item.publishedOid,
        diff,
      });
    }
    assert.equal(
      git(
        item.repositoryId,
        'ls-remote',
        '--heads',
        'origin',
        'refs/heads/' + item.sourceBranch,
      ).split(/\s/u)[0],
      item.publishedOid,
    );
  }
  const before = status();
  assert.equal(before.state.status, 'completed');
  const runRoot = path.join(workspace, '.repoctopus', 'runs', state.runId);
  const durable = () =>
    Object.fromEntries(
      ['run.json', 'checkpoint.json', 'trajectory.jsonl'].map((name) => [
        name,
        hash(fs.readFileSync(path.join(runRoot, name))),
      ]),
    );
  const hashes = durable();
  const effects = writes();
  for (const action of ['resume', 'next', 'next', 'resume']) {
    const response = pull(action);
    assert.deepEqual(response.result.state, before.state);
    assert.equal(response.result.continuation.continuation, 'done');
    assert.equal(response.result.hostStep.kind, 'done');
    assert.deepEqual(response.result.hostStep.branchHandoff, receipt.items);
    assert.deepEqual(response.nextActions, []);
    assert.deepEqual(durable(), hashes);
    assert.deepEqual(writes(), effects);
  }
  for (const name of business) {
    assert.equal(
      records('package-executions.jsonl').filter((item) => item.repository === name).length,
      upgrade && name === 'web-front' ? 2 : 1,
    );
    if (fixture.hostReview) assert(!fs.existsSync(path.join(evidence, 'verify-commands.jsonl')));
    else
      assert.equal(
        records('verify-commands.jsonl').filter((item) => item.repository === name).length,
        upgrade ? 2 : 1,
      );
  }
  const spec = receipt.items.find((item) => item.role === 'specification');
  const tree = git(workspaceId, 'ls-tree', '-r', '--name-only', spec.publishedOid).split(/\r?\n/u);
  assert.equal(
    tree.filter((name) => name.startsWith('openspec/changes/archive/') && name.includes(changeId))
      .length,
    4,
  );
  assert(tree.includes('openspec/specs/' + changeId + '-markers/spec.md'));
  const effectsAfterPrepare = effects.slice(read('archive-write-baseline').length);
  assert.equal(effectsAfterPrepare.filter((item) => item.service === 'api').length, 0);
  assert.deepEqual(
    effectsAfterPrepare.filter((item) => item.service === 'git').map((item) => item.repository),
    externalArchive ? ['workspace', 'workspace'] : ['workspace'],
  );
  return write('terminal', { runId: state.runId, status: 'completed', hashes, receipt });
}

function inspectPacket(claim) {
  assert(claim.executionAcquired);
  const layers = (claim.context ?? claim.packet.context).layers.filter((layer) =>
    ['action-skill', 'augmentation-skill'].includes(layer.kind),
  );
  assert(layers.some((layer) => layer.kind === 'action-skill'));
  for (const layer of layers) assert(layer.content.trim().length > 60);
  const kind = claim.context?.kind ?? claim.packet.work.kind;
  const method = {
    'change.intake': 'grilling',
    'specification.plan': 'codebase-design',
    'build.execute': hotfix ? undefined : 'tdd',
    'evidence.verify': 'code-review',
  }[kind];
  if (kind === 'delivery.publish' && !fixture.archiveRoot) {
    assert(layers.some((layer) => layer.source === 'repoctopus-publish-branches'));
    assert(!layers.some((layer) => layer.source === 'pr'));
  }
  if (method) assert(layers.some((layer) => layer.source === method));
  log('skills.jsonl', {
    kind,
    invocation: claim.hostStep?.resultTemplate?.action ?? claim.invocation.invocationId,
    layers: layers.map((layer) => ({ source: layer.source, digest: layer.digest })),
  });
}

function observeOutsideChange() {
  const previousHead = git(observer, 'rev-parse', 'HEAD');
  if (driftScenario !== 'external-commit') {
    const sibling = path.join(root, 'another-team');
    git(observer, 'worktree', 'add', '-b', 'other-team', sibling, previousHead);
    fs.writeFileSync(path.join(sibling, externalPath), 'frontend team sync\n');
    run('git', ['add', '--', externalPath], sibling);
    run('git', ['commit', '--no-gpg-sign', '-m', 'docs: external team sync'], sibling);
    run('git', ['push', 'origin', 'HEAD:refs/heads/' + branch], sibling);
    git(observer, 'pull', '--ff-only', 'origin', branch);
  } else {
    fs.writeFileSync(path.join(repository(observer), externalPath), 'separate backend work\n');
    git(observer, 'add', '--', externalPath);
    git(observer, 'commit', '--no-gpg-sign', '-m', 'docs: separate backend change');
  }
  const head = git(observer, 'rev-parse', 'HEAD');
  assert.notEqual(head, previousHead);
  git(observer, 'merge-base', '--is-ancestor', previousHead, head);
  write('outside-package-change', {
    scenario: driftScenario,
    repositoryId: observer,
    previousHead,
    head,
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
  assert(!hostStep.createSpecArgv.includes('--mode'));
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
  if (hotfix && !subject) {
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
  commit(workspaceId, 'docs: define isolated workflow acceptance', ['openspec']);
  const shape = {
    ...hostStep.resultTemplate,
    isolation,
    writeScopes: business.map((repositoryId) => ({
      repositoryId,
      paths: [markerPath],
    })),
    constraints: [subject?.request ?? '仅修复两个仓库的标记文件，保持现有接口。'],
  };
  const proposed = pull(
    'next',
    '--shape-file',
    write(hotfix ? 'shape' : '范围 确认', shape),
    '--auto',
  ).result;
  assert.equal(proposed.hostStep.kind, 'decision');
  const { decision } = proposed;
  assert(!proposed.hostStep.inputSchema);
  assert(!decision.materials);
  assert.match(proposed.hostStep.instruction, /wait for the real reply/);
  assert.equal(decision.decisionKind, 'specification-shape');
  if (hotfix && !subject)
    assert.match(decision.presentation.messageMarkdown, /Restore the exact marker/);
  assert(decision.presentation.messageMarkdown.trim());
  const approved = pull(
    'decide',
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
  assert.equal(approved.hostStep.kind, 'candidate');
  assert(!approved.hostStep.inputSchema);
  assert.deepEqual(approved.hostStep.resultTemplate.checks, []);
  assert.match(approved.hostStep.instruction, /Runtime reads HEADs/);
  assert.equal(approved.changeLifecycle.phase, 'build');
  assert(!approved.changeLifecycle.buildProtocol);
  log('decisions.jsonl', {
    kind: decision.decisionKind,
    requestId: decision.requestId,
  });
  write('cold-before', {
    runId: state.runId,
    phase: 'build',
    template: approved.hostStep.resultTemplate,
  });
  subject?.build(approved.hostStep, decision.presentation.messageMarkdown);
  implementTasks();
}

function fillCandidate(template) {
  if (template.checks) {
    assert(!template.candidate);
    const inspected = inspectMarkers(records('package-executions.jsonl'));
    assert.deepEqual(
      inspected.map((x) => x.name),
      business,
    );
    return {
      ...template,
      summary: subject?.summary() ?? '两个仓库均已修正标记',
      checks: fixture.hostReview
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
  const { candidate, review } = template;
  const implemented = records('package-executions.jsonl');
  assert.deepEqual(
    implemented.map((item) => item.repository),
    business,
  );
  assert.deepEqual(candidate.taskIds, ['1.1', '1.2']);
  assert.equal(candidate.checks.length, business.length);
  for (const commit of candidate.commits) {
    const head = git(commit.repositoryId, 'rev-parse', 'HEAD');
    if (commit.head) assert.equal(commit.head, head);
    commit.head = head;
  }
  const inspected = inspectMarkers(implemented);
  for (const [i, { name, head }] of inspected.entries()) {
    assert(candidate.commits.some((c) => c.repositoryId === name && c.head === head));
    Object.assign(candidate.checks[i], {
      name: name + '-marker-regression',
      result: 'passed',
      note:
        name +
        '/' +
        markerPath +
        ' matches the approved line at ' +
        head +
        ' after RED, GREEN and regression.',
    });
  }
  if (review) {
    for (const item of review) {
      item.evidenceRef = candidate.checks.find((c) =>
        c.acceptanceIds.includes(item.acceptanceId),
      ).name;
      item.status = 'passed';
    }
  }
  return { ...template, candidate, ...(review ? { review } : {}) };
}

function confirmRecovery(to, args, preview) {
  assert.equal(preview.runId, state.runId);
  assert.equal(preview.status, 'preview', JSON.stringify(preview.missing));
  assert(preview.confirmation);
  const confirm = [
    '--to',
    to,
    ...args,
    '--confirm',
    preview.confirmation,
    '--reason',
    fixture.recover === 'submitted'
      ? '已复核首包，仅结束无效计划的本地测试。'
      : to === 'end'
        ? '归档远端提交不匹配，仅结束本地流程。'
        : '已核对两仓标记、提交和实际回归结果，跳过剩余旧编排。',
  ];
  const before = writes();
  const applied = pull('recover', ...confirm).result;
  assert.equal(applied.status, 'applied');
  const replay = pull('recover', ...confirm).result;
  assert.equal(replay.status, 'replayed');
  assert.equal(replay.stateVersion, applied.stateVersion);
  assert.deepEqual(writes(), before);
  write('recovery', { preview, applied, replay });
  return applied;
}

function handoff(to) {
  if (to === 'verify') {
    const denied = pull('recover', '--to', 'archive').result;
    assert.equal(denied.status, 'blocked');
    for (const name of business) assert(denied.missing.some((m) => m.includes(name + '-marker')));
  }
  const initial = pull('recover', '--to', to).result;
  assert.equal(initial.phase, 'build');
  assert.deepEqual(initial.missing, [
    'Supply the current commits and checks with --evidence-file.',
  ]);
  assert.equal(initial.status, 'blocked');
  assert.deepEqual(
    initial.paths.map(({ repositoryId }) => repositoryId).sort(),
    [...business].sort(),
  );
  for (const item of initial.paths) assert.deepEqual(item.paths, [markerPath]);
  const args = ['--evidence-file', write('恢复 依据', fillCandidate(initial.resultTemplate))];
  const preview = pull('recover', '--to', to, ...args).result;
  assert.equal(preview.stateVersion, initial.stateVersion);
  assert.deepEqual(preview.missing, []);
  const applied = confirmRecovery(to, args, preview);
  const view = status();
  assert.equal(view.state.runId, state.runId);
  assert.equal(lifecycle(view).phase, to);
  assert.equal(lifecycle(view).protocol, 'tasks-v1');
  assert.deepEqual(view.state.acceptedEvidenceBundleIds, initial.acceptedEvidenceBundleIds);
  if (to === 'archive') {
    assert(applied.reviewId);
    assert.equal(lifecycle(view).legacyHandoff.archiveReview.id, applied.reviewId);
    return applied.reviewId;
  }
  return verifyTasks(view);
}

// Exercise a real cold CLI load between claim and outcome. Restrict the edit
// to the disposable package installation, and restore its original bytes.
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
  if (fixture.tasks) {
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
      skillsRead: true,
      summary: message,
    };
    assert(!Object.hasOwn(report, 'inputDigest'));
    if (!hotfix && kind === 'specification.close') {
      // Outside the measured happy path, prove that neither inspection nor a rejected input advances the Run.
      const before = status().state.workExecution;
      const history = recordsAtTrajectory();
      const details = cli('readonly', claim.detailsArgv.slice(1, -1)).result;
      const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
      write('response-bytes', { work: kind, compact: bytes(claim), details: bytes(details) });
      assert(bytes(claim) < bytes(details));
      assert.equal(details.executionAcquired, false);
      assert.equal(details.hostStep.inputSchema.properties.action.const, report.action);
      assert.deepEqual(details.hostStep.resultTemplate, claim.hostStep.resultTemplate);
      const invalid = write('bad-report', { ...report, status: 'ok', summary: '<actual-summary>' });
      const rejected = cli(
        'correction',
        [
          'run',
          'next',
          '--run',
          state.runId,
          '--runner',
          'package-fixture-host',
          '--task-result',
          invalid,
          '--auto',
        ],
        false,
      );
      assert.equal(rejected.result.status, 'needs-correction');
      assert.deepEqual(
        rejected.result.errors.map((e) => e.path),
        ['status', 'summary'],
      );
      assert.deepEqual(rejected.result.errors[0].allowed, ['succeeded', 'failed', 'unknown']);
      assert.deepEqual(recordsAtTrajectory(), history);
      assert.deepEqual(status().state.workExecution, before);
      assert(rejected.result.hostStep.argv.includes(invalid));
      write('bad-report', report);
      return cli(
        'corrected',
        rejected.result.hostStep.argv
          .slice(1, -1)
          .filter((arg, index, args) => arg !== '--workspace' && args[index - 1] !== '--workspace'),
      ).result;
    }
    const send = () =>
      pull(
        'next',
        '--auto',
        '--runner',
        'package-fixture-host',
        '--task-result',
        write('report-' + kind, report),
      ).result;
    return kind === 'evidence.verify' && !hotfix ? withUnrelatedCommandUpdate(send) : send();
  }
  assert.equal(view.hostStep.kind, 'claim');
  assert.equal(view.hostStep.work, kind);
  // The explicit recovery adapter needs the diagnostic Work binding, not the compact host view.
  const claim = claimCurrent();
  assert.equal(claim.packet.work.kind, kind);
  inspectPacket(claim);
  assert.equal(claim.hostStep.kind, 'outcome');
  assert(claim.hostStep.argv.includes('--auto'));
  const { structured, message } = review(claim);
  return submit(claim, structured, message).result;
}

function verifyTasks(view) {
  const verified = performWork(view, 'evidence.verify', (claim) => {
    const { candidate } = inputFor(claim);
    const structured = claim.hostStep.resultTemplate;
    if (fixture.tasks && !fixture.hostReview) {
      const method = claim.context.layers.find(
        (layer) => layer.kind === 'augmentation-skill' && layer.source === 'team-marker-review',
      );
      assert(method?.content.includes('including its trailing newline'));
      for (const name of business)
        run(process.execPath, ['-e', plannedCheck(name, true)], repository(name));
    }
    const inspected = inspectMarkers(records('package-executions.jsonl'));
    if (subject)
      subject.review(
        structured,
        business.map((name) => fs.readFileSync(path.join(repository(name), markerPath), 'utf8')),
      );
    assert.equal(structured.entries.length, business.length);
    for (const [i, item] of structured.entries.entries()) {
      if (fixture.tasks) {
        if (fixture.hostReview) assert.deepEqual(candidate.checks, []);
        item.reason =
          subject?.reason(i) ??
          'Inspected the marker in ' + inspected[i].name + ' at ' + inspected[i].head;
        item.status = 'passed';
        continue;
      }
      const check = candidate.checks.find((c) =>
        fixture.tasks
          ? c.covers.includes(item.criterion)
          : c.acceptanceIds.includes(item.acceptanceId),
      );
      assert.equal(check.name, inspected[i].name + '-marker-regression');
      assert.equal(check.result, 'passed');
      // The original legacy handoff still requires evidenceRef. Its subsequent
      // tasks-v1 review asks for an observation on each inspected commit.
      assert.equal(fixture.recover, 'verify');
      assert.equal(item.reason, '<actual-reason>');
      assert(check.note.includes(inspected[i].head));
      item.reason = check.note;
      item.status = 'passed';
    }
    write('review', { inspected, structured });
    return {
      structured,
      message: '逐项核对两个仓库的提交、文件范围、内容与回归结果。',
    };
  });
  if (fixture.tasks) {
    assert.equal(verified.hostStep.kind, 'archive', JSON.stringify(verified.hostStep));
    return verified.hostStep.argv;
  }
  assert.equal(verified.hostStep.kind, 'archive-prepare');
  assert.equal(verified.changeLifecycle.evidence.gateStatus, 'satisfied');
  assert(verified.hostStep.evidenceAttempt);
  return verified.hostStep.evidenceAttempt;
}

function resumeTasks() {
  const template = read('cold-before').template;
  if (unrelated) git(workspaceId, 'add', '--', 'local-notes.txt');
  const candidate = fillCandidate(template);
  const submitted = pull(
    'next',
    '--candidate-file',
    write(hotfix ? 'candidate' : '候选 结果', candidate),
    '--auto',
    '--runner',
    'package-fixture-host',
    '--host-capabilities',
    'process.execute,repository.read,evidence.write,specification.read',
  ).result;
  return verifyTasks(submitted);
}

function archiveLocally(argv) {
  assert.deepEqual(argv.slice(1), ['run', 'archive', '--run', state.runId, '--json']);
  const before = names.map((name) => git(name, 'rev-parse', 'HEAD'));
  if (deferPush)
    for (const name of business)
      assert.equal(git(name, 'ls-remote', '--heads', 'origin', 'refs/heads/' + branch), '');
  if (archiveProbe === 'offline') {
    env.GIT_CONFIG_COUNT = '1';
    env.GIT_CONFIG_KEY_0 = 'protocol.allow';
    env.GIT_CONFIG_VALUE_0 = 'never';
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
  if (unrelated)
    assert.equal(git(workspaceId, 'diff', '--cached', '--name-only'), 'local-notes.txt');
  assert.deepEqual(pull('archive').result.hostStep, view.hostStep);
  return view;
}

function publishTasks(attempt) {
  commitTaskProgress();
  let view = pull(
    'archive-prepare',
    '--evidence-attempt',
    attempt,
    '--intent',
    write('intent', archiveIntent()),
  ).result;
  for (const kind of ['specification.close', 'delivery.publish']) {
    const accepted = performWork(view, kind, (claim) => ({
      message: reviewArchive(inputFor(claim), kind),
    }));
    assert.equal(accepted.hostStep.kind, 'archive-publish');
    const published = publishStep();
    view = published;
    if (kind === 'specification.close') assert.equal(published.value.stage, 'specification-closed');
    else write('published-receipt', { items: published.hostStep.branchHandoff });
  }
  assert.equal(view.state.status, 'completed');
  const receipt = read('published-receipt');
  assert.deepEqual(receipt.items.map((item) => item.repositoryId).sort(), [...names].sort());
  for (const item of receipt.items) {
    assert.equal(item.mergeRequest, null);
    assert.equal(
      git(
        item.repositoryId,
        'ls-remote',
        '--heads',
        'origin',
        'refs/heads/' + item.sourceBranch,
      ).split(/\s/u)[0],
      item.publishedOid,
    );
    if (item.role === 'business')
      assert.equal(
        git(item.repositoryId, 'diff', '--name-only', target + '...' + item.publishedOid),
        markerPath,
      );
  }
  const spec = receipt.items.find((item) => item.role === 'specification');
  const archived = git(workspaceId, 'ls-tree', '-r', '--name-only', spec.publishedOid)
    .split(/\r?\n/u)
    .filter(
      (file) =>
        file.startsWith('openspec/changes/archive/') &&
        file.includes(changeId) &&
        file.endsWith('.md'),
    );
  assert.equal(archived.length, 4);
  const before = writes();
  const terminal = pull('resume').result;
  assert.deepEqual(terminal.hostStep.branchHandoff, receipt.items);
  assert.deepEqual(writes(), before);
  return terminal;
}

function endBlockedArchive() {
  assert.equal(read('archive-prepare').ok, false);
  const preview = pull('recover', '--to', 'end').result;
  assert.equal(preview.phase, 'archive');
  assert.equal(preview.archive.unarchived, true);
  assert.equal(preview.archive.publicationReceipt, null);
  assert(preview.pending.length > 0);
  const applied = confirmRecovery('end', [], preview);
  const terminal = status();
  assert.equal(terminal.state.stateVersion, applied.stateVersion);
  assert.equal(terminal.state.status, 'manually_ended');
  assert.equal(lifecycle(terminal).currentWork, null);
  assert(!lifecycle(terminal).publicationReceipt);
  assert.deepEqual(writes(), read('archive-write-baseline'));
  assert(fs.existsSync(path.join(workspace, 'openspec', 'changes', changeId, 'tasks.md')));
  inspectMarkers(records('package-executions.jsonl'));
  return terminal;
}

function finishSubmittedPackage() {
  const before = read('submitted-boundary');
  assert.notEqual(process.pid, read('first-driver').pid);
  assert.notEqual(fixture.packageRoot, packageRoot);
  const first = pull('next').result;
  const settled = lifecycle(first).buildProtocol;
  assert.equal(first.state.runId, before.runId);
  assert.equal(settled.currentAction, 'plan');
  assert.equal(settled.packageCompletions.length, 1);
  assert.equal(settled.packageCompletions[0].packageId, before.packageId);
  const retried = pull('next').result;
  assert.deepEqual(lifecycle(retried).buildProtocol.packageCompletions, settled.packageCompletions);
  assert.equal(records('package-executions.jsonl').length, 1);
  assert.deepEqual(writes(), before.effects);
  confirmRecovery('end', [], pull('recover', '--to', 'end').result);
  const final = status().state;
  assert.equal(final.status, 'manually_ended');
  write('comparison', {
    scenario: comparison,
    runId: final.runId,
    finalStatus: final.status,
    checks: ['legacy-empty-paths', 'submitted-settled-once', 'manual-end'].map((id) => ({
      id,
      status: 'passed',
    })),
  });
}

function finishComparison() {
  if (fixture.recover === 'submitted') return finishSubmittedPackage();
  const first = read('first-driver');
  const before = read('cold-before');
  assert.equal(before.phase, fixture.recover === 'end' ? 'archive' : 'build');
  assert.notEqual(process.pid, first.pid);
  assert.equal(first.runId, state.runId);
  assert.equal(before.runId, state.runId);
  if (fixture.recover) assert.notEqual(fixture.packageRoot, packageRoot);
  write('cold-recovery', { before, firstPID: first.pid, secondPID: process.pid, packageRoot });
  const scenario = comparison;
  const ended = fixture.recover === 'end';
  const terminal = ended
    ? endBlockedArchive()
    : fixture.tasks
      ? archiveLocally(resumeTasks())
      : publishTasks(handoff(fixture.recover));
  assert.equal(terminal.state.runId, state.runId);
  assert.equal(terminal.hostStep.kind, 'done');
  const teamChecks = records('verify-commands.jsonl')
    .map((item) => item.repository)
    .sort();
  assert.deepEqual(teamChecks, fixture.hostReview ? [] : [...business].sort());
  const trajectory = recordsAtTrajectory();
  const transitions = trajectory
    .map((event) => event.data.changeLifecycleTransition?.transitionId)
    .filter(Boolean);
  const count = (id) => transitions.filter((transition) => transition === id).length;
  assert.equal(count('archive.completed'), ended ? 0 : 1);
  assert.equal(count('run.manually-ended'), ended ? 1 : 0);
  assert.equal(count('verify.satisfied'), fixture.tasks || fixture.hostReview ? 0 : 1);
  if (fixture.tasks) {
    assert.equal(count('tasks-reviewed'), 1);
    const checkpoint = JSON.parse(
      fs.readFileSync(
        path.join(workspace, '.repoctopus', 'runs', state.runId, 'checkpoint.json'),
        'utf8',
      ),
    );
    assert.deepEqual(checkpoint.acceptedEvidenceBundleIds, []);
    assert.equal(checkpoint.changeLifecycle.verificationInput.schemaVersion, 'host-review-v1');
    assert(!checkpoint.changeLifecycle.verificationInput.evidenceProfile);
  }
  for (const to of ['verify', 'archive']) {
    assert.equal(count('recovery.to-' + to), fixture.recover === to ? 1 : 0);
  }
  write('transitions', transitions);
  write('terminal', { runId: state.runId, status: terminal.state.status });
  const measurement = fixture.tasks ? measureWorkflow(records('commands.jsonl')) : null;
  if (fixture.tasks) {
    assert.equal(measurement.cliCalls, 6);
    assert.equal(measurement.throughLocalArchive, true);
  }
  if (measurement) assert.equal(measurement.failedCliCalls, 0);
  const archiveHostClaims = trajectory.filter(
    (event) => event.type === 'work.claimed' && event.data.workId?.startsWith('archive:'),
  ).length;
  if (fixture.tasks) assert.equal(archiveHostClaims, 0);
  write('comparison', {
    scenario,
    runId: state.runId,
    finalStatus: terminal.state.status,
    checks: [
      scenario,
      'cold-recovery',
      fixture.hostReview
        ? 'host-review'
        : fixture.tasks
          ? 'team-verify-skill'
          : 'required-team-checks',
      ended ? 'archive-blocked-no-publication' : fixture.tasks ? 'local-archive' : 'remote-oids',
    ].map((id) => ({ id, status: 'passed' })),
    archiveMetrics: trajectory.find(
      (event) => event.data.changeLifecycleTransition?.transitionId === 'archive.completed',
    )?.data.observation.archiveMetrics,
    archiveHostClaims,
    ...(measurement ? { measurement } : {}),
    ...(exists('response-bytes') ? { responseBytes: read('response-bytes') } : {}),
  });
}

let reachedBoundary = false;
if (mode === 'first') {
  initialize();
  write('first-driver', { pid: process.pid, runId: state.runId });
  if (fixture.tasks) {
    startTasks();
    reachedBoundary = true;
  }
} else if (fixture.tasks || fixture.recover) {
  assert.equal(mode, 'finish');
  finishComparison();
  reachedBoundary = true;
} else {
  assert.equal(mode, 'finish');
  const before = read('cold-before');
  if (!upgrade) {
    const location = cli('locate-cold', ['run', 'locate', '--change', changeId]).result;
    assert.equal(location.kind, 'resume');
    assert.equal(location.candidates[0].runId, state.runId);
    assert(location.argv.includes(workspace));
  }
  if (driftScenario === 'read-input') {
    git(observer, 'switch', '-c', 'unapproved-build-input');
    const denied = pull('resume').result;
    assert.equal(denied.state.reconciliationRequired, true);
    git(observer, 'switch', branch);
    write('blocked-checkout', { runId: denied.state.runId, restoredBranch: branch });
  }
  if (observer && driftScenario !== 'active-read-input') observeOutsideChange();
  const action = driftScenario === 'external-commit' ? 'next' : 'resume';
  let upgradePreview;
  if (fixture.resumeRoot) {
    assert.notEqual(fixture.packageRoot, packageRoot);
    assert.equal(before.completions.length, 1);
    const preview = pull('upgrade-check').result;
    upgradePreview = preview;
    assert.equal(preview.runId, before.runId);
    assert(['same', 'compatible'].includes(preview.kind), JSON.stringify(preview));
    assert.equal(preview.origin.workId, before.workId);
    assert.deepEqual(records('decisions.jsonl'), read('upgrade-decisions'));
  }
  const recoveredView = pull(action).result;
  if (fixture.resumeRoot) {
    assert.equal(recoveredView.skillCompatibility.status, 'same');
    assert.deepEqual(records('decisions.jsonl'), read('upgrade-decisions'));
    const adopted = recordsAtTrajectory().filter((e) => e.type === 'composition.changed');
    assert.equal(adopted.length, upgradePreview.kind === 'compatible' ? 1 : 0);
    if (adopted.length) assert.deepEqual(adopted[0].data.executionOrigin, upgradePreview.origin);
  }
  assert.equal(
    recoveredView.state.reconciliationRequired,
    false,
    'A clean fast-forward should continue or reissue the dependent Work',
  );
  const recovered = snapshot(recoveredView);
  assert.equal(recovered.runId, before.runId);
  assert.equal(recovered.planId, before.planId);
  if (driftScenario === 'completed-read-input') {
    assert.equal(before.completions.length, 1, 'An original TDD completion must exist');
    assert.deepEqual(recovered.completions, []);
  } else {
    assert.deepEqual(recovered.completions, before.completions);
  }
  if (['read-input', 'completed-read-input'].includes(driftScenario)) {
    const changed = read('outside-package-change');
    const accepted = recovered.checkpoint.repositories.find(
      ({ repositoryId }) => repositoryId === observer,
    );
    assert.equal(accepted.externalInputHead, changed.head);
    assert.notEqual(recovered.workId, before.workId);
    assert.equal(recovered.checkEpoch, before.checkEpoch + 1);
    const protocol = lifecycle(recoveredView).buildProtocol;
    const affected = protocol.plan.packages.find((entry) => entry.repositoryIds.includes(observer));
    assert.deepEqual(protocol.invalidations.at(-1).affectedPackageIds, [affected.packageId]);
    assert.equal(protocol.invalidations.at(-1).source, 'workspace-input');
  } else {
    assert.deepEqual(recovered.checkpoint, before.checkpoint);
    assert.equal(recovered.workId, before.workId);
    assert.equal(recovered.checkEpoch, before.checkEpoch);
  }
  assert.notEqual(process.pid, read('first-driver').pid);
  write('cold-recovery', {
    before,
    recovered,
    firstPID: read('first-driver').pid,
    secondPID: process.pid,
  });
}
for (let step = 0; !reachedBoundary && step < 40; step++) {
  if (
    fixture.recover === 'submitted' &&
    fs.existsSync(path.join(evidence, 'package-executions.jsonl'))
  ) {
    const failed = cli('legacy-invalid-dispatch', ['run', 'next', '--run', state.runId], false);
    assert.match(
      failed.diagnostics[0].message,
      /Build Work write scope exceeds registered repositories/u,
    );
    const view = status();
    assert.equal(view.state.workExecution.status, 'submitted');
    const protocol = lifecycle(view).buildProtocol;
    assert.equal(protocol.packageCompletions.length, 0);
    write('submitted-boundary', {
      runId: state.runId,
      packageId: protocol.plan.packages[0].packageId,
      effects: writes(),
    });
    reachedBoundary = true;
    break;
  }
  const view = pull('next').result;
  const current = lifecycle(view);
  if (hotfix) {
    assert.equal(current.mode, 'hotfix');
    assert.notEqual(current.phase, 'design');
    if (current.buildProtocol) assert.equal(current.buildProtocol.strategy.tddMode, 'direct');
  }
  process.stdout.write(
    JSON.stringify({
      phase: current.phase,
      status: view.state.status,
      work: current.currentWork?.kind,
      completions: current.buildProtocol?.packageCompletions.length,
    }) + '\n',
  );
  if (view.state.status === 'completed') {
    verifyTerminal();
    if (fixture.worktree) verifyWorktrees();
    reachedBoundary = true;
    break;
  }
  if (view.state.status === 'waiting') {
    const decision = pull('decision').result;
    if (fixture.revisedDesign && exists('design-revision-start')) {
      const revision = read('design-revision-start');
      const prior = records('decisions.jsonl').find(({ kind }) => kind === 'specification-design');
      assert.equal(decision.decisionKind, 'specification-design');
      assert.notEqual(decision.requestId, prior.requestId);
      assert.equal(view.state.runId, revision.runId);
      assert.equal(git(workspaceId, 'status', '--porcelain'), '');
      const resumed = pull('resume').result;
      assert.equal(resumed.state.status, 'waiting');
      assert.equal(lifecycle(resumed).checkEpoch, current.checkEpoch);
      assert.equal(pull('decision').result.requestId, decision.requestId);
      write('design-revision', {
        runId: revision.runId,
        requestId: decision.requestId,
        planningHead: revision.head,
      });
      reachedBoundary = true;
      break;
    }
    assert(
      expectedDecisions.includes(decision.decisionKind),
      'Unexpected human decision: ' + decision.decisionKind,
    );
    assert(
      !records('decisions.jsonl').some((item) =>
        upgrade && exists('upgrade-result')
          ? item.requestId === decision.requestId
          : item.kind === decision.decisionKind,
      ),
      'Repeated human decision: ' + decision.decisionKind,
    );
    if (['specification-open', 'specification-design'].includes(decision.decisionKind))
      checkPlanningReview(decision);
    const response = {
      ...decision.responseTemplate,
      decision: 'approve',
      ...(decision.decisionKind === 'specification-open' ? { isolation } : {}),
      interaction: {
        channel: 'conversation',
        authorization: 'delegated',
        reference: 'Isolated automated package acceptance fixture',
      },
    };
    pull('decide', '--response-file', write('decision-response', response));
    log('decisions.jsonl', { kind: decision.decisionKind, requestId: decision.requestId });
    continue;
  }
  if (fixture.hotfixUpgrade && current.currentWork?.kind === 'build.configure') {
    const proposal = 'openspec/changes/' + changeId + '/proposal.md';
    fs.appendFileSync(path.join(workspace, proposal), '\nScope changed after Open.\n');
    commit(workspaceId, 'spec: expand the reviewed scope', [proposal]);
    const stopped = pull('next');
    assert(stopped.diagnostics.some(({ code }) => code === 'change.hotfix-scope-changed'));
    assert.equal(stopped.result.continuation.continuation, 'reobserve');
    assert.equal(lifecycle(stopped.result).currentWork.workId, current.currentWork.workId);
    assert.equal(lifecycle(stopped.result).mode, 'hotfix');
    const rejectedClaim = cli(
      'hotfix-claim-denied',
      [
        'run',
        'work-claim',
        '--run',
        state.runId,
        '--runner',
        'package-fixture-host',
        '--adapter',
        'manual',
        '--attempt',
        '1',
      ],
      false,
    );
    assert.equal(rejectedClaim.ok, false);
    const upgraded = pull('revise-strategy', '--mode', 'full').result;
    assert.equal(upgraded.state.runId, state.runId);
    assert.equal(lifecycle(upgraded).mode, undefined);
    assert.equal(lifecycle(upgraded).phase, 'design');
    assert.equal(lifecycle(upgraded).openApprovalDigest, current.openApprovalDigest);
    const claim = claimCurrent();
    inspectPacket(claim);
    build(claim);
    commit(workspaceId, 'spec: publish the revised design', [
      'openspec/changes/' + changeId + '/design.md',
    ]);
    const waiting = pull('next').result;
    assert.equal(waiting.state.status, 'waiting');
    assert.equal(pull('decision').result.decisionKind, 'specification-design');
    write('hotfix-upgrade', { runId: state.runId, phase: 'design', status: 'waiting' });
    reachedBoundary = true;
    break;
  }
  if (current.phase === 'archive' && !current.currentWork) {
    if (upgrade && !exists('upgrade-result')) {
      recoverDesignRevision({
        fixture,
        workspace,
        changeId,
        repository,
        markerPath,
        runId: state.runId,
        commit,
        git,
        cli,
        pull,
        status,
        snapshot,
        write,
        recordsAtTrajectory,
        selectPackage(dir) {
          entry = path.join(dir, 'bin', 'repoctopus.js');
        },
        executeDesign(interrupt = false) {
          interruptSubmission = interrupt;
          const claim = claimCurrent();
          inspectPacket(claim);
          build(claim);
        },
      });
      continue;
    }
    if (fixture.revisedDesign && !exists('design-revision-start')) {
      const name = business[0];
      fs.appendFileSync(
        path.join(repository(name), markerPath),
        'Revised after end-to-end verification.\n',
      );
      commit(name, 'docs: refine the implementation before planning', [markerPath]);
      const tasks = 'openspec/changes/' + changeId + '/tasks.md';
      const taskFile = path.join(workspace, tasks);
      fs.writeFileSync(
        taskFile,
        fs
          .readFileSync(taskFile, 'utf8')
          .replace('the exact approved marker', 'the revised approved marker'),
      );
      commit(workspaceId, 'docs: record revised acceptance after implementation', [tasks]);
      write('design-revision-start', {
        runId: state.runId,
        head: git(workspaceId, 'rev-parse', 'HEAD'),
      });
      continue;
    }
    if (gitPublication && !exists('advanced-target')) {
      const name = business[0];
      const oldHead = git(name, 'rev-parse', 'HEAD');
      const peer = path.join(root, 'target-peer');
      run(
        'git',
        ['clone', '--branch', target, git(name, 'remote', 'get-url', 'origin'), peer],
        root,
      );
      fs.writeFileSync(path.join(peer, 'target-only.txt'), 'Independent team change.\n');
      run('git', ['add', '--', 'target-only.txt'], peer);
      run(
        'git',
        [
          '-c',
          'user.name=Target fixture',
          '-c',
          'user.email=target@example.invalid',
          'commit',
          '-m',
          'Advance shared target',
        ],
        peer,
      );
      run('git', ['push', 'origin', target], peer);
      const targetOid = run('git', ['rev-parse', 'HEAD'], peer).stdout.trim();
      run('git', ['cat-file', '-e', targetOid], repository(name), [128, 1]);
      write('advanced-target', { repositoryId: name, oldHead, targetOid });
    }
    prepareArchive();
    if (fixture.recover === 'end') {
      write('cold-before', snapshot(status()));
      reachedBoundary = true;
      break;
    }
    if (gitPublication) {
      const { repositoryId, oldHead, targetOid } = read('advanced-target');
      assert.equal(git(repositoryId, 'rev-parse', 'HEAD'), oldHead);
      git(repositoryId, 'cat-file', '-e', targetOid);
    }
    continue;
  }
  if (
    mode === 'first' &&
    fixture.recover !== 'end' &&
    fixture.recover !== 'submitted' &&
    current.currentWork?.kind === 'build.execute' &&
    current.buildProtocol.packageCompletions.length === (fixture.recover ? 0 : 1)
  ) {
    const boundary = snapshot(view);
    if (fixture.recover) {
      assert.equal(current.protocol, undefined);
      assert.equal(current.buildProtocol.plan.packages.length, business.length);
      implementTasks();
    }
    if (driftScenario === 'future-backend') {
      const external = read('future-backend-drift');
      const accepted = boundary.checkpoint.repositories.find(
        ({ repositoryId }) => repositoryId === 'backend',
      );
      assert.equal(accepted.externalInputHead, external.head);
      assert.equal(boundary.completions[0].packageId, external.activePackage);
    }
    if (fixture.resumeRoot) write('upgrade-decisions', records('decisions.jsonl'));
    write('cold-before', boundary);
    reachedBoundary = true;
    break;
  }
  const claim = claimCurrent();
  inspectPacket(claim);
  if (current.currentWork.kind === 'specification.close' && externalArchive) {
    const original = status().state;
    const openspec = path.join(
      path.dirname(fixture.bridgeRoot ?? fixture.packageRoot),
      '@fission-ai',
      'openspec',
      'bin',
      'openspec.js',
    );
    run(
      process.execPath,
      [openspec, 'archive', changeId, '--yes', '--store', 'package-workflow', '--json'],
      workspace,
    );
    const head = commit(workspaceId, 'docs: archive externally before reporting closure', [
      'openspec',
    ]);
    assert.equal(head, git(workspaceId, 'rev-parse', 'HEAD'));
    build(claim);
    const accepted = status().state;
    const recover = (oid, ok = true) =>
      cli(
        'external-' + oid,
        ['run', 'recover-archive', '--run', state.runId, '--archive-commit', oid],
        ok,
      );
    const before = writes();
    recover(git(workspaceId, 'rev-parse', head + '^'), false);
    assert.deepEqual(status().state, accepted);
    assert.equal(recover(head).result.adopted, true);
    assert.equal(recover(head).result.adopted, false);
    const resumed = pull('resume').result;
    assert.equal(resumed.state.runId, state.runId);
    assert.equal(lifecycle(resumed).currentWork.kind, 'delivery.publish');
    assert.equal(
      lifecycle(resumed).archiveDeliveryInput.evidenceBundleId,
      original.changeLifecycle.archiveDeliveryInput.evidenceBundleId,
    );
    assert.deepEqual(writes(), before);
    write('external-close', { head, workId: current.currentWork.workId });
    continue;
  }
  build(claim);
  if (current.currentWork.kind === 'specification.plan' && !exists('design-revision-start')) {
    const accepted = status().state;
    assert(accepted.workExecution.acceptedSubmission?.payloadDigest);
    assert(current.openApprovalDigest);
    for (const reason of ['workspace-dirty', 'workspace-unpublished']) {
      const deferred = pull('next');
      assert.equal(deferred.result.continuation.continuation, 'awaiting-correction');
      assert.equal(deferred.result.continuation.reason, reason);
      for (const action of ['status', 'resume']) {
        const observed = pull(action);
        assert.deepEqual(observed.result.continuation, deferred.result.continuation);
        assert(observed.nextActions.some((instruction) => /run next/.test(instruction)));
      }
      assert(
        deferred.diagnostics.some(
          ({ code, message }) => code === 'planning.' + reason && /publish/i.test(message),
        ),
      );
      assert.equal(deferred.result.state.runId, accepted.runId);
      assert.deepEqual(deferred.result.state.workExecution, accepted.workExecution);
      assert.equal(lifecycle(deferred.result).openApprovalDigest, current.openApprovalDigest);
      assert.equal(lifecycle(deferred.result).currentWork.workId, current.currentWork.workId);
      if (reason === 'workspace-dirty') {
        git(workspaceId, 'add', '--', 'openspec/changes/' + changeId + '/design.md');
        git(
          workspaceId,
          'commit',
          '--no-gpg-sign',
          '-m',
          'docs: detail isolated Verify and Archive acceptance',
        );
      } else {
        git(workspaceId, 'push');
      }
    }
  }
  if (current.currentWork.kind === 'specification.close') {
    assert.equal(status().hostStep.kind, 'archive-publish');
    assert.equal(publish().stage, 'specification-closed');
  }
  if (current.currentWork.kind === 'delivery.publish') recoverPublication();
}
assert(reachedBoundary, 'Workflow exceeded the bounded action budget');

function verifyWorktrees() {
  const before = writes();
  const front = repository('web-front'),
    back = repository('backend'),
    linked = workspace;
  workspace = path.join(primary, workspaceId);
  const select = ['worktree', 'cleanup', '--run', state.runId];
  const preview = cli('preview-cleanup', select).result;
  assert(!fs.existsSync(front), JSON.stringify({ preview, automatic: read('automatic-cleanup') }));
  const automatic = read('automatic-cleanup');
  assert.deepEqual(
    automatic.results.map((c) => [c.id, c.reason]),
    [
      ['backend', 'locked-or-unregistered'],
      ['web-front', 'removed'],
      ['workspace', 'current-directory'],
    ],
  );
  assert(fs.existsSync(back) && fs.existsSync(linked));
  run('git', ['worktree', 'unlock', back], path.join(primary, 'backend'));
  const scoped = cli('scoped-cleanup', [...select, '--repository-id', 'backend', '--apply']).result;
  assert.deepEqual(
    scoped.results.map((c) => [c.id, c.reason]),
    [['backend', 'removed']],
  );
  assert(!fs.existsSync(back) && fs.existsSync(linked));
  const result = cli('retry-cleanup', [...select, '--apply']).result;
  assert(!fs.existsSync(back) && !fs.existsSync(linked), JSON.stringify(result));
  for (const name of names) {
    const cwd = path.join(primary, name);
    assert.equal(run('git', ['branch', '--show-current'], cwd).stdout.trim(), target);
    run('git', ['show-ref', '--verify', 'refs/heads/' + branch], cwd);
    assert(!run('git', ['worktree', 'list', '--porcelain'], cwd).stdout.includes(project));
  }
  const located = cli('retained-locate', ['run', 'locate', '--change', changeId]).result;
  assert.equal(located.kind, 'done');
  assert.equal(located.candidates[0].runId, state.runId);
  const saved = pull('status').result;
  assert.equal(saved.state.runId, state.runId);
  assert.equal(saved.state.status, 'completed');
  assert.deepEqual(saved.state.changeLifecycle.publicationReceipt, read('published-receipt'));
  assert(
    fs.existsSync(path.join(saved.archive, '.repoctopus', 'runs', state.runId, 'trajectory.jsonl')),
  );
  for (const action of ['resume', 'next']) assert.deepEqual(pull(action).nextActions, []);
  assert(
    cli('repeat-cleanup', [...select, '--apply']).result.results.every(
      (c) => c.reason === 'already-removed',
    ),
  );
  assert.deepEqual(writes(), before);
  write('worktree-recovery', {
    automatic: read('automatic-cleanup'),
    scoped,
    retry: result,
    status: saved.state.status,
  });
}
