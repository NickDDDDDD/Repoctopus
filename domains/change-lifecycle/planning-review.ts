import { pathToFileURL } from 'node:url';
import type { OpenClarification } from './open-clarification.js';
import type { PlanningArtifactSnapshot, PlanningReviewDocument } from '../specification/types.js';

export interface OpenReviewReference {
  documentBaseline?: Pick<PlanningReviewDocument, 'path' | 'digest'>[];
  clarification?: OpenClarification;
}

function documentLink(document: PlanningReviewDocument, codearts = false): string {
  const path = document.absolutePath.replaceAll('\\', '/');
  const href = codearts
    ? pathToFileURL(document.absolutePath, {
        windows: /^[A-Za-z]:\//u.test(path) || path.startsWith('//'),
      }).href
    : encodeURI(path);
  const target = href
    .replaceAll('#', '%23')
    .replaceAll('?', '%3F')
    .replaceAll('(', '%28')
    .replaceAll(')', '%29');
  const label = document.path.replace(/[\\[\]]/gu, '\\$&');
  return `[${label}](${target})`;
}

export function presentPlanningReview(
  phase: 'shape' | 'open' | 'design',
  artifacts: readonly PlanningArtifactSnapshot[],
  current: readonly PlanningReviewDocument[],
  open?: OpenReviewReference,
  host?: 'codearts',
) {
  const baseline =
    open?.documentBaseline &&
    new Map(open.documentBaseline.map((file) => [file.path, file.digest]));
  const documents = current.map((document) => {
    const previous = baseline?.get(document.path);
    const changeSinceOpen =
      phase !== 'design'
        ? null
        : !baseline
          ? 'unknown'
          : !previous
            ? 'added'
            : previous === document.digest
              ? 'unchanged'
              : 'changed';
    return { ...document, changeSinceOpen };
  });
  const removedSinceOpen =
    phase === 'design' && baseline
      ? [...baseline.keys()].filter((path) => !current.some((file) => file.path === path))
      : [];
  const review = documents.map((document) => {
    const change = document.changeSinceOpen
      ? ` (${document.changeSinceOpen} since approved Open)`
      : '';
    return `${document.kind}${change}: ${documentLink(document, host === 'codearts')} — ${document.summary}`;
  });
  for (const artifact of artifacts) {
    if (!documents.some((file) => file.artifactId === artifact.id))
      review.push(`${artifact.kind}: skipped by the Provider; no document.`);
  }
  for (const path of removedSinceOpen) review.push(`Removed since approved Open: ${path}`);
  const clarification = phase === 'open' ? (open?.clarification ?? null) : null;
  if (phase === 'open') {
    if (clarification?.mode === 'confirmed-answers')
      for (const { question, answer } of clarification.answers)
        review.push(`Confirmed question: ${question} Answer: ${answer}`);
    else if (clarification?.mode === 'no-questions')
      for (const { reference, finding } of clarification.facts)
        review.push(`No further question: ${reference} — ${finding}`);
    else review.push('This historical Open outcome did not record clarification evidence.');
  }
  return {
    skipped: artifacts
      .filter((artifact) => !documents.some((file) => file.artifactId === artifact.id))
      .map((artifact) => artifact.kind),
    materials: { documents, removedSinceOpen, ...(phase === 'open' ? { clarification } : {}) },
    review,
  };
}
/** The Host can forward this single block before presenting the native choices. */
export function planningMessageMarkdown(
  planning: ReturnType<typeof presentPlanningReview>,
  input: {
    phase: 'shape' | 'open' | 'design';
    scopeReview?: readonly string[];
    changeId: string;
    language: 'zh' | 'en';
    codearts: boolean;
    isolationOnly: boolean;
    choices: readonly string[];
    plannedIsolation?: string;
    hotfix?: boolean;
    strategy?: { executionMode: string; tddMode: string };
  },
): string {
  const zh = input.language === 'zh';
  const text = (value: string) => value.replace(/[\r\n]+/gu, ' ').replace(/[\\`*_[\]<>]/gu, '\\$&');
  const { documents, removedSinceOpen, clarification } = planning.materials;
  const phase = input.phase === 'shape' ? 'Shape' : input.phase === 'open' ? 'Open' : 'Design';
  const changes: Record<string, string> = {
    added: '新增',
    changed: '已变更',
    unchanged: '未变更',
    unknown: '历史基线缺失',
  };
  const lines = [
    zh
      ? `**${phase} 审批 · ${text(input.changeId)}**`
      : `**${phase} review · ${text(input.changeId)}**`,
    '',
  ];
  if (input.phase === 'shape') {
    const design = documents.find((file) => file.kind === 'design');
    if (design)
      lines.push(zh ? '**计划怎么改**' : '**Proposed approach**', '', text(design.summary), '');
  }
  for (const file of documents) {
    const change = file.changeSinceOpen;
    const status = change
      ? zh
        ? `（对照已批准的 Open：${changes[change]}）`
        : ` (${change} since approved Open)`
      : '';
    const link = documentLink(file, input.codearts);
    lines.push(
      input.phase === 'shape' && file.kind === 'design'
        ? '- ' + link
        : `- ${link}${status} — ${text(file.summary)}`,
    );
  }
  for (const kind of planning.skipped)
    lines.push(zh ? `- ${kind} 由 Provider 跳过。` : `- ${kind} was skipped by the Provider.`);
  for (const file of removedSinceOpen)
    lines.push(
      zh ? `- 自 Open 已移除：${text(file)}` : `- Removed since approved Open: ${text(file)}`,
    );
  if (input.phase === 'open') {
    lines.push('');
    if (clarification?.mode === 'confirmed-answers')
      for (const answer of clarification.answers)
        lines.push(
          zh
            ? `- 已确认：${text(answer.question)} — ${text(answer.answer)}`
            : `- Confirmed: ${text(answer.question)} — ${text(answer.answer)}`,
        );
    else if (clarification?.mode === 'no-questions')
      for (const fact of clarification.facts)
        lines.push(
          zh
            ? `- 无需追加提问：${text(fact.reference)} — ${text(fact.finding)}`
            : `- No further question: ${text(fact.reference)} — ${text(fact.finding)}`,
        );
    else
      lines.push(
        zh
          ? '此历史请求未记录澄清依据。'
          : 'This historical request did not record clarification evidence.',
      );
  }
  if (input.scopeReview) lines.push('', ...input.scopeReview.map((line) => '- ' + text(line)));
  if (input.strategy)
    lines.push(
      '',
      zh
        ? `实施策略：${input.strategy.executionMode}，${input.strategy.tddMode}。`
        : `Implementation strategy: ${input.strategy.executionMode}, ${input.strategy.tddMode}.`,
    );
  if (input.hotfix)
    lines.push(
      zh
        ? '本次使用 Hotfix。批准后进入 Build，完成根因修复与回归检查，再进入 Verify 和 Archive。'
        : 'This Run uses Hotfix. Approval starts Build, including a root-cause fix and regression check, followed by Verify and Archive.',
    );
  const nextPhase = input.phase === 'open' && !input.hotfix ? 'Design' : 'Build';
  const decisions: Record<string, string> = zh
    ? {
        approve: `批准并进入 ${nextPhase}`,
        revise: `修改后重新审阅 ${phase}`,
        reject: '拒绝并停止本审批',
      }
    : {
        approve: `Approve and continue to ${nextPhase}`,
        revise: `Request changes and review ${phase} again`,
        reject: 'Reject and stop this approval',
      };
  lines.push('');
  if (!input.isolationOnly)
    lines.push(
      zh
        ? `请选择：${input.choices.map((choice) => decisions[choice]).join('；')}。`
        : `Choose: ${input.choices.map((choice) => decisions[choice]).join('; ')}.`,
    );
  if (input.phase === 'open' && input.choices.includes('approve'))
    lines.push(
      input.plannedIsolation
        ? zh
          ? `本次隔离方式：${text(input.plannedIsolation)}。`
          : `Prepared isolation: ${text(input.plannedIsolation)}.`
        : zh
          ? '批准时请选择当前检出目录、同目录独立分支或独立工作树。'
          : 'For approval, choose the current checkout, a separate branch in this folder, or a separate worktree.',
    );
  return lines.join('\n');
}
