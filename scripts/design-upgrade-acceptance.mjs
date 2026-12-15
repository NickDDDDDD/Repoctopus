import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

// Only public CLI processes and Git commits mutate the test Workspace.
export function recoverDesignRevision({
  fixture,
  workspace,
  changeId,
  repository,
  markerPath,
  runId,
  commit,
  git,
  cli,
  selectPackage,
  pull,
  status,
  snapshot,
  claimCurrent,
  executeDesign,
  write,
  recordsAtTrajectory,
}) {
  const task = 'openspec/changes/' + changeId + '/tasks.md';
  const file = path.join(workspace, task);
  const original = snapshot(status());
  assert.equal(original.gate, 'satisfied');
  const revised = fs
    .readFileSync(file, 'utf8')
    .replace('the exact approved marker', 'the revised approved marker');
  const publish = (text, message) => {
    fs.writeFileSync(file, text);
    commit('workspace', message, [task]);
  };
  fs.appendFileSync(path.join(repository('web-front'), markerPath), 'Experimental extra line.\n');
  let head = commit('web-front', 'test: record the manual revision before Design', [markerPath]);
  publish(
    revised.replace('1.2 Add', '1.3 Add'),
    'docs: revise acceptance with a stale coverage selector',
  );
  write('design-revision-start', { runId });
  const next = () => snapshot(pull('next').result);
  const initial = next();
  assert.equal(initial.phase, 'design');
  let stalled = initial;
  for (let n = 0; n < 2; n++) {
    executeDesign();
    const repeated = next();
    assert.notEqual(repeated.workId, stalled.workId);
    assert.equal(repeated.checkEpoch, stalled.checkEpoch + 1);
    stalled = repeated;
  }
  // Stop after the legacy Host submission, before the validator consumes it.
  const pendingDesign = process.env.REPOCTOPUS_UPGRADE_PENDING_DESIGN === '1';
  const failedDesign = Boolean(fixture.failureRoot);
  if (failedDesign) {
    const claim = claimCurrent();
    const { invocation, packet } = claim;
    const layers = packet.context.layers.filter((x) =>
      ['action-skill', 'augmentation-skill'].includes(x.kind),
    );
    const abandon = [
      'run',
      'work-outcome',
      '--run',
      runId,
      '--submission-id',
      'design-rev-abandon',
      '--invocation-id',
      invocation.invocationId,
      '--host-id',
      invocation.host.id,
      '--packet-digest',
      packet.identity.packetDigest,
      '--status',
      'failed',
      '--summary',
      'Stop this Design attempt before upgrade',
      '--consumed-layers',
      layers.map((x) => x.digest).join(','),
    ];
    selectPackage(fixture.bridgeRoot);
    const originalClaim = status().state.workExecution;
    const blocked = cli('rejected-before-submission', abandon, false);
    assert.match(JSON.stringify(blocked.diagnostics), /migration_required/u);
    assert.deepEqual(status().state.workExecution, originalClaim);
    selectPackage(fixture.failureRoot);
    const refusal = cli('legacy-failed-outcome', abandon, false);
    assert.match(JSON.stringify(refusal.diagnostics), /migration_required/u);
    const execution = status().state.workExecution;
    assert.equal(execution.status, 'submitted');
    assert.equal(execution.pendingSubmission.outcome.status, 'failed');
    assert.equal(execution.workId, stalled.workId);
    assert.equal(execution.checkEpoch, stalled.checkEpoch);
  } else if (pendingDesign) {
    executeDesign(true);
    const execution = status().state.workExecution;
    assert.equal(execution.status, 'submitted');
    assert.equal(execution.workId, stalled.workId);
    assert.equal(execution.checkEpoch, stalled.checkEpoch);
    assert(execution.pendingSubmission);
  }
  const rebase = process.env.REPOCTOPUS_UPGRADE_REBASE === '1';
  let target;
  if (rebase) {
    // Only the disposable fixture remote may be rewritten in this scenario.
    const source = git('web-front', 'branch', '--show-current');
    const bare = path.join(fixture.root, 'remotes', 'acceptance', 'web-front.git');
    assert(fs.existsSync(path.join(bare, 'HEAD')));
    git('web-front', 'switch', 'main');
    fs.writeFileSync(path.join(repository('web-front'), 'teammate.txt'), 'target-only change\n');
    target = commit('web-front', 'test: another developer advances the target', ['teammate.txt']);
    git('web-front', 'switch', source);
    git('web-front', 'rebase', 'main');
    git(
      'web-front',
      'push',
      '--force-with-lease=refs/heads/' + source + ':' + head,
      bare,
      'HEAD:refs/heads/' + source,
    );
    git('web-front', 'fetch', 'origin', source);
    head = git('web-front', 'rev-parse', 'HEAD');
  }
  const integrated = process.env.REPOCTOPUS_UPGRADE_INTEGRATED === '1';
  let backendHead, backendTarget;
  if (integrated) {
    assert(rebase);
    const source = git('backend', 'branch', '--show-current');
    fs.writeFileSync(path.join(repository('backend'), 'reviewed.txt'), 'already delivered\n');
    backendHead = commit('backend', 'test: accepted backend review follow-up', ['reviewed.txt']);
    git('backend', 'switch', 'main');
    git(
      'backend',
      'merge',
      '--no-ff',
      '--no-gpg-sign',
      '-m',
      'test: integrate backend before handoff',
      source,
    );
    backendTarget = git('backend', 'rev-parse', 'HEAD');
    git('backend', 'push', 'origin', 'main');
    git('backend', 'switch', source);
    const bare = path.join(fixture.root, 'remotes', 'acceptance', 'backend.git');
    assert(fs.existsSync(path.join(bare, 'HEAD')));
    git('backend', '--git-dir=' + bare, 'update-ref', '-d', 'refs/heads/' + source, backendHead);
    write('integrated-backend', { source, backendHead, backendTarget });
  }
  selectPackage(fixture.releaseRoot);
  const denied = cli('stock-resume', ['run', 'resume', '--run', runId], false);
  assert.match(JSON.stringify(denied.diagnostics), /migration_required/u);
  selectPackage(fixture.bridgeRoot);
  const upgrade = ['run', 'recover-design', '--run', runId];
  const before = status().state;
  git('backend', 'switch', '-c', 'unapproved');
  const mismatch = cli('wrong-checkout', upgrade, false);
  assert.match(JSON.stringify(mismatch.diagnostics), /migration_required/u);
  git('backend', 'switch', 'change/' + changeId);
  assert.deepEqual(status().state, before);
  if (rebase) {
    const blocked = cli(
      'unconfirmed-target',
      [...upgrade, '--reviewed-heads', 'web-front=' + head],
      false,
    );
    assert.match(JSON.stringify(blocked.diagnostics), /divergent|outside approved|review every/u);
    const stale = cli(
      'wrong-target',
      [...upgrade, '--reviewed-targets', 'web-front=main@' + head],
      false,
    );
    assert.match(JSON.stringify(stale.diagnostics), /published branch/u);
    assert.deepEqual(status().state, before);
    upgrade.push(
      '--reviewed-targets',
      'web-front=main@' + target + (integrated ? ',backend=main@' + backendTarget : ''),
    );
  }
  const unreviewed = cli('unreviewed', upgrade, false);
  assert.match(JSON.stringify(unreviewed.diagnostics), /review every commit/u);
  assert.deepEqual(status().state, before);
  upgrade.push(
    '--reviewed-heads',
    'web-front=' + head + (integrated ? ',backend=' + backendHead : ''),
  );
  const staleChecks = cli('stale-claims', upgrade, false);
  assert.match(
    JSON.stringify(staleChecks.diagnostics),
    /without matching Runtime receipts: 1.1, 1.3/u,
  );
  assert.deepEqual(status().state, before);
  const pending = revised.replace('[x] 1.1 Add', '[ ] 1.1 Add');
  assert.notEqual(pending, revised);
  publish(
    pending.replace('[x] 1.2 Add', '[ ] 1.3 Add'),
    'docs: reopen unproven claims before adoption',
  );
  const result = cli('upgrade', upgrade).result;
  assert.equal(result.adopted, true);
  assert.deepEqual(cli('retry-upgrade', upgrade).result, { ...result, adopted: false });
  assert.equal(recordsAtTrajectory().filter((e) => e.data.upgrade).length, 1);
  if (pendingDesign || failedDesign) {
    assert.deepEqual(status().state.workExecution, before.workExecution);
  }
  const resumed = pull('resume');
  assert(!resumed.diagnostics.some((d) => d.level === 'error'));
  const retained = integrated
    ? []
    : stalled.completions.filter(
        (c) =>
          c.packageId ===
          before.changeLifecycle.buildProtocol.plan.packages.find((p) =>
            p.repositoryIds.includes('backend'),
          ).packageId,
      );
  assert.equal(retained.length, integrated ? 0 : 1);
  const current = snapshot(resumed.result);
  assert.equal(current.workId, stalled.workId);
  assert.equal(current.runId, stalled.runId);
  assert.deepEqual(current.completions, retained);
  assert.deepEqual(stalled.completions, original.completions);
  if (failedDesign) {
    const failed = pull('next').result.state.workExecution;
    assert.equal(failed.actionOutcome.status, 'failed');
    assert.equal(
      failed.acceptedSubmission.payloadDigest,
      before.workExecution.pendingSubmission.payloadDigest,
    );
    assert(failed.receiptId);
    assert.equal(failed.attempt, 1);
    const recovered = pull('resume').result;
    assert.equal(recovered.state.workExecution.receiptId, failed.receiptId);
    assert.equal(recovered.state.changeLifecycle.currentWork.workId, stalled.workId);
    executeDesign(false, 2);
    const retry = status().state.workExecution;
    assert.equal(retry.attempt, 2);
    assert.equal(retry.attemptHistory[0].receiptId, failed.receiptId);
    write('failed-handoff', {
      runId,
      failedAttempt: failed.attempt,
      retryAttempt: retry.attempt,
      receiptRetained: true,
    });
  } else if (!pendingDesign) executeDesign();
  for (let n = 0; n < 2; n++) {
    const deferred = pull('next');
    assert(
      deferred.diagnostics.some(
        (d) => d.code === 'change.design-preflight-blocked' && d.message.includes('task:1.2'),
      ),
    );
    assert.equal(snapshot(deferred.result).workId, stalled.workId);
  }
  assert(pending.includes('[x] 1.2 Add'));
  publish(
    integrated ? pending.replace('[x] 1.2 Add', '[ ] 1.2 Add') : pending,
    'docs: restore backend task identity and reconcile completion',
  );
  const approval = next();
  assert.equal(approval.status, 'waiting');
  assert.equal(approval.runId, original.runId);
  assert.equal(approval.phase, 'design');
  assert.deepEqual(approval.completions, retained);
  const decision = pull('decision').result;
  assert.equal(decision.decisionKind, 'specification-design');
  assert.equal(pull('resume').result.state.status, 'waiting');
  assert.equal(pull('decision').result.requestId, decision.requestId);
  write('upgrade-result', { original, initial, stalled, approval, requestId: decision.requestId });
}
