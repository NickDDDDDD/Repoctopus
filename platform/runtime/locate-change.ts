import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { changeRunId } from '../../domains/change-lifecycle/host-workflow.js';
import type { RunState } from '../../domains/engine/types.js';
import { runPaths } from './paths.js';

async function statIfPresent(file: string) {
  try {
    return await lstat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

// Discovery is deliberately outside loadRun: that API is allowed to finish a journal.
export async function locateChange(workspace: string, workspaceId: string, changeId?: string) {
  const root = path.join(workspace, '.repoctopus', 'runs');
  const selected = changeId === undefined ? undefined : changeRunId({ workspaceId, changeId });
  const candidates = [];
  let ambiguous = false;
  for (const dir of [path.dirname(root), root]) {
    const info = await statIfPresent(dir);
    if (info && !info.isDirectory())
      throw new Error('Run discovery requires a local Workspace directory');
  }
  const entries = (await statIfPresent(root)) ? await readdir(root, { withFileTypes: true }) : [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const runId = entry.name;
    if (!runId.startsWith('change-') || (selected && runId !== selected)) continue;
    if (!entry.isDirectory() || !/^change-[a-zA-Z0-9_-]{1,80}-[0-9a-f]{16}$/.test(runId)) {
      ambiguous = true;
      continue;
    }
    const paths = runPaths(workspace, runId);
    const pendingTransition = !!(await statIfPresent(paths.transitionJournal));
    if (!(await statIfPresent(paths.run))?.isFile()) {
      ambiguous = true;
      continue;
    }
    let state: RunState;
    try {
      state = JSON.parse(await readFile(paths.run, 'utf8')) as RunState;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      ambiguous = true;
      continue;
    }
    const identity = state?.changeLifecycle?.identity;
    if (
      !identity ||
      typeof identity.changeId !== 'string' ||
      state.runId !== runId ||
      identity.runId !== runId ||
      identity.workspaceId !== workspaceId ||
      changeRunId(identity) !== runId ||
      (selected && identity.changeId !== changeId)
    ) {
      ambiguous = true;
      continue;
    }
    const done =
      ['completed', 'failed', 'manually_ended', 'migration_required'].includes(state.status) &&
      !pendingTransition;
    if (done && !selected) continue;
    const decision =
      !pendingTransition &&
      !state.reconciliationRequired &&
      state.status === 'waiting' &&
      state.changeLifecycle?.waitCondition?.kind === 'human-decision';
    candidates.push({
      runId,
      changeId: identity.changeId,
      phase: state.changeLifecycle!.phase,
      status: state.status,
      pendingTransition,
      done,
      decision,
    });
  }
  const single = candidates.length === 1 && !ambiguous ? candidates[0] : undefined;
  const kind = !single
    ? ambiguous || candidates.length
      ? 'ask'
      : 'none'
    : single.done
      ? 'done'
      : single.decision
        ? 'decision'
        : 'resume';
  const argv =
    single && !single.done ? ['repoctopus', 'run', kind, '--run', single.runId, '--json'] : null;
  return { kind, candidates, argv };
}
