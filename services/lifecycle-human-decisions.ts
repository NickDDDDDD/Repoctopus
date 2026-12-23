import {
  currentPresentationState,
  planningDocumentDigest,
  presentCodeArtsFiles,
  type PlanningPresentationMode,
} from './codearts-planning-presentation.js';
import {
  HUMAN_DECISION_HOST_INSTRUCTIONS,
  decisionCommands,
  decisionChoiceArgv,
  decisionInteraction,
  parseLifecycleHumanDecisionResponse,
  presentLifecycleDecision,
  type LifecycleDecisionKind,
  type LifecycleDecisionProvenance,
  type LifecycleHumanDecisionResponse,
  type HumanDecisionInteraction,
} from '../domains/change-lifecycle/human-decision.js';
import type { WorkExecutionRecovery } from '../domains/work-execution/types.js';
import type { HumanDecisionWaitCondition } from '../domains/change-lifecycle/transition.js';
import type { ExecutionIsolation } from '../domains/change-lifecycle/build-protocol.js';
import type { RunStorePort } from '../domains/runtime/types.js';
import type {
  PlanningReviewDocument,
  SpecificationApprovalActor,
  SpecificationApprovalDecisionResponse,
  SpecificationApprovalRecord,
} from '../domains/specification/types.js';
import {
  presentPlanningReview,
  planningMessageMarkdown,
} from '../domains/change-lifecycle/planning-review.js';
import type { SpecificationPlanning } from './specification-planning.js';

export interface ReadLifecycleDecisionInput {
  runId: string;
  requestId?: string;
  proposalHash?: string;
  language?: 'zh' | 'en';
  presentationHost?: 'codearts';
}
export interface ApplyLifecycleDecisionInput {
  runId: string;
  response: SpecificationApprovalDecisionResponse;
  actor: SpecificationApprovalActor;
  isolation?: ExecutionIsolation;
  interaction?: HumanDecisionInteraction;
}
export interface LifecycleHumanDecisionView {
  apiVersion: 'repoctopus/v1alpha1';
  kind: 'LifecycleHumanDecisionView';
  runId: string;
  changeId: string;
  phase: 'shape' | 'open' | 'design' | 'build' | 'verify' | null;
  currentPhase: string;
  currentStatus: string;
  status:
    | 'none'
    | 'pending'
    | 'accepted'
    | 'superseded'
    | 'not-found'
    | 'not-applied'
    | 'unavailable';
  reviewUnavailable?: string;
  presentationHost?: 'codearts';
  currentRequest: boolean;
  requiresSubmission: boolean;
  runParticipation: 'waiting' | 'adopted' | 'historical' | 'none';
  decisionKind: LifecycleDecisionKind | null;
  requestId: string | null;
  proposalHash: string | null;
  authorityScope: 'planning-change' | 'run' | null;
  recordedViaRunId: string | null;
  decision: SpecificationApprovalRecord | LifecycleDecisionProvenance | null;
  selectedIsolation: ExecutionIsolation | null;
  plannedIsolation?: ExecutionIsolation | null;
  materials: unknown;
  choices: readonly string[];
  presentation:
    | (ReturnType<typeof presentLifecycleDecision> & {
        review: string[];
        choiceArgv: ReturnType<typeof decisionChoiceArgv>;
        messageMarkdown?: string;
        editorArgv?: string[];
        codearts?: {
          status: ReturnType<typeof currentPresentationState>;
          documentDigest: string;
          presentArgv: string[];
        };
      })
    | null;
  requiredInputs: { approve: readonly string[] };
  responseTemplate: Record<string, unknown> | null;
  commands: ReturnType<typeof decisionCommands>;
  hostInstructions: readonly string[];
}

