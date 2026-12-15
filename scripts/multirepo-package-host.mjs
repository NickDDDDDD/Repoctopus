import { recoverDesignRevision } from './design-upgrade-acceptance.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import { URL } from 'node:url';

const [manifestPath, mode] = process.argv.slice(2);
const fixture = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const { root, evidence, packageRoot, gitPort, apiPort } = fixture;
const hotfix = fixture.hotfix === true;
const gitPublication = fixture.gitPublication === true;
const yaml = createRequire(path.join(packageRoot, 'package.json'))('yaml');
const upgrade = Boolean(fixture.releaseRoot);
const restoreConfig = process.env.REPOCTOPUS_RESTORE_CONFIG;
const beforeRecovery = process.env.REPOCTOPUS_BEFORE_RECOVERY_TGZ;
const policyFile = path.join(evidence, 'approval-policy.yaml');
const isolation =
  upgrade && process.env.REPOCTOPUS_UPGRADE_ISOLATION === 'current' ? 'current' : 'branch';
let entry = path.join(packageRoot, 'bin', 'repoctopus.js');
const supervisor = path.join(import.meta.dirname, 'package-e2e-command.mjs');
const project = path.join(root, 'project');
const workspaceId = 'workspace';
const workspace = path.join(project, workspaceId);
const driftScenario = process.env.REPOCTOPUS_WORKFLOW_E2E_DRIFT;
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
const integratedBackend = upgrade && process.env.REPOCTOPUS_UPGRADE_INTEGRATED === '1';
const pendingBusiness = business.filter((id) => !integratedBackend || id !== 'backend');
const participants = observer ? [...business, observer] : business;
const expectedDecisions = [
  'specification-open',
  ...(hotfix ? [] : ['specification-design']),
  ...(readConsumer ? ['build-plan-risk'] : []),
];
const names = [workspaceId, ...participants];
const changeId = 'verify-package-workflow';
const branch = (gitPublication ? 'TempBranch_' : 'change/') + changeId;
const target = 'main';
const codehubCandidate = process.env.REPOCTOPUS_CODEHUB_HANDOFF_TGZ;
const regionalCandidate = process.env.REPOCTOPUS_CODEHUB_REGIONAL_TGZ;
const hostFor = (name) =>
  regionalCandidate && name === workspaceId ? 'codehub-dg-y.huawei.com' : remoteHost;
