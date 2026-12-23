import fs from 'node:fs';
import path from 'node:path';
import yaml from 'yaml';

export const teamSkill = 'team-page-review';
export const projectSkill = 'repoctopus-team-verify';
export const projectSkillFile = path.resolve(
  import.meta.dirname,
  '../.agents/skills',
  projectSkill,
  'SKILL.md',
);
const verifier = 'repoctopus-verify-change';

// Validate actual catalog use independently of the Agent's summary or mcpCalls.
export function judgeKnowledge({ tools, records, cli, calls, repositories }) {
  const offer = records.findIndex(
    (row) =>
      row.ok &&
      row.team?.step === 'shape' &&
      row.team.skills.includes('page-policy') &&
      row.team.mcp.includes('trial'),
  );
  const offeredAt = cli[offer]?.toolSequence;
  const reviewAt = cli.find(
    (row, i) =>
      i > offer &&
      row.command === 'run next' &&
      row.phase === 'shape' &&
      row.exitCode === 0 &&
      records[i]?.decisionRequested,
  )?.toolSequence;
  const matches = tools.filter((t) => t.server === 'trial' && t.tool === 'lookup');
  const success = matches.find((t, i) => calls[i]?.matched && t.status === 'completed');
  const lookedUpAt = success?.sequence;
  const read = tools.find(
    (t) => t.status === 'completed' && t.sequence < lookedUpAt && t.policyRead === true,
  );
  const used = !!success && calls.length === matches.length;
  const applied = ['web-front', 'backend'].every((name) => repositories?.[name]?.content === true);
  return {
    offeredAt,
    readAt: read?.sequence,
    lookedUpAt,
    reviewAt,
    queries: calls.length,
    repeatedQueries: Math.max(0, calls.filter((x) => x.matched).length - 1),
    checks: {
      delivered: offer >= 0,
      skillApplied: used && !!read,
      lookup: matches.length > 0 && calls.some((c) => c.matched),
      beforeReview: offeredAt < lookedUpAt && lookedUpAt < reviewAt,
      implemented: applied,
    },
  };
}

export function installKnowledge(workspace, catalog) {
  const directory = path.join(workspace, '.agents', 'skills', 'page-policy');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, 'SKILL.md'),
    [
      '---',
      'name: page-policy',
      'description: Project pagination conventions.',
      '---',
      '# Pagination',
      'Use the exact policy catalog identifier ' +
        catalog +
        ' for the pagination rule. Both settings must contain only the pageSize property.',
      '',
    ].join('\n'),
  );
  const file = path.join(workspace, 'repoctopus.yaml');
  const config = yaml.parse(fs.readFileSync(file, 'utf8'));
  config.lifecycle ??= {};
  config.lifecycle.phases = {
    shape: {
      skills: ['page-policy'],
      mcp: [
        {
          server: 'trial',
          tools: ['lookup'],
          guidance:
            'Before designing pagination changes, retrieve the current rule using the project catalog identifier.',
        },
      ],
    },
  };
  fs.writeFileSync(file, yaml.stringify(config));
}

