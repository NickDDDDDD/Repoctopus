import type { Context } from '@deepseek-ai/cordis';
import {
  acceptedClosureWork,
  archiveDigest,
  archiveRepair,
} from '../domains/runtime/archive-upgrade.js';
import {
  catalogFingerprint,
  reviewedDesignContributors,
  reviewedHandoffSkills,
} from '../domains/runtime/design-upgrade.js';
import { DESIGN_TARGET } from '../domains/runtime/upgrade-targets.js';
import { lifecycleContributorSnapshot } from '../domains/change-lifecycle/contributors.js';
import { BUILTIN_CHANGE_LIFECYCLE_DEFINITION as definition } from '../domains/change-lifecycle/definition.js';
import {
  createArchiveDeliveryInput,
  createArchivePublicationCheckpoint,
  createDeliveryPublishWork,
} from '../domains/change-lifecycle/archive-input.js';
import type { DeliveryIntentV3, DeliveryPolicy } from '../domains/delivery/types.js';
import {
  SPECIFICATION_API_VERSION,
  type SpecificationClosureResult,
} from '../domains/specification/types.js';
import { canonicalJson } from '../domains/workflow-contract/canonical.js';
import { reconcileProjectSnapshots } from '../domains/project/snapshot.js';
import { loadProjectConfig } from '../platform/project-configuration/file-config.js';

