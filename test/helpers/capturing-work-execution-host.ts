import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { Context } from '@deepseek-ai/cordis';

import type { SpecificationArtifactKind } from '../../domains/specification/types.js';
import type {
  DelegationReceipt,
  WorkExecutionHost,
  WorkExecutionPacket,
  WorkExecutionResult,
  WorkExecutionSessionIdentity,
} from '../../domains/work-execution/types.js';
import type { CommandHandler } from '../../services/command-router.js';
import { strategyCandidateFixture } from './strategy-candidate.js';
import type {
  BuildExecutionMode,
  BuildTddMode,
} from '../../domains/change-lifecycle/build-protocol.js';

const codeDigest = `sha256:${'c'.repeat(64)}` as const;

export interface CapturedWorkInvocation {
  packet: WorkExecutionPacket;
  session: WorkExecutionSessionIdentity;
}

export interface CapturingHostOperation {
  repositoryId: string;
  relativePath: string;
  content: string;
  artifactKind?: SpecificationArtifactKind;
}

interface CapturingWriteInput extends CapturingHostOperation {
  hostId: string;
  session: WorkExecutionSessionIdentity;
  operationId: string;
}

export function installCapturingWorkExecutionHost(input: {
  context: Context;
  workspace: string;
  repositories: Readonly<Record<string, string>>;
  capabilities?: readonly string[];
  operations(packet: WorkExecutionPacket): readonly CapturingHostOperation[];
  afterOperations?(packet: WorkExecutionPacket): Promise<void>;
  result?(
    packet: WorkExecutionPacket,
    session: WorkExecutionSessionIdentity,
  ): WorkExecutionResult | undefined;
  delegationReceipts?(
    packet: WorkExecutionPacket,
    session: WorkExecutionSessionIdentity,
  ): readonly DelegationReceipt[];
}): { invocations: CapturedWorkInvocation[]; dispose(): void } {
  const invocations: CapturedWorkInvocation[] = [];
  const commandName = 'test.capturing-host.write';
  const handler: CommandHandler<CapturingWriteInput, void> = {
    name: commandName,
    runtimeWork: (operation) =>
      operation.artifactKind
        ? {
            kind: 'specification-write' as const,
            hostId: operation.hostId,
            operationId: operation.operationId,
            session: operation.session,
            repositoryId: operation.repositoryId,
            path: operation.relativePath,
            operation: 'create' as const,
            providerId: 'openspec',
            artifactKind: operation.artifactKind,
            terminalArtifact: false,
          }
        : {
            kind: 'repository-file' as const,
            hostId: operation.hostId,
            operationId: operation.operationId,
            session: operation.session,
            repositoryId: operation.repositoryId,
            path: operation.relativePath,
            operation: 'create' as const,
          },
    execute: async ({ input: operation }) => {
      const root = input.repositories[operation.repositoryId];
      if (!root) throw new Error(`Unknown capture repository: ${operation.repositoryId}`);
      const absolute = path.resolve(root, operation.relativePath);
      const relative = path.relative(root, absolute);
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error('Capturing Host operation escaped its repository');
      }
      await mkdir(path.dirname(absolute), { recursive: true });
      await writeFile(absolute, operation.content);
    },
  };
  const disposeCommand = input.context.commandRouter.register(handler);
  const host: WorkExecutionHost = {
    identity: {
      schemaVersion: 1,
      id: 'capturing-work-execution-host',
      version: '1.0.0-test',
      codeDigest,
      capabilities: [
        'build.autonomous',
        'repository.read',
        'repository.write',
        'process.execute',
        'evidence.write',
        'specification.read',
        'specification.write',
        'git.publish',
        'platform.mutate',
        ...(input.capabilities ?? []),
      ],
      actionKinds: ['agent'],
      reconcile: false,
    },
    preflight: (packet) =>
      Promise.resolve({
        accepted: Object.isFrozen(packet) && Object.isFrozen(packet.context.layers),
        reason: 'packet must be deeply frozen',
      }),
    async invoke(packet, session) {
      // Reading every content field is deliberate: this is the verifiable Host
      // consumption signal, not an inference from a later Work success.
      for (const layer of packet.context.layers) void layer.content.length;
      invocations.push({ packet, session });
      let operationIndex = 0;
      for (const operation of input.operations(packet)) {
        operationIndex += 1;
        await input.context.commandRouter.execute(commandName, {
          hostId: host.identity.id,
          session,
          operationId: `${session.invocationId}:write:${operationIndex}`,
          ...operation,
        });
      }
      await input.afterOperations?.(packet);
      let result = input.result?.(packet, session);
      if (packet.work.kind === 'change.intake' && result === undefined) {
        result = {
          schemaVersion: 1,
          kind: 'open-clarification',
          mode: 'no-questions',
          facts: [
            {
              reference: `Work packet ${packet.work.workId}`,
              finding: `The configured methods are ${packet.context.layers
                .filter(
                  (layer) => layer.kind === 'action-skill' || layer.kind === 'augmentation-skill',
                )
                .map((layer) => layer.source)
                .join(', ')}; the fixture already specifies the expected behavior.`,
            },
          ],
        };
      }
      if (packet.work.kind === 'specification.plan' && result === undefined) {
        const layer = packet.context.layers.find((candidate) => candidate.kind === 'change-inputs');
        const { strategyPreference } = JSON.parse(layer?.content ?? '{}') as {
          strategyPreference?: { executionMode?: BuildExecutionMode; tddMode?: BuildTddMode };
        };
        result = strategyCandidateFixture(
          strategyPreference?.executionMode ?? 'autonomous',
          strategyPreference?.tddMode ?? 'tdd',
        );
      }
      const delegationReceipts = input.delegationReceipts?.(packet, session) ?? [];
      return {
        schemaVersion: 1,
        invocationId: session.invocationId,
        hostId: host.identity.id,
        packetDigest: session.packetDigest,
        status: 'succeeded',
        summary: `Captured and consumed ${packet.context.layers.length} context layers`,
        consumedLayerDigests: packet.context.layers
          .filter((layer) => ['action-skill', 'augmentation-skill'].includes(layer.kind))
          .map((layer) => layer.digest),
        ...(result ? { result } : {}),
        ...(delegationReceipts.length > 0 ? { delegationReceipts } : {}),
        completedAt: new Date().toISOString(),
      };
    },
  };
  const disposeHost = input.context.workExecutionHosts.register(host);
  return {
    invocations,
    dispose() {
      disposeHost();
      disposeCommand();
    },
  };
}