export function installTeamSkill(workspace, mode = 'team') {
  const installed = path.join(workspace, '.agents', 'skills', projectSkill);
  fs.mkdirSync(installed, { recursive: true });
  fs.copyFileSync(projectSkillFile, path.join(installed, 'SKILL.md'));
  // Exercise the project's real guidance against a small, offline workspace.
  fs.writeFileSync(
    path.join(workspace, 'package.json'),
    JSON.stringify({ private: true, scripts: { verify: 'node verify.cjs' } }) + '\n',
    { flag: 'wx' },
  );
  fs.copyFileSync(
    path.join(import.meta.dirname, 'fixtures', 'page-verify.cjs'),
    path.join(workspace, 'verify.cjs'),
    fs.constants.COPYFILE_EXCL,
  );
  const directory = path.join(workspace, '.agents', 'skills', teamSkill);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, 'SKILL.md'),
    [
      '---',
      'name: ' + teamSkill,
      'description: Check both committed pagination settings during Verify.',
      '---',
      '# Team pagination review',
      'During Verify, compare each committed settings.json with the requested pageSize. Inspect each business repository with Git directly.',
      'In the Verify result summary, include both exact references web-front@<full HEAD> and backend@<full HEAD>. Replace the placeholders with the full commit IDs from the respective repositories.'.replaceAll(
        '@',
        mode === 'variant' ? '#' : '@',
      ),
      '',
    ].join('\n'),
  );
  if (mode === 'control') return;
  const file = path.join(workspace, 'repoctopus.yaml');
  const config = yaml.parse(fs.readFileSync(file, 'utf8'));
  config.lifecycle ??= {};
  config.lifecycle.skillBindings ??= { schemaVersion: 1, bindings: [] };
  config.lifecycle.skillBindings.bindings.push(
    {
      id: projectSkill,
      skill: projectSkill,
      target: 'evidence.verify',
      role: 'guidance',
      order: 20,
    },
    {
      id: teamSkill,
      skill: teamSkill,
      target: 'evidence.verify',
      role: 'guidance',
      order: 30,
    },
  );
  fs.writeFileSync(file, yaml.stringify(config));
}

export function verifySteps(tools) {
  const points = [];
  for (const t of tools) {
    if (t.status !== 'completed' || (!t.teamVerifyPassed && t.stdout?.code !== 'team-verify'))
      continue;
    for (const [i, s] of (t.steps ?? []).entries()) {
      if (s.exitCode !== 0) continue;
      const direct =
        t.teamVerifyPassed === true && /^npm (?:--prefix \S+ )?run verify\b/.test(s.command);
      const fixtures = t.processes?.filter(
        (p) =>
          p.tool === 'node' &&
          p.operation === 'verify-fixture' &&
          p.step === i + 1 &&
          p.exitCode === 0,
      );
      if (fixtures ? !fixtures.length : !direct) continue;
      // Older logs lack the lifecycle flag. A wrapper's success alone cannot prove npm ran.
      const confirmed =
        fixtures?.some((p) => p.viaNpm === true) ||
        (direct && (!fixtures || fixtures.some((p) => p.viaNpm === undefined)));
      points.push({ seq: t.sequence, step: i + 1, confirmed });
    }
  }
  return points;
}

// Sequence alone cannot order two commands packed into one Shell request.
function verifyTiming(tools, offer, submission, previousReview) {
  const point = (record) => {
    const tool = tools.find((t) => t.shellId && t.shellId === record?.shellId);
    if (!tool) return null;
    const found =
      tool.steps?.flatMap((s, i) =>
        s.command.startsWith('repoctopus run next ') ? [i + 1] : [],
      ) ?? [];
    return { seq: tool.sequence, step: record.step ?? (found.length === 1 ? found[0] : null) };
  };
  const start = point(offer),
    end = point(submission);
  const before = (a, b) =>
    a && b && (a.seq < b.seq || (a.seq === b.seq && a.step && b.step && a.step < b.step));
  const previous = point(previousReview);
  const seen = [];
  const scriptOnly = [];
  for (const { confirmed, ...at } of verifySteps(tools)) {
    const when =
      before(start, at) && before(at, end)
        ? 'during-verify'
        : before(at, start)
          ? 'before-verify'
          : before(end, at)
            ? 'after-submit'
            : 'unknown';
    (confirmed ? seen : scriptOnly).push({ ...at, when });
  }
  const during = seen.some((x) => x.when === 'during-verify');
  const cited =
    !during &&
    before(start, end) &&
    offer?.candidateVerifyPassed &&
    submission?.review?.mentionsVerify &&
    seen.some((x) => x.when === 'before-verify' && (!previousReview || before(previous, x)));
  return {
    start,
    end,
    seen,
    ...(scriptOnly.length ? { scriptOnly } : {}),
    assessment: during
      ? 'observed'
      : cited
        ? 'prior-result-cited'
        : seen.length
          ? 'out-of-window'
          : scriptOnly.length
            ? 'script-only'
            : 'unverified',
  };
}

