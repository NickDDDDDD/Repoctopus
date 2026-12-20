// Eval only. Shell response sizes are not model tokens, and CLI envelopes can be redirected.
function sum(rows, get) {
  return rows.length && rows.every((r) => Number.isFinite(get(r)))
    ? rows.reduce((n, r) => n + get(r), 0)
    : null;
}
export function agentCosts(shell, cli, phase, usage, issues) {
  const usable =
    shell.length > 0 &&
    !issues.includes('nested-unavailable') &&
    !issues.includes('partial-events');
  const attributed = usable && shell.every((t) => t.gitAttribution === 1);
  const git = [];
  const files = [],
    seenFiles = new Set(),
    probes = new Set();
  let repeats = 0;
  const readsAvailable =
    usable && shell.every((t) => t.readOutput && !t.steps?.some((s) => s.readsPartial));
  const stages = new Map();
  let current = 'setup';
  const next = {
    start: 'shape',
    shape: 'approval',
    approval: 'build',
    build: 'verify',
    verify: 'archive',
    archive: 'done',
  };
  const after = (c) => (phase(c) === 'shape' ? 'approval' : (c.phase ?? next[phase(c)]));
  for (const tool of shell) {
    const commands = cli.filter((c) => c.toolSequence === tool.sequence && phase(c));
    const commandPhase =
      commands.length === 1 ? phase(commands[0]) : commands.length ? 'mixed' : current;
    const bytes = sum([tool], (t) => t.stdout?.bytes + t.stderr?.bytes);
    const stage = stages.get(commandPhase) ?? { tools: 0, outputBytes: 0, repeatedOutputBytes: 0 };
    stages.set(commandPhase, stage);
    stage.tools++;
    for (const [k, value] of Object.entries({
      outputBytes: bytes,
      repeatedOutputBytes: tool.repeatedOutputBytes,
    }))
      stage[k] = stage[k] === null || !Number.isFinite(value) ? null : stage[k] + value;
    function add(p, origin, step) {
      const repository = p.repository ?? p.target?.split('/').at(-1) ?? null;
      // Same ref and phase is a candidate for reuse, not proof the ref is unchanged.
      const query =
        repository &&
        ['direct', 'script'].includes(origin) &&
        p.operation === 'rev-parse' &&
        p.purpose &&
        p.exitCode === 0
          ? JSON.stringify([current, repository, p.purpose])
          : undefined;
      const repeated = !!query && probes.has(query);
      if (query) probes.add(query);
      if (repeated) repeats++;
      git.push({
        repeated,
        tool: tool.sequence,
        step,
        phase: current,
        origin,
        operation: p.operation ?? 'unknown',
        repository,
        purpose: p.purpose,
      });
    }
    const steps = tool.steps ?? [];
    for (const [i, s] of steps.entries()) {
      if (s.exitCode === 0)
        for (const file of s.reads ?? []) {
          files.push({
            ...file,
            phase: current,
            tool: tool.sequence,
            step: i + 1,
            repeated: seenFiles.has(file.id),
          });
          seenFiles.add(file.id);
        }
      if (s.command.startsWith('git ') && (!attributed || s.source === 'argv'))
        add(s, 'direct', i + 1);
      for (const p of tool.processes ?? [])
        if (p.tool === 'git' && p.step === i + 1 && p.source !== 'outer')
          add(p, p.source === 'child' ? 'script' : p.source, p.step);
      for (const c of commands) if (c.step === i + 1 && c.ok) current = after(c);
    }
    for (const p of tool.processes ?? [])
      if (p.tool === 'git' && !p.step && p.source !== 'outer')
        add(p, p.source === 'child' ? 'script' : p.source, null);
    const last = commands.at(-1);
    if (last?.ok) current = after(last);
  }
  const count = (origin) => (attributed ? git.filter((g) => g.origin === origin).length : null);
  const cached = usage?.cached_input_tokens;
  const input = usage?.input_tokens;
  const valid = Number.isFinite(cached) && cached >= 0 && cached <= input;
  const output = Object.fromEntries(stages);
  const envelopes = cli.map((c) => ({
    tool: c.toolSequence,
    phase: phase(c),
    bytes: c.responseBytes ?? null,
  }));
  return {
    breakdown: {
      git,
      files,
      output,
      envelopes,
      gitAttribution: attributed ? 'trace2' : 'unavailable',
    },
    metrics: {
      mainQueries: attributed
        ? git.filter(
            (g) =>
              ['direct', 'script'].includes(g.origin) &&
              g.operation === 'rev-parse' &&
              g.purpose === 'main',
          ).length
        : null,
      repeatedRefQueries: attributed ? repeats : null,
      fileReads: readsAvailable ? files.length : null,
      repeatedFileReads: readsAvailable ? files.filter((f) => f.repeated).length : null,
      repeatedEnvelopes: usable ? sum(shell, (t) => t.readOutput?.repeatedEnvelopes) : null,
      repeatedEnvelopeBytes: usable ? sum(shell, (t) => t.readOutput?.repeatedEnvelopeBytes) : null,
      repeatedInstructions: usable ? sum(shell, (t) => t.readOutput?.repeatedInstructions) : null,
      repeatedInstructionBytes: usable
        ? sum(shell, (t) => t.readOutput?.repeatedInstructionBytes)
        : null,
      agentGit: attributed ? count('direct') + count('script') : null,
      projectGit: count('project'),
      internalGit: count('internal'),
      observedGit: usable ? git.length : null,
      toolOutputBytes: sum([...stages.values()], (s) => s.outputBytes),
      repeatedOutputBytes: sum(shell, (s) => s.repeatedOutputBytes),
      responseBytes: sum(cli, (c) => c.responseBytes?.envelope),
      inlineSkillBytes: sum(cli, (c) => c.responseBytes?.inlineSkills),
      inputTokens: input ?? null,
      cachedTokens: valid ? cached : null,
      uncachedTokens: valid ? input - cached : null,
      cacheHitPercent: valid && input > 0 ? Math.round((1000 * cached) / input) / 10 : null,
      outputTokens: usage?.output_tokens ?? null,
    },
  };
}
