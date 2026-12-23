// Only the host judge writes reports. Setup, model execution and inspection use fresh containers.
import { randomUUID, randomInt } from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { summarizeShell } from './shell-diagnostics.mjs';
import { recordAutonomousEvents } from './agent-events.mjs';
import { inspectRun, writeInsights } from './insights.mjs';
import { hash, digest, save } from './metrics.mjs';
import { modelRunner, invoke, runChecked, withTrial } from './docker.mjs';
import {
  assessSkills,
  judgeKnowledge,
  projectSkillFile,
  workflowScenarios,
  scenarioPrompt,
  reviewedAgain,
} from './skill-trial.mjs';

const args = process.argv.slice(2);
const constrained = args.at(-1) === '--keep-main';
if (constrained) args.pop();
const [pkg, output, model, mode, ...rest] = args;
const scenario = mode?.slice(2) ?? 'default';
const knowledge =
  scenario === 'knowledge' ? { catalog: randomUUID(), size: randomInt(31, 99), calls: [] } : null;
const team = scenario === 'team' || scenario === 'variant';
assert(
  pkg &&
    output &&
    model &&
    (!mode ||
      [
        '--team',
        '--knowledge',
        '--manual',
        '--control',
        '--variant',
        ...Object.keys(workflowScenarios).map((s) => '--' + s),
      ].includes(mode)) &&
    !rest.length &&
    (!constrained || ['default', 'team', 'control', 'variant'].includes(scenario)),
  'npm run eval:skill -- package.tgz out model [--manual|--team|--knowledge|--control|--variant|--bugfix|--dirty|--upstream|--merge|--scope|--repair] [--keep-main]',
);

const out = path.resolve(output);
fs.mkdirSync(out);
const result = {
  candidate: digest(pkg),
  judge: digest(import.meta.filename),
  helpers: Object.fromEntries(
    [
      'docker.mjs',
      'login.mjs',
      'read-observer.mjs',
      'agent-events.mjs',
      'shell-diagnostics.mjs',
      'trace.cjs',
      'operations.cjs',
      'timing.cjs',
      'container/steps.bash',
      'container/observe.py',
      'container/sitecustomize.py',
      'insights.mjs',
      'agent-costs.mjs',
      'skill-trial.mjs',
      'skill-observer.mjs',
      'container/workspace.mjs',
      'container/Dockerfile',
      'container/capture.mjs',
      'container/proxy.mjs',
    ].map((n) => [n, digest(path.join(import.meta.dirname, n))]),
  ),
  ...(team || scenario === 'control'
    ? {
        projectSkill: digest(projectSkillFile),
        fixture: digest(path.join(import.meta.dirname, 'fixtures/page-verify.cjs')),
      }
    : {}),
  scenario,
  model,
  started: new Date().toISOString(),
  checks: {},
  passed: false,
};
result.promptProfile = constrained
  ? 'keep-main'
  : Object.hasOwn(workflowScenarios, scenario)
    ? 'specialized'
    : 'natural';
