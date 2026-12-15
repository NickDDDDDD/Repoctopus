// Extract only identifiers and protocol inputs from an isolated official-package run.
// No checkout paths, request bodies, environment, credentials, or task descriptions.
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { releases } from './upgrade-policy.mjs';

const [folder, output] = process.argv.slice(2);
assert(folder && output, 'Pass the evidence directory and a new JSON file');
const read = async (file) => JSON.parse(await readFile(path.join(folder, file), 'utf8'));
const receipt = await read('receipt.json');
assert.equal(receipt.status, 'passed');
assert.equal(receipt.finalStatus, 'completed');
assert.equal(receipt.candidate.digest, releases['1.0.1']);
const cases = new Map();
let composition;
for (const name of (await readdir(folder)).sort()) {
  if (!/^(status|resume|next)-\d+\.json$/.test(name)) continue;
  const state = (await read(name)).result?.state;
  if (!state?.changeLifecycle) continue;
  assert.equal(state.runId, receipt.runId);
  const {
    workflowVersion,
    workflowDigest,
    stateVersion,
    status,
    pendingActionId,
    workExecution,
    changeLifecycle: l,
  } = state;
  const { phase, checkEpoch, skillCompositionDigest, currentWork: work } = l;
  const completions = l.buildProtocol?.packageCompletions.map((c) => c.completionId) ?? [];
  if (!composition) {
    const { id, kind, compositionDigest, plugins } = state.composition;
    composition = {
      id,
      kind,
      compositionDigest,
      plugins: plugins.map(
        ({
          id,
          version,
          descriptorDigest,
          codeDigest,
          configDigest,
          authorities,
          stateSchemas,
          compatibleImplementations,
        }) => ({
          id,
          version,
          descriptorDigest,
          codeDigest,
          configDigest,
          authorities,
          stateSchemas,
          compatibleImplementations,
        }),
      ),
    };
  }
  assert.equal(state.composition.compositionDigest, composition.compositionDigest);
  const frame = {
    workflowVersion,
    workflowDigest,
    stateVersion,
    status,
    pendingActionId,
    ...(workExecution
      ? { workExecution: { status: workExecution.status, attempt: workExecution.attempt } }
      : {}),
    changeLifecycle: {
      phase,
      checkEpoch,
      skillCompositionDigest,
      openApprovalDigest: l.openApprovalDigest,
      wait: l.waitCondition?.kind,
      completions,
      currentWork: work
        ? {
            workId: work.workId,
            kind: work.kind,
            capabilities: work.capabilities,
            actionSkill: { provider: work.actionSkill.provider },
            augmentationSkills: work.augmentationSkills.map(({ provider }) => ({ provider })),
            skillComposition: {
              layers:
                work.skillComposition?.layers.map(({ skill }) => ({
                  skill: { provider: skill.provider },
                })) ?? [],
            },
          }
        : null,
    },
  };
  const key = [phase, status, work?.kind, completions.length, workExecution?.status].join('/');
  if (!cases.has(key) || cases.get(key).stateVersion > stateVersion) cases.set(key, frame);
}
assert(cases.size > 0);
const frames = [...cases.values()].sort((a, b) => a.stateVersion - b.stateVersion);
await writeFile(
  output,
  JSON.stringify({ source: receipt.candidate.digest, composition, frames }, null, 2) + '\n',
  { flag: 'wx' },
);