/** A facade over the two existing authorities. It owns neither a Store nor a phase. */
export class LifecycleHumanDecisions {
  constructor(
    private readonly ports: {
      workspaceRoot?: string;
      store: Pick<RunStorePort, 'recover' | 'loadRun' | 'loadTrajectory'> &
        Partial<Pick<RunStorePort, 'commitGuarded'>>;
      showTerminalReview?: (documents: readonly PlanningReviewDocument[]) => Promise<void>;
      openCodeArtsReview?: (workspace: string, documents: readonly string[]) => Promise<void>;
      planning: Pick<SpecificationPlanning, 'status' | 'assertCurrentProposal' | 'reviewDocuments'>;
      apply: (input: ApplyLifecycleDecisionInput) => Promise<unknown>;
    },
  ) {}

  async read(
    input: ReadLifecycleDecisionInput,
    purpose: 'present' | 'submit' | 'decline' = 'present',
  ): Promise<LifecycleHumanDecisionView> {
    if (Boolean(input.requestId) !== Boolean(input.proposalHash))
      throw new Error('request-id and proposal-hash must be provided together');
    await this.ports.store.recover(input.runId);
    const state = await this.ports.store.loadRun(input.runId);
    const lifecycle = state.changeLifecycle;
    if (lifecycle?.protocol !== 'tasks-v1' || lifecycle.legacyHandoff)
      throw new Error(
        'Historical Run is read-only. Check run status in the original workspace for recovery guidance.',
      );
    if (!lifecycle) throw new Error('Human Decision requires a Change Run');
    const wait =
      lifecycle.waitCondition?.kind === 'human-decision' ? lifecycle.waitCondition : null;
    const requestId = input.requestId ?? wait?.requestId;
    const proposalHash = input.proposalHash ?? wait?.proposalDigest;
    const currentRequest =
      !!wait && wait.requestId === requestId && wait.proposalDigest === proposalHash;
    const view: LifecycleHumanDecisionView = {
      apiVersion: 'repoctopus/v1alpha1',
      kind: 'LifecycleHumanDecisionView',
      runId: input.runId,
      changeId: lifecycle.identity.changeId,
      phase: null,
      currentPhase: lifecycle.phase,
      currentStatus: state.status,
      status: requestId ? 'not-found' : 'none',
      currentRequest,
      requiresSubmission: false,
      runParticipation: currentRequest ? 'waiting' : 'none',
      decisionKind: null,
      requestId: requestId ?? null,
      proposalHash: proposalHash ?? null,
      authorityScope: null,
      recordedViaRunId: null,
      decision: null,
      selectedIsolation: null,
      materials: null,
      choices: [],
      presentation: null,
      requiredInputs: { approve: [] },
      responseTemplate: null,
      commands: decisionCommands(input.runId, requestId, proposalHash),
      hostInstructions: HUMAN_DECISION_HOST_INSTRUCTIONS,
    };
    if (!requestId || !proposalHash) return view;
    const review: string[] = [];
    const events = await this.ports.store.loadTrajectory(input.runId);
    let messageMarkdown: string | undefined;
    let editorArgv: string[] | undefined;
    const observations = events
      .filter((event) => event.type === 'change.lifecycle.transitioned')
      .map((event) => event.data.observation as Record<string, unknown> | undefined)
      .filter(
        (item): item is Record<string, unknown> =>
          !!item && item.requestId === requestId && item.proposalDigest === proposalHash,
      );
    const boundCodeArts =
      (currentRequest && wait?.presentationHost === 'codearts') ||
      observations.some((item) => item.presentationHost === 'codearts');
    if (boundCodeArts && currentRequest) view.presentationHost = 'codearts';
    const codearts = input.presentationHost === 'codearts' || boundCodeArts;
    let materialization: NonNullable<LifecycleHumanDecisionView['presentation']>['codearts'];
    if (!currentRequest && !observations.some((item) => item.kind === 'shape-proposed'))
      return view;
    view.runParticipation = currentRequest
      ? 'waiting'
      : observations.some((item) => item.kind === 'shape-approved')
        ? 'adopted'
        : 'none';
    const phase = 'shape' as const;
    const decisionKind = 'specification-shape' as const;
    Object.assign(view, {
      phase,
      decisionKind,
      authorityScope: 'planning-change',
      status: currentRequest ? 'pending' : 'superseded',
    });
    const approvalPhase = 'design';

    const approval = await this.ports.planning.status(
      lifecycle.identity.changeId,
      approvalPhase,
      state.runId,
    );
    const root = state.trigger?.facts.specificationRoot as
      | { storeId?: string; repositoryId?: string }
      | undefined;
    if (
      !approval ||
      !root ||
      approval.snapshot.specificationRoot.storeId !== root.storeId ||
      approval.snapshot.specificationRoot.repositoryId !== root.repositoryId
    )
      return { ...view, status: 'not-found' };
    const same =
      approval.decisionRequest.requestId === requestId &&
      approval.decisionRequest.proposalHash === proposalHash;
    const historical = approval.decisionHistory?.find(
      (entry) => entry.requestId === requestId && entry.proposalHash === proposalHash,
    );
    if (!same && !historical) return { ...view, status: 'not-found' };
    const decision = same ? approval.decision : (historical?.decision ?? null);
    let planningReview;
    // Ordinary replies already carry the displayed proposal. The guarded transition
    // validates it once. CodeArts also needs its live materialization receipt.
    if (
      same &&
      currentRequest &&
      !decision &&
      (purpose === 'present' || (purpose === 'submit' && codearts))
    ) {
      try {
        planningReview = presentPlanningReview(
          phase,
          approval.snapshot.artifacts,
          await this.ports.planning.reviewDocuments(approval.snapshot),
          undefined,
          codearts ? 'codearts' : undefined,
        );
      } catch (error) {
        return {
          ...view,
          status: 'unavailable',
          decision,
          reviewUnavailable:
            error instanceof Error
              ? error.message
              : 'Current planning review documents are unavailable',
        };
      }
      review.push(...planningReview.review);
      const scope = lifecycle.scope;
      if (scope) {
        review.push(
          'Shape isolation: ' + scope.intent.isolation,
          ...(lifecycle.tasks ?? []).flatMap((task) => [
            task.taskId + ' ' + task.title,
            ...task.acceptanceCriteria
              .filter((criterion) => criterion.text !== task.title)
              .map((criterion) => 'Acceptance: ' + criterion.text),
          ]),
          ...(scope.requireIndependentReview ? ['Independent Verify runner required.'] : []),
          ...scope.constraints,
          ...scope.binding.repositories.map(
            (repo) =>
              repo.repositoryId +
              ' @ ' +
              repo.branch +
              ' ' +
              repo.head +
              ' — ' +
              (scope.repositories.find((item) => item.repositoryId === repo.repositoryId)?.role ??
                'reference'),
          ),
        );
      }
      const documents = planningReview.materials.documents;
      const language =
        input.language ??
        (documents.some((file) => /[\u3400-\u9fff]/u.test(file.summary)) ? 'zh' : 'en');
      messageMarkdown = planningMessageMarkdown(planningReview, {
        phase: phase,
        ...(scope ? { scopeReview: review.slice(planningReview.review.length) } : {}),
        changeId: view.changeId,
        language,
        codearts,
        isolationOnly: !!decision,
        choices: approval.decisionRequest.options,
      });
      if (boundCodeArts && this.ports.workspaceRoot && documents.length) {
        const documentDigest = planningDocumentDigest(documents);
        materialization = {
          documentDigest,
          status: currentPresentationState(events, {
            runId: input.runId,
            requestId,
            proposalHash,
            documentDigest,
          }),
          presentArgv: [
            'repoctopus',
            'run',
            'present',
            '--run',
            input.runId,
            '--request-id',
            requestId,
            '--proposal-hash',
            proposalHash,
            '--json',
          ],
        };
        editorArgv = [
          process.platform === 'win32' ? 'codearts-agent.cmd' : 'codearts-agent',
          '--new-window',
          this.ports.workspaceRoot,
          ...documents.map((file) => file.absolutePath),
        ];
      }
    }
    Object.assign(view, {
      status: !same
        ? 'superseded'
        : decision
          ? 'accepted'
          : currentRequest
            ? 'pending'
            : 'superseded',
      decision,
      recordedViaRunId: decision?.recordedViaRunId ?? null,
      materials: same
        ? {
            request: approval.decisionRequest,
            ...(lifecycle.scope ? { scope: lifecycle.scope } : {}),
            ...planningReview?.materials,
            specificationRoot: approval.snapshot.specificationRoot,
          }
        : { historical: true },
      choices: same ? approval.decisionRequest.options : [],
      selectedIsolation: lifecycle.workspaceIntent?.isolation ?? null,
    });
    view.requiresSubmission = view.status === 'pending';
    if (view.requiresSubmission) {
      const presentation = presentLifecycleDecision(
        decisionKind,
        view.choices,
        view.status === 'accepted',
      );
      view.presentation = {
        ...presentation,
        choiceArgv: decisionChoiceArgv(
          { runId: input.runId, phase, decisionKind, requestId, proposalHash },
          presentation,
        ).filter(
          (option) =>
            option.decision !== 'approve' ||
            !materialization ||
            materialization.status === 'opened',
        ),
        review,
        ...(messageMarkdown ? { messageMarkdown } : {}),
        ...(editorArgv ? { editorArgv } : {}),
        ...(materialization ? { codearts: materialization } : {}),
      };
      view.responseTemplate = {
        apiVersion: 'repoctopus/v1alpha1',
        kind: 'LifecycleHumanDecisionResponse',
        runId: input.runId,
        phase,
        decisionKind,
        requestId,
        proposalHash,
        decision: null,
        interaction: { channel: null, authorization: null, reference: null },
      };
    }
    return view;
  }