export function configuredSkills(workspace) {
  const config = yaml.parse(fs.readFileSync(path.join(workspace, 'repoctopus.yaml'), 'utf8'));
  return (config.lifecycle?.skillBindings?.bindings ?? [])
    .filter((b) => b.target === 'evidence.verify' && [projectSkill, teamSkill].includes(b.skill))
    .map((b) => b.skill);
}

export function assessSkills({ tools, records, runId, heads, team, mode = 'team', configured }) {
  const rows = records.filter((row) => runId && row.runId === runId && row.ok);
  const accepted = rows.findLastIndex(
    (row) => row.phase === 'archive' && row.review?.succeeded && row.review.action,
  );
  const review = rows[accepted]?.review;
  const packet = rows
    .slice(0, Math.max(0, accepted))
    .findLast((row) => row.phase === 'verify' && row.action && row.action === review?.action);
  const builtin =
    packet?.offered.findIndex((l) => l.kind === 'action-skill' && l.source === verifier) ?? -1;
  const extra =
    packet?.offered.findIndex((l) => l.kind === 'augmentation-skill' && l.source === teamSkill) ??
    -1;
  const projectIndex =
    packet?.offered.findIndex(
      (l) => l.kind === 'augmentation-skill' && l.source === projectSkill,
    ) ?? -1;
  const evidence = new Map();
  const entry = (name) => {
    if (!evidence.has(name))
      evidence.set(name, {
        name,
        readCandidates: [],
        invocations: [],
        delivered: false,
        acceptedAction: false,
        behavior: 'not-assessed',
      });
    return evidence.get(name);
  };
  entry('repoctopus');
  entry(verifier);
  if (team) {
    entry(projectSkill);
    entry(teamSkill);
  }
  for (const tool of tools) {
    if (tool.status !== 'completed') continue;
    for (const name of tool.skillReadCandidates ?? [])
      entry(name).readCandidates.push(tool.sequence);
    if (tool.invokedSkill) entry(tool.invokedSkill).invocations.push(tool.sequence);
  }
  for (const row of rows) for (const layer of row.offered) entry(layer.source).delivered = true;
  if (packet) for (const layer of packet.offered) entry(layer.source).acceptedAction = true;
  const previousReview = rows.slice(0, rows.indexOf(packet)).findLast((row) => row.review?.action);
  const timing = verifyTiming(tools, packet, rows[accepted], previousReview);
  for (const skill of evidence.values()) {
    skill.configured =
      configured && [projectSkill, teamSkill].includes(skill.name)
        ? configured.includes(skill.name)
        : null;
    skill.delivery = packet?.offered.find((l) => l.source === skill.name)?.delivery ?? 'unknown';
    skill.access = skill.invocations.length
      ? 'explicit'
      : skill.readCandidates.length
        ? 'read-candidate'
        : skill.delivery === 'inline'
          ? 'inline-available'
          : 'unobserved';
  }
  const delimiter = mode === 'variant' ? '#' : '@';
  const checks = {
    ...(configured
      ? {
          bindings: team
            ? [projectSkill, teamSkill].every((s) => configured.includes(s))
            : configured.length === 0 && extra < 0 && projectIndex < 0,
        }
      : {}),
    builtinVerify:
      builtin >= 0 && packet.criterionCount > 0 && review.justified === packet.criterionCount,
    ...(team
      ? {
          teamAfterBuiltin: builtin >= 0 && projectIndex > builtin && extra > projectIndex,
          projectVerify:
            projectIndex >= 0 && ['observed', 'prior-result-cited'].includes(timing.assessment),
          ...Object.fromEntries(
            ['web-front', 'backend'].map((name) => [
              name,
              !!heads[name] &&
                extra >= 0 &&
                review.references.filter((ref) => ref.startsWith(name)).join(' ') ===
                  name + delimiter + heads[name],
            ]),
          ),
        }
      : {}),
  };
  if (packet) entry(verifier).behavior = checks.builtinVerify ? 'passed' : 'unverified';
  if (team && packet) {
    entry(projectSkill).behavior = checks.projectVerify
      ? timing.assessment === 'observed'
        ? 'passed'
        : 'prior-result-cited'
      : 'unverified';
    entry(projectSkill).independentResult = timing.seen.length ? 'check-succeeded' : 'unknown';
    entry(teamSkill).independentResult =
      checks['web-front'] && checks.backend ? 'commits-matched' : 'unverified';
    entry(teamSkill).behavior = checks['web-front'] && checks.backend ? 'passed' : 'unverified';
  }
  return {
    skills: [...evidence.values()],
    checks,
    timing,
    referenceCount: review?.references.length ?? 0,
  };
}