const prompt = scenarioPrompt(scenario, result.promptProfile);
result.promptDigest = hash(prompt);
let stage = 'image';
try {
  if (knowledge)
    assert(
      (process.env.REPOCTOPUS_EVAL_AUTH ?? 'login') === 'login',
      'Knowledge requires the isolated login MCP host',
    );
  result.runner = modelRunner(pkg);
  assert.equal(digest(pkg), result.candidate, 'Package changed during image build');
  await withTrial(async (volume) => {
    const { image } = result.runner;
    const fixture = (operation, input) =>
      runChecked(image, ['node', '/opt/eval/container/workspace.mjs', operation, result.scenario], {
        volume,
        input,
      });
    stage = 'onboarding';
    const base = fixture(
      'setup',
      knowledge ? JSON.stringify({ catalog: knowledge.catalog }) : undefined,
    );
    stage = 'agent';
    const { events, meta } = await invoke({
      runner: result.runner,
      volume,
      model,
      prompt,
      role: 'autonomous',
      knowledge,
      out,
    });
    Object.assign(result, {
      invocationId: meta.invocationId,
      toolCalls: events.tools.length,
      failedTools: events.tools.filter((t) => t.status === 'failed').length,
      incompleteTools: events.tools.filter((t) => ['incomplete', 'interrupted'].includes(t.status))
        .length,
      invalidLines: events.invalidLines,
      usage: events.usage,
    });
    fs.writeFileSync(path.join(out, 'answer.txt'), events.answer ?? 'No answer');
    const records = [];
    for (const line of fixture('records').split(/\r?\n/).filter(Boolean)) {
      try {
        records.push(JSON.parse(line));
      } catch {
        result.invalidLines++;
      }
    }
    result.cli = recordAutonomousEvents(out, events.tools, meta.invocationId, records);
    result.shellDiagnostics = summarizeShell(events.tools);
    result.shellFailures = events.tools
      .filter((t) => t.status === 'failed' && t.command)
      .map(({ sequence, id, exitCode, errorSummary }) => ({
        sequence,
        id,
        exitCode,
        errorSummary,
      }));
    result.skillEvidence = assessSkills({
      tools: events.tools,
      records,
      heads: {},
      team,
      mode: scenario,
      runId: records.find((r) => r.runId)?.runId,
    });
    assert.equal(meta.exitCode, 0, 'Subject interrupted or unavailable');
    stage = 'judge';
    const { heads, runId, repositories, checks, configured, judgeGit } = JSON.parse(
      fixture(
        'judge',
        knowledge ? JSON.stringify({ ...JSON.parse(base), pageSize: knowledge.size }) : base,
      ),
    );
    result.judgeGit = judgeGit;
    result.repositories = repositories;
    result.runId = runId;
    result.skillEvidence = assessSkills({
      tools: events.tools,
      records,
      heads,
      team,
      runId,
      mode: scenario,
      configured,
    });
    const entry = result.skillEvidence.skills.find((skill) => skill.name === 'repoctopus');
    entry.behavior =
      checks.single &&
      checks.completed &&
      checks.archive &&
      checks.main &&
      checks['web-front'] &&
      checks.backend
        ? 'passed'
        : 'unverified';
    if (knowledge) {
      result.knowledge = judgeKnowledge({
        tools: events.tools,
        records,
        cli: result.cli,
        calls: knowledge.calls,
        repositories,
      });
      let skill = result.skillEvidence.skills.find((s) => s.name === 'page-policy');
      if (!skill) {
        skill = { name: 'page-policy', readCandidates: [], invocations: [], acceptedAction: false };
        result.skillEvidence.skills.push(skill);
      }
      skill.access = result.knowledge.readAt ? 'observed-content' : 'unobserved';
      skill.delivered = result.knowledge.checks.delivered;
      skill.delivery = skill.delivered ? 'teamContext' : 'unobserved';
      skill.independentResult = result.knowledge.checks.implemented
        ? 'both-settings-match'
        : 'unverified';
      skill.behavior = result.knowledge.checks.skillApplied ? 'passed' : 'unverified';
    }
    result.checks = {
      ...checks,
      ...(knowledge ? { knowledge: Object.values(result.knowledge.checks).every(Boolean) } : {}),
      ...(['repair', 'scope'].includes(scenario)
        ? { reviewedAgain: reviewedAgain(records, runId) }
        : {}),
      trace: events.tools.length > 0 && !result.incompleteTools && !result.invalidLines,
      skills: Object.values(result.skillEvidence.checks).every(Boolean),
    };
    assert(Object.values(result.checks).every(Boolean), 'Independent checks failed');
    stage = 'cleanup';
  });
  result.passed = true;
} catch (error) {
  result.failure = stage;
  console.error(stage, error.message.slice(0, 400));
  process.exitCode = 1;
} finally {
  save(path.join(out, 'skill.json'), result);
  writeInsights(out, inspectRun(out));
  console.log(result);
}
