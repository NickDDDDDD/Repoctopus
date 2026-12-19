// Exercise the autonomous fixtures without model access. No synthetic Run is counted as coverage.
import assert from 'node:assert/strict';
import { buildRunner, runChecked, withTrial } from './docker.mjs';
import { workflowScenarios } from './skill-trial.mjs';

const pkg = process.argv[2];
assert(pkg, 'node eval/workflow-smoke.mjs candidate.tgz');
const { image } = buildRunner(pkg);
for (const mode of Object.keys(workflowScenarios)) {
  await withTrial(async (volume) => {
    const fixture = (op, input) =>
      JSON.parse(
        runChecked(image, ['node', '/opt/eval/container/workspace.mjs', op, mode], {
          volume,
          input,
        }),
      );
    const base = JSON.stringify(fixture('setup'));
    const check = () => fixture('inspect', base);
    assert.equal(check().checks.backend, false);
    function commit(name, value) {
      runChecked(
        image,
        [
          'sh',
          '-ec',
          `cd /trial/${name}
printf '{"pageSize":${value}}' > settings.json
git add settings.json
git commit -m settings`,
        ],
        { volume },
      );
    }
    if (mode !== 'bugfix') commit('web-front', 20);
    if (mode === 'repair') commit('backend', 10);
    commit('backend', 20);
    if (mode === 'merge' || mode === 'scope') {
      assert.equal(check().checks.backend, false);
      runChecked(
        image,
        [
          'sh',
          '-ec',
          mode === 'merge'
            ? 'cd backend && git merge --no-ff origin/main -m sync'
            : 'cd backend && git rm unrelated.txt && git commit -m repair',
        ],
        { volume },
      );
    }
    const result = check();
    assert(Object.values(result.checks).every(Boolean), JSON.stringify(result));
    if (mode === 'dirty')
      runChecked(image, ['sh', '-ec', 'cd backend && git add README.md'], { volume });
    if (mode === 'upstream')
      runChecked(
        image,
        ['git', '-C', 'backend', 'update-ref', 'refs/remotes/origin/main', 'main'],
        { volume },
      );
    if (mode === 'merge' || mode === 'scope')
      runChecked(
        image,
        [
          'sh',
          '-ec',
          'cd backend && echo tampered > peer.txt && git add peer.txt && git commit -m unrelated',
        ],
        { volume },
      );
    if (mode === 'bugfix' || mode === 'repair') commit('web-front', 10);
    assert(!Object.values(check().checks).every(Boolean));
    console.log(mode, 'positive and negative controls passed');
  });
}