// Git's curloptResolve below pins every remote to the local fixture.
const remoteHost = codehubCandidate ? 'fixture.codehub.huawei.com' : 'github-fixture.localhost';
const markerPath = 'docs/acceptance.txt';
const externalPath = 'external-team.txt';
const markers = Object.fromEntries(business.map((name) => [name, 'Workflow acceptance ' + name]));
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
  REPOCTOPUS_GITHUB_TOKEN: 'local-fixture-only',
};
for (const key of Object.keys(env)) {
  if (key.startsWith('OTEL_')) delete env[key];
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
const log = (name, value) =>
  fs.appendFileSync(path.join(evidence, name), JSON.stringify(value) + '\n');
const repository = (name) => path.join(project, name);

function run(command, argv, cwd, expected = [0]) {
  const result = spawnSync(process.execPath, [supervisor, '90000', command, ...argv], {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  log('commands.jsonl', {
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
let interruptSubmission = false;
function cli(label, argv, expectOk = true) {
  if (restoreConfig && ['archive-prepare', 'archive-publish', 'recover-archive'].includes(argv[1]))
    argv.push('--policy', policyFile);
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
  if (restoreConfig) write('deferred-profile', profile);
  else if (!fixture.hostReview)
    projectApprove(
      'configure-verify',
      cli('configure-verify', [
        'project',
        'configure-verify',
        '--candidate',
        write('profile', profile),
      ]),
    );
  const configFile = path.join(workspace, 'repoctopus.yaml');
  const config = yaml.parse(fs.readFileSync(configFile, 'utf8'));
  assert.equal(config.repositories.length, names.length);
  if (fixture.hostReview) assert.equal(config.profiles[0].nodes[0].type, 'host-review');
  config.delivery = {
    checkpoint: {
      automatic: false,
      protectedBranches: ['main', 'master'],
      commitMessagePattern: '.+',
      quickChecks: {},
    },
    publication: gitPublication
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
  if (restoreConfig) {
    fs.writeFileSync(policyFile, yaml.stringify(config));
    delete config.delivery;
    config.profiles = [];
    write('startup-config', config);
  }
  fs.writeFileSync(configFile, yaml.stringify(config));
  for (const name of names) {
    if (git(name, 'status', '--porcelain'))
      commit(name, 'test: configure package acceptance', ['.']);
    git(name, 'switch', '-c', branch);
    git(name, 'push', '-u', 'origin', branch);
  }
  const started = cli('run-start', [
    'run',
    'start',
    '--change',
    changeId,
    '--target',
    target,
    ...(hotfix
      ? ['--mode', 'hotfix', '--isolation', 'branch']
      : ['--execution-mode', 'autonomous', '--tdd-mode', 'tdd']),
  ]);
  state.runId = started.runId;
  assert.equal(typeof state.runId, 'string');
  write('operator', state);
}

function claimCurrent(attempt = 1) {
  const view = status();
  const l = lifecycle(view);
  assert(l.currentWork, 'No current Work');
  const key =
    'claim-' + l.checkEpoch + '-' + l.currentWork.kind + (attempt === 1 ? '' : '-' + attempt);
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
      String(attempt),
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
  );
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
    const draft = {
      'proposal.md':
        '# Proposal\n\n## Why\n\nExercise the packaged Windows multi-repository workflow through isolated Git publication and a local GitHub-compatible API.\n\n## What Changes\n\n- Add independent diagnostic markers to web-front and backend in the isolated acceptance branches.\n\n## Capabilities\n\n### New Capabilities\n\n- ' +
        capability +
        ': versioned acceptance markers used by the isolated Verify profile.\n\n## Impact\n\nTwo docs-only files in local experiment repositories. Publish three review requests against the isolated acceptance baseline. No production merges.\n',
      'design.md':
        '# Design\n\n## Context\n\nThree local experiment repositories use one newly initialized OpenSpec Store. Only web-front and backend need marker files.\n\n## Goals / Non-Goals\n\nVerify managed workflow behavior on the installed candidate. Keep changes and fixture PRs on isolated branches.\n\n## Decisions\n\nUse autonomous TDD and ' +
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
    if (process.env.REPOCTOPUS_EXTERNAL_ARCHIVE === '1') {
      draft['.openspec.yaml'] = 'schema: spec-driven\ncreated: 2026-12-16\n';
      draft['notes.md'] = 'External archive acceptance\n';
    }
    if (process.env.REPOCTOPUS_ARCHIVE_EOL === '1') {
      git(workspaceId, 'config', 'core.autocrlf', 'true');
      for (const name of Object.keys(draft)) draft[name] = draft[name].replaceAll('\n', '\r\n');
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
      '\n## Verification and recovery\n\nUse independent marker packages with real RED/GREEN checks. Resume the same Run after the first completed package. Verify exact contents and recover a lost specification PR response.\n';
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
          writeScopes: [{ repositoryId: name, paths: [markerPath] }],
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
    const alreadyIntegrated =
      integratedBackend && name === 'backend' && exists('integrated-backend');
    const original = alreadyIntegrated
      ? records('package-executions.jsonl').find((r) => r.repository === name)
      : undefined;
    if (alreadyIntegrated) {
      assert.equal(before, read('integrated-backend').backendHead);
      assert.equal(git(name, 'diff', original.after, before, '--', markerPath), '');
    }
    const red = alreadyIntegrated
      ? { pid: original.red.pid, status: original.red.code }
      : check(name, 1);
    const absolute = path.join(repository(name), markerPath);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    if (!alreadyIntegrated) fs.writeFileSync(absolute, markers[name] + '\n');
    const green = check(name, 0);
    const regression = check(name, 0);
    const after = alreadyIntegrated
      ? before
      : commit(name, 'docs: add isolated acceptance marker', [markerPath]);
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
              redEvidenceId: (original?.invocation ?? invocation) + '-red',
              greenEvidenceId: invocation + '-green',
              regressionEvidenceId: invocation + '-regression',
            },
          }),
      implementationDigest: hash(fs.readFileSync(absolute)),
    };
    message = alreadyIntegrated
      ? 'Rechecked the already integrated backend against its original RED and freshly ran GREEN and regression. No Git mutation.'
      : 'Executed the assigned package only. Real RED=1, GREEN=0 and regression=0, then pushed the checked commit. ' +
        'Checks used the precise approved marker.';
  } else if (kind === 'build.check' || kind === 'evidence.verify') {
    assert.equal(input.build.packageCompletions.length, 2);
    const records = fs
      .readFileSync(path.join(evidence, 'package-executions.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    const inspected = business.map((name) => {
      const entry = records.findLast((record) => record.repository === name);
      assert.equal(git(name, 'rev-parse', 'HEAD'), entry.after);
      if (entry.before === entry.after) {
        assert.equal(entry.after, read('integrated-backend').backendHead);
        assert.equal(
          git(
            name,
            'merge-base',
            '--is-ancestor',
            entry.after,
            read('integrated-backend').backendTarget,
          ),
          '',
        );
      } else assert.equal(git(name, 'diff', '--name-only', entry.before, entry.after), markerPath);
      assert.equal(git(name, 'diff', '--check', entry.before, entry.after), '');
      assert.equal(git(name, 'status', '--porcelain'), '');
      const content = fs.readFileSync(path.join(repository(name), markerPath), 'utf8');
      assert(content.startsWith(markers[name] + '\n'));
      assert.equal(content, markers[name] + '\n');
      return { name, head: entry.after, digest: hash(content) };
    });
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
    const archive = input.archiveDeliveryInput;
    assert(archive && archive.changeId === changeId);
    assert.equal(archive.changeBranch.targetBranch, target);
    assert.deepEqual(
      archive.businessDeliveries.map((delivery) => delivery.repositoryId).sort(),
      [...pendingBusiness].sort(),
    );
    assert(
      archive.businessDeliveries.every(
        (delivery) => delivery.sourceBranch === branch && delivery.targetBranch === target,
      ),
    );
    assert.equal(
      archive.changeBranch.remoteOid,
      git(
        workspaceId,
        'rev-parse',
        exists('external-close') && kind === 'specification.close'
          ? 'HEAD^'
          : restoreConfig === 'local'
            ? 'HEAD^'
            : 'HEAD',
      ),
    );
    for (const name of names) assert.equal(git(name, 'status', '--porcelain'), '');
    message =
      kind === 'specification.close'
        ? 'Reviewed the accepted Verify evidence and current Archive packet. The Provider may close the approved Change in the isolated checkout using the frozen publication coordinates.'
        : 'Reviewed the executed specification Closure and the published source OIDs. Deliver two business PRs and one specification PR on the approved isolated target branches.';
  } else throw new Error('Unsupported Work ' + kind);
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
    if (beforeRecovery) {
      // Preserve the actual Runtime checkbox output for the external archive
      // commit, leaving the preflight commit at its unchecked task projection.
      const completed = fs.readFileSync(path.join(workspace, task), 'utf8');
      assert.equal(completed.match(/^- \[x\]/gmu)?.length, business.length);
      write('verified-checkboxes', { task, completed });
      // Keep the completed working copy visible to Verify until OpenSpec moves it.
      assert.equal(
        git(workspaceId, 'show', 'HEAD:' + task).match(/^- \[ \]/gmu)?.length,
        business.length,
      );
    } else commit(workspaceId, 'docs: record task completion', [task]);
  }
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
  const oid = git(workspaceId, 'rev-parse', 'HEAD');
  const intent = {
    schemaVersion: 3,
    changeId,
    changeBranch: {
      repositoryId: workspaceId,
      remoteIdentity: hostFor(workspaceId) + '/acceptance/' + workspaceId,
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
      actions: gitPublication ? ['push'] : ['push', 'merge_request'],
    })),
    businessSplitReason: {
      kind: 'multi_repository',
      summary: 'Independent markers in two repositories.',
    },
  };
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
  cli('archive-prepare', [
    'run',
    'archive-prepare',
    '--run',
    state.runId,
    '--evidence-attempt',
    accepted.attempt,
    '--intent',
    write('intent', intent),
  ]);
  write('archive-write-baseline', writes());
}

