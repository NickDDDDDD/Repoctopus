import {
  classifyRepositoryInput,
  type CompiledRepositoryInputPolicy,
} from '../evidence/repository-input-policy.js';
export function isTrackedRuntimeOutput(
  policy: CompiledRepositoryInputPolicy,
  relativePath: string,
): boolean {
  return (
    !relativePath.includes('\\') &&
    classifyRepositoryInput(policy, relativePath, true).kind === 'conflict' &&
    classifyRepositoryInput(policy, relativePath, false).kind === 'runtime-output'
  );
}
