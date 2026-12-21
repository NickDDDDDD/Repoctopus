import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Context } from '@deepseek-ai/cordis';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

import {
  decodeObservationOtlpJson,
  encodeObservationOtlpJson,
} from '../app/desktop/host/otlp-envelope-codec.js';
import { isDesktopProjectionSnapshot } from '../app/desktop/shared/renderer-contract.js';
import dashboard from '../deploy/signoz/workflow-health.json' with { type: 'json' };
import {
  createWorkflowObservationEnvelopes,
  type ObservationEnvelope,
} from '../domains/trajectory/observation.js';
import {
  changeProjectionView,
  createEmptyChangeProjection,
  reduceChangeProjection,
  type ProjectedChange,
} from '../domains/trajectory/projection.js';
import {
  MANUALLY_ENDED,
  RECOVERY_TRANSITIONS,
} from '../domains/trajectory/recovery-transitions.js';
import { activeDelegations } from '../domains/trajectory/projection-view.js';
import type { TrajectoryEvent } from '../domains/trajectory/types.js';
import type { BusinessDeliveryFactsV3 } from '../domains/delivery/types.js';
import type { ProjectSnapshot } from '../domains/project/types.js';
import * as git from '../platform/git/archive-git.js';
import { measureArchiveCodeLines } from '../platform/git/archive-code-lines.js';
import { ObservationDelivery } from '../services/observation-delivery.js';
import { observationDestinationsFromEnvironment } from '../services/observation-telemetry.js';

function observations(runId: string, ...steps: Record<string, unknown>[]) {
  const events = steps.map(
    (data, i): TrajectoryEvent => ({
      schemaVersion: 1,
      runId,
      eventId: runId + '-' + i,
      sequence: i + 1,
      stateVersion: i + 1,
      type: i === 0 ? 'run.started' : 'change.lifecycle.transitioned',
      timestamp: '2026-12-15T01:00:00.000Z',
      compositionDigest: 'composition',
      data:
        i === 0
          ? data
          : ({
              ...data,
              changeLifecycleTransition: {
                ...(data.changeLifecycleTransition as object),
                revision: i,
              },
            } as Record<string, unknown>),
    }),
  );
  return createWorkflowObservationEnvelopes(events, events, {
    workspaceId: 'team',
    changeId: 'demo',
  });
}

function transition(transitionId: string, from: string, phase: string, status = 'running') {
  return {
    changeLifecycleTransition: { transitionId, from: { phase: from }, to: { phase, status } },
  };
}

function archive(archiveMetrics?: unknown) {
  return {
    ...transition('archive.completed', 'archive', 'archive', 'completed'),
    workflowRunResult: 'completed',
    observation: { archiveMetrics },
  };
}

const zero = {
  agentHost: 'codex',
  totalTokens: 47,
  codeLines: { added: 0, deleted: 0, changed: 0 },
};
const tasks = observations(
  'tasks',
  { phase: 'shape' },
  transition('shape-approved', 'shape', 'build'),
  transition('tasks-submitted', 'build', 'verify'),
  transition('verify.satisfied', 'verify', 'archive'),
  archive(zero),
);
const legacy = observations(
  'legacy',
  { phase: 'open' },
  transition(RECOVERY_TRANSITIONS.archive, 'build', 'archive'),
  archive(),
);
const manual = observations(
  'ended',
  { phase: 'archive' },
  transition('archive.publication-blocked', 'archive', 'archive', 'blocked'),
  {
    ...transition(RECOVERY_TRANSITIONS.end, 'archive', 'archive', MANUALLY_ENDED),
    observation: { archiveMetrics: zero, reason: 'private reason' },
    archiveTokensTotal: 999,
    workflowRunResult: 'failed',
  },
);

function project(records: readonly ObservationEnvelope[]) {
  return records.reduce(
    (snapshot, item) => reduceChangeProjection(snapshot, item).snapshot,
    createEmptyChangeProjection(),
  );
}

