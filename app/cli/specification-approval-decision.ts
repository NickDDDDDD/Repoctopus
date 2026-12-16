import { createInterface } from 'node:readline/promises';

import type {
  SpecificationApprovalDecision,
  SpecificationApprovalDecisionRequest,
} from '../../domains/specification/types.js';
import {
  executionIsolationOptions,
  presentLifecycleDecision,
  type LifecycleDecisionKind,
} from '../../domains/change-lifecycle/human-decision.js';
import type { ExecutionIsolation } from '../../domains/change-lifecycle/build-protocol.js';

function menu(options: readonly { label: string; consequence: string }[]): string {
  return options
    .map(({ label, consequence }, index) => index + 1 + ') ' + label + ' — ' + consequence)
    .join('\n');
}

export async function reviewSpecificationApproval(options: {
  request: SpecificationApprovalDecisionRequest;
  review?: readonly string[];
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
  selectIsolation?: boolean;
  isolationOnly?: boolean;
  plannedIsolation?: ExecutionIsolation | null;
  hotfix?: boolean;
  shape?: boolean;
}): Promise<{
  decision: SpecificationApprovalDecision;
  comment?: string;
  isolation?: ExecutionIsolation;
}> {
  const presentation = presentLifecycleDecision(
    options.shape
      ? 'specification-shape'
      : options.request.approvalPhase === 'open'
        ? 'specification-open'
        : 'specification-design',
    options.request.options,
    options.isolationOnly,
    options.plannedIsolation ?? undefined,
    options.hotfix,
  );
  const terminal = createInterface({ input: options.input, output: options.output });
  const choices = options.isolationOnly ? '' : menu(presentation.options);
  try {
    options.output.write(
      `\nSpecification approval: ${options.request.changeId}\nProposal: ${options.request.proposalHash}\nChange branch: ${options.request.changeBranch.sourceBranch}\nReview: ${(options.review ?? options.request.artifacts.map(({ kind, id }) => kind + ' (' + id + ')')).join('\n')}\n\n${presentation.question}\n${choices}\n`,
    );
    const answer = options.isolationOnly
      ? '1'
      : (await terminal.question('Decision [1-3]: ')).trim();
    const decision: SpecificationApprovalDecision =
      answer === '1'
        ? 'approve'
        : answer === '2'
          ? 'revise'
          : answer === '3'
            ? 'reject'
            : (() => {
                throw new Error('Decision must be 1, 2, or 3');
              })();
    let isolation = decision === 'approve' ? (options.plannedIsolation ?? undefined) : undefined;
    if (
      !isolation &&
      (options.selectIsolation || options.isolationOnly) &&
      decision === 'approve'
    ) {
      options.output.write(
        '\nWhere should the Change run?\n' + menu(executionIsolationOptions) + '\n',
      );
      const isolationAnswer = (await terminal.question('Isolation [1-3]: ')).trim();
      isolation =
        isolationAnswer === '1'
          ? 'current'
          : isolationAnswer === '2'
            ? 'branch'
            : isolationAnswer === '3'
              ? 'worktree'
              : (() => {
                  throw new Error('Isolation must be 1, 2, or 3');
                })();
    }
    const comment = (await terminal.question('Comment (optional): ')).trim();
    return {
      decision,
      ...(isolation ? { isolation } : {}),
      ...(comment ? { comment } : {}),
    };
  } finally {
    terminal.close();
  }
}

export async function reviewHumanDecision(options: {
  title: string;
  decisionKind: Extract<LifecycleDecisionKind, 'build-plan-risk' | 'workspace-intent-revision'>;
  proposalHash: string;
  details: readonly string[];
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
  selectIsolation?: boolean;
}): Promise<{
  decision: SpecificationApprovalDecision;
  comment?: string;
  isolation?: ExecutionIsolation;
}> {
  const presentation = presentLifecycleDecision(options.decisionKind, [
    'approve',
    'revise',
    'reject',
  ]);
  const terminal = createInterface({ input: options.input, output: options.output });
  try {
    options.output.write(
      `\n${options.title}\nProposal: ${options.proposalHash}\n${options.details.join('\n')}\n\n${presentation.question}\n${menu(presentation.options)}\n`,
    );
    const answer = (await terminal.question('Decision [1-3]: ')).trim();
    const decision: SpecificationApprovalDecision =
      answer === '1'
        ? 'approve'
        : answer === '2'
          ? 'revise'
          : answer === '3'
            ? 'reject'
            : (() => {
                throw new Error('Decision must be 1, 2, or 3');
              })();
    let isolation: ExecutionIsolation | undefined;
    if (options.selectIsolation && decision === 'approve') {
      options.output.write(
        '\nWhere should this Run continue?\n' + menu(executionIsolationOptions) + '\n',
      );
      const isolationAnswer = (await terminal.question('Isolation [1-3]: ')).trim();
      isolation =
        isolationAnswer === '1'
          ? 'current'
          : isolationAnswer === '2'
            ? 'branch'
            : isolationAnswer === '3'
              ? 'worktree'
              : (() => {
                  throw new Error('Isolation must be 1, 2, or 3');
                })();
    }
    const comment = (await terminal.question('Comment (optional): ')).trim();
    return {
      decision,
      ...(isolation ? { isolation } : {}),
      ...(comment ? { comment } : {}),
    };
  } finally {
    terminal.close();
  }
}

export async function reviewVerifyRepairDecision(options: {
  proposalHash: string;
  details: readonly string[];
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
}): Promise<boolean> {
  const presentation = presentLifecycleDecision('verify-repair-stagnation', ['approve']);
  const terminal = createInterface({ input: options.input, output: options.output });
  try {
    options.output.write(
      `\nRepeated Verify failure\nProposal: ${options.proposalHash}\n${options.details.join('\n')}\n\n${presentation.question}\n${menu(presentation.options)}\n2) Leave paused — ${presentation.pauseWithoutSubmission}\n`,
    );
    const answer = (await terminal.question('Decision [1-2]: ')).trim();
    if (answer !== '1' && answer !== '2') throw new Error('Decision must be 1 or 2');
    return answer === '1';
  } finally {
    terminal.close();
  }
}
