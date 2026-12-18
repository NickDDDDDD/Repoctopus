import type { BuildExecutionMode, BuildStrategy, BuildTddMode } from './build-protocol.js';

export interface BuildStrategyPreference {
  schemaVersion: 2;
  executionMode?: BuildExecutionMode;
  tddMode?: BuildTddMode;
}

export interface StrategyRationale {
  summary: string;
  refs: readonly string[];
}

export interface BuildStrategyCandidate {
  schemaVersion: 1;
  kind: 'build-strategy-candidate';
  executionMode: BuildExecutionMode;
  tddMode: BuildTddMode;
  rationale: { execution: StrategyRationale; tdd: StrategyRationale };
}

export interface BuildStrategyProposal {
  schemaVersion: 1;
  revisionRequest?: StrategyRevisionRequest;
  candidate: BuildStrategyCandidate;
  strategy: BuildStrategy;
  source: {
    workId: string;
    inputDigest: `sha256:${string}`;
    submissionId: string;
    submissionDigest: `sha256:${string}`;
  };
}

export interface StrategyRevisionRequest {
  schemaVersion: 1;
  requestId: string;
  actorId: string;
  priorStrategyDigest: `sha256:${string}`;
  baselineStrategy: BuildStrategy;
  preference: BuildStrategyPreference;
  explicitAxes: readonly ('executionMode' | 'tddMode')[];
}
