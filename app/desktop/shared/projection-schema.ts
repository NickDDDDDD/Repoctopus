import { z } from 'zod';

import {
  DIAGNOSTIC_PHASES,
  DIAGNOSTIC_EVENTS,
  GATE_REASONS,
} from '../../../domains/trajectory/diagnostic-facts.js';
import {
  PROJECTION_BUILD_ACTIONS,
  type ProjectedChange,
} from '../../../domains/trajectory/projection.js';
import { WORKSPACE_ENTRY_HOSTS } from '../../../domains/project-configuration/entry-skills.js';
import { OBSERVED_RUN_STATUSES } from '../../../domains/trajectory/recovery-transitions.js';
import { DELEGATION_STAGES } from '../../../domains/work-execution/delegation-activity.js';

// The journal also contains private replay state. IPC carries only changeProjectionView.
// Validate enum keys before the renderer uses them to index its label dictionaries.
const text = z.string();
const id = text.min(1);
const nullableText = text.nullable();
const count = z.int().nonnegative();
const nullableNumber = z.number().nullable();
const phase = z.enum(DIAGNOSTIC_PHASES);
const action = z.enum(PROJECTION_BUILD_ACTIONS);
const freshnessStatus = z.enum(['empty', 'catching-up', 'live', 'stale', 'gap', 'error']);
const freshness = z.strictObject({ status: freshnessStatus, missing: z.array(count) });
const state = z.enum([
  'skipped',
  'manually_ended',
  'not-reported',
  'pending',
  'running',
  'waiting',
  'blocked',
  'rework',
  'completed',
  'failed',
]);
const timeline = {
  state,
  attempts: z.array(
    z.strictObject({
      attempt: count,
      state,
      enteredAt: text,
      lastObservedAt: text,
      exitedAt: nullableText,
    }),
  ),
  latestObservedAt: nullableText,
};

const work = z.strictObject({
  workId: id,
  phase: phase.exactOptional(),
  workKind: nullableText,
  packageId: nullableText,
  taskId: nullableText,
  attempt: nullableNumber,
  hostId: nullableText,
  activeInvocationId: nullableText.exactOptional(),
  validatorId: nullableText,
  continuation: nullableText,
  state,
  startedAt: text,
  latestObservedAt: text,
  completedAt: nullableText,
});
const delegation = z.strictObject({
  workId: id,
  attempt: count,
  invocationId: id,
  executionId: id,
  role: z.enum(['implementer', 'reviewer']),
  stage: z.enum(DELEGATION_STAGES),
  result: z.enum(['succeeded', 'failed', 'unknown']).exactOptional(),
  taskId: nullableText,
  repositoryId: nullableText,
  observedAt: text,
});
const skill = z.strictObject({
  name: text,
  role: z.enum([
    'action',
    'augmentation',
    'builtin-augmentation',
    'team-guidance',
    'team-replacement',
  ]),
  workId: text,
  bindingId: nullableText,
  slotId: nullableText,
  order: nullableNumber,
  replacedSkillName: nullableText,
  compositionDigest: nullableText,
  state: z.enum(['not-reported', 'resolved', 'delivered', 'consumed', 'failed']),
  resolvedAt: nullableText,
  deliveredAt: nullableText,
  consumedAt: nullableText,
  failedAt: nullableText,
  failureReason: nullableText,
});
const artifactState = z.enum(['ready', 'skipped', 'missing', 'unknown']);
const specification = z.strictObject({
  artifacts: z.strictObject({
    proposal: artifactState,
    specs: artifactState,
    design: artifactState,
    tasks: artifactState,
  }),
  validation: z
    .strictObject({
      valid: z.boolean(),
      highestSeverity: z.enum(['none', 'info', 'warning', 'error', 'unknown']),
      infoCount: count,
      warningCount: count,
      errorCount: count,
      contractConflict: z.boolean(),
      observedAt: text,
    })
    .nullable(),
});
const evidence = z.strictObject({
  attemptId: text,
  gateId: nullableText,
  gateStatus: nullableText,
  status: nullableText,
  latestObservedAt: text,
  artifacts: z.array(
    z.strictObject({
      artifactId: text,
      artifactType: nullableText,
      artifactSize: nullableNumber,
      mediaType: nullableText,
      redacted: z.boolean().nullable(),
      observedAt: text,
    }),
  ),
});
const dimension = z.strictObject({
  status: z.enum(['not-reported', 'healthy', 'attention', 'critical']),
  reasons: z.array(
    z.strictObject({
      code: text,
      phase: phase.exactOptional(),
      workId: text.exactOptional(),
      evidenceAttemptId: text.exactOptional(),
      destinationId: text.exactOptional(),
      count: z.number().exactOptional(),
      durationMs: z.number().exactOptional(),
      category: text.exactOptional(),
    }),
  ),
});
const fact = z.strictObject({
  gateReason: z.enum(GATE_REASONS).exactOptional(),
  sequence: nullableNumber,
  observedTime: nullableNumber,
  checkEpoch: nullableNumber,
  transition: nullableText,
  kind: z.enum(DIAGNOSTIC_EVENTS),
  from: nullableText,
  phase: nullableText,
  reason: nullableText,
  action: nullableText,
  workId: nullableText,
  attemptId: nullableText,
  gateId: nullableText,
  gate: nullableText,
});

