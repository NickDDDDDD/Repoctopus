export interface WorktreeSummary {
  dirty: boolean;
  digest: string;
  staged: number;
  unstaged: number;
  untracked: number;
}

export interface RepositorySnapshot {
  id: string;
  name: string;
  path: string;
  remoteIdentity: string | null;
  branch: string | null;
  head: string;
  worktree: WorktreeSummary;
}

export interface ProjectSnapshot {
  schemaVersion: 1;
  projectId: string;
  root: string;
  capturedAt: string;
  repositories: RepositorySnapshot[];
  diagnostics: Array<{
    code: 'path-unreadable' | 'path-outside-root' | 'duplicate-repository-identity';
    path: string;
    message: string;
  }>;
  digest: string;
}

export interface TargetBranchSnapshot {
  repositoryId: string;
  remote: string;
  remoteIdentity: string;
  targetBranch: string;
  remoteOid?: string;
}

export interface RepositoryDifference {
  repositoryId: string;
  repositoryName: string;
  fields: Array<'path' | 'remoteIdentity' | 'branch' | 'head' | 'worktree'>;
}

export interface ProjectReconciliation {
  changed: boolean;
  changeClass: 'same' | 'content' | 'identity';
  requiresReconciliation: boolean;
  previousDigest: string;
  currentDigest: string;
  added: string[];
  removed: string[];
  changedRepositories: RepositoryDifference[];
}

export class PlanningWorkspaceError extends Error {
  constructor(
    readonly reasonCode: 'workspace-dirty' | 'workspace-unpublished' | 'workspace-branch-mismatch',
    message: string,
  ) {
    super(message);
  }
}
