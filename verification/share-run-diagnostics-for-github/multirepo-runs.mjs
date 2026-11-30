import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const operator = path.resolve(
  import.meta.dirname,
  '../preserve-build-completions-on-verify-repair/acceptance.mjs',
);
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const changeId = 'verify-selective-repair';
export const marker = 'diagnostics-fixture-private-58a1';
export function exerciseRun(root, installedCli, workspaceId, env, failVerify) {
  env = {
    ...env,
    XDG_DATA_HOME: path.join(root, 'xdg-data'),
    XDG_CONFIG_HOME: path.join(root, 'xdg-config'),
    OPENSPEC_TELEMETRY: '0',
    OPENSPEC_NO_UPDATE_CHECK: '1',
    REPOCTOPUS_DESKTOP_EXECUTABLE: process.execPath,
  };
  const workspace = path.join(root, 'workspace');
  const evidence = path.join(root, 'evidence');
  function run(program, args, cwd) {
    try {
      return execFileSync(program, args, {
        cwd,
        env,
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
        timeout: 120000,
      });
    } catch (cause) {
      throw new Error('Fixture command failed: ' + (cause.stderr || cause.message), { cause });
    }
  }
  function stage(action) {
    const stdout = run(
      process.execPath,
      [operator, root, installedCli, action],
      import.meta.dirname,
    );
    return stdout.trim() ? JSON.parse(stdout.trim()) : null;
  }
  stage('init');
  const configPath = path.join(workspace, 'repoctopus.yaml');
  const config = read(configPath);
  config.workspace.id = workspaceId;
  // The second strict Verify still fails after the fixture fixes A's first, independent assertion.
  if (failVerify)
    config.profiles[0].nodes[0].args[1] +=
      'assert.fail(' + JSON.stringify(marker + ' private://fixture/command-output') + ');';
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
  run('git', ['add', '--', 'repoctopus.yaml'], workspace);
  run('git', ['commit', '-m', 'test: configure independent diagnostics workspace'], workspace);
  run('git', ['push'], workspace);
  const { runId } = stage('start');
  const cli = (action, ...args) =>
    JSON.parse(
      run(
        process.execPath,
        [installedCli, 'run', action, '--run', runId, '--workspace', workspace, ...args, '--json'],
        workspace,
      ),
    ).result;
  function submitDesign() {
    const claim = cli(
      'work-claim',
      '--adapter',
      'manual',
      '--runner',
      'codex:diagnostic-design',
      '--host-capabilities',
      'build.autonomous,evidence.write,git.publish,process.execute,repository.read,repository.write,specification.read,specification.write',
    );
    const layers = claim.packet.context.layers;
    assert(layers.every((layer) => typeof layer.content === 'string'));
    const relative = 'openspec/changes/' + changeId + '/design.md';
    const design = path.join(workspace, relative);
    writeFileSync(
      design,
      readFileSync(design, 'utf8') +
        '\n## Verify recovery\n\nRun the four output checks independently and follow the failed Verify Gate through Build repair.\n',
    );
    run('git', ['add', '--', relative], workspace);
    run('git', ['commit', '-m', 'docs: describe simulated Verify recovery'], workspace);
    run('git', ['push'], workspace);
    const resultFile = path.join(evidence, 'design-strategy.json');
    writeFileSync(
      resultFile,
      JSON.stringify({
        schemaVersion: 1,
        kind: 'build-strategy-candidate',
        executionMode: 'autonomous',
        tddMode: 'tdd',
        rationale: {
          execution: {
            summary: 'One fixture host executes four independent packages.',
            refs: ['tasks.md'],
          },
          tdd: {
            summary: 'Each package runs RED, GREEN and regression tests.',
            refs: ['design.md'],
          },
        },
      }),
    );
    cli(
      'work-outcome',
      '--submission-id',
      claim.invocation.invocationId + ':1',
      '--invocation-id',
      claim.invocation.invocationId,
      '--host-id',
      claim.invocation.host.id,
      '--packet-digest',
      claim.packet.identity.packetDigest,
      '--status',
      'succeeded',
      '--summary',
      'Reviewed four independent repository outputs and their Verify checks.',
      '--consumed-layers',
      layers
        .filter((x) => ['action-skill', 'augmentation-skill'].includes(x.kind))
        .map((x) => x.digest)
        .join(','),
      '--result-file',
      resultFile,
    );
  }
  const blockedGates = [];
  const recoveredEpochs = [];
  for (let step = 0; step < 50; step++) {
    const view = cli('status');
    const lifecycle = view.state.changeLifecycle;
    if (view.state.status === 'waiting') {
      const request = cli('decision');
      if (!failVerify && request.decisionKind === 'specification-open') {
        assert.equal(view.continuation.reason, 'human-decision');
        return {
          workspaceId,
          changeId,
          runId,
          phase: lifecycle.phase,
          status: view.state.status,
          waitingReason: view.continuation.reason,
          blockedGates,
          recoveredEpochs,
        };
      }
      assert(['specification-open', 'specification-design'].includes(request.decisionKind));
      if (!request.requiresSubmission) {
        assert.equal(request.status, 'accepted');
        stage('next');
        continue;
      }
      const response = {
        ...request.responseTemplate,
        decision: 'approve',
        ...(request.decisionKind === 'specification-open' ? { isolation: 'branch' } : {}),
        interaction: {
          channel: 'conversation',
          authorization: 'delegated',
          reference: 'Isolated simulated multirepo acceptance only',
        },
      };
      const responseFile = path.join(evidence, 'decision-response.json');
      writeFileSync(responseFile, JSON.stringify(response));
      cli('decide', '--response-file', responseFile);
    } else if (lifecycle.phase === 'verify') {
      if (
        view.state.workExecution?.status !== 'submitted' &&
        view.continuation?.reason === 'work-unclaimed'
      )
        stage('work');
      const result = stage('verify');
      assert.equal(result.gate, 'blocked', 'Both strict Verify Gates must block');
      const file = readdirSync(evidence)
        .filter((name) => /^verify-\d+\.json$/u.test(name))
        .sort()
        .at(-1);
      const receipt = read(path.join(evidence, file)).result;
      assert.equal(receipt.gate, 'blocked');
      assert(receipt.attemptId && receipt.bundleId);
      blockedGates.push({
        epoch: lifecycle.checkEpoch,
        attemptId: receipt.attemptId,
        gateId: receipt.bundleId,
      });
      const resumed = stage('resume');
      assert.equal(resumed.epoch, result.epoch);
      recoveredEpochs.push(resumed.epoch);
      if (blockedGates.length === 2) {
        const records = readdirSync(evidence).filter((name) => /^verify-\d+\.json$/u.test(name));
        assert.equal(records.length, 2);
        const store = path.join(workspace, '.repoctopus', 'evidence');
        const bundle = read(path.join(store, 'bundles', receipt.bundleId + '.json'));
        const failedCheck = bundle.checks.find(
          (check) => check.nodeId === 'check-a' && check.status === 'failed',
        );
        assert(failedCheck, 'A must produce the second failed check');
        const failure = read(path.join(store, 'receipts', failedCheck.receiptId + '.json'));
        const stderr = failure.artifacts.find(
          (artifact) => artifact.artifactType === 'command-stderr',
        );
        assert(stderr && /^[a-f0-9]{64}$/u.test(stderr.sha256));
        const contents = readFileSync(
          path.join(store, 'objects', 'sha256', stderr.sha256.slice(0, 2), stderr.sha256),
          'utf8',
        );
        assert(
          contents.includes('AssertionError [ERR_ASSERTION]: ' + marker),
          'Synthetic private command output must actually exist before testing redaction',
        );
        for (const key of ['epoch', 'attemptId', 'gateId'])
          assert.equal(new Set(blockedGates.map((gate) => gate[key])).size, 2);
        return {
          workspaceId,
          changeId,
          runId,
          phase: resumed.phase,
          status: resumed.status,
          blockedGates,
          recoveredEpochs,
        };
      }
    } else if (view.continuation?.reason === 'work-unclaimed') {
      if (lifecycle.currentWork?.kind === 'specification.plan') submitDesign();
      else stage('work');
    } else {
      assert.notEqual(
        view.continuation?.continuation,
        'awaiting-correction',
        'The fixture host submitted an invalid outcome',
      );
      stage('next');
    }
  }
  throw new Error('Fixture did not reach the expected checkpoint');
}