it('delivers identical accepted facts to authenticated Desktop and the team collector through the outbox', async () => {
  const workspaceRoot = await mkdtemp(path.join(tmpdir(), 'dashboard-'));
  const context = new Context();
  const delivery = new ObservationDelivery(context, { workspaceRoot });
  const received = new Map<string, { authorization: string | null; body: Uint8Array }>();
  const send = vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
    received.set(new Request(url).url, {
      authorization: new Headers(init?.headers).get('authorization'),
      body: init!.body as Uint8Array,
    });
    return Promise.resolve(new Response('{}'));
  });
  try {
    const destinations = observationDestinationsFromEnvironment(
      {
        OTEL_EXPORTER_OTLP_HEADERS: 'authorization=Bearer%20team',
      },
      'https://collector.invalid/team',
      { schemaVersion: 1, endpoint: 'http://127.0.0.1:4319', sessionToken: 'local' },
    );
    const records = [...tasks, ...legacy, ...manual];
    await delivery.append(records);
    await delivery.deliver(destinations);
    const remote = received.get('https://collector.invalid/team/v1/logs')!;
    const local = received.get('http://127.0.0.1:4319/v1/logs')!;
    expect(remote.authorization).toBe('Bearer team');
    expect(local.authorization).toBe('Bearer local');
    expect(Buffer.from(remote.body).toString()).not.toMatch(
      /private reason|Bearer local|desktopDiagnostics/,
    );
    const ids = (items: readonly ObservationEnvelope[]) =>
      items.map((item) => item.envelopeId).sort();
    expect(ids(decodeObservationOtlpJson(remote.body))).toEqual(ids(records));
    expect(ids(decodeObservationOtlpJson(local.body))).toEqual(ids(records));
    expect([...received.keys()]).toEqual(
      expect.arrayContaining([
        'http://127.0.0.1:4319/v1/traces',
        'http://127.0.0.1:4319/v1/metrics',
      ]),
    );
  } finally {
    send.mockRestore();
    await context.fiber.dispose();
    await rm(workspaceRoot, { recursive: true, force: true });
  }
});

it('accepts archive, handoff and manual projections across IPC while rejecting malformed totals', () => {
  const snapshot = changeProjectionView(project([...tasks, ...legacy, ...manual]));
  expect(snapshot.changes).toHaveLength(3);
  expect(isDesktopProjectionSnapshot(snapshot)).toBe(true);

  const run = snapshot.changes.find((change) => change.runId === 'tasks')!;
  for (const invalid of [
    { ...zero, totalTokens: -1 },
    { ...zero, codeLines: { added: 3, deleted: 1, changed: 2 } },
    { ...zero, agentHost: 'unregistered' },
    { ...zero, unexpected: 'private' },
  ]) {
    expect(
      isDesktopProjectionSnapshot({ ...snapshot, changes: [{ ...run, archiveMetrics: invalid }] }),
    ).toBe(false);
  }
  delete run.archiveMetrics;
  expect(isDesktopProjectionSnapshot(snapshot)).toBe(true);
});

