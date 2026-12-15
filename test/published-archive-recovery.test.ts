import { execFile } from 'node:child_process';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, it, expect } from 'vitest';
import { provePublishedArchive } from '../platform/specification/prove-published-archive.js';
import {
  createGitRepository,
  commitGitRepository,
  temporaryDirectory,
  removeTemporaryDirectory,
} from './helpers/fixtures.js';

import { loadProjectConfig } from '../platform/project-configuration/file-config.js';
import { deliveryPolicyDigest } from '../domains/delivery/snapshot.js';
import { parseDeliveryPolicy } from '../platform/delivery/config.js';

const withPolicy = (source: string) =>
  JSON.stringify({
    ...JSON.parse(source),
    delivery: {
      checkpoint: {
        automatic: false,
        protectedBranches: ['main'],
        commitMessagePattern: '.+',
        quickChecks: {},
      },
      publication: { provider: 'git', remote: 'origin', archiveBranchPrefix: 'archive/' },
    },
  });
const configWith = (enabled: boolean) =>
  JSON.stringify({
    apiVersion: 'repoctopus/v1alpha1',
    kind: 'RepoctopusWorkspace',
    workspace: { id: 'workspace', repositoryId: 'workspace' },
    repositories: [{ id: 'workspace', path: '.' }],
    profiles: enabled
      ? [
          {
            id: 'verify',
            nodes: [
              {
                id: 'check',
                type: 'command',
                repository: 'workspace',
                executable: 'node',
                args: ['--version'],
                cwd: '.',
                required: true,
                dependsOn: [],
                timeoutMs: 30000,
              },
            ],
          },
        ]
      : [],
    specificationProvider: {
      id: 'specification-openspec',
      store: { id: 'package-workflow', repositoryId: 'workspace' },
    },
  });
