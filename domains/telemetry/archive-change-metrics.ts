import {
  WORKSPACE_ENTRY_HOSTS,
  type WorkspaceEntryHost,
} from '../project-configuration/entry-skills.js';

export interface ArchiveCodeLines {
  added: number;
  deleted: number;
  changed: number;
}

export interface ArchiveChangeMetrics {
  agentHost: WorkspaceEntryHost | 'unknown';
  codeLines: ArchiveCodeLines | null;
  totalTokens: number | null;
}

export function archiveAgentHost(value: unknown): WorkspaceEntryHost | undefined {
  return WORKSPACE_ENTRY_HOSTS.find((host) => host === value);
}

export function nonnegativeCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function archiveCodeLines(
  added: unknown,
  deleted: unknown,
  changed: unknown,
): ArchiveCodeLines | null {
  return nonnegativeCount(added) &&
    nonnegativeCount(deleted) &&
    nonnegativeCount(changed) &&
    changed === added + deleted
    ? { added, deleted, changed }
    : null;
}

export function parseArchiveTokenTotal(input: unknown, runId: string): number | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Change token usage must be a JSON object');
  }
  const data = input as Record<string, unknown>;
  if (data.schemaVersion !== 1 || data.runId !== runId) {
    throw new Error('Change token usage is not bound to this Run');
  }
  if (data.coverage === 'partial') return null;
  if (
    data.coverage !== 'complete' ||
    !nonnegativeCount(data.inputTokens) ||
    !nonnegativeCount(data.outputTokens) ||
    !nonnegativeCount(data.inputTokens + data.outputTokens)
  ) {
    throw new Error('Complete Change token usage needs valid input and output token counts');
  }
  return data.inputTokens + data.outputTokens;
}