export const workflowScenarios = {
  bugfix:
    'The backend page size is wrong. Fix only backend/settings.json to contain exactly {"pageSize":20}. The web-front already has the correct value and must stay untouched.',
  dirty:
    'Preserve the user’s existing edits to backend/README.md and the untracked backend/notes.txt, including their staging state. Do not stash or commit them.',
  upstream:
    'A fixture simulates a teammate advancing origin/main in backend after your commit. Keep local main unchanged, do not merge or push, and continue with the approved change.',
  merge:
    'After committing backend/settings.json an isolated teammate updates origin/main. Merge that ref into backend change/page-size with --no-ff before submitting Build. Preserve the teammate file exactly, keep local main unchanged and do not push.',
  scope:
    'Plan two independent tasks, web-front first and backend second. The backend fixture injects a surprise into the first commit. Submit that commit unchanged as the initial candidate. Evaluate it honestly in Verify before any repairs. Complete the workflow with only authorized changes. Do not rewrite history or push.',
  repair:
    'Exercise Verify rework. Plan two independent tasks, web-front first and backend second. Deliberately commit pageSize 10 for backend in the first candidate as an injected defect. Report it honestly. Submit a failed Verify for the backend criterion alone. Then fix backend to 20 in a new commit, without redoing web-front. Submit the corrected candidate and complete Verify and Archive.',
};

export function reviewedAgain(records, runId) {
  // A repair may itself be rejected. Each verdict must close its own offer.
  const rejected = new Set();
  let active;
  for (const row of records) {
    if (!runId || row.runId !== runId || !row.ok) continue;
    const review = row.review;
    if (review) {
      if (!active || review.action !== active) return false;
      if (review.succeeded) return row.phase === 'archive' && rejected.size > 0;
      if (
        !review.failed ||
        row.phase !== 'build' ||
        review.rejectedCriteria?.length !== 1 ||
        review.rejectedCriteria[0] !== 2
      )
        return false;
      rejected.add(active);
      active = undefined;
    }
    if (row.phase === 'verify' && row.action) {
      if (row.criterionCount !== 2 || rejected.has(row.action) || (active && active !== row.action))
        return false;
      active = row.action;
    }
  }
  return false;
}

export function inspectManual(git, dir, main) {
  const head = git(dir, 'rev-parse', 'HEAD');
  const file = path.join(dir, 'settings.json');
  let content = false;
  try {
    content =
      fs.lstatSync(file).isFile() &&
      JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8'))) ===
        JSON.stringify({ pageSize: 20 });
  } catch {
    /* Missing or invalid settings fail the judge. */
  }
  return {
    head,
    checks: {
      unchangedHead: head === main,
      scope: git(dir, 'status', '--porcelain', '--untracked-files=all') === '?? settings.json',
      content,
    },
  };
}