  async preparePlanningAsk(
    runId: string,
    wait: HumanDecisionWaitCondition,
    recovery: WorkExecutionRecovery,
  ): Promise<WorkExecutionRecovery> {
    if (
      recovery.continuation !== 'ask' ||
      wait.presentationHost === 'other' ||
      !/^shape-approval:/u.test(wait.waitId)
    )
      return recovery;
    const input = { runId, requestId: wait.requestId, proposalHash: wait.proposalDigest };
    const retryArgv = [
      'repoctopus',
      'run',
      'present',
      '--run',
      runId,
      '--request-id',
      wait.requestId,
      '--proposal-hash',
      wait.proposalDigest,
      '--json',
    ];
    const held = (retryEditor: boolean): WorkExecutionRecovery => ({
      schemaVersion: 2,
      workId: recovery.workId,
      attempt: recovery.attempt,
      checkEpoch: recovery.checkEpoch,
      continuation: 'wait',
      reason: 'planning-presentation-required',
      planningPresentation: {
        ...(retryEditor ? { retryArgv } : {}),
        terminalArgv: decisionCommands(runId).terminal,
      },
    });
    try {
      const view = await this.read(input);
      if (!view.currentRequest) return held(false);
      const display = view.presentation?.codearts;
      if (!display)
        return view.presentationHost === 'codearts' || wait.presentationHost === 'codearts'
          ? held(true)
          : recovery;
      let status = display.status;
      if (status === 'pending') {
        // A lost acknowledgement is resolved from the durable launch intent.
        const shown = await this.present(input, 'automatic').catch(() => this.read(input));
        if (!shown.currentRequest || !shown.presentation?.codearts) return held(false);
        status = shown.presentation.codearts.status;
      }
      return status === 'opened' ? recovery : held(status !== 'opening');
    } catch {
      return held(false);
    }
  }

