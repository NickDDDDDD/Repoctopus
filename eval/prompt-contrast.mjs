import assert from 'node:assert/strict';
import { hash } from './metrics.mjs';
import { scenarioPrompt } from './skill-trial.mjs';

// Only this comparison intentionally changes the task wording. Keep ordinary
// package comparisons strict and never pool the two prompts as one scenario.
export function promptContrast(natural, constrained) {
  const scenario = natural.identity.scenario;
  assert(
    ['default', 'team', 'control', 'variant'].includes(scenario),
    'Not a prompt control scenario',
  );
  assert(natural.candidate && natural.candidate === constrained.candidate, 'Use the same package');
  const rows = [natural, constrained].map((sample, i) => {
    const profile = i ? 'keep-main' : 'natural';
    const { prompt, promptProfile, ...identity } = sample.identity;
    assert.equal(promptProfile, profile, 'Expected ' + profile);
    assert.equal(prompt, hash(scenarioPrompt(scenario, profile)), 'Unexpected prompt');
    assert(
      identity.judge && identity.helpers && identity.model && identity.auth && identity.codex,
      'Missing experiment identity',
    );
    return {
      profile,
      identity,
      passed: sample.passed,
      issues: sample.quality.issues,
      metrics: sample.metrics,
    };
  });
  assert.deepEqual(rows[0].identity, rows[1].identity, 'Experiment conditions differ');
  const comparable = rows.every(
    (r) => r.passed && !r.issues.length && Number.isFinite(r.metrics.agentGit),
  );
  return {
    scenario,
    candidate: natural.candidate,
    status: comparable ? 'descriptive' : 'inconclusive',
    samples: rows.map(({ identity, ...row }) => row),
    naturalMinusConstrained: comparable
      ? Object.fromEntries(
          Object.entries(natural.metrics)
            .filter(([k, v]) => Number.isFinite(v) && Number.isFinite(constrained.metrics[k]))
            .map(([k, v]) => [k, Number((v - constrained.metrics[k]).toFixed(3))]),
        )
      : null,
  };
}
