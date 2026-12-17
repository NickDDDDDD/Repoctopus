import type { SpecificationApprovalDecision } from '../specification/types.js';
import type { LifecycleDecisionKind } from './human-decision.js';

// Display text has no role in approval identity, isolation or choice validation.
export const decisionCopy = {
  'specification-shape': {
    question:
      'Approve the proposed change, implementation approach, acceptance criteria, isolation and write scope?',
    approve: 'Allow the agent to execute the approved Tasks in Build.',
    revise: 'Revise Shape and review it again before starting Build.',
    reject: 'Decline this proposal and stop this approval path.',
  },
  'specification-open': {
    question: 'Does the Open proposal describe the change you want?',
    approve: 'Accept this scope and continue to Design after selecting how to isolate the work.',
    revise: 'Keep this Change in Open and revise its proposal or requirements.',
    reject: 'Decline this proposal and stop this approval path.',
  },
  'specification-design': {
    question: 'Approve the Design and its recommended execution and testing strategy?',
    approve: 'Accept the design and strategy and proceed to Build.',
    revise: 'Keep the Change in Design and adjust the design or strategy for another review.',
    reject: 'Decline this design and stop this approval path.',
  },
  'workspace-intent-revision': {
    question: 'Change where this Run performs work?',
    approve: 'Apply the selected checkout isolation to this Run.',
    revise: 'Keep this Run waiting so you can review the checkout choice again.',
    reject: 'Decline the offered checkout. This Run stays paused.',
  },
  'build-plan-risk': {
    question: 'Proceed with this Build Plan and its stated risks?',
    approve: 'Allow execution of these work packages in the proposed order and scope.',
    revise: 'Return the plan for adjustment before any of these packages run.',
    reject: 'Decline this plan and require a new plan before implementation.',
  },
  'verify-repair-stagnation': {
    question: 'Approve a Build repair for the failed Verify checks?',
    approve: 'Allow one repair cycle for the affected packages, followed by Verify.',
    revise: '',
    reject: '',
  },
} satisfies Record<
  LifecycleDecisionKind,
  Record<'question' | SpecificationApprovalDecision, string>
>;
