// Only project public verbs, options, fixture paths and known output signatures.
// Never write raw scripts, heredocs, environment values or arbitrary output to disk.
const verbs = new Set(
  'bash sh command set cd test true false pwd ls mkdir rm mv cp echo printf cat head tail sed grep rg jq node python python3 npm git openspec repoctopus type more get-content apply_patch'.split(
    ' ',
  ),
);
const words = new Set(
  'dashboard doctor browser install prepare cleanup detect configure-verify install-entry-skills refresh-guides get preview install-init evidence plan clean isolation diagnose present record recover reconcile run start next decide resume status archive locate decision review spec create inspect validate approval project init skill list show new change instructions tasks proposal design specs verify add commit push branch switch log diff rev-parse ls-files config main current worktree codex page-size backend workspace web-front'.split(
    ' ',
  ),
);
const options =
  /^--?(?:[a-zA-Z]|json|change|target|workspace|isolation|auto|run|runner|host-capabilities|candidate-file|shape-file|response-file|task-result|details|agent-host|prefix|strict|porcelain|help|version|no-edit|short|stat)$/;
const fixture =
  /^(?:\/trial\/|\.{1,2}\/)?(?:(?:workspace|openspec|changes|page-size|web-front|backend|specs)\/)*(?:proposal\.md|spec\.md|tasks\.md|design\.md|SKILL\.md|(?:response|candidate|review|shape|settings|verify|package)\.json|web-front|backend|workspace)$/i;

