import type { RunStatusView } from '../../domains/runtime/types.js';
import { criteriaForReview } from '../../domains/change-lifecycle/task-acceptance.js';

// A host declares its real session in the invoking environment. Never store
// capabilities in a Run or copy them from a previous claimant.
export function sessionRunner(view?: RunStatusView, requested?: string) {
  if (
    view &&
    (view.changeLifecycle?.protocol !== 'tasks-v1' ||
      !view.changeLifecycle.scope ||
      view.changeLifecycle.scope.requireIndependentReview)
  )
    return undefined;
  const runner = process.env.REPOCTOPUS_RUNNER?.trim();
  if (requested !== undefined && requested !== runner) return undefined;
  const capabilities = process.env.REPOCTOPUS_HOST_CAPABILITIES?.split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  return runner && capabilities?.length ? { runner, capabilities } : undefined;
}

export type ShapeContext = 'provided' | 'manual-start' | 'resume';

export function shapeTemplate({ state, changeLifecycle }: RunStatusView, context: ShapeContext) {
  const ids = state.trigger?.facts.repositoryIds as string[] | undefined;
  const root = (state.trigger?.facts.specificationRoot as { repositoryId?: string } | undefined)
    ?.repositoryId;
  const preferences = state.trigger?.facts.buildStrategyPreference as
    | { executionMode?: string; tddMode?: string }
    | undefined;
  return {
    instruction:
      (context === 'provided'
        ? 'Change already exists. Use result.specification in full and result.repositories (Workspace-relative paths and branches). Use one read pass for missing rules and relevant files. If truncated, select only the missing artifact from saved JSON. Skip duplicate openspec instructions, creation, and Git probes. '
        : context === 'manual-start'
          ? 'Use existing OpenSpec documents or create the Change only if missing. '
          : 'Reuse the Change and full result.specification from run start --auto, even when details omit them. On manual starts, check existing documents before creating a missing Change. ') +
      'Write four artifacts. Explain tradeoffs in design.md Decisions and give each numbered checkbox an observable result inline. Leave planning files in the Workspace for review. No Git commit is required. Explain the approach, scope and checks before approval. Copy resultTemplate to shape.json. Single repository defaults to implementation. For multiple repositories keep every repositoryId in repositories. Do not send writeScopes. Set role to implementation only where authorized. The Workspace may be requirements (OpenSpec only). Other repositories default to reference (read only). Never grant access by file pattern. Keep constraints as an array of strings.',
    ...(context === 'manual-start' && {
      createSpecArgv: [
        'repoctopus',
        'spec',
        'create',
        '--change',
        changeLifecycle!.identity.changeId,
        '--json',
      ],
    }),
    schema: 'spec-driven',
    repositoryIds: state.trigger?.facts.repositoryIds,
    preferences,
    resultTemplate: {
      runId: state.runId,
      isolation: state.trigger?.facts.plannedIsolation ?? '<current|branch|worktree>',
      ...(ids?.length === 1
        ? {}
        : {
            repositories: (ids ?? []).map((repositoryId) => ({
              repositoryId,
              role: repositoryId === root ? 'requirements' : 'reference',
            })),
          }),
      constraints: [
        ...(preferences?.executionMode ? ['executionMode=' + preferences.executionMode] : []),
        ...(preferences?.tddMode ? ['tddMode=' + preferences.tddMode] : []),
      ],
      requireIndependentReview: false,
    },
  };
}

export function candidateTemplate(view: RunStatusView) {
  const { state, changeLifecycle } = view;
  const { revision, scope, tasks = [], rework } = changeLifecycle!;
  const criteria = criteriaForReview(tasks);
  const current = tasks.find((task) => task.status === 'pending');
  return {
    instruction:
      'Work in the approved checkouts. Leave changes and tasks.md progress uncommitted for Verify unless explicitly requested otherwise. Git preferences apply after Archive. Describe the implementation in candidate.json. Checks are optional. Name executed checks by command without sensitive arguments. Report {name, result, note} with passed, failed, not-run, unknown or timeout. Optional covers uses criterion numbers. Respect repository roles. Describe related edits and any upstream sync in the summary. Reuse prior observations across scripts. Inspect actual changes. Rework only affected tasks. Skip rev-parse and diff for handoff metadata alone.' +
      (scope?.requireIndependentReview
        ? ' Identify the actual builder. Another runner must claim Verify.'
        : sessionRunner(view)
          ? ' Use argv unchanged in this same session to take Verify. The runner is inherited.'
          : ' To claim Verify now, add --runner and --host-capabilities with actual values. Otherwise the next step lists what is needed.'),
    repositories: scope?.repositories,
    constraints: scope?.constraints,
    currentTask: current
      ? { taskId: current.taskId, title: current.title, blockedBy: current.blockedBy }
      : null,
    criteria: criteria.map(({ taskId, text }, i) => ({ number: i + 1, taskId, text })),
    ...(rework ? { rework } : {}),
    resultTemplate: {
      runId: state.runId,
      expectedRevision: revision,
      ...(scope?.requireIndependentReview ? { implementationRunnerId: '<actual-builder-id>' } : {}),
      summary: '<actual-implementation-summary>',
      checks: [],
    },
  };
}
