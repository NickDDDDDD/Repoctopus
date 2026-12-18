import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { compileProjectComposition } from '../app/boot/project-composition.js';
import { compositionIdentity } from '../app/boot/composition.js';
import { createRepoctopusBuiltinCatalog } from '../plugins/builtin-catalog.js';
import {
  loadProjectConfig,
  projectExecutionConfigDigests,
} from '../platform/project-configuration/file-config.js';
import { removeTemporaryDirectory, temporaryDirectory } from './helpers/fixtures.js';

const cleanup: string[] = [];
afterEach(async () => Promise.all(cleanup.splice(0).map(removeTemporaryDirectory)));

describe('project composition assembly', () => {
  it('contains the short-lived archive services and no daemon infrastructure', async () => {
    const workspaceRoot = await temporaryDirectory('repoctopus-project-composition-');
    cleanup.push(workspaceRoot);
    await writeFile(
      path.join(workspaceRoot, 'repoctopus.yaml'),
      await readFile(
        path.join(import.meta.dirname, 'fixtures', 'project-config', 'self-hosted-valid.yaml'),
        'utf8',
      ),
    );
    const config = await loadProjectConfig(workspaceRoot);
    const composition = compileProjectComposition(
      path.resolve(import.meta.dirname, '..'),
      workspaceRoot,
      config,
      await createRepoctopusBuiltinCatalog(path.resolve(import.meta.dirname, '..')),
    );
    const ids = composition.entries.map((entry) => entry.id);
    expect(compositionIdentity(composition).compositionDigest).toMatch(/^sha256:[a-f0-9]{64}$/u);
    const shared = { ...config.shared, profiles: [] };
    const withoutProfiles = compileProjectComposition(
      path.resolve(import.meta.dirname, '..'),
      workspaceRoot,
      { ...config, shared, ...projectExecutionConfigDigests(shared, config.local) },
      await createRepoctopusBuiltinCatalog(path.resolve(import.meta.dirname, '..')),
    );
    expect(compositionIdentity(withoutProfiles)).toEqual(compositionIdentity(composition));
    const deliveryConfig = {
      ...config.shared,
      delivery: {
        apiVersion: 'repoctopus/v1alpha1' as const,
        kind: 'DeliveryPolicy' as const,
        checkpoint: {
          automatic: false,
          protectedBranches: ['ReleaseBranch_*'],
          commitMessagePattern: '.+',
          quickChecks: {},
        },
        publication: {
          remote: 'origin',
          provider: 'github' as const,
          githubApiBaseUrl: 'https://api.github.com',
          mrTitleTemplate: '{{changeId}}',
          mrBodyTemplate: '{{verificationReport}}',
          apiCredential: { provider: 'environment' as const, variable: 'NEW_DELIVERY_TOKEN' },
        },
      },
    };
    const withDelivery = compileProjectComposition(
      path.resolve(import.meta.dirname, '..'),
      workspaceRoot,
      { ...config, shared: deliveryConfig },
      await createRepoctopusBuiltinCatalog(path.resolve(import.meta.dirname, '..')),
    );
    expect(compositionIdentity(withDelivery)).toEqual(compositionIdentity(composition));
    expect(withDelivery.entries.find(({ id }) => id === 'delivery-file')?.config).toEqual({
      workspaceRoot,
      githubTokenVariable: 'NEW_DELIVERY_TOKEN',
    });
    expect(ids).toEqual(
      expect.arrayContaining([
        'workflow-runs',
        'delivery-file',
        'specification-openspec',
        'consistency-reconciler',
        'observation-delivery',
        'repository-input-policies',
        'repository-input-policy-host',
        'team-skill-composition',
      ]),
    );
    for (const forbidden of [
      'http-host',
      'platform-event-runner',
      'runner-application',
      'post-merge-coordinator',
      'lifecycle-human-decisions',
    ]) {
      expect(ids).not.toContain(forbidden);
    }
    expect(ids).not.toContain('desktop-launcher');
    expect(ids).not.toContain('desktop-instance-probe');
    const teamComposition = composition.entries.find(
      (entry) => entry.id === 'team-skill-composition',
    );
    expect(teamComposition?.config).toEqual({ workspaceRoot, bindings: [] });
    expect(teamComposition?.identityConfig).toEqual({
      workspaceRoot: '@repoctopus/workspace-root',
      bindings: [],
    });
  });
});

it('binds workspace and verifier permissions independently of local tuning', () => {
  const shared = {
    apiVersion: 'repoctopus/v1alpha1',
    kind: 'RepoctopusWorkspace',
    workspace: { id: 'team', repositoryId: 'project' },
    repositories: [
      { id: 'project', path: '.' },
      { id: 'worker', path: 'worker' },
    ],
    profiles: [],
  } as const;
  const base = { ...shared, repositories: [...shared.repositories], profiles: [] };
  const digest = projectExecutionConfigDigests(base, null).effectiveDigest;
  expect(
    projectExecutionConfigDigests(
      {
        ...base,
        profiles: [
          {
            id: 'verify',
            nodes: [
              {
                type: 'host-review',
                id: 'default',
                repository: 'project',
                dependsOn: [],
                required: true,
                covers: ['*'],
              },
            ],
          },
        ],
      },
      null,
    ).effectiveDigest,
  ).toBe(digest);
  const local = {
    apiVersion: shared.apiVersion,
    kind: 'RepoctopusLocal',
    resources: { maxParallel: 8 },
  } as const;
  expect(
    projectExecutionConfigDigests(
      {
        ...base,
        evidence: { retention: { maxAgeDays: 4 } },
        telemetry: { endpoint: 'http://localhost' },
      },
      local,
    ).effectiveDigest,
  ).toBe(digest);
  expect(
    projectExecutionConfigDigests(base, { ...local, repositoryPaths: { worker: 'other' } })
      .effectiveDigest,
  ).not.toBe(digest);
  expect(
    projectExecutionConfigDigests(
      { ...base, lifecycle: { phases: { verify: { mcp: ['extra'] } } } },
      local,
    ).effectiveDigest,
  ).not.toBe(digest);
});
