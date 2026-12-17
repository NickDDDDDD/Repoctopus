import { createHash } from 'node:crypto';

import { canonicalJson } from '../workflow-contract/canonical.js';
import type {
  SpecificationAcceptanceCriterion,
  SpecificationTask,
  SpecificationTaskSet,
} from './types.js';

export const TASK_METADATA_FORMAT = [
  'Indent each metadata label two spaces below the checkbox, without a sub-list bullet. Use the actual acceptance result and requirement reference:',
  '- [ ] 1.1 List supported formats.',
  '  **Acceptance:** The list includes each supported format.',
  '  **Requirements:** formats#list-supported-formats',
].join('\n');

const TASK = /^(\s*)-\s+\[([ xX])\]\s+(\d+(?:\.\d+)*)\s+(.+?)\s*$/u;
const BLOCKED_BY = /^\s*(?:-\s*)?(?:\*\*)?Blocked by:(?:\*\*)?\s*(.+?)\s*$/iu;
const ACCEPTANCE = /^(\s+)\*\*Acceptance:\*\*\s*(.+?)\s*$/u;
const REQUIREMENTS = /^\s*(?:-\s*)?(?:\*\*)?Requirements?(?: mappings?)?:(?:\*\*)?\s*(.+?)\s*$/iu;
const FUTURE_PHASE_DEPENDENCY = [
  /\b(?:after|once|when)\b.*\b(?:verify|verification|archive|merge request|mr|consistency review)\b.*\b(?:complete[sd]?|merged?|result|verdict|passes?)\b/iu,
  /\b(?:wait(?:ing)? for|depends? on)\b.*\b(?:verification|archive|merge request|mr merge|consistency review)\b/iu,
  /(?:等待|依赖).*(?:验证|归档|MR|合入|一致性审查).*(?:完成|结果|结论|通过|合入)/u,
] as const;

