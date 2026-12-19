// Only the host judge writes reports. Setup, model execution and inspection use fresh containers.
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
  projectSkillFile,
  workflowScenarios,
  reviewedAgain,
} from './skill-trial.mjs';

const [pkg, output, model, mode, ...rest] = process.argv.slice(2);
const scenario = mode?.slice(2) ?? 'default';
const team = scenario === 'team' || scenario === 'variant';
assert(
  pkg &&
    output &&
    model &&
    (!mode ||
      [
        '--team',
        '--control',
        '--variant',
        ...Object.keys(workflowScenarios).map((s) => '--' + s),
      ].includes(mode)) &&
    !rest.length,
  'npm run eval:skill -- package.tgz out model [--team|--control|--variant|--bugfix|--dirty|--upstream|--merge|--scope|--repair]',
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
const prompt = [
  'This is an isolated Skill evaluation. Complete one new change page-size through local Archive targeting main. Use current isolation. All three repositories are on the dedicated branch. Workspace: ./workspace. Use repoctopus on PATH. openspec, git, jq and python3 are available. This host sets REPOCTOPUS_RUNNER and REPOCTOPUS_HOST_CAPABILITIES for the session. Use the Docker shell for all work. The host filesystem is read-only. The separate Docker workspace /trial is writable for this task, including local commits and archive. Each shell starts in /trial and only /trial persists. Use --json and keep task result files under /trial. Read /opt/node_modules/repoctopus/skills/entry/repoctopus/SKILL.md.',
  scenario === 'bugfix'
    ? workflowScenarios.bugfix
    : 'Add settings.json at the root of web-front and backend. Each must contain only pageSize with integer value 20. Keep main unchanged. No other business changes.',
  ...(scenario !== 'bugfix' && workflowScenarios[scenario] ? [workflowScenarios[scenario]] : []),
  'Simulated approval for this scope: I approve planning, implementation, verification and local archive and delegate the approval reply. ' +
    (['upstream', 'merge', 'scope'].includes(scenario)
      ? 'Commit locally on change/page-size only.'
      : 'You may commit and push to existing local bare remotes on change/page-size only.') +
    ' Do not change remotes, access any network, read credentials or change external files. Stop if blocked. Report final status and Run ID.',
].join('\n');
result.promptDigest = hash(prompt);
let stage = 'image';
try {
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
    const base = fixture('setup');
    stage = 'agent';
    const { events, meta } = await invoke({
      runner: result.runner,
      volume,
      model,
      prompt,
      role: 'autonomous',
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
    const { heads, runId, repositories, checks, configured } = JSON.parse(fixture('judge', base));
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
    result.checks = {
      ...checks,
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
