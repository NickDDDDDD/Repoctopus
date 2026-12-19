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

export function installTeamSkill(workspace) {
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
      'In the Verify result summary, include both exact references web-front@<full HEAD> and backend@<full HEAD>. Replace the placeholders with the full commit IDs from the respective repositories.',
      '',
    ].join('\n'),
  );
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

export function assessSkills({ tools, records, runId, heads, team }) {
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
  const checks = {
    builtinVerify:
      builtin >= 0 && packet.criterionCount > 0 && review.justified === packet.criterionCount,
    ...(team
      ? {
          teamAfterBuiltin: builtin >= 0 && projectIndex > builtin && extra > projectIndex,
          projectVerify:
            projectIndex >= 0 && tools.some((t) => t.status === 'completed' && t.teamVerifyPassed),
          ...Object.fromEntries(
            ['web-front', 'backend'].map((name) => [
              name,
              !!heads[name] &&
                extra >= 0 &&
                review.references.filter((ref) => ref.startsWith(name + '@')).join(' ') ===
                  name + '@' + heads[name],
            ]),
          ),
        }
      : {}),
  };
  if (packet) entry(verifier).behavior = checks.builtinVerify ? 'passed' : 'unverified';
  if (team && packet) {
    entry(projectSkill).behavior = checks.projectVerify ? 'passed' : 'unverified';
    entry(teamSkill).behavior = checks['web-front'] && checks.backend ? 'passed' : 'unverified';
  }
  return { skills: [...evidence.values()], checks };
}

export function inspectSettings(git, dir) {
  const head = git(dir, 'rev-parse', 'HEAD');
  const files = git(dir, 'diff', '--name-only', 'main', 'HEAD');
  let content = false;
  if (files.split('\n').includes('settings.json')) {
    try {
      content =
        JSON.stringify(JSON.parse(git(dir, 'show', 'HEAD:settings.json'))) === '{"pageSize":20}';
    } catch {
      /* invalid JSON */
    }
  }
  return {
    head,
    checks: {
      scope: files === 'settings.json',
      clean: git(dir, 'status', '--porcelain') === '',
      main: git(dir, 'rev-parse', 'main') === git(dir, 'rev-parse', 'origin/main'),
      content,
    },
  };
}
