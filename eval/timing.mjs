export const phases = ['Start', 'Shape', 'Approve', 'Build', 'Verify', 'Archive'];
export const dimensions = [
  'wallMs',
  'cliMs',
  'gitMs',
  'openspecMs',
  'childMs',
  'externalGitMs',
  'nodeCheckMs',
  'gapMs',
  'git',
  'openspec',
];

// Attribute the fixture commands preceding each CLI to the phase it completes.
// Ignore project setup and the idempotent archive replay.
export function phaseTimes(commands, trace) {
  const cli = (c) => /(?:^|[\\/])repoctopus\.js$/.test(c.argv[0]) && c.argv[1] === 'run';
  const start = commands.findIndex((c) => cli(c) && c.argv[2] === 'start');
  const first = trace.findIndex((c) => c.command === 'start');
  if (start < 0 || first < 0) return null;
  const result = [];
  const time = (c) => (typeof c.startedAt === 'number' ? c.startedAt : Date.parse(c.startedAt));
  let previous = time(commands[start]),
    externalGitMs = 0,
    nodeCheckMs = 0;
  for (const c of commands.slice(start)) {
    if (!cli(c)) {
      if (c.command === 'git') externalGitMs += c.elapsedMs;
      else if (c.argv[0] === '-e') nodeCheckMs += c.elapsedMs;
      else return null;
      continue;
    }
    const t = trace[first + result.length];
    if (!t || t.command !== c.argv[2]) return null;
    const end = time(c) + c.elapsedMs;
    const wallMs = end - previous;
    const row = {
      phase: phases[result.length],
      wallMs,
      cliMs: c.elapsedMs,
      gitMs: t.gitMs,
      openspecMs: t.openspecMs,
      childMs: t.childMs,
      externalGitMs,
      nodeCheckMs,
      gapMs: wallMs - c.elapsedMs - externalGitMs - nodeCheckMs,
      git: t.git,
      openspec: t.openspec,
    };
    if (dimensions.some((k) => !Number.isFinite(row[k]) || row[k] < 0)) return null;
    result.push(row);
    if (t.command === 'archive') return result.length === phases.length ? result : null;
    previous = end;
    externalGitMs = nodeCheckMs = 0;
  }
  return null;
}

// Rotate the first package by round within each scenario (AB/BA or ABC/BCA/CAB).
export function pairedJobs(jobs, width, three = false) {
  const order = three ? ['baseline', 'previous', 'candidate'] : ['baseline', 'candidate'];
  return jobs.flatMap((job, i) =>
    order.map((_, j) => ({ ...job, side: order[(Math.floor(i / width) + j) % order.length] })),
  );
}