it('shows real zeroes, historical gaps and separate manual endings without reopening late results', async () => {
  const renderer = '../app/desktop/renderer/src/dashboard.js';
  const { Dashboard, ArchiveSummary } = (await import(renderer)) as {
    Dashboard: ComponentType<{
      projection: ReturnType<typeof project>;
      application: { activeContext: null };
    }>;
    ArchiveSummary: ComponentType<{ change: ProjectedChange }>;
  };
  const summary = (change: ProjectedChange) =>
    renderToStaticMarkup(createElement(ArchiveSummary, { change }));
  const task = project([...tasks, ...tasks]).changes[0]!;
  expect(task.phases.map((item) => item.phase)).toEqual(['shape', 'build', 'verify', 'archive']);
  expect(task.archiveMetrics).toEqual(zero);
  expect(summary(task)).toContain('codex');
  expect(summary(task)).toContain('47');
  expect(summary(task).match(/<dd>0<\/dd>/g)).toHaveLength(3);
  const old = project(legacy).changes[0]!;
  expect(old.phases.map((item) => item.phase)).toEqual([
    'open',
    'design',
    'build',
    'verify',
    'archive',
  ]);
  expect(old.phases.slice(2, 4).map((item) => item.state)).toEqual(['skipped', 'skipped']);
  expect(old.diagnostics?.latestVerify).toBeNull();
  expect(summary(old)).toContain('不可用');
  expect(project(manual.slice(0, 2)).changes[0]?.displayState).toBe('blocked');
  expect(manual.at(-1)?.attributes).toMatchObject({
    healthStatus: MANUALLY_ENDED,
    workflowRunResult: MANUALLY_ENDED,
  });
  expect(manual.at(-1)?.attributes).not.toHaveProperty('archiveTokensTotal');
  const late = { ...tasks.at(-1)!, identity: { runId: 'ended', eventId: 'late', sequence: 4 } };
  const projection = project([...manual, ...manual, late]);
  const ended = projection.changes[0]!;
  expect(ended.displayState).toBe(MANUALLY_ENDED);
  expect(ended.archiveMetrics).toBeUndefined();
  expect(summary(ended)).toBe('');
  const html = renderToStaticMarkup(
    createElement(Dashboard, { projection, application: { activeContext: null } }),
  );
  expect(html).toContain('手动结束 · 1');
  expect(html).toContain('暂无活动 Run');
  expect(html).not.toMatch(/归档完成|工作流失败|归档受阻/);
});

it('uses four stages for partial streams and restores mixed history without invented actions', () => {
  const partial = project([tasks[2]!]);
  expect(partial.changes[0]?.phases.map(({ phase }) => phase)).toEqual([
    'shape',
    'build',
    'verify',
    'archive',
  ]);
  expect(partial.changes[0]?.displayState).toBe('gap');
  const restored = JSON.parse(JSON.stringify(partial)) as typeof partial;
  const replay = [tasks[0]!, tasks[1]!, ...legacy].reduce(
    (state, e) => reduceChangeProjection(state, e).snapshot,
    restored,
  );
  const modern = replay.changes.find((c) => c.runId === 'tasks')!;
  expect(modern.phases.map(({ phase }) => phase)).toEqual(['shape', 'build', 'verify', 'archive']);
  expect(modern.phase).toBe('verify');
  expect(modern.buildActions).toEqual([]);
  expect(replay.changes.find((c) => c.runId === 'legacy')?.phases[0]?.phase).toBe('open');
  for (const phase of ['build', 'verify', 'archive']) {
    const current = project(observations('partial', { phase })).changes[0]!;
    expect(current.phases[0]?.phase).toBe('shape');
    expect(current.buildActions).toEqual([]);
  }
});

it('shows child activity in tasks-v1 without inventing legacy Build actions', () => {
  const correlation = {
    ...tasks[1]!.correlation,
    workId: 'work',
    invocationId: 'invocation',
    attempt: 1,
  };
  const parent = { ...tasks[2]!, eventType: 'work.host-started', correlation, attributes: {} };
  const child = {
    ...tasks[3]!,
    eventType: 'delegation.activity',
    correlation: { ...correlation, childExecutionId: 'worker-1' },
    attributes: { delegationRole: 'implementer', delegationStage: 'started' },
  };
  const change = project([...tasks.slice(0, 2), parent, child]).changes[0]!;
  expect(change.buildActions).toEqual([]);
  expect(change.buildAction).toBeNull();
  expect(activeDelegations(change, Date.parse(child.observedAt))).toMatchObject([
    { executionId: 'worker-1' },
  ]);
});

