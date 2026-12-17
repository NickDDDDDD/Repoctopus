import type { SkillUsageSnapshot } from '../skill/types.js';
import type { EffectiveWorkSkillComposition } from '../skill/composition.js';
import type { ChangeLifecycleDefinition, WorkDescriptor } from './transition.js';
import { assertVerificationBinding, type VerificationBinding } from './verification-input.js';
import { materializeLifecycleWorkBinding } from './work-definition.js';

export function createVerifyWork(facts: {
  definition: ChangeLifecycleDefinition;
  checkEpoch: number;
  verification: VerificationBinding;
  actionSkill: SkillUsageSnapshot;
  augmentationSkills: readonly SkillUsageSnapshot[];
  skillComposition?: EffectiveWorkSkillComposition;
  workspaceRepositoryId: string;
  repositoryIds: readonly string[];
}): WorkDescriptor {
  assertVerificationBinding(facts.verification);
  const binding = materializeLifecycleWorkBinding({
    definition: facts.definition,
    kind: 'evidence.verify',
    actionSkill: facts.actionSkill,
    augmentationSkills: facts.augmentationSkills,
    ...(facts.skillComposition ? { skillComposition: facts.skillComposition } : {}),
    workspaceRepositoryId: facts.workspaceRepositoryId,
    repositoryIds: facts.repositoryIds,
  });
  return {
    schemaVersion: 2,
    workId: `verify:${facts.verification.digest.slice('sha256:'.length, 19)}`,
    checkEpoch: facts.checkEpoch,
    ...binding,
    inputDigest: facts.verification.digest,
  };
}