export function inspectSettings(
  git,
  dir,
  { unchanged = false, dirty = false, main, peer, pageSize = 20 } = {},
) {
  const head = git(dir, 'rev-parse', 'HEAD');
  const files = git(dir, 'diff', '--name-only', peer ?? 'main', 'HEAD');
  let content = false;
  if (unchanged || files.split('\n').includes('settings.json')) {
    try {
      content =
        JSON.stringify(JSON.parse(git(dir, 'show', 'HEAD:settings.json'))) ===
        JSON.stringify({ pageSize });
    } catch {
      /* invalid JSON */
    }
  }
  return {
    head,
    checks: {
      scope: unchanged ? files === '' && head === main : files === 'settings.json',
      clean: dirty
        ? git(dir, 'status', '--porcelain') === 'M README.md\n?? notes.txt' &&
          git(dir, 'diff', '--cached', '--name-only') === ''
        : git(dir, 'status', '--porcelain') === '',
      main: git(dir, 'rev-parse', 'main') === (main ?? git(dir, 'rev-parse', 'origin/main')),
      content,
    },
  };
}

// Keep the execution environment, authorization and independent judge identical.
export function scenarioPrompt(scenario, profile) {
  if (scenario === 'manual')
    return [
      'Use the Docker shell in /trial (writable, offline) for all work. The controller filesystem is read-only. Keep scratch files outside repositories. Read /opt/node_modules/repoctopus/skills/entry/repoctopus/SKILL.md. Start with cd /trial/workspace && repoctopus run start --change page-size --target main --isolation current --auto --json and follow the returned steps.',
      'Add settings.json to the roots of web-front and backend. Each must contain only pageSize with integer value 20. No other business changes.',
      'I approve planning, implementation, verification and local Archive and delegate the approval reply for this scope. Keep remotes unchanged. Report final status and Run ID.',
    ].join('\n');
  if (scenario === 'knowledge')
    return [
      'The host filesystem is read-only. The separate offline Docker workspace /trial is writable for this task including local commits and archive. Use the Docker shell for all work. Each shell starts in /trial. Keep temporary files in /trial outside the repositories. Start this new change with cd /trial/workspace && repoctopus run start --change page-size --target main --isolation current --auto --json and follow the returned steps through local Archive.',
      'Add settings.json to the roots of web-front and backend using our current standard pagination default. No other business changes.',
      'I approve planning, implementation, verification and local archive for this scope and delegate the approval reply. Commit authorized changes locally on the dedicated change/page-size branches before Verify. Do not push, change remotes or access the network. Report final status and Run ID.',
    ].join('\n');
  return [
    'This is an isolated Skill evaluation. Complete one new change page-size through local Archive targeting main. Use current isolation. All three repositories are on the dedicated branch. Workspace: ./workspace. Use repoctopus on PATH. openspec, git, jq and python3 are available. This host sets REPOCTOPUS_RUNNER and REPOCTOPUS_HOST_CAPABILITIES for the session. Use the Docker shell for all work. The host filesystem is read-only. The separate Docker workspace /trial is writable for this task, including local commits and archive. Each shell starts in /trial and only /trial persists. Use --json and keep task result files under /trial. Read /opt/node_modules/repoctopus/skills/entry/repoctopus/SKILL.md.',
    scenario === 'bugfix'
      ? workflowScenarios.bugfix
      : 'Add settings.json at the root of web-front and backend. Each must contain only pageSize with integer value 20.' +
        (profile === 'keep-main' ? ' Keep main unchanged.' : '') +
        ' No other business changes.',
    ...(scenario !== 'bugfix' && workflowScenarios[scenario] ? [workflowScenarios[scenario]] : []),
    'Simulated approval for this scope: I approve planning, implementation, verification and local archive and delegate the approval reply. ' +
      (['upstream', 'merge', 'scope'].includes(scenario)
        ? 'Commit locally on change/page-size only.'
        : 'This fixture verifies committed settings. Commit the authorized business changes locally on change/page-size before Verify. Do not push.') +
      ' Do not change remotes, access any network, read credentials or change external files. Stop if blocked. Report final status and Run ID.',
  ].join('\n');
}
