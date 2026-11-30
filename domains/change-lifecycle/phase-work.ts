import { createHash } from 'node:crypto';

import type { SkillUsageSnapshot } from '../skill/types.js';
import type { EffectiveWorkSkillComposition } from '../skill/composition.js';
import { canonicalJson } from '../workflow-contract/canonical.js';
import type { ChangeLifecycleDefinition, WorkDescriptor } from './transition.js';
import { materializeLifecycleWorkBinding } from './work-definition.js';

export function createLifecyclePhaseWork(input: {
  runId: string;
  checkEpoch: number;
  changeId: string;
  definition: ChangeLifecycleDefinition;
  kind: 'change.intake' | 'specification.plan';
  openRepair?: WorkDescriptor['openRepair'];
  actionSkill: SkillUsageSnapshot;
  augmentationSkills: readonly SkillUsageSnapshot[];
  skillComposition?: EffectiveWorkSkillComposition;
  compositionDigest: `sha256:${string}`;
  projectSnapshotDigest: string;
  projectConfigDigest: `sha256:${string}`;
  workspaceRepositoryId: string;
  repositoryIds: readonly string[];
}): WorkDescriptor {
  const binding = materializeLifecycleWorkBinding({
    definition: input.definition,
    kind: input.kind,
    actionSkill: input.actionSkill,
    augmentationSkills: input.augmentationSkills,
    ...(input.skillComposition ? { skillComposition: input.skillComposition } : {}),
    workspaceRepositoryId: input.workspaceRepositoryId,
    repositoryIds: input.repositoryIds,
  });
  const stable = {
    runId: input.runId,
    checkEpoch: input.checkEpoch,
    ...(input.openRepair ? { openRepair: input.openRepair } : {}),
    changeId: input.changeId,
    kind: input.kind,
    definitionId: input.definition.id,
    definitionVersion: input.definition.version,
    actionSkill: input.actionSkill,
    augmentationSkills: input.augmentationSkills,
    skillComposition: input.skillComposition ?? null,
    compositionDigest: input.compositionDigest,
    projectSnapshotDigest: input.projectSnapshotDigest,
    projectConfigDigest: input.projectConfigDigest,
  };
  const inputDigest = `sha256:${createHash('sha256')
    .update(canonicalJson(stable))
    .digest('hex')}` as const;
  return {
    schemaVersion: 2,
    workId: `${input.runId}:${input.kind}:${inputDigest.slice(-16)}`,
    checkEpoch: input.checkEpoch,
    ...(input.openRepair ? { openRepair: input.openRepair } : {}),
    ...binding,
    inputDigest,
  };
}