export function projectCommand(input) {
  const tokens =
    input
      .slice(0, 2048)
      .split(/[\r\n;&|]/, 1)[0]
      .match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
  const clean = tokens.map((t) => t.replace(/^['"]|['"]$/g, ''));
  while (/^\w+=/.test(clean[0])) clean.shift();
  const name = (s) =>
    String(s)
      .split(/[\\/]/)
      .at(-1)
      .toLowerCase()
      .replace(/\.(?:cmd|exe|js)$/, '');
  let verb = name(clean.shift());
  if (verb === 'node' && ['repoctopus', 'openspec'].includes(name(clean[0])))
    verb = name(clean.shift());
  return projectArgs(verb, clean);
}

// A process already supplies argv boundaries, including paths that contain spaces.
export function projectCli(args) {
  const request = projectArgs('repoctopus', args);
  const command =
    request.match(
      /^repoctopus ((?:spec approval (?:status|review)|(?:worktree|run|spec|project|skill|evidence|change|browser) [a-z-]+|doctor|dashboard|--help|--version))\b/,
    )?.[1] ?? 'other';
  return { request, command };
}

function projectArgs(verb, clean) {
  if (!verbs.has(verb)) return '<other>';
  const out = [verb];
  for (const arg of clean.slice(0, 28)) {
    if (/^(?:<<|>>?)/.test(arg)) break;
    if (arg.startsWith('--') && arg.includes('=') && options.test(arg.split('=')[0])) {
      out.push(arg.split('=')[0] + '=<redacted>');
      continue;
    }
    const safe = words.has(arg) || options.test(arg) || fixture.test(arg);
    out.push(safe ? arg : '<redacted>');
    if (
      ['-e', '-c', '--eval', '--command'].includes(arg) &&
      ['node', 'python', 'python3', 'sh', 'bash'].includes(verb)
    )
      break;
  }
  return out.join(' ').slice(0, 440);
}

const signatures = [
  [
    /not a valid object name|bad revision|ambiguous argument/i,
    'git-revision',
    'Unknown Git revision',
  ],
  [/pathspec .* did not match/i, 'git-pathspec', 'Git pathspec did not match'],
  [/would be overwritten/i, 'git-overwrite', 'Local changes would be overwritten'],
  [/missing required|is required|requires an argument/i, 'missing-input', 'Missing required input'],
  [/invalid json|unexpected token|unexpected end of json/i, 'invalid-json', 'Invalid JSON'],
  [/read-only file system/i, 'EROFS', 'Read-only file system'],
  [/no space left on device/i, 'ENOSPC', 'No space left on device'],
  [/traceback \(most recent call last\)/i, 'python-error', 'Python exception'],
  [/OpenSpec change already exists/i, 'change-already-exists', 'OpenSpec change already exists'],
  [/no such file or directory/i, 'ENOENT', 'No such file or directory'],
  [/command not found|: not found\b/i, 'command-not-found', 'Command not found'],
  [/permission denied/i, 'EACCES', 'Permission denied'],
  [/not a git repository/i, 'not-a-repository', 'Not a Git repository'],
  [/nothing to commit/i, 'nothing-to-commit', 'Nothing to commit'],
  [/unknown option|unrecognized option|unknown flag/i, 'unknown-option', 'Unknown option'],
  [/unknown command/i, 'unknown-command', 'Unknown command'],
  [/syntax error/i, 'syntax', 'Shell syntax error'],
  [/cannot find module/i, 'module-not-found', 'Cannot find module'],
  [/spawnSync git EPERM/i, 'spawnSync git EPERM', 'spawnSync git EPERM'],
  [/team-verify: web-front=20 backend=20/, 'team-verify', 'team-verify: web-front=20 backend=20'],
];
const codes =
  /\b(?:EPERM|EACCES|ENOENT|ENOTFOUND|ETIMEDOUT|EPIPE|ECONNREFUSED|SyntaxError|TypeError|CommandNotFoundException)\b/i;
export function streamInfo(value) {
  if (typeof value !== 'string') return null;
  const bytes = Buffer.byteLength(value);
  const tail = value.slice(-8192);
  const summary = signatures.find(([re]) => re.test(tail));
  const code = summary?.[1] ?? tail.match(codes)?.[0];
  return { bytes, ...(code ? { code, excerpt: summary?.[2] ?? code } : {}) };
}
export function explain(row) {
  const step = row.steps?.findLast((s) => s.exitCode && s.exitCode === row.exitCode);
  const source = [step?.stderr, row.stderr, row.stdout, row.combined].find(
    (info) => info?.code && info.code !== 'team-verify',
  );
  row.error = source?.code ?? (row.exitCode === 127 ? 'command-not-found' : 'unknown');
  row.errorSummary = [
    step?.command ?? (row.steps ? 'shell' : row.command),
    source?.excerpt,
    'exit=' + (row.exitCode ?? 'unknown'),
  ]
    .filter(Boolean)
    .join(' | ');
}

// Bash DEBUG runs before each simple command. EXIT closes the last interval.
// Keep the trace on a separate descriptor so command redirections do not swallow it.
export function splitShell(result, shellId) {
  const steps = [];
  let truncated = false,
    previousEnd = 0;
  const stderr = (result.stderr ?? '').replace(
    /\x1e([\w-]+)\t(\d+)\t(\d+)\t([\d ]*)\t([^\x1f]*)\x1f/g,
    (frame, id, status, line, pipeline, statement, offset, raw) => {
      if (id !== shellId) return frame;
      // Bash emits a synthetic DEBUG for the EXIT trap itself, repeating the last command.
      if (!Number(line)) {
        if (!truncated) steps.pop();
        return '';
      }
      const diagnostic = raw.slice(previousEnd, offset);
      previousEnd = offset + frame.length;
      const codes = pipeline.split(' ').map(Number);
      if (!truncated && steps.length) {
        if (codes.length > 1 && codes.length <= steps.length)
          codes.forEach((code, i) => {
            steps[steps.length - codes.length + i].exitCode = code;
          });
        else {
          steps.at(-1).exitCode = Number(status);
          if (diagnostic) steps.at(-1).stderr = streamInfo(diagnostic);
        }
      }
      if (steps.length >= 129) truncated = true;
      else {
        const command = projectCommand(statement);
        const skillReadCandidates = /^(?:cat|more|head|tail|type|node)\b/.test(command)
          ? [...statement.matchAll(/(?:^|[\/\s'"])([\w.-]{1,80})\/SKILL\.md\b/gi)].map((m) => m[1])
          : [];
        steps.push({
          line: Number(line),
          command,
          exitCode: null,
          ...(skillReadCandidates.length ? { skillReadCandidates } : {}),
        });
      }
      return '';
    },
  );
  const stdout = streamInfo(result.stdout);
  if (result.status === 0 && stdout && stdout.code !== 'team-verify') {
    delete stdout.code;
    delete stdout.excerpt;
  }
  return {
    stderr,
    observation: {
      shellId,
      steps: steps.slice(0, 128),
      truncated: truncated || steps.length > 128,
      stdout,
      stderr: streamInfo(stderr + (result.error?.code ?? '')),
    },
  };
}