  async present(
    input: ReadLifecycleDecisionInput,
    mode: PlanningPresentationMode = 'editor',
  ): Promise<LifecycleHumanDecisionView> {
    if (!input.requestId || !input.proposalHash)
      throw new Error('CodeArts presentation requires the exact request and proposal hash.');
    const view = await this.read(input);
    const receipt = view.presentation?.codearts;
    const argv = view.presentation?.editorArgv;
    const { workspaceRoot, openCodeArtsReview, store } = this.ports;
    if (
      !view.currentRequest ||
      !view.requiresSubmission ||
      !receipt ||
      !argv ||
      !workspaceRoot ||
      !openCodeArtsReview ||
      !store.commitGuarded
    )
      throw new Error(
        'No current CodeArts planning review for this request. Read the current decision.',
      );
    await presentCodeArtsFiles(
      { commitGuarded: store.commitGuarded.bind(store) },
      {
        runId: input.runId,
        requestId: input.requestId,
        proposalHash: input.proposalHash,
        documentDigest: receipt.documentDigest,
      },
      () => {
        if (mode !== 'terminal') return openCodeArtsReview(workspaceRoot, argv.slice(3));
        if (!this.ports.showTerminalReview)
          throw new Error('The interactive terminal is unavailable');
        return this.ports.showTerminalReview(
          (view.materials as { documents: PlanningReviewDocument[] }).documents,
        );
      },
      mode,
    );
    return this.read(input);
  }