describe('archive commit and configuration restoration are distinct', () => {
  it.each([
    'pushed',
    'local',
    'unchanged',
    'extra-file',
    'unrelated-config',
    'two-commits',
    'dirty',
    'wrong-proof',
    'approved-policy',
    'wrong-policy',
    'profile-in-archive',
  ])(
    'requires positive proof for %s',
    async (mode) => {
      const root = await temporaryDirectory('archive-route-');
      cleanup.push(root);
      const remote = path.join(root, 'remote.git');
      await run('git', ['init', '--bare', remote]);
      const workspace = await createGitRepository(root, 'workspace', remote);
      const git = async (...args: string[]) =>
        (await run('git', args, { cwd: workspace })).stdout.trim();
      await git('switch', '-c', 'feature');
      await writeFile(path.join(workspace, '.gitignore'), '.repoctopus/\n');
      await mkdir(path.join(workspace, active), { recursive: true });
      await writeFile(path.join(workspace, active, 'design.md'), 'approved\n');
      const config = path.join(workspace, 'repoctopus.yaml');
      await writeFile(config, configWith(false));
      await commitGitRepository(workspace, 'startup');
      const startupDigest = 'sha256:' + (await loadProjectConfig(workspace)).effectiveDigest;
      await writeFile(config, configWith(true));
      const verificationDigest = 'sha256:' + (await loadProjectConfig(workspace)).effectiveDigest;
      if (mode !== 'profile-in-archive') await commitGitRepository(workspace, 'configure Verify');
      const base = await git('rev-parse', 'HEAD');
      await close(workspace, '2026-12-16', 'approved\n');
      if (mode.endsWith('-policy')) await writeFile(config, withPolicy(configWith(true)));
      await commitGitRepository(workspace, 'archive');
      await git('push', 'origin', 'feature');
      const head = await git('rev-parse', 'HEAD');
      if (mode !== 'unchanged') {
        await writeFile(
          config,
          mode === 'unrelated-config'
            ? configWith(false).replace('package-workflow', 'different-store')
            : configWith(false),
        );
        if (mode === 'extra-file')
          await writeFile(path.join(workspace, 'extra.ts'), 'export {};\n');
        await commitGitRepository(workspace, 'restore startup');
        if (mode === 'two-commits') await git('commit', '--allow-empty', '-m', 'unrelated');
        if (mode !== 'local') await git('push', 'origin', 'feature');
        if (mode === 'dirty') await writeFile(config, configWith(true));
      }
      const tip = await git('rev-parse', 'HEAD');
      const promise = provePublishedArchive(
        workspace,
        change,
        base,
        head,
        'origin',
        'feature',
        (cwd) => close(cwd, '2026-12-17', 'approved\n'),
        {
          startupDigest,
          verificationDigest: mode === 'wrong-proof' ? startupDigest : verificationDigest,
          policyDigest:
            mode === 'approved-policy'
              ? deliveryPolicyDigest(parseDeliveryPolicy(withPolicy(configWith(true))))
              : 'unused',
        },
      );
      if (['local', 'pushed', 'unchanged', 'profile-in-archive', 'approved-policy'].includes(mode))
        await expect(promise).resolves.toMatchObject({
          checkoutHead: tip,
          sourceHead: mode === 'local' ? head : tip,
        });
      else await expect(promise).rejects.toThrow();
      expect(await git('rev-parse', 'HEAD')).toBe(tip);
    },
    30000,
  );
});
const cleanup: string[] = [];
afterEach(async () => Promise.all(cleanup.splice(0).map(removeTemporaryDirectory)));
const run = promisify(execFile);
const change = 'review-a-change';
const active = 'openspec/changes/' + change;
const capability = 'openspec/specs/books';
async function close(cwd: string, day: string, text: string) {
  const dir = path.join(cwd, 'openspec/changes/archive');
  await mkdir(dir, { recursive: true });
  await rename(path.join(cwd, active), path.join(dir, day + '-' + change));
  await mkdir(path.join(cwd, capability), { recursive: true });
  await writeFile(path.join(cwd, capability, 'spec.md'), text);
}
describe('published OpenSpec archive proof', () => {
  it.each([
    'matching',
    'extra code',
    'wrong main spec',
    'local only',
    'wrong base',
    'windows eol',
    'mixed drift',
    'extra document',
    'missing newline',
    'file mode',
    'binary',
    'invalid utf8',
    'double CR',
    'unrelated eol',
  ])(
    'verifies the entire commit and cleans up the isolated replay for %s',
    async (testCase) => {
      const root = await temporaryDirectory('archive-proof-');
      cleanup.push(root);
      const remote = path.join(root, 'remote.git');
      await run('git', ['init', '--bare', remote]);
      const workspace = await createGitRepository(root, 'workspace', remote);
      const git = async (...args: string[]) =>
        (await run('git', args, { cwd: workspace })).stdout.trim();
      await git('switch', '-c', 'feature');
      await writeFile(path.join(workspace, '.gitignore'), '.repoctopus/\n');
      await mkdir(path.join(workspace, active), { recursive: true });
      await writeFile(path.join(workspace, active, 'design.md'), 'approved\n');
      const unrelated = path.join(workspace, 'openspec/specs/unrelated/spec.md');
      if (testCase === 'unrelated eol') {
        await git('config', 'core.autocrlf', 'false');
        await mkdir(path.dirname(unrelated), { recursive: true });
        await writeFile(unrelated, 'existing\n');
      }
      await commitGitRepository(workspace, 'approved');
      await git('push', 'origin', 'feature');
      const base = await git('rev-parse', testCase === 'wrong base' ? 'HEAD^' : 'HEAD');
      await close(
        workspace,
        '2026-12-16',
        testCase === 'wrong main spec' ? 'unexpected\n' : 'approved\n',
      );
      const archive = 'openspec/changes/archive/2026-12-16-' + change;
      if (testCase === 'unrelated eol') await writeFile(unrelated, 'existing\r\n');
      const main = path.join(workspace, capability, 'spec.md');
      if (
        [
          'windows eol',
          'mixed drift',
          'missing newline',
          'binary',
          'invalid utf8',
          'double CR',
        ].includes(testCase)
      ) {
        await git('config', 'core.autocrlf', 'false');
        await writeFile(path.join(workspace, archive, 'design.md'), 'approved\r\n');
        if (testCase === 'windows eol') await writeFile(main, 'approved\r\n');
        if (testCase === 'mixed drift') await writeFile(main, 'private unexpected content\r\n');
        if (testCase === 'missing newline') await writeFile(main, 'approved');
        if (testCase === 'binary') await writeFile(main, 'approved\0\r\n');
        if (testCase === 'invalid utf8') await writeFile(main, Buffer.from([0xff, 13, 10]));
        if (testCase === 'double CR') await writeFile(main, 'approved\r\r\n');
      }
      if (testCase === 'extra document')
        await writeFile(path.join(workspace, archive, 'extra.md'), 'unapproved');
      if (testCase === 'file mode') {
        await git('add', '--', 'openspec');
        await git('update-index', '--chmod=+x', capability + '/spec.md');
      }
      if (testCase === 'extra code')
        await writeFile(path.join(workspace, 'extra.ts'), 'export {};\n');
      await commitGitRepository(workspace, 'archive');
      if (testCase !== 'local only') await git('push', 'origin', 'feature');
      const head = await git('rev-parse', 'HEAD');
      const before = await git('worktree', 'list', '--porcelain');
      const proof = provePublishedArchive(
        workspace,
        change,
        base,
        head,
        'origin',
        'feature',
        async (cwd) => {
          await close(cwd, '2026-12-17', 'approved\n');
          const target = path.join(cwd, capability, 'spec.md');
          if (testCase === 'binary') await writeFile(target, 'approved\0\n');
          if (testCase === 'invalid utf8') await writeFile(target, Buffer.from([0xfe, 10]));
        },
      );
      if (testCase === 'matching' || testCase === 'windows eol')
        await expect(proof).resolves.toMatchObject({ archiveId: '2026-12-16-' + change });
      else if (testCase === 'extra document')
        await expect(proof).rejects.toThrow(/added.*extra\.md/);
      else if (testCase === 'file mode')
        await expect(proof).rejects.toThrow(/mode.*books\/spec\.md/);
      else if (testCase === 'mixed drift') {
        await expect(proof).rejects.toThrow(/content.*openspec\/specs\/books\/spec\.md/);
        await expect(proof).rejects.not.toThrow(/private unexpected content/);
      } else await expect(proof).rejects.toThrow(/published tree|outside this Change|one clean/i);
      expect(await git('worktree', 'list', '--porcelain')).toBe(before);
      expect(await git('status', '--porcelain')).toBe('');
      expect(await git('rev-parse', 'HEAD')).toBe(head);
    },
    30000,
  );
});