it('counts each repository and merge-base range once, withholding partial totals', async () => {
  const base = 'a'.repeat(40);
  const head = 'b'.repeat(40);
  const project = {
    repositories: ['web', 'api'].map((id) => ({ id, path: id })),
  } as ProjectSnapshot;
  const delivery = (repositoryId: string, remoteTargetOid = base) =>
    ({ repositoryId, head, remoteTargetOid }) as BusinessDeliveryFactsV3;
  const ranges = [delivery('web'), delivery('web', 'c'.repeat(40)), delivery('api')];
  const command = vi.spyOn(git, 'executeArchiveGit').mockImplementation((cwd, args) =>
    Promise.resolve({
      stdout:
        args[0] === 'merge-base' ? base : cwd === 'web' ? '3\t2\tsrc/app.ts\0' : '5\t0\tmain.go\0',
      stderr: '',
    }),
  );
  try {
    const lines = await measureArchiveCodeLines(project, ranges);
    expect(lines).toEqual({ added: 8, deleted: 2, changed: 10 });
    expect(command.mock.calls.filter(([, args]) => args[0] === 'diff')).toHaveLength(2);
    expect(await measureArchiveCodeLines(project, [...ranges, delivery('missing')])).toBeNull();
  } finally {
    command.mockRestore();
  }
});

it('keeps Shape revisions and tasks rework visible in the historical rollback summary', () => {
  const records = observations(
    'rework',
    { phase: 'shape' },
    transition('shape-approved', 'shape', 'build'),
    transition('shape-revision', 'build', 'shape'),
    transition('shape-approved', 'shape', 'build'),
    transition('tasks-submitted', 'build', 'verify'),
    transition('tasks-rework', 'verify', 'build'),
    transition('tasks-submitted', 'build', 'verify'),
    transition('verify.satisfied', 'verify', 'archive'),
    archive(zero),
  );
  expect(records.at(-1)?.attributes).toMatchObject({
    rollbackTotal: 2,
    rollbackBuildToShape: 1,
    rollbackVerifyToBuild: 1,
  });
  expect(project(records).changes[0]?.recoveries).toHaveLength(2);
});

// Execute the shipped aggregation in memory. Substitute the SigNoz storage adapter only.
function query(
  panel: 'archive-totals' | 'archive-by-host' | 'archive-by-user' | 'recovery-outcomes',
  records: readonly ObservationEnvelope[],
) {
  const sql = dashboard.spec.panels[panel].spec.queries[0]!.spec.plugin.spec.query;
  expect(sql).toContain('timestamp >= window_start AND timestamp < window_end');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(
      'CREATE TABLE logs (attributes_string TEXT, attributes_number TEXT, timestamp INTEGER)',
    );
    const insert = db.prepare('INSERT INTO logs VALUES (?,?,?)');
    type Log = {
      timeUnixNano: string;
      attributes: {
        key: string;
        value: { stringValue: string } | { intValue: string } | { boolValue: boolean };
      }[];
    };
    const payload = JSON.parse(
      Buffer.from(encodeObservationOtlpJson(records, 'log')).toString(),
    ) as { resourceLogs: [{ scopeLogs: [{ logRecords: Log[] }] }] };
    for (const log of payload.resourceLogs[0].scopeLogs[0].logRecords) {
      const strings: Record<string, string> = {};
      const numbers: Record<string, number> = {};
      for (const { key, value } of log.attributes) {
        if ('stringValue' in value) strings[key] = value.stringValue;
        if ('intValue' in value) numbers[key] = Number(value.intValue);
      }
      insert.run(JSON.stringify(strings), JSON.stringify(numbers), BigInt(log.timeUnixNano));
    }
    const local = sql
      .replace(/WITH[\s\S]*?facts AS/, 'WITH facts AS')
      .replace('FROM signoz_logs.distributed_logs_v2', 'FROM logs')
      .replace(/AND ts_bucket_start[\s\S]*?AND event_type =/, 'AND event_type =')
      .replace('window_start', '$start')
      .replace('window_end', '$end')
      .replace(
        /mapContains\(attributes_number, '([^']+)'\)/g,
        '(json_extract(attributes_number, \'$."$1"\') IS NOT NULL)',
      )
      .replace(
        /attributes_(number|string)\['([^']+)'\]/g,
        (_, type, key) =>
          `coalesce(json_extract(attributes_${type}, '$."${key}"'), ${type === 'number' ? 0 : "''"})`,
      )
      .replaceAll('countIf(', 'sum(');
    const start = BigInt(Date.parse('2026-12-15T01:00:00Z')) * 1_000_000n;
    return db.prepare(local).all({ start, end: start + 1_000_000n });
  } finally {
    db.close();
  }
}

