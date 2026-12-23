import { posix } from 'node:path';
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
  /^--?(?:[a-zA-Z]|json|change|target|workspace|isolation|auto|run|runner|host-capabilities|candidate-file|shape-file|response-file|task-result|details|agent-host|prefix|strict|porcelain|help|version|no-edit|short|stat|branch)$/;
const fixture =
  /^(?:\/trial\/|\.{1,2}\/)?(?:(?:workspace|openspec|changes|page-size|web-front|backend|specs)\/)*(?:repoctopus\.yaml|verify\.cjs|README\.md|proposal\.md|spec\.md|tasks\.md|design\.md|SKILL\.md|(?:response|candidate|review|shape|settings|verify|package)\.json|web-front|backend|workspace)$/i;

const knownSkill =
  /^(?:(?:\/trial\/workspace\/|\.\/)?\.agents\/skills\/(?:repoctopus-team-verify|team-page-review|page-policy)|\/opt\/node_modules\/repoctopus\/skills\/entry\/repoctopus)\/SKILL\.md$/;
export function projectCommand(input) {
  const tokens =
    input
      .slice(0, 2048)
      .split(/[\r\n;&|]/, 1)[0]
      .match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
  const clean = tokens.map((t) => t.replace(/^['"]|['"]$/g, ''));
  while (/^\w+=/.test(clean[0])) clean.shift();
  if (!clean.length && tokens.length) return '<assignment>';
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
    const safe =
      (verb === 'git' && arg === '.') ||
      words.has(arg) ||
      options.test(arg) ||
      fixture.test(arg) ||
      knownSkill.test(arg);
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
// Parse the CLI protocol before looking for text signatures. Never copy free-form messages,
// allowed values, unknown property names, file names or response argv into the trace.
export function readEnvelope(text) {
  if (typeof text !== 'string') return;
  const lines = text.slice(-262144).trim().split('\n').slice(-8);
  for (const line of lines.reverse()) {
    if (!line.startsWith('{')) continue;
    try {
      const packet = JSON.parse(line);
      if (
        packet?.protocolVersion === 1 &&
        typeof packet.ok === 'boolean' &&
        typeof packet.command === 'string'
      )
        return packet;
    } catch {
      /* Mixed shell output may contain other JSON fragments. */
    }
  }
}

const fieldPath =
  /^(?:\$|(?:runId|isolation|repositories|role|writeScopes|repositoryId|paths|constraints|requireIndependentReview|expectedRevision|implementationRunnerId|summary|checks|name|result|note|covers|reuseReason|candidate|commits|taskIds|head|acceptanceIds|action|entries|reason|status|decision|interaction|authorization|reference|channel|requestId|proposalHash)(?:\[\d{1,5}\])?(?:\.|$)){1,6}$/;
const issueCodes = new Set([
  'invalid_type',
  'invalid_value',
  'invalid_format',
  'unrecognized_keys',
  'too_small',
  'too_big',
  'custom',
  'invalid_union',
]);
const publicCode =
  /^(?:cli\.(?:spawn-denied|command-failed)|runtime\.(?:project-changed|project-content-changed|run-identity-conflict|work-packet-resources-missing|workspace-binding-conflict|migration-required)|specification\.run-change-mismatch)$/;
function projectField(issue) {
  const path =
    typeof issue?.path === 'string' && issue.path.length <= 128 && fieldPath.test(issue.path)
      ? issue.path
      : '$';
  const message = typeof issue?.message === 'string' ? issue.message : '';
  const code = issueCodes.has(issue?.code) ? issue.code : 'invalid-field';
  const type =
    /^Invalid input: expected (array|string|boolean|number|object|int), received (undefined|null|string|number|object|array|boolean)/.exec(
      message,
    );
  const reason = type
    ? 'expected ' + type[1] + ', received ' + type[2]
    : /^Too small: expected array to have >=1 items/.test(message)
      ? 'expected nonempty array'
      : /^Unrecognized key/.test(message)
        ? 'unexpected field'
        : /^Replace the placeholder/.test(message)
          ? 'replace placeholder'
          : message === 'required'
            ? 'required'
            : code;
  return { path, code, reason };
}
export function cliDiagnostic(packet) {
  const correction = packet?.result?.status === 'needs-correction';
  if (!correction && packet?.ok !== false) return;
  const error = Array.isArray(packet.diagnostics)
    ? packet.diagnostics.find((x) => x?.level === 'error')
    : undefined;
  const code =
    typeof error?.code === 'string' && publicCode.test(error.code)
      ? error.code
      : 'cli.command-failed';
  const fields = Array.isArray(packet.result?.errors)
    ? packet.result.errors.slice(0, 8).map(projectField)
    : [];
  const message = typeof error?.message === 'string' ? error.message : '';
  const missing = /^Missing required option: (--[a-z-]+)$/.exec(message)?.[1];
  if (missing && options.test(missing))
    fields.push({ path: missing, code: 'required-option', reason: 'required' });
  const signature = signatures.find(([re]) => re.test(message));
  const kind = correction ? 'needs-correction' : (signature?.[1] ?? code);
  const excerpt = fields.length
    ? fields.map((f) => f.path + ' ' + f.reason).join(', ')
    : (signature?.[2] ?? kind);
  return { code, kind, fields, excerpt };
}

export function streamInfo(value) {
  if (typeof value !== 'string') return null;
  const bytes = Buffer.byteLength(value);
  const diagnostic = cliDiagnostic(readEnvelope(value));
  if (diagnostic) return { bytes, code: diagnostic.kind, excerpt: diagnostic.excerpt, diagnostic };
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
  row.error =
    step?.interpreter?.exception ??
    source?.code ??
    (row.exitCode === 127 ? 'command-not-found' : 'unknown');
  row.errorSummary = [
    step?.command ?? (row.steps ? 'shell' : row.command),
    step?.interpreter?.exception ?? source?.excerpt,
    'exit=' + (row.exitCode ?? 'unknown'),
  ]
    .filter(Boolean)
    .join(' | ');
}

// Keep paths only for the sandbox's public fixture. Never use host path semantics here.
function publicPath(value) {
  return /^\/trial(?:\/(?:workspace|backend|web-front|openspec|changes|page-size|specs)){0,6}$/.test(
    value,
  )
    ? value
    : null;
}

function statementInfo(statement) {
  const header = /^(for|select|while|until|if|elif|case)\b/.exec(statement)?.[1];
  if (header) return { kind: /^(if|elif|case)$/.test(header) ? 'branch' : 'loop', command: header };
  if (/^(?:\[\[? |test )/.test(statement)) return { kind: 'condition', command: 'test' };
  if (/^\w+=/.test(statement) && projectCommand(statement) === '<assignment>')
    return { kind: 'assignment', command: '<assignment>' };
  return { kind: 'command', command: projectCommand(statement) };
}

const control = (step) => step.kind === 'loop' || step.kind === 'branch';
function finish(step, code) {
  if (!control(step)) step.exitCode = code;
}

function gitArgs(step, args) {
  if (!step || !/^git(?: |$)/.test(step.command) || step.source) return;
  step.source = 'argv';
  step.command = projectArgs('git', args);
  let target = step.cwd;
  let i = 0;
  while (args[i] === '-C') {
    const dir = args[i + 1];
    if (!dir || !/^[./\w-]+$/.test(dir)) target = null;
    else if (target || dir.startsWith('/')) target = publicPath(posix.resolve(target ?? '/', dir));
    i += 2;
  }
  step.target = target ?? null;
  const operation = args[i];
  if (
    !/^(?:status|rev-parse|diff|log|add|commit|show|ls-files|branch|push|switch|worktree|config|fetch|remote|merge-base|checkout)$/.test(
      operation,
    )
  )
    return;
  step.operation = operation;
  if (operation === 'rev-parse' && ['HEAD', 'main', 'origin/main'].includes(args.at(-1)))
    step.purpose = args.at(-1);
  if (operation === 'diff') step.purpose = args.includes('--name-only') ? 'names' : 'diff';
  const match = /^\/trial\/(?:workspace\/)?(backend|web-front|workspace)$/.exec(target);
  if (match) step.repository = match[1];
}

function readCheck(step) {
  if (!step.repository || step.source !== 'argv' || step.command.includes('<redacted>'))
    return null;
  const request = step.command.replace(/^git (?:-C \S+ )*/, '');
  if (/^status(?: (?:--short|--branch|--porcelain|-[bs]+))*$/.test(request))
    return step.repository + ':status';
  if (/^(?:rev-parse main|diff --stat|ls-files)$/.test(request))
    return step.repository + ':' + request;
  return null;
}

// Count observations separately from nonzero exit statuses. A successful tool can contain
// failed commands; an if-condition returning false does not mean the tool failed.
export function summarizeShell(tools) {
  const observed = tools.filter((t) => t.traceSource === 'bash' && t.steps);
  const failures = [],
    pending = new Map();
  let retries = 0,
    recovered = 0,
    gitCommands = 0,
    controls = 0,
    retryMs = 0,
    timedRetries = 0;
  for (const tool of observed) {
    for (const [index, step] of tool.steps.entries()) {
      if (control(step)) {
        controls++;
        continue;
      }
      if (step.source === 'argv') gitCommands++;
      if (!Number.isInteger(step.exitCode)) continue;
      const ref = { sequence: tool.sequence, step: index + 1, durationMs: step.durationMs };
      // Only match observable read-only repository checks, never infer a write was replayed.
      const key = readCheck(step);
      const prior = key && pending.get(key);
      if (prior) {
        retries++;
        if (Number.isFinite(step.durationMs)) {
          timedRetries++;
          retryMs += step.durationMs;
        }
        if (step.exitCode === 0 && step.target === '/trial/' + step.repository) {
          for (const f of prior) f.recoveredBy = ref;
          recovered += prior.length;
          pending.delete(key);
        }
      }
      if (step.exitCode !== 0) {
        const failure = {
          ...ref,
          kind: step.kind,
          command: step.command,
          repository: step.repository,
          operation: step.operation,
          cwd: step.cwd,
          target: step.target,
          exitCode: step.exitCode,
          error: step.interpreter?.exception ?? step.stderr?.code ?? 'unknown',
          ...(step.interpreter ? { interpreter: step.interpreter } : {}),
        };
        failures.push(failure);
        if (key) pending.set(key, [...(prior ?? []), failure]);
      }
    }
  }
  return {
    observedRequests: observed.length,
    truncatedRequests: observed.filter((t) => t.truncated).length,
    controls,
    gitCommands,
    nonzero: failures.length,
    retries,
    retryMs: timedRetries === retries ? retryMs : null,
    recovered,
    unresolved: failures.length - recovered,
    failures,
  };
}

// Project only bounded facts even if a trial forges a sidecar record.
function interpreterError(row) {
  if (!['node', 'python'].includes(row.tool) || typeof row.exception !== 'string') return;
  const exception =
    /^(?:AssertionError|CalledProcessError|FileNotFoundError|PermissionError|KeyError|ValueError|TypeError|IndexError|SyntaxError|NameError|TimeoutExpired|ModuleNotFoundError|JSONDecodeError|RuntimeError|AttributeError|OSError|RangeError|ReferenceError|Error)$/.test(
      row.exception,
    )
      ? row.exception
      : 'other';
  const info = { exception };
  if (Number.isSafeInteger(row.line) && row.line > 0 && row.line <= 1000000) info.line = row.line;
  if (exception === 'CalledProcessError') {
    if (['git', 'npm', 'node', 'repoctopus', 'openspec', 'python3'].includes(row.child))
      info.child = row.child;
    if (Number.isInteger(row.childExit) && row.childExit >= -255 && row.childExit <= 255)
      info.childExit = row.childExit;
  }
  return info;
}

// Project the sidecar's records again before they reach reports. Never trust fixture output.
function processEvents(rows, steps) {
  return rows.slice(0, 128).flatMap((row) => {
    if (!['node', 'python', 'openspec', 'git'].includes(row?.tool)) return [];
    const n = Number(row.step);
    const parent = Number.isInteger(n) && n > 0 ? steps[n - 1] : null;
    const operation =
      /^(?:status|show|rev-parse|commit|add|diff|log|push|ls-files|branch|config|switch|remote|fetch|merge-base|checkout|maintenance|gc|verify-fixture|open-attempt|validate|list|instructions|archive|new)$/.test(
        row.operation,
      )
        ? row.operation
        : undefined;
    const file = typeof row.file === 'string' && fixture.test(row.file) ? row.file : undefined;
    const direct = parent && new RegExp('^' + row.tool + '(?:3)?(?: |$)').test(parent.command);
    const exitCode = Number.isInteger(row.exit) ? row.exit : null;
    const entry = {
      tool: row.tool,
      step: parent ? n : null,
      operation,
      ...(row.tool === 'node' && operation === 'verify-fixture' && typeof row.viaNpm === 'boolean'
        ? { viaNpm: row.viaNpm }
        : {}),
      file,
      exitCode,
      source: direct ? 'outer' : 'child',
    };
    const interpreter = interpreterError(row);
    if (interpreter) {
      entry.interpreter = interpreter;
      if (direct && parent.exitCode) parent.interpreter = interpreter;
    }
    if (row.tool === 'git') {
      // Bash already projected the argv of this process. Its Git descendants
      // get their own nested Trace2 SID, even when the wrapper flag is inherited.
      // Early Git errors may precede def_param, but the wrapper step is still known.
      if (parent?.source === 'argv' && row.origin !== 'internal') return [];
      entry.source = ['internal', 'project'].includes(row.origin) ? row.origin : 'child';
      if (['HEAD', 'main', 'origin/main', 'names', 'diff'].includes(row.purpose))
        entry.purpose = row.purpose;
      entry.target = publicPath(row.target);
      if (typeof row.directory === 'string' && (parent?.cwd || row.directory.startsWith('/')))
        entry.requested = publicPath(posix.resolve(parent?.cwd ?? '/', row.directory));
      if (row.error === 'ENOENT') entry.error = 'ENOENT';
      if (Number.isFinite(row.ms)) entry.durationMs = row.ms;
    }
    return [entry];
  });
}

// Bash DEBUG runs before each simple command. EXIT closes the last interval.
// Keep the trace on a separate descriptor so command redirections do not swallow it.
export function splitShell(result, shellId, reads) {
  const steps = [];
  let truncated = false,
    previousEnd = 0,
    previousTime = null;
  let processes = null;
  const stderr = (result.stderr ?? '')
    .replace(/\x1e([\w-]+)\tprocesses\t([^\x1f]*)\x1f/g, (frame, id, data) => {
      if (id !== shellId) return frame;
      try {
        const rows = JSON.parse(data);
        if (Array.isArray(rows)) processes = rows;
      } catch {
        /* unavailable */
      }
      return '';
    })
    .replace(
      /\x1e([\w-]+)\t(?:(\d+)\t(\d+)\t([\d ]*)\t|(git|cat)\b)([^\x1f]*)\x1f/g,
      (frame, id, status, line, pipeline, verb, statement, offset, raw) => {
        if (id !== shellId) return frame;
        if (status === undefined) {
          if (!truncated) {
            const args = statement.split('\t').slice(1);
            if (verb === 'cat') reads?.cat(steps.at(-1), args);
            else gitArgs(steps.at(-1), args);
          }
          previousEnd = offset + frame.length;
          return '';
        }
        // Bash emits a synthetic DEBUG for the EXIT trap itself, repeating the last command.
        if (!Number(line)) {
          // errexit inside an argv wrapper can skip the synthetic DEBUG.
          const last = steps.at(-1);
          if (!truncated && (last?.source === 'argv' || last?.reads)) finish(last, Number(status));
          else if (!truncated) steps.pop();
          return '';
        }
        const diagnostic = raw.slice(previousEnd, offset);
        previousEnd = offset + frame.length;
        const clock = /^@time\t(\d+\.\d+)\t/.exec(statement);
        const now = clock ? Number(clock[1]) : null;
        if (clock) statement = statement.slice(clock[0].length);
        const codes = pipeline.split(' ').map(Number);
        if (!truncated && steps.length) {
          if (codes.length > 1 && codes.length <= steps.length)
            codes.forEach((code, i) => {
              finish(steps[steps.length - codes.length + i], code);
            });
          else {
            const last = steps.at(-1);
            finish(last, Number(status));
            if (!control(last) && previousTime !== null && now !== null && now >= previousTime)
              last.durationMs = Math.round((now - previousTime) * 1000);
            if (diagnostic) steps.at(-1).stderr = streamInfo(diagnostic);
          }
        }
        previousTime = now;
        if (steps.length >= 129) truncated = true;
        else {
          const meta = /^@cwd\t([^\t]*)\t/.exec(statement);
          if (meta) statement = statement.slice(meta[0].length);
          const { kind, command } = statementInfo(statement);
          const skillReadCandidates = /^(?:cat|more|head|tail|type|node)\b/.test(command)
            ? [...statement.matchAll(/(?:^|[\/\s'"])([\w.-]{1,80})\/SKILL\.md\b/gi)].map(
                (m) => m[1],
              )
            : [];
          steps.push({
            line: Number(line),
            kind,
            cwd: publicPath(meta?.[1]),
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
      ...(processes
        ? { processes: processEvents(processes, steps), processesTruncated: processes.length > 128 }
        : {}),
      steps: steps.slice(0, 128),
      truncated: truncated || steps.length > 128,
      stdout,
      stderr: streamInfo(stderr + (result.error?.code ?? '')),
    },
  };
}