const previousImplementation = '652d45345d669edd44f218db0a5a3bbb20713cbddec6c508a134115573199818';
export async function recoverArchive(
  ctx: Context,
  workspaceRoot: string,
  runId: string,
  head: string,
  policy: DeliveryPolicy,
) {
  const target = ctx.compositionIdentity.current();
  const previous = await ctx.runStore.loadProjectSnapshot(runId);
  return ctx.runStore.commitGuarded<{ adopted: boolean; runId: string; stateVersion: number }>(
    runId,
    async ({ state, workflow, trajectory }) => {
      if (
        trajectory.some(
          (e) =>
            e.type === 'composition.changed' &&
            e.data.upgrade === archiveRepair &&
            e.data.archiveCommit === head &&
            e.compositionDigest === target.compositionDigest,
        )
      )
        return { value: { adopted: false, runId, stateVersion: state.stateVersion } };
      const { archive, verification, build, lifecycle } = acceptedClosureWork(state, trajectory);
      const config = await loadProjectConfig(workspaceRoot);
      const source = state.composition;
      const converting = source.compositionDigest !== target.compositionDigest;
      const contributors = lifecycleContributorSnapshot([
        ...ctx.lifecycleDefinitions.snapshot().contributors,
        ...ctx.workDispatcher.snapshot().contributors,
        ...ctx.lifecycleValidators.snapshot().contributors,
        ...ctx.lifecycleExtensions.snapshot().contributors,
      ]);
      const startupDigest = state.trigger?.facts.projectConfigDigest;
      const currentDigest = 'sha256:' + config.effectiveDigest;
      if (
        state.runId !== runId ||
        state.workflowDigest !== workflow.digest ||
        previous.digest !== state.projectSnapshotDigest ||
        (converting &&
          (catalogFingerprint(source) !== previousImplementation ||
            catalogFingerprint(target) !== DESIGN_TARGET ||
            source.plugins.length !== target.plugins.length ||
            source.plugins.some((p, i) => p.id !== target.plugins[i]?.id))) ||
        (canonicalJson(state.lifecycleContributorSnapshot ?? null) !==
          canonicalJson(contributors) &&
          !(
            converting &&
            reviewedDesignContributors(state.lifecycleContributorSnapshot, contributors)
          )) ||
        source.id !== target.id ||
        source.kind !== target.kind ||
        canonicalJson(source.configuration) !== canonicalJson(target.configuration) ||
        source.plugins.some((p, i) => p.configDigest !== target.plugins[i]?.configDigest) ||
        typeof startupDigest !== 'string' ||
        (startupDigest !== currentDigest && verification.projectConfigDigest !== currentDigest) ||
        !archive.planningCompositionDigest ||
        !archive.evidenceCompositionDigest
      )
        throw new Error(
          'Archive recovery requires the matching release, configuration and original workflow',
        );
      const { changeId, changeBranch } = archive;
      const base = changeBranch.remoteOid;
      const approval = await ctx.specificationPlanning.status(changeId, 'design');
      const provider = ctx.specification.identity();
      if (
        provider.id !== 'openspec' ||
        approval?.status !== 'approved' ||
        approval.decision?.decision !== 'approve' ||
        approval.snapshot.changeId !== changeId ||
        canonicalJson({ ...approval.snapshot.changeBranch, remoteOid: base }) !==
          canonicalJson(changeBranch) ||
        changeBranch.repositoryId !== config.shared.workspace.repositoryId ||
        changeBranch.sourceBranch === changeBranch.targetBranch ||
        archive.businessDeliveries.some((b) => b.repositoryId === changeBranch.repositoryId) ||
        (await ctx.specification.closureExecutionStarted(changeId))
      )
        throw new Error(
          'Expected the original approved Workspace route without an in-flight closure journal',
        );
      const intent: DeliveryIntentV3 = {
        schemaVersion: 3,
        changeId,
        changeBranch: { ...changeBranch, remoteOid: head },
        businessDeliveries: structuredClone(archive.businessDeliveries),
        ...(archive.businessSplitReason
          ? { businessSplitReason: structuredClone(archive.businessSplitReason) }
          : {}),
      };
      const observe = async (expectedCheckout?: string) => {
        const project = await ctx.project.snapshot({
          workspaceRoot,
          workspaceId: config.shared.workspace.id,
          workspaceRepositoryId: changeBranch.repositoryId,
          repositories: config.repositories.map((r) => ({ id: r.id, path: r.resolvedPath })),
        });
        const checkpoint = createArchivePublicationCheckpoint(project, intent);
        const localHead = checkpoint.repositories.find(
          (r) => r.repositoryId === changeBranch.repositoryId,
        )?.head;
        if (!localHead || (expectedCheckout && localHead !== expectedCheckout))
          throw new Error('Archive checkout changed during proof');
        if (
          project.diagnostics.length ||
          reconcileProjectSnapshots(previous, project).changeClass === 'identity' ||
          project.repositories.some((r) => r.worktree.dirty) ||
          canonicalJson(checkpoint.repositories) !==
            canonicalJson(
              archive.publicationCheckpoint.repositories.map((r) =>
                r.repositoryId === changeBranch.repositoryId && r.head === base
                  ? { ...r, head: localHead }
                  : r,
              ),
            ) ||
          !archive.publicationCheckpoint.repositories.some(
            (r) => r.repositoryId === changeBranch.repositoryId && r.head === base,
          )
        )
          throw new Error('Unapproved Workspace or business checkout change');
        return { project, checkpoint };
      };
      await observe();
      if (!ctx.specification.provePublishedArchive)
        throw new Error('Provider cannot verify a published archive');
      const { checkoutHead, sourceHead, ...proof } = await ctx.specification.provePublishedArchive(
        changeId,
        base,
        head,
        policy.publication.remote,
        changeBranch.sourceBranch,
        {
          startupDigest,
          verificationDigest: verification.projectConfigDigest,
          verifiedTasks: verification.taskRevisions,
          policyDigest: archive.publicationPolicyDigest,
        },
      );
      intent.changeBranch.remoteOid = sourceHead;
      const { project, checkpoint } = await observe(checkoutHead);
      const refreshed = createArchiveDeliveryInput({
        ...archive,
        acceptedEvidenceBundleIds: state.acceptedEvidenceBundleIds ?? [],
        intent,
        policy,
        publicationCheckpoint: checkpoint,
        planningCompositionDigest: archive.planningCompositionDigest,
        evidenceCompositionDigest: archive.evidenceCompositionDigest,
      });
      if (refreshed.publicationPolicyDigest !== archive.publicationPolicyDigest)
        throw new Error('Archive publication policy changed');
      const planDigest = archiveDigest({
        preflight: archive.digest,
        head,
        provider,
        checkoutHead,
        sourceHead,
      });
      const closureId = archiveDigest({ planDigest, ...proof });
      const closure: SpecificationClosureResult = {
        apiVersion: SPECIFICATION_API_VERSION,
        kind: 'SpecificationClosureResult',
        changeId,
        provider,
        planDigest,
        closureId,
        status: 'closed',
        ...proof,
        candidate: {
          baseOid: sourceHead,
          ...(sourceHead === head ? {} : { adoptedArchiveOid: head }),
          adoptedFrom: base,
          checkoutId: 'verified-' + closureId.slice(7, 23),
        },
      };
      const skills = await ctx.teamSkillComposition.resolveWork(
        definition,
        'delivery.publish',
        undefined,
        [],
      );
      const handoff =
        converting &&
        lifecycle.skillCompositionDigest &&
        reviewedHandoffSkills(lifecycle.skillCompositionDigest, skills.effectiveComposition.digest);
      if (
        !handoff &&
        (skills.effectiveComposition.digest !== lifecycle.skillCompositionDigest ||
          !state.skillUsageSnapshots?.some(
            (s) => canonicalJson(s) === canonicalJson(skills.actionSkill),
          ))
      )
        throw new Error('Delivery skill configuration changed');
      const work = createDeliveryPublishWork({
        definition,
        checkEpoch: lifecycle.checkEpoch + 1,
        archive: refreshed,
        closure,
        actionSkill: skills.actionSkill,
        skillComposition: skills.skillComposition,
        workspaceRepositoryId: changeBranch.repositoryId,
        repositoryIds: project.repositories.map((r) => r.id),
      });
      const timestamp = new Date().toISOString();
      const next = structuredClone(state);
      const priorExecution = state.workExecution;
      delete next.workExecution;
      next.composition = target;
      next.lifecycleContributorSnapshot = contributors;
      if (handoff)
        next.skillUsageSnapshots = [...(state.skillUsageSnapshots ?? []), skills.actionSkill];
      next.stateVersion++;
      next.updatedAt = timestamp;
      const restored = structuredClone(build);
      if (restored.suspension) {
        restored.suspension = null;
        restored.status = 'ready-for-verify';
        restored.revision++;
      }
      next.changeLifecycle = {
        ...lifecycle,
        skillCompositionDigest: skills.effectiveComposition.digest,
        phase: 'archive',
        currentWork: work,
        checkEpoch: work.checkEpoch,
        revision: lifecycle.revision + 1,
        planningDigest: build.planningDigest,
        buildProtocol: restored,
        verificationInput: verification,
        archiveDeliveryInput: refreshed,
        specificationClosure: closure,
      };
      return {
        state: next,
        event: {
          schemaVersion: 1,
          type: 'composition.changed',
          eventId: archiveDigest({ runId, archiveRepair, closureId }).slice(7),
          sequence: trajectory.length + 1,
          timestamp,
          runId,
          stateVersion: next.stateVersion,
          compositionDigest: target.compositionDigest,
          data: {
            upgrade: archiveRepair,
            archiveCommit: head,
            checkoutHead,
            sourceHead,
            previousCompositionDigest: source.compositionDigest,
            compositionDigest: target.compositionDigest,
            previousPhase: lifecycle.phase,
            preflight: archive.digest,
            closure,
            work,
            retiredWorkId: priorExecution?.workId,
            retiredReceiptId: priorExecution?.receiptId,
          },
        },
        value: { adopted: true, runId, stateVersion: next.stateVersion },
      };
    },
  );
}
