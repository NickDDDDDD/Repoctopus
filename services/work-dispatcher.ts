import { createHash, randomUUID } from 'node:crypto';

import { Service, type Context } from '@deepseek-ai/cordis';

import type { ActionAdapter } from '../domains/action/ports.js';
import type {
  ActionIntent,
  ClaimedActionOutcome,
  WorkClaimRequest,
  WorkOutcomeAcceptance,
} from '../domains/action/types.js';
import {
  createWorkExecutionPacket,
  type WorkClaimResult,
  type RecoveredSkillResources,
  type WorkExecutionPacket,
} from '../domains/work-execution/types.js';
import type {
  ChangeLifecycleState,
  WorkDescriptor,
} from '../domains/change-lifecycle/transition.js';
import {
  lifecycleContributorSnapshot,
  type LifecycleContributorIdentity,
} from '../domains/change-lifecycle/contributors.js';

import { assertWorkSkillResourceBudget } from './work-context-assembler.js';

export interface WorkContributor {
  id: string;
  identity: LifecycleContributorIdentity & { kind: 'work' };
  requiredCapabilities: readonly string[];
}

function assertContributorSupportsWork(contributor: WorkContributor, work: WorkDescriptor): void {
  const missing = contributor.requiredCapabilities.filter(
    (capability) => !work.capabilities.includes(capability),
  );
  if (missing.length > 0) {
    throw new Error(
      `Work Contributor ${contributor.id} cannot claim ${work.workId}; missing ${missing.join(', ')}`,
    );
  }
}

export function assertHostSupportsWork(
  hostCapabilities: readonly string[],
  work: WorkDescriptor,
): void {
  const missing = missingHostCapabilities(hostCapabilities, work);
  if (missing.length > 0) {
    throw new Error(
      `External Work Execution Host cannot claim ${work.workId}; missing ${missing.join(', ')}` +
        (missing.some((name) => name.startsWith('mcp:'))
          ? ' Connect the configured MCP server in the host and retry the same Run with actual capabilities. Do not declare unavailable tools.'
          : ''),
    );
  }
}

export function missingHostCapabilities(
  hostCapabilities: readonly string[],
  work: WorkDescriptor,
): readonly string[] {
  const available = new Set(
    hostCapabilities.map((capability) => capability.trim()).filter(Boolean),
  );
  return work.capabilities.filter((capability) => !available.has(capability));
}

const EMPTY_RESOURCE_MANIFESTS = new Set(
  ['[]', 'null'].map((value) => `sha256:${createHash('sha256').update(value).digest('hex')}`),
);

async function recoverUnstartedPacketResources(
  packet: WorkExecutionPacket,
  recover: (
    skill: NonNullable<WorkDescriptor['actionSkill']>,
  ) => Promise<RecoveredSkillResources['resources']>,
): Promise<RecoveredSkillResources[]> {
  const snapshots = [packet.work.actionSkill, ...packet.work.augmentationSkills].filter(
    (skill) => skill !== undefined,
  );
  const resources: RecoveredSkillResources[] = [];
  let skillIndex = 0;
  for (const [layerIndex, layer] of packet.context.layers.entries()) {
    if (layer.kind !== 'action-skill' && layer.kind !== 'augmentation-skill') continue;
    const snapshot = snapshots[skillIndex++];
    if (layer.resources !== undefined) continue;
    try {
      if (!snapshot || snapshot.name !== layer.source || snapshot.contentDigest !== layer.digest) {
        throw new Error('The original resource identity is unavailable');
      }
      if (EMPTY_RESOURCE_MANIFESTS.has(snapshot.resourceManifestDigest)) continue;
      resources.push({ layerIndex, layerDigest: layer.digest, resources: await recover(snapshot) });
    } catch (cause) {
      throw Object.assign(
        new Error(
          `Current frozen Work has no verified resources for ${layer.source}. Resume with the original Runtime and Skill versions to settle this claim.`,
          { cause },
        ),
        { code: 'runtime.work-packet-resources-missing' },
      );
    }
  }
  assertWorkSkillResourceBudget([...packet.context.layers, ...resources]);
  return resources;
}

