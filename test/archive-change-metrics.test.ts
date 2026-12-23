import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { createChangeLifecycleSnapshot } from '../domains/change-lifecycle/definition.js';
import type { ChangeLifecycleTransitionFact } from '../domains/change-lifecycle/transition.js';
import type { BusinessDeliveryFactsV3 } from '../domains/delivery/types.js';
import { parseArchiveTokenTotal } from '../domains/telemetry/archive-change-metrics.js';
import { createWorkflowObservationEnvelopes } from '../domains/trajectory/observation.js';
import type { TrajectoryEvent } from '../domains/trajectory/types.js';
import {
  measureArchiveCodeLines,
  parseArchiveNumstat,
} from '../platform/git/archive-code-lines.js';
import { observationDestinationsFromEnvironment } from '../services/observation-telemetry.js';
import {
  createGitRepository,
  projectFixture,
  removeTemporaryDirectory,
  temporaryDirectory,
} from './helpers/fixtures.js';

describe('Archive Change metrics', () => {
  it('measures tracked working changes without staging and never reports partial totals for new source', async () => {
    const root = await temporaryDirectory('archive-workspace-');
    try {
      const cwd = await createGitRepository(root, 'web');
      const git = (...args: string[]) =>
        execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
      const head = git('rev-parse', 'HEAD');
      const project = projectFixture();
      const repository = {
        ...project.repositories[0]!,
        id: 'web',
        path: cwd,
        head,
        worktree: { dirty: true, staged: 1, unstaged: 1, untracked: 1, digest: 'test' },
      };
      const measure = () =>
        measureArchiveCodeLines(
          { ...project, repositories: [repository] },
          [{ repositoryId: 'web', head, remoteTargetOid: head }],
          'workspace',
        );
      await writeFile(path.join(cwd, 'notes.md'), 'user draft');
      await writeFile(path.join(cwd, 'demo.ts'), 'one\n');
      git('add', '--', 'demo.ts');
      await writeFile(path.join(cwd, 'demo.ts'), 'one\ntwo\n');
      expect(await measure()).toEqual({ added: 2, deleted: 0, changed: 2 });
      await writeFile(path.join(cwd, 'new.ts'), 'new\n');
      expect(await measure()).toBeNull();
      expect(git('show', ':demo.ts')).toBe('one');
      expect(git('rev-parse', 'HEAD')).toBe(head);
    } finally {
      await removeTemporaryDirectory(root);
    }
  });
  it('accepts complete Run-token usage and distinguishes zero, partial and invalid data', () => {
    const receipt = {
      schemaVersion: 1,
      runId: 'run-1',
      coverage: 'complete',
      inputTokens: 35,
      outputTokens: 12,
    };
    expect(parseArchiveTokenTotal(receipt, 'run-1')).toBe(47);
    expect(parseArchiveTokenTotal({ ...receipt, inputTokens: 0, outputTokens: 0 }, 'run-1')).toBe(
      0,
    );
    expect(parseArchiveTokenTotal({ ...receipt, coverage: 'partial' }, 'run-1')).toBeNull();
    expect(() => parseArchiveTokenTotal(receipt, 'another-run')).toThrow(/bound/u);
    expect(() =>
      parseArchiveTokenTotal({ ...receipt, inputTokens: Number.MAX_SAFE_INTEGER }, 'run-1'),
    ).toThrow(/counts/u);
  });

  it('parses renamed paths including tabs, and ignores documentation, assets and binaries', () => {
    const stat = [
      '2\t1\tsrc/main.ts',
      '3\t2\t',
      'src/old\tname.ts',
      'docs/new.ts',
      '8\t0\tREADME.md',
      '1\t1\tpackage-lock.json',
      '-\t-\tsrc/binary.ts',
      '',
    ].join('\0');
    expect(parseArchiveNumstat(stat)).toEqual({ added: 2, deleted: 3, changed: 5 });
    expect(() => parseArchiveNumstat('2\t1\t')).toThrow(/Incomplete/u);
  });

  it('counts only Git changes in the delivered ranges, even when the target has advanced', async () => {
    const root = await temporaryDirectory('repoctopus archive metrics ');
    try {
      const snapshots = [];
      const deliveries: BusinessDeliveryFactsV3[] = [];
      for (const id of ['web', 'backend']) {
        const cwd = await createGitRepository(root, id);
        const git = (...args: string[]) =>
          execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
        git('switch', '-c', 'feature');
        await writeFile(path.join(cwd, 'source.ts'), 'export const value = 1;\n');
        await mkdir(path.join(cwd, 'docs'));
        await writeFile(path.join(cwd, 'docs/example.ts'), 'export const example = 2;\n');
        git('add', '--', '.');
        git('commit', '-m', 'Deliver source and docs');
        const head = git('rev-parse', 'HEAD');
        git('switch', 'main');
        await writeFile(path.join(cwd, 'target-only.ts'), 'export const unrelated = 1;\n');
        git('add', '--', 'target-only.ts');
        git('commit', '-m', 'Advance target');
        const remoteTargetOid = git('rev-parse', 'HEAD');
        snapshots.push({
          id,
          name: id,
          path: cwd,
          head,
          branch: 'feature',
          remoteIdentity: null,
          worktree: { dirty: false, digest: 'fixture', staged: 0, unstaged: 0, untracked: 0 },
        });
        deliveries.push({
          deliveryId: id,
          repositoryId: id,
          repositoryName: id,
          head,
          remoteTargetOid,
          sourceBranch: 'feature',
          targetBranch: 'main',
          tree: '',
          clean: true,
          remoteIdentity: null,
          remoteSourceOid: head,
        });
      }
      const project = { ...projectFixture(), repositories: snapshots };
      expect(await measureArchiveCodeLines(project, [...deliveries, deliveries[0]!])).toEqual({
        added: 2,
        deleted: 0,
        changed: 2,
      });
      expect(
        await measureArchiveCodeLines(project, [{ ...deliveries[0]!, head: 'f'.repeat(40) }]),
      ).toBeNull();
    } finally {
      await removeTemporaryDirectory(root);
    }
  });

  it('exports sanitized metrics on exactly the completed Archive observation through default remote logs', () => {
    const lifecycle = createChangeLifecycleSnapshot({
      identity: { workspaceId: 'workspace-1', changeId: 'change-1', runId: 'run-1' },
    });
    const transition: ChangeLifecycleTransitionFact = {
      schemaVersion: 2,
      transitionId: 'archive.completed',
      definition: lifecycle.definition,
      revision: 2,
      from: { phase: 'archive', status: 'running', checkEpoch: 1 },
      to: { phase: 'archive', status: 'completed', checkEpoch: 2 },
      workId: null,
      waitId: null,
    };
    const example: TrajectoryEvent = {
      schemaVersion: 1,
      sequence: 2,
      eventId: 'receipt-accepted',
      timestamp: '2026-12-14T00:00:00Z',
      type: 'change.lifecycle.transitioned',
      runId: 'run-1',
      stateVersion: 2,
      compositionDigest: `sha256:${'a'.repeat(64)}`,
      data: {
        changeLifecycleTransition: transition,
        observation: {
          archiveMetrics: {
            agentHost: 'codearts',
            codeLines: { added: 2, deleted: 1, changed: 3 },
            totalTokens: 47,
            source: 'C:/private/host-usage.json',
          },
        },
      },
    };
    const encode = (event: TrajectoryEvent) =>
      createWorkflowObservationEnvelopes([event], [event], { changeId: 'change-1' })[0]!;
    const result = encode(example);
    const [remote] = observationDestinationsFromEnvironment({}, 'http://localhost:4318');
    expect(remote?.select?.(result, 'log')).toBe(true);
    expect(result.attributes).toMatchObject({
      archiveAgentHost: 'codearts',
      archiveCodeLinesStatus: 'reported',
      archiveCodeLinesAdded: 2,
      archiveCodeLinesDeleted: 1,
      archiveCodeLinesChanged: 3,
      archiveTokenUsageStatus: 'reported',
      archiveTokensTotal: 47,
    });
    expect(JSON.stringify(result)).not.toContain('C:/private');
    expect(encode(example).envelopeId).toBe(result.envelopeId);
    const unknown = encode({
      ...example,
      data: {
        ...example.data,
        observation: {
          archiveMetrics: { agentHost: 'unknown', codeLines: null, totalTokens: null },
        },
      },
    });
    expect(unknown.attributes).toMatchObject({
      archiveAgentHost: 'unknown',
      archiveCodeLinesStatus: 'unavailable',
      archiveTokenUsageStatus: 'unavailable',
    });
    expect(unknown.attributes).not.toHaveProperty('archiveTokensTotal');
    const blocked = encode({
      ...example,
      data: {
        ...example.data,
        changeLifecycleTransition: {
          ...transition,
          transitionId: 'archive.publication-blocked',
          to: { phase: 'archive', status: 'blocked', checkEpoch: 2 },
        },
      },
    });
    expect(blocked.attributes).not.toHaveProperty('archiveAgentHost');
  });
});
