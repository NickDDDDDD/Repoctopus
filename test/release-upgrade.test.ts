import { expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
const policy = (await import(new URL('../scripts/upgrade-policy.mjs', import.meta.url).href)) as {
  assertUpgradeAcceptance: (evidence: unknown, candidate: unknown) => void;
  releases: Record<string, string>;
};
const candidate = { size: 152, digest: 'sha256:' + 'a'.repeat(64), name: 'repoctopus-1.1.0.tgz' };
function fixture(kind: 'build' | 'design') {
  const legacy = kind === 'design';
  return {
    kind: 'WindowsMultirepoPackageE2E',
    status: 'passed',
    finalStatus: 'completed',
    runId: 'original',
    candidate: { ...candidate },
    releases: (legacy ? ['0.1.10', '1.0.0'] : ['1.0.1']).map((version) => ({
      digest: policy.releases[version],
    })),
    checks: [
      'init-to-archive',
      'build-cold-recovery',
      'publication-response-loss',
      'terminal-recovery',
      kind + '-upgrade',
    ].map((id) => ({ id, status: 'passed' })),
  };
}
it('accepts both pinned round trips against the same verified candidate', () => {
  expect(() =>
    policy.assertUpgradeAcceptance([fixture('build'), fixture('design')], candidate),
  ).not.toThrow();
});
it.each([
  'no-legacy',
  'swapped',
  'wrong-source',
  'wrong-package',
  'bad-size',
  'failed',
  'skipped',
  'partial',
  'missing',
  'duplicate',
  'contradictory',
  'wrong-run',
])('rejects %s upgrade evidence', (failure) => {
  const build = fixture('build'),
    design = fixture('design');
  const both = [build, design];
  if (failure === 'no-legacy') both.pop();
  if (failure === 'swapped') both.reverse();
  if (failure === 'wrong-source') build.releases[0]!.digest = 'unverified';
  if (failure === 'wrong-package') design.candidate.digest = 'other';
  if (failure === 'bad-size') design.candidate.size++;
  if (failure === 'failed') build.status = 'failed';
  if (failure === 'skipped') design.checks[0]!.status = 'skipped';
  if (failure === 'partial') build.finalStatus = 'running';
  if (failure === 'missing') build.checks.pop();
  if (failure === 'duplicate') design.checks[0] = design.checks[1]!;
  if (failure === 'contradictory') design.checks.push({ id: 'design-upgrade', status: 'failed' });
  if (failure === 'wrong-run') design.runId = '';
  expect(() => policy.assertUpgradeAcceptance(both, candidate)).toThrow(/upgrade/i);
});
it('requires the two pinned upgrade runs before sealing and checks them again before draft or publish', async () => {
  const read = (p: string) => readFile(new URL('../' + p, import.meta.url), 'utf8');
  const workflow = await read('.github/workflows/release.yml');
  expect(workflow).toContain(
    'npm.cmd run test:release-upgrade -- $env:REPOCTOPUS_PACKAGE_CANDIDATE',
  );
  expect(workflow.indexOf('test:release-upgrade')).toBeLessThan(
    workflow.indexOf('scripts/github-release.mjs seal'),
  );
  const script = await read('scripts/github-release.mjs');
  expect(script).toMatch(/assertUpgradeAcceptance\(upgrades, files\[0\]\)/);
  expect(script).toMatch(/assertUpgradeAcceptance\(receipt.upgrades, receipt.files\[0\]\)/);
});