function publish() {
  return pull(
    'archive-publish',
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
  ).result.value;
}
function recoverPublication() {
  if (codehubCandidate) {
    const argv = ['run', 'archive-publish', '--run', state.runId, '--work-attempt', '1'];
    const failure = cli('codehub-before', [...argv], false);
    assert.match(
      failure.diagnostics[0].message,
      /Unsupported GitHub remote identity: fixture\.codehub\.huawei\.com/u,
    );
    const original = status();
    assert.equal(original.hostStep.kind, 'archive-publish');
    const before = writes();
    function installHandoff(candidate, directory) {
      const installation = path.join(root, directory);
      run(
        process.execPath,
        [
          process.env.npm_execpath,
          'install',
          '--ignore-scripts',
          '--omit=dev',
          '--no-audit',
          '--no-fund',
          '--prefix',
          installation,
          candidate,
        ],
        root,
      );
      entry = path.join(installation, 'node_modules', 'repoctopus', 'bin', 'repoctopus.js');
    }
    installHandoff(codehubCandidate, 'codehub-handoff');
    let afterWorkspacePush;
    if (regionalCandidate) {
      const regionalFailure = cli(
        'codehub-regional-before',
        [...argv, '--codehub-manual-mr'],
        false,
      );
      assert.match(
        regionalFailure.diagnostics[0].message,
        /Unsupported GitHub remote identity: codehub-dg-y\.huawei\.com\/acceptance\/workspace/u,
      );
      afterWorkspacePush = writes();
      assert.deepEqual(
        afterWorkspacePush.slice(before.length).map((r) => r.repository),
        [workspaceId],
      );
      assert.equal(status().hostStep.kind, 'archive-publish');
      installHandoff(regionalCandidate, 'codehub-regional');
    }
    const accepted = cli('codehub-result', [...argv, '--codehub-manual-mr']).result.value;
    assert.equal(accepted.run.state.runId, state.runId);
    assert.equal(accepted.run.state.status, 'completed');
    assert(accepted.receipt.items.every((item) => item.mergeRequest === null));
    assert.equal(accepted.manualMergeRequests.length, accepted.receipt.items.length);
    assert(
      accepted.manualMergeRequests.some(
        (item) =>
          item.role === 'specification' &&
          item.remoteIdentity === hostFor(workspaceId) + '/acceptance/' + workspaceId,
      ),
    );
    if (afterWorkspacePush) assert.deepEqual(writes(), afterWorkspacePush);
    assert.deepEqual(pulls(), []);
    assert.deepEqual(
      writes()
        .slice(before.length)
        .map((r) => r.repository),
      [workspaceId],
    );
    write('published-receipt', accepted.receipt);
    write('publication-recovery', {
      runId: state.runId,
      mode: 'codehub',
      digest: hash(fs.readFileSync(regionalCandidate ?? codehubCandidate)),
      afterWorkspacePush,
      before,
      after: writes(),
    });
    return;
  }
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
  const argv = [
    entry,
    'run',
    'archive-publish',
    '--run',
    state.runId,
    '--work-attempt',
    '1',
    '--workspace',
    workspace,
    '--json',
  ];
  if (restoreConfig) argv.push('--policy', policyFile);
  const lost = run(process.execPath, argv, workspace, [0, 1, 2]);
  write('lost-response', { exit: lost.status, stdout: lost.stdout, stderr: lost.stderr });
  const unknown = status();
  assert.equal(unknown.state.workExecution.continuation, 'reconcile');
  assert.equal(unknown.hostStep.kind, 'archive-publish');
  assert(unknown.hostStep.argv.includes(state.runId));
  assert.equal(pulls().length, pendingBusiness.length + 1);
  assert(records('requests.jsonl').some((item) => item.service === 'fault'));
  const afterCreate = writes();
  const created = pulls();
  assert.equal(
    afterCreate.slice(baseline.length).filter((item) => item.service === 'api').length,
    pendingBusiness.length + 1,
  );
  for (const mode of ['resume', 'next']) {
    const view = pull(mode).result;
    assert.equal(view.state.runId, state.runId);
    assert.equal(view.state.workExecution.continuation, 'reconcile');
    assert.deepEqual(
      view.state.workExecution.hostInvocation,
      unknown.state.workExecution.hostInvocation,
    );
  }
  run(process.execPath, argv, workspace, [0, 1, 2]);
  assert.deepEqual(writes(), afterCreate);
  fs.writeFileSync(path.join(root, 'reveal-pr'), 'visible\n');
  const accepted = publish();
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
  assert.deepEqual(pulls(), created);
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
  assert.equal(spec.provenance, 'recovered');
  write('published-receipt', accepted.receipt);
  write('publication-recovery', {
    runId: state.runId,
    invocation: unknown.state.workExecution.hostInvocation,
    writesBefore: baseline,
    writesAfterCreate: afterCreate,
    writesAfterRecovery: writes(),
    adoptedPR: spec.mergeRequest,
    createdPRs: created,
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
            ...(integratedBackend ? ['build.execute'] : []),
            'build.check',
            'evidence.verify',
          ]
        : []),
      'specification.close',
      ...(exists('outside-after-next') && read('outside-after-next').phase === 'design'
        ? ['specification.plan']
        : []),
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
  assert.equal(receipt.items.length, pendingBusiness.length + 1);
  if (integratedBackend) {
    assert(!pulls().some((pr) => pr.repository === 'backend'));
    assert(!receipt.items.some((item) => item.repositoryId === 'backend'));
    assert.equal(git('backend', 'ls-remote', '--heads', 'origin', 'refs/heads/' + branch), '');
  }
  for (const item of receipt.items) {
    const matches = pulls().filter(
      (pr) =>
        pr.repository === item.repositoryId &&
        pr.head.ref === item.sourceBranch &&
        pr.base.ref === item.targetBranch,
    );
    if (gitPublication || codehubCandidate) {
      assert.equal(matches.length, 0);
      assert.equal(item.mergeRequest, null);
    } else {
      assert.equal(matches.length, 1);
      assert.equal(matches[0].number, item.mergeRequest.number);
      assert.equal(matches[0].head.sha, item.publishedOid);
    }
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
    assert.deepEqual(response.nextActions, []);
    assert.deepEqual(durable(), hashes);
    assert.deepEqual(writes(), effects);
  }
  for (const name of business) {
    assert.equal(
      records('package-executions.jsonl').filter((item) => item.repository === name).length,
      upgrade && (name === 'web-front' || integratedBackend) ? 2 : 1,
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
    process.env.REPOCTOPUS_EXTERNAL_ARCHIVE === '1' ? 6 : 4,
  );
  assert(tree.includes('openspec/specs/' + changeId + '-markers/spec.md'));
  const effectsAfterPrepare = effects.slice(read('archive-write-baseline').length);
  assert.equal(
    effectsAfterPrepare.filter((item) => item.service === 'api').length,
    gitPublication || codehubCandidate ? 0 : pendingBusiness.length + 1,
  );
  assert.deepEqual(
    effectsAfterPrepare.filter((item) => item.service === 'git').map((item) => item.repository),
    restoreConfig === 'pushed'
      ? ['workspace', 'workspace', 'workspace']
      : exists('external-close')
        ? ['workspace', 'workspace']
        : ['workspace'],
  );
  if (exists('external-close')) assert.equal(spec.publishedOid, read('external-close').head);
  return write('terminal', { runId: state.runId, status: 'completed', hashes, receipt });
}

function inspectPacket(claim) {
  assert(claim.executionAcquired);
  const layers = claim.packet.context.layers.filter((layer) =>
    ['action-skill', 'augmentation-skill'].includes(layer.kind),
  );
  assert(layers.some((layer) => layer.kind === 'action-skill'));
  for (const layer of layers) assert(layer.content.trim().length > 60);
  const kind = claim.packet.work.kind;
  const method = {
    'change.intake': 'grilling',
    'specification.plan': 'codebase-design',
    'build.execute': hotfix ? undefined : 'tdd',
    'evidence.verify': 'code-review',
  }[kind];
  if (method) assert(layers.some((layer) => layer.source === method));
  log('skills.jsonl', {
    kind,
    invocation: claim.invocation.invocationId,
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

if (mode === 'first') {
  initialize();
  write('first-driver', { pid: process.pid, runId: state.runId });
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
  const recoveredView = pull(action).result;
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
let reachedBoundary = false;
for (let step = 0; step < 40; step++) {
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
  if (
    restoreConfig &&
    view.hostStep?.kind === 'configure-verify' &&
    !exists('configure-verify-accepted')
  ) {
    projectApprove(
      'configure-verify',
      cli('configure-verify', [
        'project',
        'configure-verify',
        '--candidate',
        path.join(evidence, 'deferred-profile.json'),
        '--run',
        state.runId,
      ]),
    );
    commit(workspaceId, 'test: add approved Verify profile after Build Check', ['repoctopus.yaml']);
    pull('resume');
    continue;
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
        claimCurrent,
        executeDesign(interrupt = false, attempt = 1) {
          interruptSubmission = interrupt;
          const claim = claimCurrent(attempt);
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
    if (gitPublication) {
      const { repositoryId, oldHead, targetOid } = read('advanced-target');
      assert.equal(git(repositoryId, 'rev-parse', 'HEAD'), oldHead);
      git(repositoryId, 'cat-file', '-e', targetOid);
    }
    continue;
  }
  if (
    mode === 'first' &&
    current.currentWork?.kind === 'build.execute' &&
    current.buildProtocol.packageCompletions.length === 1
  ) {
    const boundary = snapshot(view);
    if (driftScenario === 'future-backend') {
      const external = read('future-backend-drift');
      const accepted = boundary.checkpoint.repositories.find(
        ({ repositoryId }) => repositoryId === 'backend',
      );
      assert.equal(accepted.externalInputHead, external.head);
      assert.equal(boundary.completions[0].packageId, external.activePackage);
    }
    write('cold-before', boundary);
    reachedBoundary = true;
    break;
  }
  const claim = claimCurrent();
  inspectPacket(claim);
  if (
    current.currentWork.kind === 'specification.close' &&
    process.env.REPOCTOPUS_EXTERNAL_ARCHIVE === '1'
  ) {
    const original = status().state;
    const openspec = path.join(
      path.dirname(fixture.bridgeRoot ?? fixture.packageRoot),
      '@fission-ai',
      'openspec',
      'bin',
      'openspec.js',
    );
    if (beforeRecovery) {
      const { task, completed } = read('verified-checkboxes');
      assert.equal(fs.readFileSync(path.join(workspace, task), 'utf8'), completed);
    }
    run(
      process.execPath,
      [openspec, 'archive', changeId, '--yes', '--store', 'package-workflow', '--json'],
      workspace,
    );
    // A separate Git client may stage the untouched CRLF checkout without a clean filter.
    if (process.env.REPOCTOPUS_ARCHIVE_EOL === '1') {
      git(workspaceId, '-c', 'core.autocrlf=false', 'add', '--', 'openspec/');
      git(workspaceId, 'commit', '-m', 'docs: archive externally with unfiltered Windows checkout');
      git(workspaceId, 'push');
    } else {
      commit(workspaceId, 'docs: archive externally before submitting the close Outcome', [
        'openspec',
      ]);
    }
    const head = git(workspaceId, 'rev-parse', 'HEAD');
    write('external-close', { head, workId: current.currentWork.workId });
    build(claim);
    const accepted = status().state;
    const next = pull('next');
    fs.copyFileSync(
      path.join(workspace, '.repoctopus', 'runs', state.runId, 'trajectory.jsonl'),
      path.join(evidence, 'post-close-trajectory.jsonl'),
    );
    write('outside-after-next', {
      diagnostics: next.diagnostics,
      phase: next.result.state.changeLifecycle.phase,
      work: next.result.state.changeLifecycle.currentWork?.kind,
    });
    if (next.result.state.changeLifecycle.currentWork?.kind === 'specification.plan') {
      const plan = claimCurrent();
      inspectPacket(plan);
      const candidate = fs
        .readdirSync(evidence)
        .filter((n) => n.startsWith('result-'))
        .map((n) => JSON.parse(fs.readFileSync(path.join(evidence, n), 'utf8')))
        .find((x) => x.kind === 'build-strategy-candidate');
      assert(candidate);
      submit(plan, candidate, 'Reconfirmed the previously approved strategy.');
      for (let index = 0; index < 3; index++) {
        const response = cli('stuck-' + index, ['run', 'next', '--run', state.runId]);
        assert.equal(response.diagnostics[0].code, 'runtime.planning-observation-unavailable');
      }
    }
    if (!process.env.REPOCTOPUS_RECOVER_TGZ) {
      assert.equal(next.result.state.changeLifecycle.phase, 'archive');
      assert.equal(next.diagnostics[0].code, 'change.archive-reconciliation-required');
    }
    const currentState = status().state;
    write('external-repro', {
      original: original.stateVersion,
      accepted: accepted.stateVersion,
      latest: currentState.stateVersion,
      work: currentState.changeLifecycle.currentWork?.kind,
    });
    fs.copyFileSync(
      path.join(workspace, '.repoctopus', 'runs', state.runId, 'trajectory.jsonl'),
      path.join(evidence, 'external-trajectory.jsonl'),
    );
    if (restoreConfig) {
      fs.writeFileSync(
        path.join(workspace, 'repoctopus.yaml'),
        yaml.stringify(read('startup-config')),
      );
      git(workspaceId, 'add', '--', 'repoctopus.yaml');
      git(workspaceId, 'commit', '-m', 'test: restore Run startup config after publishing archive');
      if (restoreConfig === 'pushed') git(workspaceId, 'push');
      write('restored-config', {
        head: git(workspaceId, 'rev-parse', 'HEAD'),
        pushed: restoreConfig === 'pushed',
      });
    }
    const installRecovery = (candidatePath, name) => {
      const installation = path.join(root, name);
      run(
        process.execPath,
        [
          process.env.npm_execpath,
          'install',
          '--ignore-scripts',
          '--omit=dev',
          '--no-audit',
          '--no-fund',
          '--prefix',
          installation,
          candidatePath,
        ],
        root,
      );
      entry = path.join(installation, 'node_modules', 'repoctopus', 'bin', 'repoctopus.js');
      write(name + '-package', { digest: hash(fs.readFileSync(candidatePath)) });
    };
    const invokeRecovery = (oid, ok = true) =>
      cli(
        'recovery-' + Date.now(),
        ['run', 'recover-archive', '--run', state.runId, '--archive-commit', oid],
        ok,
      );
    const beforeEffects = writes();
    if (beforeRecovery) {
      installRecovery(beforeRecovery, 'before-recovery');
      const rejected = invokeRecovery(head, false);
      assert.match(rejected.diagnostics[0].message, /content .*tasks\.md.*first difference/u);
      assert.deepEqual(writes(), beforeEffects);
    }
    const candidatePath = process.env.REPOCTOPUS_RECOVER_TGZ;
    if (candidatePath) installRecovery(candidatePath, 'recovery');
    invokeRecovery(git(workspaceId, 'rev-parse', head + '^'), false);
    assert.equal(invokeRecovery(head).result.adopted, true);
    assert.equal(invokeRecovery(head).result.adopted, false);
    const recovered = pull('resume').result;
    assert.equal(recovered.state.runId, state.runId);
    assert.equal(lifecycle(recovered).currentWork.kind, 'delivery.publish');
    assert.equal(
      lifecycle(recovered).archiveDeliveryInput.evidenceBundleId,
      original.changeLifecycle.archiveDeliveryInput.evidenceBundleId,
    );
    assert.deepEqual(
      lifecycle(recovered).buildProtocol.packageCompletions,
      original.changeLifecycle.buildProtocol.packageCompletions,
    );
    assert.deepEqual(writes(), beforeEffects);
    assert.equal(
      git(workspaceId, 'rev-parse', 'HEAD'),
      restoreConfig ? read('restored-config').head : head,
    );
    assert.equal(pull('next').result.state.changeLifecycle.currentWork.kind, 'delivery.publish');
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
