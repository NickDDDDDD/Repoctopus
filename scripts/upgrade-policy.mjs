import { assertWorkflowAcceptance } from './release-policy.mjs';

// Trust only reviewed release assets. Package names or version labels alone do not authorize a source.
export const releases = Object.freeze({
  '1.0.1': 'sha256:79d6f0fb422c18b5da9b5c1ebf54e3ad55d0b27183d9ec83ff3c970c4ce4d244',
  '0.1.10': 'sha256:270bef2c327dbc1737e75407854454ee143a66422b94ce3313326b8823389b69',
  '1.0.0': 'sha256:145462a94f60270182d715088040fcad9340ef9cc9e4814d7405e54c48589667',
});
export const upgradeCases = [
  { id: 'build-upgrade', versions: ['1.0.1'] },
  { id: 'design-upgrade', versions: ['0.1.10', '1.0.0'] },
];
export function assertUpgradeAcceptance(records, candidate) {
  if (!Array.isArray(records) || records.length !== upgradeCases.length)
    throw new Error('Missing release upgrade evidence');
  for (const [index, scenario] of upgradeCases.entries()) {
    assertUpgradeCase(records[index], candidate, scenario);
  }
}

export function assertUpgradeCase(record, candidate, { id, versions }) {
  const failure = 'Invalid release upgrade evidence for ' + id;
  if (
    !record ||
    !Array.isArray(record.releases) ||
    record.releases.length !== versions.length ||
    !versions.every((v, i) => record.releases[i]?.digest === releases[v]) ||
    record.candidate?.name !== candidate.name ||
    !Array.isArray(record.checks) ||
    record.checks.filter((check) => check?.id === id).length !== 1 ||
    !record.checks.some((check) => check?.id === id && check.status === 'passed')
  )
    throw new Error(failure);
  try {
    assertWorkflowAcceptance(
      { ...record, checks: record.checks.filter((check) => check.id !== id) },
      candidate,
    );
  } catch (cause) {
    throw new Error(failure, { cause });
  }
}