it('excludes manual endings from failures and unfinished Runs while retaining the health panels', () => {
  const { panels, layouts } = dashboard.spec;
  const refs = layouts[0]!.spec.items.map((item) => item.content.$ref);
  expect(new Set(refs)).toEqual(new Set(Object.keys(panels).map((key) => '#/spec/panels/' + key)));
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(
      "CREATE TABLE runs(started INTEGER, terminal_result TEXT); INSERT INTO runs VALUES (1,'completed'),(1,'failed'),(1,'manually_ended'),(1,'')",
    );
    for (const name of ['terminal-failure', 'unfinished-rate'] as const) {
      const sql = panels[name].spec.queries[0]!.spec.plugin.spec.query;
      expect(sql).toContain("countIf(run_result = 'manually_ended') > 0");
      const aggregate = sql.slice(sql.lastIndexOf('SELECT ')).replaceAll('countIf(', 'sum(');
      expect(db.prepare(aggregate).get()).toEqual(
        name === 'terminal-failure' ? { failure_pct: 0.5 } : { unfinished_pct: 0.25 },
      );
    }
  } finally {
    db.close();
  }
});

it('deduplicates deliveries, computes per-host coverage over all archives and keeps missing values distinct from zero', () => {
  const more = observations(
    'second',
    { phase: 'archive' },
    archive({
      agentHost: 'codex',
      totalTokens: null,
      codeLines: { added: 8, deleted: 2, changed: 10 },
    }),
  );
  const other = observations(
    'other',
    { phase: 'build' },
    transition(RECOVERY_TRANSITIONS.verify, 'build', 'verify'),
    transition('verify.satisfied', 'verify', 'archive'),
    archive({ agentHost: 'trae', totalTokens: 0, codeLines: null }),
  );
  const excluded = observations('outside', { phase: 'archive' }, archive(zero)).map((event) => ({
    ...event,
    observedAt: '2026-12-15T01:00:00.001Z',
  }));
  const records = [
    ...tasks,
    ...tasks,
    ...more,
    ...other,
    ...legacy,
    ...manual,
    ...manual,
    ...excluded,
  ];
  expect(query('archive-totals', records)).toEqual([
    {
      archived_runs: 4,
      token_runs: 2,
      token_coverage: 0.5,
      tokens_total: 47,
      code_runs: 2,
      code_lines_added: 8,
      code_lines_deleted: 2,
      code_lines_changed: 10,
    },
  ]);
  const named = tasks.map((event) => ({
    ...event,
    attributes: { ...event.attributes, gitUserName: '张 三' },
  }));
  expect(query('archive-by-user', [...named, ...named, ...legacy])).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ user_name: '张 三', archived_runs: 1, tokens_total: 47 }),
      expect.objectContaining({ user_name: '未知', archived_runs: 1 }),
    ]),
  );
  expect(query('archive-by-host', records)).toMatchObject([
    {
      host: 'codex',
      archived_runs: 2,
      token_coverage: 0.5,
      tokens_total: 47,
      code_lines_changed: 10,
    },
    {
      host: 'trae',
      archived_runs: 1,
      token_coverage: 1,
      tokens_total: 0,
      code_lines_changed: null,
    },
    {
      host: 'unknown',
      archived_runs: 1,
      token_coverage: 0,
      tokens_total: null,
      code_lines_changed: null,
    },
  ]);
  expect(query('archive-totals', manual)).toMatchObject([
    { archived_runs: 0, token_coverage: null, tokens_total: null, code_lines_changed: null },
  ]);
  expect(query('recovery-outcomes', records)).toEqual([
    { verified: 2, recovered_to_verify: 1, recovered_to_archive: 1, manually_ended: 1 },
  ]);
});
