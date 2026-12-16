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
  const head = commit('web-front', 'test: record the manual revision before Design', [markerPath]);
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
  const pendingDesign = process.env.REPOCTOPUS_UPGRADE_PENDING_DESIGN === '1';
  if (pendingDesign) {
    executeDesign(true);
    const execution = status().state.workExecution;
    assert.equal(execution.status, 'submitted');
    assert.equal(execution.workId, stalled.workId);
    assert.equal(execution.checkEpoch, stalled.checkEpoch);
    assert(execution.pendingSubmission);
    write('interrupted-design', {
      workId: execution.workId,
      digest: execution.pendingSubmission.payloadDigest,
    });
  }
  selectPackage(fixture.releaseRoot);
  const denied = cli('stock-resume', ['run', 'resume', '--run', runId], false);
  assert.match(JSON.stringify(denied.diagnostics), /migration_required/u);
  selectPackage(fixture.bridgeRoot);
  const upgrade = ['run', 'resume', '--run', runId];
  const inspect = ['run', 'upgrade-check', '--run', runId];
  const before = status().state;
  git('backend', 'switch', '-c', 'unapproved');
  const mismatch = cli('wrong-checkout', upgrade, false);
  assert.match(JSON.stringify(mismatch.diagnostics), /migration_required/u);
  git('backend', 'switch', 'change/' + changeId);
  assert.deepEqual(status().state, before);
  const blocked = cli('inspect-blocked', inspect).result;
  assert.equal(blocked.kind, 'blocked');
  assert.match(blocked.reason, /review every commit/u);
  const unreviewed = cli('unreviewed', ['run', 'next', '--run', runId], false);
  assert.match(JSON.stringify(unreviewed.diagnostics), /review every commit/u);
  assert.deepEqual(status().state, before);
  upgrade.push('--reviewed-heads', 'web-front=' + head);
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
  const pendingState = status().state;
  const preview = cli('inspect-ready', [...inspect, ...upgrade.slice(4)]).result;
  assert.equal(preview.kind, 'convert');
  assert.deepEqual(status().state, pendingState);
  const resumed = cli('upgrade', upgrade);
  assert(!resumed.diagnostics.some((d) => d.level === 'error'));
  const retry = cli('retry-upgrade', ['run', 'recover-design', '--run', runId]).result;
  assert.equal(retry.adopted, false);
  assert.equal(retry.runId, runId);
  const changes = recordsAtTrajectory().filter((e) => e.data.upgrade);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].data.executionOrigin.workId, stalled.workId);
  assert.equal(
    changes[0].data.executionOrigin.compositionDigest,
    before.composition.compositionDigest,
  );
  const retained = stalled.completions.filter(
    (c) =>
      c.packageId ===
      before.changeLifecycle.buildProtocol.plan.packages.find((p) =>
        p.repositoryIds.includes('backend'),
      ).packageId,
  );
  assert.equal(retained.length, 1);
  const current = snapshot(resumed.result);
  assert.equal(current.workId, stalled.workId);
  assert.equal(current.runId, stalled.runId);
  assert.deepEqual(current.completions, retained);
  assert.deepEqual(stalled.completions, original.completions);
  if (pendingDesign) {
    assert.equal(
      changes[0].data.preservedSubmission.submissionDigest,
      before.workExecution.pendingSubmission.payloadDigest,
    );
  } else executeDesign();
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
  publish(pending, 'docs: restore backend identity and its original completion receipt');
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