function createChangeInputs(input: {
  runId: string;
  lifecycle: ChangeLifecycleState;
  work: WorkDescriptor;
}): unknown {
  return {
    runId: input.runId,
    change: input.lifecycle.identity,
    taskId: input.work.taskId ?? null,
    taskRevision: input.work.taskRevision ?? null,
    inputDigest: input.work.inputDigest,
    tasks: input.lifecycle.tasks ?? [],
    ...(input.lifecycle.candidate && input.work.kind === 'evidence.verify'
      ? {
          candidate: input.lifecycle.candidate,
          reviewScope: {
            constraints: input.lifecycle.scope?.constraints,
            repositories: input.lifecycle.scope?.binding.repositories.map(
              ({ repositoryId, branch, head }) => ({
                repositoryId,
                branch,
                role: input.lifecycle.scope?.repositories.find(
                  (r) => r.repositoryId === repositoryId,
                )?.role,
                base:
                  input.lifecycle.implementationBases?.find((r) => r.repositoryId === repositoryId)
                    ?.head ?? head,
              }),
            ),
          },
          requireIndependentReview: !!input.lifecycle.scope?.requireIndependentReview,
        }
      : {}),
    workspaceIntent: input.lifecycle.workspaceIntent ?? null,
  };
}

export function outcomeReceiptAdapter(id: string): ActionAdapter {
  return {
    id,
    complete(intent, input) {
      return Promise.resolve({
        schemaVersion: 3,
        receiptId: input.receiptId,
        intentId: intent.intentId,
        idempotencyKey: intent.idempotencyKey,
        runId: intent.runId,
        workId: intent.workId,
        attempt: intent.attempt,
        checkEpoch: intent.checkEpoch,
        claimToken: intent.claimToken,
        inputDigest: intent.inputDigest,
        outcomeId: input.outcomeId,
        compositionDigest: input.compositionDigest,
        actionId: intent.action.id,
        adapter: id,
        ...(intent.executor ? { executor: structuredClone(intent.executor) } : {}),
        outcome: input.status,
        summary: input.summary,
        completedAt: new Date().toISOString(),
      });
    },
  };
}

export class WorkDispatcher extends Service {
  static inject = [
    'actionDispatcher',
    'actionStore',
    'runStore',
    'workContextAssembler',
    'workExecutionAuthority',
  ];

  private readonly contributors = new Map<string, WorkContributor>();

  constructor(context: Context) {
    super(context, 'workDispatcher');
  }

  register(contributor: WorkContributor): () => void {
    const id = contributor.id.trim();
    if (!id) throw new Error('Work Contributor id is required');
    if (this.contributors.has(id)) throw new Error(`Work Contributor already registered: ${id}`);
    const normalized = {
      id,
      identity: structuredClone(contributor.identity),
      requiredCapabilities: [...new Set(contributor.requiredCapabilities)].sort(),
    };
    this.contributors.set(id, normalized);
    return () => {
      if (this.contributors.get(id) === normalized) this.contributors.delete(id);
    };
  }

  list(): string[] {
    return [...this.contributors.keys()].sort((left, right) => left.localeCompare(right));
  }

  snapshot() {
    return lifecycleContributorSnapshot(
      [...this.contributors.values()].map((entry) => entry.identity),
    );
  }