// Require a deliberate wire decision for newly added ProjectedChange fields.
// Fields absent from earlier snapshots remain optional.
const change = z.strictObject({
  gitUserName: z.string().exactOptional(),
  archiveMetrics: z
    .strictObject({
      agentHost: z.enum([...WORKSPACE_ENTRY_HOSTS, 'unknown']),
      totalTokens: count.nullable(),
      codeLines: z
        .strictObject({ added: count, deleted: count, changed: count })
        .refine(({ added, deleted, changed }) => added + deleted === changed)
        .nullable(),
    })
    .exactOptional(),
  workspaceId: id,
  changeId: id,
  runId: id,
  phase: phase.nullable(),
  buildAction: action.nullable(),
  lifecycle: z
    .strictObject({
      phase,
      status: z.enum(OBSERVED_RUN_STATUSES),
      decisionId: nullableText,
      reason: nullableText,
      rework: z.boolean(),
      observedAt: text,
    })
    .exactOptional(),
  workspaceReconciliationRequired: z.boolean().exactOptional(),
  buildStrategy: z
    .strictObject({
      executionMode: z.enum(['autonomous', 'subagent-driven-development']),
      tddMode: z.enum(['tdd', 'direct']),
      isolation: z.enum(['current', 'branch', 'worktree']),
    })
    .nullable()
    .exactOptional(),
  buildProgress: z.strictObject({ total: count, completed: count }).nullable().exactOptional(),
  status: nullableText,
  workId: nullableText,
  taskId: nullableText,
  attempt: nullableNumber,
  hostId: nullableText,
  validatorId: nullableText,
  continuation: nullableText,
  strategyId: nullableText,
  strategyRevision: nullableNumber,
  executionBindingId: nullableText,
  executionBindingRevision: nullableNumber,
  phases: z.array(z.strictObject({ phase, ...timeline })),
  buildActions: z.array(z.strictObject({ action, ...timeline })),
  works: z.array(work),
  currentWork: work.nullable(),
  delegations: z.array(delegation).exactOptional(),
  skills: z.array(skill),
  decisions: z.array(
    z.strictObject({
      decisionId: text,
      kind: text,
      state: z.enum(['waiting', 'resolved', 'superseded']),
      reuseCount: count,
      startedAt: text,
      endedAt: nullableText,
    }),
  ),
  bindingRevalidations: z.array(
    z.strictObject({
      eventId: text,
      state: z.enum(['validated', 'drifted', 'rejected']),
      reasonClass: nullableText,
      bindingId: nullableText,
      bindingRevision: nullableNumber,
      observedAt: text,
    }),
  ),
  evidence: z.array(evidence),
  recoveries: z.array(
    z.strictObject({
      eventId: text,
      kind: z.enum(['fallback', 'recovery', 'handoff']),
      fromPhase: phase.nullable(),
      toPhase: phase.nullable(),
      packageId: nullableText,
      findingKind: nullableText,
      observedAt: text,
    }),
  ),
  destinations: z.array(
    z.strictObject({
      destinationId: text,
      mode: nullableText,
      backlog: nullableNumber,
      oldestAgeMs: nullableNumber,
      lastResult: nullableText,
      warningCode: nullableText,
      droppedEnvelopes: nullableNumber,
      observedAt: text,
    }),
  ),
  specification,
  health: z.strictObject({
    transition: dimension,
    execution: dimension,
    quality: dimension,
    telemetry: dimension,
  }),
  observedFreshness: freshnessStatus.exactOptional(),
  displayState: z.enum([
    'sparse',
    'catching-up',
    'live',
    'stale',
    'gap',
    'error',
    'stalled',
    'waiting',
    'rework',
    'blocked',
    'manually_ended',
    'complete',
    'failed',
  ]),
  latestSequence: count,
  latestObservedAt: id,
  branchHandoff: z
    .array(
      z.strictObject({
        role: z.enum(['business', 'specification']),
        repositoryId: id,
        sourceBranch: id,
        targetBranch: id,
        publishedOid: id,
      }),
    )
    .exactOptional(),
  diagnostics: z
    .strictObject({
      sawStart: z.boolean(),
      recentTrimmed: z.boolean().exactOptional(),
      runtimeVersion: nullableText,
      firstAnomaly: fact.nullable(),
      recent: z.array(fact),
      latestVerify: fact.nullable(),
      wait: fact.nullable(),
    })
    .exactOptional(),
} satisfies { [Key in keyof ProjectedChange]-?: z.ZodType<ProjectedChange[Key]> });

export const desktopProjectionSchema = z.strictObject({
  schemaVersion: z.literal(1),
  version: count,
  changes: z.array(change),
  freshness,
  seenEnvelopeIds: z.tuple([]),
  receivedSequences: z.strictObject({}),
});
export const desktopDeltaSchema = z.strictObject({
  schemaVersion: z.literal(1),
  previousVersion: count,
  version: count,
  eventId: id,
  runId: id,
  changeKey: nullableText,
  freshness,
});
