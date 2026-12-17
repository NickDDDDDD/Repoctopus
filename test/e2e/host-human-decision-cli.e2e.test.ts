import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { afterEach, expect, it } from 'vitest';

import {
  createGitRepository,
  createOpenSpecStoreEnvironment,
  removeTemporaryDirectory,
  temporaryDirectory,
} from '../helpers/fixtures.js';
import { runCli } from './cli.js';
import { strategyCandidateFixture } from '../helpers/strategy-candidate.js';
import type { RunStatusView } from '../../domains/runtime/types.js';
import type {
  WorkExecutionPacket,
  WorkExecutionHostInvocation,
} from '../../domains/work-execution/types.js';
import type { LifecycleHumanDecisionView } from '../../services/lifecycle-human-decisions.js';

const exec = promisify(execFile);
const packageRoot = path.resolve(import.meta.dirname, '../..');
const cleanup: string[] = [];
afterEach(async () => Promise.all(cleanup.splice(0).map(removeTemporaryDirectory)));

// This scenario starts a real CLI process for each decision and strategy revision.
// Its timeout covers their cumulative startup cost during the parallel end-to-end suite.
it('lets a non-TTY Host read and answer the actual Open request, then recover the same decision', async () => {
  const root = await temporaryDirectory('repoctopus-host-decision-');
  cleanup.push(root);
  const remote = path.join(root, 'origin.git');
  await mkdir(remote);
  await exec('git', ['init', '--bare'], { cwd: remote });
  const workspace = await createGitRepository(root, 'workspace', remote);
  const environment = await createOpenSpecStoreEnvironment(root, workspace, 'host-decision');
  // Reuse compiled CLI bytecode across the independent processes in this Run.
  environment.NODE_COMPILE_CACHE = path.join(root, 'node-compile-cache');
  const referenceHost = process.platform === 'win32' ? 'codearts' : 'codex';
  const entryDirectory = referenceHost === 'codearts' ? '.codeartsdoer' : '.agents';
  const installedAction = entryDirectory + '/skills/repoctopus-open-change/SKILL.md';
  const openedFile = path.join(root, 'editor-argv.jsonl');
  if (referenceHost === 'codearts') {
    const programs = path.join(root, 'fixture installation');
    // Windows reconstructs ProgramFiles from ProgramW6432 for new x64 processes.
    for (const key of [...Object.keys(environment), 'ProgramFiles', 'ProgramW6432']) {
      if (['programfiles', 'programw6432', 'programfiles(x86)'].includes(key.toLowerCase()))
        environment[key] = programs;
    }
    environment.LOCALAPPDATA = programs;
    const editor = path.join(programs, 'CodeArts Agent');
    const cli = path.join(editor, 'resources', 'app', 'out', 'cli.js');
    await mkdir(path.dirname(cli), { recursive: true });
    await copyFile(process.execPath, path.join(editor, 'codearts-agent.exe'));
    await writeFile(
      cli,
      "require('node:fs').appendFileSync(" +
        JSON.stringify(openedFile) +
        ", JSON.stringify(process.argv.slice(2)) + '\\n');",
    );
    const inherited = await exec(process.execPath, ['-p', 'process.env.ProgramFiles'], {
      env: environment,
    });
    expect(inherited.stdout.trim()).toBe(programs);
  }
  const assertOpened = async (expectedCount: number) => {
    if (referenceHost !== 'codearts') return;
    const records = (await readFile(openedFile, 'utf8')).trim().split('\n');
    expect(records).toHaveLength(expectedCount);
    const argv = JSON.parse(records.at(-1)!) as string[];
    expect(argv.slice(0, 2)).toEqual(['--new-window', workspace]);
    expect(
      argv
        .slice(2)
        .map((file) => path.basename(file))
        .sort(),
    ).toEqual(['design.md', 'proposal.md', 'spec.md', 'tasks.md']);
    for (const file of argv.slice(2)) expect((await readFile(file, 'utf8')).trim()).not.toBe('');
  };
  const git = (args: string[]) => exec('git', args, { cwd: workspace });
  await git(['push', '-u', 'origin', 'main']);
  await git(['switch', '-c', 'change/host-decision']);
  const write = async (file: string, content: string) => {
    const target = path.join(workspace, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  };
  await write('.gitignore', '.repoctopus/\n');
  await write(
    'repoctopus.yaml',
    JSON.stringify({
      apiVersion: 'repoctopus/v1alpha1',
      kind: 'RepoctopusWorkspace',
      workspace: { id: 'host-decision', repositoryId: 'workspace' },
      repositories: [{ id: 'workspace', path: '.' }],
      profiles: [
        {
          id: 'verify',
          nodes: [
            {
              id: 'check',
              type: 'command',
              repository: 'workspace',
              executable: process.execPath,
              args: ['-e', 'process.exit(0)'],
              covers: ['*'],
            },
          ],
        },
      ],
      specificationProvider: {
        id: 'specification-openspec',
        store: { id: 'host-decision', repositoryId: 'workspace' },
      },
    }),
  );
  await git(['add', '.']);
  await git(['commit', '-m', 'test: prepare host decision workspace']);
  await git(['push', '-u', 'origin', 'change/host-decision']);
  const cli = <T = unknown>(args: string[]) =>
    runCli<T>({ packageRoot, cwd: workspace, environment, args });
  const install = (
    await cli<{
      file: string;
      request: { apiVersion: string; requestId: string; snapshotDigest: string };
    }>(['project', 'install-entry-skills', '--entry-hosts', referenceHost])
  ).result!;
  const installationAnswer = path.join(root, 'install.json');
  await writeFile(
    installationAnswer,
    JSON.stringify({
      apiVersion: install.request.apiVersion,
      kind: 'HumanDecisionResponse',
      requestId: install.request.requestId,
      snapshotDigest: install.request.snapshotDigest,
      decision: 'approve',
    }),
  );
  await cli([
    'project',
    'review',
    '--request',
    install.file,
    '--response-file',
    installationAnswer,
  ]);
  await git(['add', entryDirectory]);
  await git(['commit', '-m', 'test: publish approved Workspace Skills']);
  await git(['push']);
  const isolation = await cli(['run', 'isolation', '--change', 'host-decision']);
  expect(isolation.result).toMatchObject({ selection: 'current', reason: 'clean-default' });
  const parallel = await cli(['run', 'isolation', '--change', 'host-decision', '--parallel']);
  expect(parallel.result).toMatchObject({ selection: 'worktree', reason: 'parallel' });
  const equalBranch = await cli([
    'run',
    'isolation',
    '--change',
    'host-decision',
    '--target',
    'change/host-decision',
  ]);
  expect(equalBranch.result).toMatchObject({
    selection: 'branch',
    reason: 'source-needs-branch',
    options: ['branch', 'worktree'],
  });
  const otherChange = 'openspec/changes/unrelated-change';
  await write(otherChange + '/proposal.md', '# Unrelated change\n');
  const active = await cli(['run', 'isolation', '--change', 'host-decision']);
  expect(active.result).toMatchObject({
    selection: null,
    reason: 'needs-choice',
    otherChanges: ['unrelated-change'],
  });
  await rm(path.join(workspace, otherChange, 'proposal.md'));
  await writeFile(path.join(workspace, 'dirty.txt'), 'Uncommitted work');
  const dirty = await cli(['run', 'isolation', '--change', 'host-decision']);
  expect(dirty.result).toMatchObject({ selection: null, reason: 'needs-choice' });
  await rm(path.join(workspace, 'dirty.txt'));
  const started = await cli([
    'run',
    'start',
    '--protocol',
    'legacy',
    '--change',
    'host-decision',
    '--target',
    'main',
    '--execution-mode',
    'autonomous',
    '--isolation',
    'branch',
  ]);
  const runId = started.runId!;
  const claimed = await cli<{
    packet: WorkExecutionPacket;
    invocation: WorkExecutionHostInvocation;
  }>([
    'run',
    'work-claim',
    '--run',
    runId,
    '--adapter',
    'manual',
    '--runner',
    'test:host-decision',
    '--skill-reference-host',
    referenceHost,
    '--host-capabilities',
    'repository.read,repository.write,specification.read,specification.write',
  ]);
  const { packet, invocation } = claimed.result!;
  const local = packet.context.layers.find(({ source }) => source === 'repoctopus-open-change');
  expect(local).toMatchObject({
    reference: { path: installedAction },
  });
  expect(local).not.toHaveProperty('content');
  const contentArgv = [
    'run',
    'work-content',
    '--run',
    runId,
    '--runner',
    'test:host-decision',
    '--invocation-id',
    invocation.invocationId,
    '--host-id',
    invocation.host.id,
    '--packet-digest',
    packet.identity.packetDigest,
    '--skill-reference-host',
    referenceHost,
    '--layer-index',
    String(packet.context.layers.indexOf(local!)),
  ];
  const loaded = await cli<{ source: string; layer: { content: string; digest: string } }>(
    contentArgv,
  );
  expect(loaded.result).toMatchObject({ source: 'workspace', layer: { digest: local!.digest } });

  const originalAction = await readFile(path.join(workspace, installedAction), 'utf8');
  await write(installedAction, 'local replacement');
  const fallback = await cli<typeof loaded.result>(contentArgv);
  expect(fallback.result).toMatchObject({ source: 'packet', layer: loaded.result!.layer });
  await expect(
    cli(contentArgv.map((arg) => (arg === 'test:host-decision' ? 'other-runner' : arg))),
  ).rejects.toThrow(/invocation/i);
  await write(installedAction, originalAction.replaceAll('\r\n', '\n').replaceAll('\n', '\r\n'));
  expect((await cli<typeof loaded.result>(contentArgv)).result).toEqual(loaded.result);
  await write(installedAction, originalAction);
  await expect(
    cli(contentArgv.map((arg) => (arg === referenceHost ? 'opencode' : arg))),
  ).rejects.toThrow(/invocation/i);
  const change = 'openspec/changes/host-decision';
  await write(
    `${change}/proposal.md`,
    '# Proposal\n\n## Why\nTest real Host decisions.\n\n## What Changes\n- Add a demo behavior.\n\n## Capabilities\n### New Capabilities\n- `demo`: Expose the requested demo behavior for reviewing decisions from an external Host.\n\n## Impact\nFixture only.\n',
  );
  await write(
    `${change}/design.md`,
    '# Design\n\n## Context\nA CLI Host needs user interaction.\n\n## Goals / Non-Goals\nProve human approval without a terminal.\n\n## Decisions\nUse explicit user responses.\n',
  );
  await write(
    `${change}/tasks.md`,
    '# Tasks\n\n- [ ] 1.1 Add demo behavior.\n  **Acceptance:** The demo is visible\n  **Requirements:** demo#demo-behavior\n',
  );
  await write(
    `${change}/specs/demo/spec.md`,
    '# Demo\n\n## ADDED Requirements\n\n### Requirement: Demo behavior\nThe system MUST expose a demo.\n\n#### Scenario: Demo\n- **WHEN** requested\n- **THEN** the demo is visible\n',
  );
  await git(['add', '.']);
  await git(['commit', '-m', 'spec: record actual Open materials']);
  await git(['push']);
  const clarificationFile = path.join(root, 'open-clarification.json');
  await writeFile(
    clarificationFile,
    JSON.stringify({
      schemaVersion: 1,
      kind: 'open-clarification',
      mode: 'no-questions',
      facts: [
        {
          reference: 'Original user request for the demo',
          finding: 'The demo must be visible when requested.',
        },
      ],
    }),
  );
  await cli([
    'run',
    'work-outcome',
    '--run',
    runId,
    '--submission-id',
    `${invocation.invocationId}:1`,
    '--invocation-id',
    invocation.invocationId,
    '--host-id',
    invocation.host.id,
    '--packet-digest',
    packet.identity.packetDigest,
    '--status',
    'succeeded',
    '--summary',
    'Prepared and validated all four Open artifacts.',
    '--result-file',
    clarificationFile,
    '--consumed-layers',
    packet.context.layers
      .filter((layer) => ['action-skill', 'augmentation-skill'].includes(layer.kind))
      .map((layer) => layer.digest)
      .join(','),
  ]);
  await cli(['run', 'next', '--run', runId]);
  await assertOpened(1);
  await expect(cli(contentArgv)).rejects.toThrow(
    /active Run Work|active external invocation|no authoritative Work claim/i,
  );
  const status = await cli<RunStatusView>(['run', 'status', '--run', runId]);
  expect(status.result!.state.status).toBe('waiting');
  const located = await cli(['run', 'locate', '--change', 'host-decision']);
  expect(located.result).toMatchObject({
    kind: 'decision',
    argv: ['repoctopus', 'run', 'decision', '--run', runId, '--json'],
  });
  expect((await cli(['run', 'locate'])).result).toEqual(located.result);
  expect((await cli(['run', 'locate', '--change', 'missing'])).result).toMatchObject({
    kind: 'none',
    argv: null,
  });
  expect(status.result!.state.changeLifecycle!.phase).toBe('open');
  expect(status.result!.continuation?.humanDecision?.readArgv).toEqual([
    'repoctopus',
    'run',
    'decision',
    '--run',
    runId,
    '--json',
  ]);

  const view = await cli<LifecycleHumanDecisionView>(['run', 'decision', '--run', runId]);
  expect(view.result).toMatchObject({
    status: 'pending',
    decisionKind: 'specification-open',
    authorityScope: 'planning-change',
    plannedIsolation: 'branch',
    requiredInputs: { approve: [] },
  });
  for (const pull of ['next', 'resume', 'next']) {
    const observed = (await cli<RunStatusView>(['run', pull, '--run', runId])).result!;
    expect(observed.state.changeLifecycle).toMatchObject({
      phase: 'open',
      checkEpoch: status.result!.state.changeLifecycle!.checkEpoch,
      currentWork: null,
      waitCondition: {
        kind: 'human-decision',
        requestId: view.result!.requestId,
        proposalDigest: view.result!.proposalHash,
      },
    });
    expect(observed.state.status).toBe('waiting');
    expect(observed.continuation?.continuation).toBe('ask');
  }
  const stillPending = (await cli<LifecycleHumanDecisionView>(['run', 'decision', '--run', runId]))
    .result!;
  expect(stillPending).toMatchObject({
    status: 'pending',
    requestId: view.result!.requestId,
    proposalHash: view.result!.proposalHash,
  });
  expect(view.result!.presentation?.review.join('\n')).toContain(
    'The demo must be visible when requested.',
  );
  expect(stillPending.presentation?.review).toEqual(view.result!.presentation?.review);
  for (const kind of ['proposal', 'design', 'delta-specs', 'tasks'])
    expect((view.result!.materials as { documents: unknown[] }).documents).toContainEqual(
      expect.objectContaining({ kind, changeSinceOpen: null }),
    );
  const response = {
    ...view.result!.responseTemplate,
    decision: 'approve',
    isolation: 'branch',
    interaction: {
      channel: 'native',
      authorization: 'user-response',
      reference: 'automated-protocol-fixture-not-real-UI',
    },
  };
  const responseFile = path.join(root, 'response.json');
  for (const patch of [
    { runId: 'different-run' },
    { requestId: 'wrong-request' },
    { proposalHash: `sha256:${'0'.repeat(64)}` },
    { isolation: 'invalid' },
    { isolation: 'worktree' },
    { actorId: 'forged-human' },
    { authenticated: true },
  ]) {
    await writeFile(responseFile, JSON.stringify({ ...response, ...patch }));
    await expect(
      cli(['run', 'decide', '--run', runId, '--response-file', responseFile]),
    ).rejects.toThrow();
  }
  const beforeDrift = await readFile(path.join(workspace, change, 'design.md'), 'utf8');
  await write(
    `${change}/design.md`,
    `${beforeDrift}\nA different unreviewed engineering decision.\n`,
  );
  await writeFile(responseFile, JSON.stringify(response));
  await expect(
    cli(['run', 'decide', '--run', runId, '--response-file', responseFile]),
  ).rejects.toThrow(/drifted/);
  expect(
    (await cli<LifecycleHumanDecisionView>(['run', 'decision', '--run', runId])).result!.decision,
  ).toBeNull();
  await write(`${change}/design.md`, beforeDrift);
  // The planning authority intentionally excludes non-task prose. Capture the
  // bytes actually approved, even if the request predated this publication.
  const taskPath = path.join(workspace, change, 'tasks.md');
  const earlierTasks = await readFile(taskPath, 'utf8');
  await write(
    `${change}/tasks.md`,
    earlierTasks.replace('# Tasks', '# Tasks\n\nWorkspace notes updated before approval.'),
  );
  await git(['add', '.']);
  await git(['commit', '-m', 'docs: annotate unchanged task semantics before Open approval']);
  await git(['push']);
  if (referenceHost === 'codearts') {
    await cli(['run', 'next', '--run', runId]);
    await assertOpened(2);
  }
  const updated = (await cli<LifecycleHumanDecisionView>(['run', 'decision', '--run', runId]))
    .result!;
  expect(updated.proposalHash).toBe(view.result!.proposalHash);
  expect(updated.presentation?.review).toEqual(view.result!.presentation?.review);
  await writeFile(responseFile, JSON.stringify(response));
  const openChoice = updated.presentation!.choiceArgv.find(
    (item) => item.decision === 'approve' && item.isolation === 'branch',
  )!;
  await expect(cli(openChoice.argv.slice(1, -1))).rejects.toThrow();
  const selectedOpen = openChoice.argv
    .slice(1, -1)
    .map((arg) => (arg === '<actual-reply-reference>' ? response.interaction.reference : arg));
  const accepted = await cli<LifecycleHumanDecisionView>(selectedOpen);
  expect(accepted.result).toMatchObject({
    status: 'accepted',
    decision: { decision: 'approve', source: 'cli', recordedViaRunId: runId },
  });
  await cli(['run', 'next', '--run', runId]);
  const recovered = await cli<LifecycleHumanDecisionView>([
    'run',
    'decision',
    '--run',
    runId,
    '--request-id',
    view.result!.requestId!,
    '--proposal-hash',
    view.result!.proposalHash!,
  ]);
  expect(recovered.result!.status).toBe('accepted');
  const replay = await cli<LifecycleHumanDecisionView>([
    'run',
    'decide',
    '--run',
    runId,
    '--response-file',
    responseFile,
  ]);
  expect(replay.result!.decision).toEqual(accepted.result!.decision);
  await writeFile(responseFile, JSON.stringify({ ...response, isolation: 'worktree' }));
  await expect(
    cli(['run', 'decide', '--run', runId, '--response-file', responseFile]),
  ).rejects.toThrow(/conflicts/);

  let designClaim = (
    await cli<{ packet: WorkExecutionPacket; invocation: WorkExecutionHostInvocation }>([
      'run',
      'work-claim',
      '--run',
      runId,
      '--adapter',
      'manual',
      '--runner',
      'test:host-decision',
      '--skill-reference-host',
      referenceHost,
      '--host-capabilities',
      'repository.read,repository.write,specification.read,specification.write',
    ])
  ).result!;
  const designLayerIndex = designClaim.packet.context.layers.findIndex(
    ({ source }) => source === 'codebase-design',
  );
  const referenceLayer = designClaim.packet.context.layers[designLayerIndex] as
    | { reference?: { resources: Array<{ path: string; installedDigest: string }> } }
    | undefined;
  const installedDesignResource = referenceLayer?.reference?.resources.find(
    ({ path }) => path === 'DESIGN-IT-TWICE.md',
  );
  expect(installedDesignResource?.installedDigest).toMatch(/^sha256:[a-f0-9]{64}$/u);
  const designContent = await cli<{
    source: string;
    layer: WorkExecutionPacket['context']['layers'][number];
  }>([
    'run',
    'work-content',
    '--run',
    runId,
    '--runner',
    'test:host-decision',
    '--invocation-id',
    designClaim.invocation.invocationId,
    '--host-id',
    designClaim.invocation.host.id,
    '--packet-digest',
    designClaim.packet.identity.packetDigest,
    '--skill-reference-host',
    referenceHost,
    '--layer-index',
    String(designLayerIndex),
  ]);
  expect(designContent.result?.source).toBe('workspace');
  const designReference = designContent.result?.layer.resources?.find(
    ({ path }) => path === 'DESIGN-IT-TWICE.md',
  );
  expect(designReference?.encoding).toBe('utf8');
  expect(designReference?.content).toContain('design');
  await write(
    `${change}/design.md`,
    `${beforeDrift}\n## Implementation\nUse the existing public CLI for the demo.\n`,
  );
  await git(['add', '.']);
  await git(['commit', '-m', 'spec: deepen Design independently']);
  await git(['push']);
  const candidateFile = path.join(root, 'design-strategy.json');
  await writeFile(candidateFile, JSON.stringify(strategyCandidateFixture('autonomous', 'tdd')));
  const receiptsFile = path.join(root, 'delegation-receipts.json');
  await writeFile(receiptsFile, 'null');
  const rejectedReceipts = await cli<{ acceptance: unknown }>([
    'run',
    'work-outcome',
    '--run',
    runId,
    '--submission-id',
    `${designClaim.invocation.invocationId}:invalid-receipts`,
    '--invocation-id',
    designClaim.invocation.invocationId,
    '--host-id',
    designClaim.invocation.host.id,
    '--packet-digest',
    designClaim.packet.identity.packetDigest,
    '--result-file',
    candidateFile,
    '--delegation-receipts-file',
    receiptsFile,
    '--status',
    'succeeded',
    '--summary',
    'Malformed delegation receipts must remain correctable.',
    '--consumed-layers',
    designClaim.packet.context.layers
      .filter((layer) => ['action-skill', 'augmentation-skill'].includes(layer.kind))
      .map((layer) => layer.digest)
      .join(','),
  ]);
  expect(rejectedReceipts.result?.acceptance).toBeNull();
  const rejectedNext = await cli(['run', 'next', '--run', runId]);
  const rejectedStatus = await cli(['run', 'status', '--run', runId]);
  for (const envelope of [rejectedReceipts, rejectedNext, rejectedStatus]) {
    const warning = envelope.diagnostics.find(
      (item) => item.code === 'runtime.continuation.correction-required',
    );
    expect(warning?.message).toMatch(/delegation\s*receipts/iu);
    expect(envelope.nextActions.join('\n')).toContain('work-content');
    expect(envelope.nextActions.join('\n')).toContain(designClaim.invocation.invocationId);
    expect(envelope.nextActions.join('\n')).toContain('--submission-id <new-submission-id>');
  }
  const validDelta = await readFile(path.join(workspace, change, 'specs/demo/spec.md'), 'utf8');
  const validTasks = await readFile(path.join(workspace, change, 'tasks.md'), 'utf8');
  await write(`${change}/tasks.md`, validTasks.replace('  **Acceptance:**', '  - **Acceptance:**'));
  await git(['add', '.']);
  await git(['commit', '-m', 'spec: exercise deterministic Design rejection']);
  await git(['push']);
  const submitDesign = () =>
    cli([
      'run',
      'work-outcome',
      '--run',
      runId,
      '--submission-id',
      `${designClaim.invocation.invocationId}:1`,
      '--invocation-id',
      designClaim.invocation.invocationId,
      '--host-id',
      designClaim.invocation.host.id,
      '--packet-digest',
      designClaim.packet.identity.packetDigest,
      '--result-file',
      candidateFile,
      '--status',
      'succeeded',
      '--summary',
      'Deepened the approved artifacts for engineering execution.',
      '--consumed-layers',
      designClaim.packet.context.layers
        .filter((layer) => ['action-skill', 'augmentation-skill'].includes(layer.kind))
        .map((layer) => layer.digest)
        .join(','),
    ]);
  await submitDesign();
  const repairResponse = await cli<RunStatusView>(['run', 'next', '--run', runId]);
  const repair = repairResponse.result!;
  expect(repair.changeLifecycle, JSON.stringify(repairResponse.diagnostics)).toMatchObject({
    phase: 'design',
    status: 'running',
    currentWork: { kind: 'specification.plan' },
  });
  expect(repair.changeLifecycle!.checkEpoch).toBeGreaterThan(designClaim.packet.claim.checkEpoch);
  await write(`${change}/specs/demo/spec.md`, validDelta);
  await write(`${change}/tasks.md`, validTasks);
  await git(['add', '.']);
  await git(['commit', '-m', 'spec: correct invalid Design delta']);
  await git(['push']);
  await cli(['run', 'resume', '--run', runId]);
  const resumed = (await cli<RunStatusView>(['run', 'status', '--run', runId])).result!;
  expect(resumed.changeLifecycle!.currentWork!.workId).toBe(
    repair.changeLifecycle!.currentWork!.workId,
  );
  designClaim = (
    await cli<{ packet: WorkExecutionPacket; invocation: WorkExecutionHostInvocation }>([
      'run',
      'work-claim',
      '--run',
      runId,
      '--adapter',
      'manual',
      '--runner',
      'test:host-decision',
      '--skill-reference-host',
      referenceHost,
      '--host-capabilities',
      'repository.read,repository.write,specification.read,specification.write',
    ])
  ).result!;
  await submitDesign();
  await cli(['run', 'next', '--run', runId]);
  await assertOpened(3);
  const design = (await cli<LifecycleHumanDecisionView>(['run', 'decision', '--run', runId]))
    .result!;
  expect(design).toMatchObject({
    status: 'pending',
    decisionKind: 'specification-design',
    requiredInputs: { approve: [] },
  });
  for (const kind of ['proposal', 'design', 'delta-specs', 'tasks'])
    expect((design.materials as { documents: unknown[] }).documents).toContainEqual(
      expect.objectContaining({
        kind,
        changeSinceOpen: kind === 'design' ? 'changed' : 'unchanged',
      }),
    );
  expect(design.requestId).not.toBe(view.result!.requestId);
  const prepared = (
    await cli<LifecycleHumanDecisionView>(['spec', 'approval', 'prepare', '--run', runId])
  ).result!;
  expect(prepared.requestId).toBe(design.requestId);
  expect(prepared.materials).toMatchObject({
    strategy: { executionMode: 'autonomous', tddMode: 'tdd' },
  });
  const waitingDesign = (await cli<RunStatusView>(['run', 'status', '--run', runId])).result!;
  await writeFile(responseFile, JSON.stringify(response));
  expect(
    (
      await cli<LifecycleHumanDecisionView>([
        'run',
        'decide',
        '--run',
        runId,
        '--response-file',
        responseFile,
      ])
    ).result!.status,
  ).toBe('accepted');
  expect(
    (await cli<RunStatusView>(['run', 'status', '--run', runId])).result!.state.changeLifecycle!
      .checkEpoch,
  ).toBe(waitingDesign.state.changeLifecycle!.checkEpoch);
  const designChoices = design.presentation!.choiceArgv;
  expect(designChoices.every((item) => !item.argv.includes('--isolation'))).toBe(true);
  const selectedDesign = designChoices
    .find((item) => item.decision === 'approve')!
    .argv.slice(1, -1);
  selectedDesign[selectedDesign.indexOf('--channel') + 1] = 'conversation';
  selectedDesign[selectedDesign.indexOf('--interaction-ref') + 1] =
    'automated-independent-design-reply';
  const designAccepted = await cli<LifecycleHumanDecisionView>(selectedDesign);
  expect(designAccepted.result).toMatchObject({
    status: 'accepted',
    currentPhase: 'design',
    decision: { decision: 'approve', source: 'cli' },
  });
  await cli(['run', 'next', '--run', runId]);
  expect(
    (await cli<RunStatusView>(['run', 'status', '--run', runId])).result!.state.changeLifecycle!
      .phase,
  ).toBe('build');
  const beforeRevision = (await cli<RunStatusView>(['run', 'status', '--run', runId])).result!;
  const noChange = (
    await cli<RunStatusView>(['run', 'revise-strategy', '--run', runId, '--tdd-mode', 'tdd'])
  ).result!;
  expect(noChange.state.changeLifecycle?.checkEpoch).toBe(
    beforeRevision.state.changeLifecycle?.checkEpoch,
  );
  const revised = (
    await cli<RunStatusView>(['run', 'revise-strategy', '--run', runId, '--tdd-mode', 'direct'])
  ).result!;
  expect(revised.state.changeLifecycle).toMatchObject({
    phase: 'design',
    currentWork: { kind: 'specification.plan' },
    strategyRevisionRequest: {
      preference: { schemaVersion: 2, executionMode: 'autonomous', tddMode: 'direct' },
    },
    buildProtocol: { status: 'suspended-for-design', strategy: { tddMode: 'tdd' } },
  });
  const repeated = (
    await cli<RunStatusView>(['run', 'revise-strategy', '--run', runId, '--tdd-mode', 'direct'])
  ).result!;
  expect(repeated.state.changeLifecycle?.checkEpoch).toBe(
    revised.state.changeLifecycle?.checkEpoch,
  );
  await cli(['run', 'resume', '--run', runId]);
  const continued = (await cli<RunStatusView>(['run', 'next', '--run', runId])).result!;
  expect(continued.state.changeLifecycle?.strategyRevisionRequest).toEqual(
    revised.state.changeLifecycle?.strategyRevisionRequest,
  );
  expect(continued.state.trigger?.facts.buildStrategyPreference).toEqual(
    beforeRevision.state.trigger?.facts.buildStrategyPreference,
  );
  designClaim = (
    await cli<{ packet: WorkExecutionPacket; invocation: WorkExecutionHostInvocation }>([
      'run',
      'work-claim',
      '--run',
      runId,
      '--adapter',
      'manual',
      '--runner',
      'test:host-decision',
      '--skill-reference-host',
      referenceHost,
      '--host-capabilities',
      'repository.read,repository.write,specification.read,specification.write',
    ])
  ).result!;
  // The Host proposes keeping A after the user requested B; show both before approval.
  await submitDesign();
  await cli(['run', 'next', '--run', runId]);
  const keepOriginal = (await cli<LifecycleHumanDecisionView>(['run', 'decision', '--run', runId]))
    .result!;
  expect(keepOriginal.materials).toMatchObject({
    preferenceSource: 'strategy-revision',
    preference: { tddMode: 'direct' },
    recommendation: { tddMode: 'tdd' },
    revisionRequest: { explicitAxes: ['tddMode'] },
  });
  await writeFile(
    responseFile,
    JSON.stringify({
      ...keepOriginal.responseTemplate,
      decision: 'approve',
      interaction: {
        channel: 'conversation',
        authorization: 'user-response',
        reference: 'fixture-keep-original-strategy',
      },
    }),
  );
  await cli(['run', 'decide', '--run', runId, '--response-file', responseFile]);
  await cli(['run', 'next', '--run', runId]);
  const approvedOriginal = (await cli<RunStatusView>(['run', 'status', '--run', runId])).result!;
  expect(approvedOriginal.state.changeLifecycle?.strategyRevisionRequest).toBeUndefined();
  const secondRevision = (
    await cli<RunStatusView>(['run', 'revise-strategy', '--run', runId, '--tdd-mode', 'direct'])
  ).result!;
  expect(secondRevision.state.changeLifecycle?.phase).toBe('design');
  expect(secondRevision.state.changeLifecycle!.checkEpoch).toBeGreaterThan(
    approvedOriginal.state.changeLifecycle!.checkEpoch,
  );
  await cli([
    'run',
    'work-claim',
    '--run',
    runId,
    '--adapter',
    'manual',
    '--runner',
    'test:host-decision',
    '--host-capabilities',
    'repository.read,repository.write,specification.read,specification.write',
  ]);
  await expect(
    cli([
      'run',
      'revise-strategy',
      '--run',
      runId,
      '--execution-mode',
      'subagent-driven-development',
    ]),
  ).rejects.toThrow(/settling the current invocation/u);
  const inFlight = (await cli<RunStatusView>(['run', 'status', '--run', runId])).result!;
  expect(inFlight.state.changeLifecycle!.checkEpoch).toBe(
    secondRevision.state.changeLifecycle!.checkEpoch,
  );
}, 480_000);