  async claim(request: WorkClaimRequest): Promise<WorkClaimResult> {
    const state = await this.ctx.runStore.loadRun(request.runId);
    const work = state.changeLifecycle?.currentWork;
    if (state.status !== 'running' || !work) {
      throw new Error(`Run has no active lifecycle Work: ${request.runId}`);
    }
    const contributor = this.contributors.get(request.adapter);
    if (!contributor) throw new Error(`Work Contributor is not active: ${request.adapter}`);
    if (
      !request.executor.authenticated ||
      !request.executor.actorId.trim() ||
      !request.executor.runnerId.trim()
    ) {
      throw new Error('Work claim requires an authenticated actor and Runner identity');
    }
    assertContributorSupportsWork(contributor, work);
    if (request.hostCapabilities !== undefined) {
      const missing = missingHostCapabilities(request.hostCapabilities, work);
      if (missing.length > 0) {
        try {
          await this.ctx.workExecutionAuthority.recordClaimRejected({
            runId: request.runId,
            work,
            attempt: request.attempt ?? 1,
            reasonCode: 'capability-required',
            missingCapabilityCount: missing.length,
          });
        } catch {
          // Observability must not turn a rejected claim into an accepted claim.
        }
        assertHostSupportsWork(request.hostCapabilities, work);
      }
    }
    const attempt = request.attempt ?? 1;
    const existing = state.workExecution;
    if (
      existing?.workId === work.workId &&
      existing.attempt === attempt &&
      existing.checkEpoch === work.checkEpoch
    ) {
      const resumed = await this.ctx.workExecutionAuthority.loadAuthoritativePacket(request.runId);
      const recoveredSkillResources =
        existing.status === 'claimed' || existing.status === 'context-delivered'
          ? await recoverUnstartedPacketResources(resumed.packet, (snapshot) =>
              this.ctx.workContextAssembler.recoverSkillResources(snapshot),
            )
          : [];
      if (existing.status === 'claimed') {
        if (resumed.packet.work.kind !== 'evidence.verify')
          await this.ctx.workExecutionAuthority.recordSkillFacts(resumed.packet, 'resolved');
        await this.ctx.workExecutionAuthority.markContextDelivered(resumed.packet);
        await this.ctx.workExecutionAuthority.recordSkillFacts(resumed.packet, 'delivered');
      }
      return recoveredSkillResources.length ? { ...resumed, recoveredSkillResources } : resumed;
    }
    const executionContext = await this.ctx.workContextAssembler.assemble({
      work,
      changeId: state.changeLifecycle!.identity.changeId,
      changeInputs: createChangeInputs({
        runId: state.runId,
        lifecycle: state.changeLifecycle!,
        work,
      }),
      diagnostic: false,
    });
    const intent = await this.ctx.actionDispatcher.claim({
      runId: request.runId,
      workId: work.workId,
      attempt,
      checkEpoch: work.checkEpoch,
      inputDigest: work.inputDigest,
      composition: state.composition,
      action: {
        id: work.workId,
        stepId: `${work.phase}:${work.kind}`,
        type: work.actionSkill ? 'invoke_skill' : 'call_tool',
        ref: work.actionSkill?.name ?? work.kind,
        summary: `Execute ${work.kind}`,
      },
      adapter: contributor.id,
      executor: structuredClone(request.executor),
      executionContext: {
        digest: executionContext.digest,
        layers: executionContext.layers.map((entry) => ({
          kind: entry.kind,
          priority: entry.priority,
          source: entry.source,
          digest: entry.digest,
        })),
      },
    });
    const packet = createWorkExecutionPacket({ intent, work, context: executionContext });
    await this.ctx.workExecutionAuthority.bindClaim(packet);
    if (packet.work.kind !== 'evidence.verify')
      await this.ctx.workExecutionAuthority.recordSkillFacts(packet, 'resolved');
    await this.ctx.workExecutionAuthority.markContextDelivered(packet);
    await this.ctx.workExecutionAuthority.recordSkillFacts(packet, 'delivered');
    return { intent, packet };
  }

  async resumeClaim(runId: string): Promise<WorkClaimResult> {
    try {
      const result = await this.ctx.workExecutionAuthority.loadAuthoritativePacket(runId);
      try {
        await this.ctx.workExecutionAuthority.recordPacketRecovery(runId, 'recovered');
      } catch {
        // Packet recovery succeeded; an observation failure must not trigger re-execution.
      }
      return result;
    } catch (error) {
      try {
        await this.ctx.workExecutionAuthority.recordPacketRecoveryFailure(runId, error);
      } catch {
        // Preserve the original packet failure and its continuation classification.
      }
      throw error;
    }
  }

  async acceptOutcome(
    input: ClaimedActionOutcome,
    expectedPending?: { submissionId: string; payloadDigest: string },
  ): Promise<WorkOutcomeAcceptance> {
    const state = await this.ctx.runStore.loadRun(input.runId);
    const work = state.changeLifecycle?.currentWork;
    if (
      state.status !== 'running' ||
      !work ||
      work.workId !== input.workId ||
      work.inputDigest !== input.inputDigest
    ) {
      throw new Error('Work Outcome does not belong to the active lifecycle Work');
    }
    const intent = await this.ctx.workExecutionAuthority.loadIntent(input.runId);
    if (!this.contributors.has(intent.adapter)) {
      throw new Error(`Work Contributor is no longer active: ${intent.adapter}`);
    }
    const receipt = await this.ctx.actionDispatcher.complete(input);
    await this.ctx.workExecutionAuthority.bindOutcome({
      intent,
      outcome: input,
      receipt,
      ...(expectedPending ? { expectedPending } : {}),
    });
    return {
      intent,
      outcome: structuredClone(input),
      receipt,
      validation: 'pending',
      lifecycleAdvanced: false,
    };
  }

  outcome(
    intent: ActionIntent,
    status: 'succeeded' | 'failed',
    summary: string,
    outcomeId: string = randomUUID(),
  ): ClaimedActionOutcome {
    return {
      schemaVersion: 2,
      outcomeId,
      runId: intent.runId,
      workId: intent.workId,
      attempt: intent.attempt,
      checkEpoch: intent.checkEpoch,
      claimToken: intent.claimToken,
      inputDigest: intent.inputDigest,
      status,
      summary,
    };
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    workDispatcher: WorkDispatcher;
  }
}