  async submit(input: {
    runId: string;
    response: unknown;
    actor: SpecificationApprovalActor;
  }): Promise<LifecycleHumanDecisionView> {
    const response = parseLifecycleHumanDecisionResponse(input.response);
    if (response.runId !== input.runId)
      throw new Error('Human Decision response belongs to a different Run');
    return this.submitExisting(
      {
        runId: input.runId,
        actor: input.actor,
        response: {
          apiVersion: 'repoctopus/v1alpha1',
          kind: 'HumanDecisionResponse',
          requestId: response.requestId,
          proposalHash: response.proposalHash,
          decision: response.decision,
          ...(response.comment ? { comment: response.comment } : {}),
        },
        ...(response.isolation ? { isolation: response.isolation } : {}),
        interaction: decisionInteraction(response),
      },
      response,
    );
  }

  async submitExisting(
    input: ApplyLifecycleDecisionInput,
    assertions?: LifecycleHumanDecisionResponse,
  ): Promise<LifecycleHumanDecisionView> {
    if (!input.actor.authenticated || !input.actor.actorId.trim())
      throw new Error('Human Decision requires a trusted local actor');
    const view = await this.read(
      {
        runId: input.runId,
        requestId: input.response.requestId,
        proposalHash: input.response.proposalHash,
      },
      input.response.decision === 'approve' ? 'submit' : 'decline',
    );
    if (
      assertions &&
      (assertions.phase !== view.phase || assertions.decisionKind !== view.decisionKind)
    )
      throw new Error('Human Decision does not match the original phase and kind');
    if (view.status === 'unavailable')
      throw Object.assign(new Error(view.reviewUnavailable), { code: 'runtime.shape-changed' });
    const display = view.presentation?.codearts;
    if (
      input.response.decision === 'approve' &&
      view.currentRequest &&
      view.requiresSubmission &&
      display &&
      display.status !== 'opened'
    ) {
      throw new Error(
        `CodeArts must open the current planning documents before approval. Run ${JSON.stringify(display.presentArgv)} then collect the actual choice. If the IDE cannot open them, use interactive run decide to read the full documents.`,
      );
    }
    if (view.status === 'accepted' && view.decision) {
      if (view.decision.decision !== input.response.decision)
        throw new Error('Human Decision conflicts with the original choice');
      return view;
    }
    if (
      view.status !== 'pending' ||
      !view.currentRequest ||
      !view.decisionKind ||
      !view.choices.includes(input.response.decision)
    )
      throw new Error(
        'Human Decision request is stale, superseded, or not attributable to this Run',
      );
    if (input.isolation !== undefined) throw new Error('Isolation is fixed by Shape');
    await this.ports.apply(input);
    return this.read({
      runId: input.runId,
      requestId: input.response.requestId,
      proposalHash: input.response.proposalHash,
    });
  }
}