function sha256(value: unknown): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(canonicalJson(value)).digest('hex')}`;
}

function acceptanceId(value: unknown): `acceptance-${string}` {
  return `acceptance-${createHash('sha256')
    .update('repoctopus.specification.acceptance.v1\0')
    .update(canonicalJson(value))
    .digest('hex')}`;
}

function parseDependencies(value: string): string[] {
  if (/^none(?:\s|$)/iu.test(value)) return [];
  const dependencies = value
    .split(',')
    .map((entry) => entry.trim().match(/^`?(\d+(?:\.\d+)*)`?(?:\s|$)/u)?.[1])
    .filter((entry): entry is string => entry !== undefined);
  if (dependencies.length === 0) throw new Error('Task Blocked by metadata contains no task ids');
  return [...new Set(dependencies)].sort();
}

function normalizeText(value: string): string {
  return value
    .replace(/`([^`]+)`/gu, '$1')
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .replace(/__([^_]+)__/gu, '$1')
    .replace(/~~([^~]+)~~/gu, '$1')
    .replace(/\*([^*]+)\*/gu, '$1')
    .replace(/_([^_]+)_/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
}

function semanticList(value: string, separator: RegExp): string[] {
  const raw = value.split(separator);
  if (raw.some((entry) => normalizeText(entry).length === 0)) {
    throw new Error('Task Requirements metadata contains an empty reference');
  }
  const normalized = raw.map(normalizeText);
  if (normalized.some((entry) => /^(?:and|or|以及|或者)$/iu.test(entry))) {
    throw new Error('Task Requirements metadata contains an ambiguous reference');
  }
  return [...new Set(normalized)].sort();
}

export function assertBuildScopedTask(
  task: Pick<SpecificationTask, 'taskId' | 'title' | 'acceptanceCriteria'>,
): void {
  const dependency = [
    task.title,
    ...task.acceptanceCriteria.map((criterion) => criterion.text),
  ].find((text) => FUTURE_PHASE_DEPENDENCY.some((pattern) => pattern.test(text)));
  if (dependency) {
    throw new Error(
      `Task ${task.taskId} is not Build-scoped; future Verify, Archive, MR merge, and consistency outcomes are Runtime facts: ${dependency}`,
    );
  }
}

export function assertSpecificationTaskAcceptance(
  tasks: readonly Pick<SpecificationTask, 'taskId' | 'acceptanceCriteria'>[],
): void {
  const task = tasks.find((candidate) => candidate.acceptanceCriteria.length === 0);
  if (task) {
    throw new Error(
      `Task ${task.taskId} requires at least one explicit Acceptance criterion. ${TASK_METADATA_FORMAT}`,
    );
  }
}

export function parseSpecificationTasks(changeId: string, document: string): SpecificationTaskSet {
  if (!changeId.trim()) throw new Error('Specification task change id is required');
  const parsed: Array<{
    taskId: string;
    title: string;
    indentation: number;
    level: number;
    status: SpecificationTask['status'];
    explicitDependencies: string[] | null;
    acceptanceCriteria: string[];
    hasAcceptanceLabel: boolean;
    requirementRefs: string[];
  }> = [];
  for (const line of document.replaceAll('\r\n', '\n').split('\n')) {
    const task = line.match(TASK);
    if (task) {
      const indentation = task[1]!.replaceAll('\t', '  ').length;
      if (indentation % 2 !== 0) {
        throw new Error(`Task ${task[3]!} has ambiguous hierarchy indentation`);
      }
      parsed.push({
        taskId: task[3]!,
        title: normalizeText(task[4]!),
        indentation,
        level: indentation / 2,
        status: task[2]!.toLowerCase() === 'x' ? 'completed' : 'pending',
        explicitDependencies: null,
        acceptanceCriteria: [],
        hasAcceptanceLabel: false,
        requirementRefs: [],
      });
      continue;
    }
    const dependency = line.match(BLOCKED_BY);
    if (dependency && parsed.length > 0) {
      const current = parsed.at(-1)!;
      if (current.explicitDependencies !== null) {
        throw new Error(`Task ${current.taskId} declares Blocked by more than once`);
      }
      current.explicitDependencies = parseDependencies(dependency[1]!);
      continue;
    }
    if (parsed.length && /^\s*(?:-\s*)?(?:\*\*)?Acceptance(?: criteria)?:/iu.test(line)) {
      parsed.at(-1)!.hasAcceptanceLabel = true;
    }
    const acceptance = line.match(ACCEPTANCE);
    if (acceptance && parsed.length > 0) {
      const current = parsed.at(-1)!;
      const indentation = acceptance[1]!.replaceAll('\t', '  ').length;
      if (indentation <= current.indentation) continue;
      current.acceptanceCriteria.push(
        ...acceptance[2]!.split(/;/u).map(normalizeText).filter(Boolean),
      );
      continue;
    }
    const requirements = line.match(REQUIREMENTS);
    if (requirements && parsed.length > 0) {
      parsed.at(-1)!.requirementRefs.push(...semanticList(requirements[1]!, /[,，;；]/u));
    }
  }
  if (parsed.length === 0) throw new Error('Tasks document contains no official checkbox tasks');
  const ids = new Set<string>();
  const tasks = parsed.map((task, index): SpecificationTask => {
    if (ids.has(task.taskId)) throw new Error(`Task id is duplicated: ${task.taskId}`);
    const blockedBy = task.explicitDependencies ?? (index === 0 ? [] : [parsed[index - 1]!.taskId]);
    for (const dependency of blockedBy) {
      if (!ids.has(dependency)) {
        throw new Error(`Task ${task.taskId} is blocked by unknown or later task: ${dependency}`);
      }
    }
    ids.add(task.taskId);
    // OpenSpec 2.4 puts verification in the checkbox itself. A malformed legacy
    // annotation must never silently discard the user's explicit criterion.
    const acceptanceTexts = task.hasAcceptanceLabel
      ? task.acceptanceCriteria.map(normalizeText).filter(Boolean)
      : [task.title].filter(Boolean);
    if (new Set(acceptanceTexts).size !== acceptanceTexts.length) {
      throw new Error(`Task ${task.taskId} declares duplicate Acceptance criteria`);
    }
    const stable = {
      taskId: task.taskId,
      title: task.title,
      level: task.level,
      blockedBy,
      acceptanceCriteria: [...acceptanceTexts].sort(),
      requirementRefs: [...new Set(task.requirementRefs)].sort(),
    };
    const taskRevision = sha256(stable);
    const acceptanceCriteria: SpecificationAcceptanceCriterion[] = stable.acceptanceCriteria.map(
      (text) => {
        const source = `tasks.md#task-${task.taskId}`;
        const identity = {
          taskId: task.taskId,
          text,
          requirementRefs: stable.requirementRefs,
          source,
        };
        return {
          acceptanceId: acceptanceId(identity),
          taskId: task.taskId,
          taskRevision,
          text,
          requirementRefs: stable.requirementRefs,
          source,
        };
      },
    );
    const projected: SpecificationTask = {
      ...stable,
      acceptanceCriteria,
      status: task.status,
      completion: task.status === 'completed' ? { source: 'imported-claim' } : null,
      taskRevision,
    };
    if (projected.status === 'pending') assertBuildScopedTask(projected);
    return projected;
  });
  return {
    schemaVersion: 2,
    changeId,
    tasks,
    digest: sha256({
      schemaVersion: 2,
      changeId,
      tasks: tasks.map((task) => ({
        taskId: task.taskId,
        taskRevision: task.taskRevision,
        title: task.title,
        level: task.level,
        blockedBy: task.blockedBy,
        acceptanceCriteria: task.acceptanceCriteria.map((criterion) => criterion.text),
        requirementRefs: task.requirementRefs,
      })),
    }),
  };
}

// A satisfied Verify input is created only after every frozen task is complete.
// Reconstruct the forward projection exactly. A semantic digest alone would
// also admit edits to whitespace, examples, or other text outside the tasks.
export function matchesVerifiedTaskProjection(
  changeId: string,
  replay: string,
  published: string,
  verified: readonly Pick<SpecificationTask, 'taskId' | 'taskRevision'>[],
): boolean {
  const revisions = new Map(verified.map(({ taskId, taskRevision }) => [taskId, taskRevision]));
  if (!revisions.size || revisions.size !== verified.length) return false;
  let tasks: SpecificationTaskSet;
  try {
    tasks = parseSpecificationTasks(changeId, replay);
  } catch {
    return false;
  }
  if (
    tasks.tasks.length !== revisions.size ||
    tasks.tasks.some((t) => revisions.get(t.taskId) !== t.taskRevision)
  )
    return false;

  const lines = replay.split('\n');
  const actual = published.split('\n');
  return (
    lines.length === actual.length &&
    lines.every((line, index) => {
      if (line === actual[index]) return true;
      const match = line.match(TASK);
      return (
        match?.[2] === ' ' &&
        revisions.has(match[3]!) &&
        line.replace('[ ]', '[x]') === actual[index]
      );
    })
  );
}

export function readySpecificationTasks(tasks: readonly SpecificationTask[]): SpecificationTask[] {
  const completed = new Set(
    tasks.filter((task) => task.status === 'completed').map((task) => task.taskId),
  );
  return tasks.filter(
    (task) =>
      task.status === 'pending' && task.blockedBy.every((dependency) => completed.has(dependency)),
  );
}

export function completeSpecificationTaskDocument(input: {
  changeId: string;
  taskId: string;
  taskRevision: `sha256:${string}`;
  workId?: string;
  document: string;
}): { document: string; tasks: SpecificationTaskSet; updated: boolean } {
  const before = parseSpecificationTasks(input.changeId, input.document);
  const task = before.tasks.find((candidate) => candidate.taskId === input.taskId);
  if (!task) throw new Error(`Specification Task does not exist: ${input.taskId}`);
  if (task.taskRevision !== input.taskRevision) {
    throw new Error(`Specification Task revision changed: ${input.taskId}`);
  }
  const applyRuntimeCompletion = (tasks: SpecificationTaskSet): SpecificationTaskSet => {
    if (!input.workId) return tasks;
    return {
      ...tasks,
      tasks: tasks.tasks.map((candidate) =>
        candidate.taskId === input.taskId
          ? {
              ...candidate,
              completion: { source: 'runtime-work' as const, workId: input.workId! },
            }
          : candidate,
      ),
    };
  };
  if (task.status === 'completed') {
    return { document: input.document, tasks: applyRuntimeCompletion(before), updated: false };
  }
  const escaped = input.taskId.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const pattern = new RegExp(`^(\\s*-\\s+\\[)[ ](\\]\\s+${escaped}(?:\\s|$).*)$`, 'gmu');
  let replacements = 0;
  const document = input.document.replace(pattern, (_match, prefix: string, suffix: string) => {
    replacements += 1;
    return `${prefix}x${suffix}`;
  });
  if (replacements !== 1) {
    throw new Error(`Specification Task checkbox is not uniquely writable: ${input.taskId}`);
  }
  const tasks = parseSpecificationTasks(input.changeId, document);
  const completed = tasks.tasks.find((candidate) => candidate.taskId === input.taskId);
  if (completed?.status !== 'completed' || completed.taskRevision !== input.taskRevision) {
    throw new Error(`Specification Task completion changed its semantic revision: ${input.taskId}`);
  }
  return { document, tasks: applyRuntimeCompletion(tasks), updated: true };
}
