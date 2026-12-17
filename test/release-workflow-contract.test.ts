import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

async function read(relativePath: string): Promise<string> {
  return readFile(new URL(relativePath, import.meta.url), 'utf8');
}

type Job = {
  if: string;
  permissions: Record<string, string>;
  needs?: string[];
  strategy?: unknown;
  steps: Array<{
    uses?: string;
    run?: string;
    env?: Record<string, string>;
    with?: Record<string, unknown>;
  }>;
};
type Workflow = {
  on: Record<string, unknown>;
  permissions: object;
  jobs: Record<
    | 'cli'
    | 'desktop'
    | 'candidate'
    | 'acceptance'
    | 'draft'
    | 'publish'
    | 'preflight'
    | 'public-smoke',
    Job
  >;
};

describe('GitHub release workflow contract', () => {
  it('only runs manually and restricts write permissions to release jobs', async () => {
    const workflow = parse(await read('../.github/workflows/release.yml')) as Workflow;
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
    expect(workflow.permissions).toEqual({});
    const writers = Object.entries(workflow.jobs).filter(
      ([, job]) => job.permissions.contents === 'write',
    );
    expect(writers.map(([name]) => name)).toEqual(['draft', 'publish']);
    for (const [, job] of writers) {
      expect(job.needs).toContain('preflight');
      expect(job.permissions.actions).toBe('read');
      expect(job.steps.some(({ run }) => run?.includes('scripts/github-release.mjs'))).toBe(true);
    }
    expect(workflow.jobs.preflight?.if).toContain("github.ref == 'refs/heads/main'");
    expect(workflow.jobs.preflight?.if).toContain("github.repository == 'NickDDDDDD/Repoctopus'");
    expect(workflow.jobs.candidate?.permissions.contents).toBe('read');
    for (const job of [workflow.jobs.draft, workflow.jobs.publish, workflow.jobs['public-smoke']]) {
      const download = job?.steps.find(({ uses }) =>
        uses?.startsWith('actions/download-artifact@'),
      );
      expect(download?.with?.['merge-multiple']).toBe(true);
    }
    expect(
      workflow.jobs.desktop.steps.some(({ run }) => run?.includes('test:desktop-package-e2e')),
    ).toBe(true);
  });

  it('reuses the existing package checks for the versioned release candidates', async () => {
    const consumer = await read('./e2e/package.e2e.test.ts');
    expect(consumer).toContain('REPOCTOPUS_PACKAGE_CANDIDATE');
    for (const script of ['check-desktop-package.mjs', 'windows-desktop-package-e2e.mjs']) {
      const source = await read('../scripts/' + script);
      expect(source).toContain('releaseAssetNames');
      expect(source).not.toContain('Repoctopus-Desktop-0.1.0-x64-Setup.exe');
    }
  });

  it('pins public npx consumption to the selected release commit when main advances', async () => {
    const workflow = parse(await read('../.github/workflows/release.yml')) as Workflow;
    for (const name of ['cli', 'desktop', 'acceptance', 'candidate', 'public-smoke'] as const) {
      const checkout = workflow.jobs[name]?.steps.find(({ uses }) =>
        uses?.startsWith('actions/checkout@'),
      );
      expect(checkout?.with?.ref).toBe('${{ needs.preflight.outputs.commit }}');
    }
  });

  it('binds every Windows check and the sealed output to one CLI artifact', async () => {
    const { jobs } = parse(await read('../.github/workflows/release.yml')) as Workflow;
    const { cli, desktop, acceptance, candidate, draft } = jobs;
    const commands = (job: Job) => job.steps.map(({ run }) => run ?? '').join('\n');
    expect(cli.needs).toEqual(['preflight']);
    expect(desktop.needs).toEqual(['preflight']);
    expect(acceptance.needs).toEqual(['preflight', 'cli']);
    expect(candidate.needs).toEqual(['preflight', 'cli', 'acceptance', 'desktop']);
    expect(draft.needs).toEqual(['preflight', 'candidate']);
    for (const job of [cli, desktop, acceptance, candidate]) {
      expect(job.if).toBe("inputs.operation == 'prepare'");
      expect(job.permissions).toEqual({ contents: 'read' });
    }
    expect(commands(cli)).toContain('npm.cmd pack --ignore-scripts');
    expect(commands(acceptance)).not.toContain('npm.cmd pack');
    expect(acceptance.strategy).toEqual({
      'fail-fast': false,
      matrix: { check: ['package', 'same-version', 'build-upgrade', 'design-upgrade'] },
    });
    const artifactId = '${{ needs.cli.outputs.artifact-id }}';
    const digest = '${{ needs.cli.outputs.digest }}';
    for (const job of [acceptance, candidate]) {
      expect(job.steps.some((step) => step.with?.['artifact-ids'] === artifactId)).toBe(true);
      expect(job.steps.some((step) => step.env?.RELEASE_CLI_DIGEST === digest)).toBe(true);
    }
    expect(commands(acceptance)).toContain('test:package-e2e');
    expect(commands(acceptance)).toContain(
      'eval -- run --package $env:REPOCTOPUS_PACKAGE_CANDIDATE --cases default',
    );
    expect(commands(acceptance)).toContain('test:release-npx -- $env:REPOCTOPUS_PACKAGE_CANDIDATE');
    expect(commands(acceptance)).toContain(
      'test:windows-multirepo-package-e2e -- $env:REPOCTOPUS_PACKAGE_CANDIDATE',
    );
    expect(commands(acceptance)).toContain('$env:RELEASE_UPGRADE_CASE = $env:CHECK');
    expect(
      acceptance.steps.some(
        (step) => step.with?.name === 'repoctopus-proof-' + artifactId + '-${{ matrix.check }}',
      ),
    ).toBe(true);
    const receipts = candidate.steps.filter(
      (step) =>
        step.uses === 'actions/download-artifact@v4' &&
        step.with?.path === '${{ runner.temp }}/proof',
    );
    expect(receipts.map((step) => step.with?.name)).toEqual(
      ['same-version', 'build-upgrade', 'design-upgrade'].map(
        (id) => 'repoctopus-proof-' + artifactId + '-' + id,
      ),
    );
    expect(
      candidate.steps.some(
        (step) => step.with?.['artifact-ids'] === '${{ needs.desktop.outputs.artifact-id }}',
      ),
    ).toBe(true);
    const seal = candidate.steps.find((step) =>
      step.run?.includes('scripts/github-release.mjs seal'),
    );
    expect(seal?.env).toMatchObject({
      RELEASE_UPGRADE_DIRECTORY: '${{ runner.temp }}/proof',
      RELEASE_WORKFLOW_EVIDENCE: '${{ runner.temp }}/proof/same-version.json',
      RELEASE_DESKTOP_EVIDENCE: '${{ runner.temp }}/desktop/desktop.json',
    });
    expect(
      draft.steps.some(
        (step) => step.with?.['artifact-ids'] === '${{ needs.candidate.outputs.artifact-id }}',
      ),
    ).toBe(true);
    const diagnostic = acceptance.steps.find(
      (step) =>
        step.with?.name ===
        'repoctopus-workflow-diagnostics-${{ github.run_id }}-${{ github.run_attempt }}',
    );
    expect(diagnostic).toMatchObject({ if: "always() && matrix.check == 'same-version'" });
    expect(diagnostic?.with?.path).toBe('${{ runner.temp }}/proof');
    expect(await read('../.github/workflows/ci.yml')).not.toContain(
      'test:windows-multirepo-package-e2e',
    );
  });
});
