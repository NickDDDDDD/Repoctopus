// Eval-only preload. Separate installed CLI child counts from other Node processes.
import fs from 'node:fs';
import path from 'node:path';
import { watchChildren } from './trace.cjs';
import { clock } from './timing.cjs';
import { recorder } from './operations.cjs';
import { projectCli, cliDiagnostic, readEnvelope } from './shell-diagnostics.mjs';

export function observeResponse(response, submission, code) {
  const result = response?.result;
  const layers = (result?.context?.layers ?? []).filter(
    (l) =>
      ['action-skill', 'augmentation-skill'].includes(l.kind) && /^[\w.-]{1,100}$/.test(l.source),
  );
  const action = (s) => (/^sha256:[a-f0-9]{64}$/.test(s) ? s : null);
  const phase =
    result?.context?.kind === 'evidence.verify' ? 'verify' : result?.changeLifecycle?.phase;
  const team = result?.hostStep?.teamContext;
  const record = {
    ...(result?.hostStep?.kind === 'decision' ? { decisionRequested: true } : {}),
    ...(team
      ? {
          team: {
            skills: team.skills ?? [],
            mcp: (team.mcp ?? []).map((m) => m.server),
            step: result.hostStep.kind,
          },
        }
      : {}),
    command: /^run [a-z-]+$/.test(response?.command) ? response.command : null,
    ok: code === 0 && response?.ok === true,
    runId: /^change-[\w-]{1,180}$/.test(response?.runId) ? response.runId : null,
    phase: ['shape', 'build', 'verify', 'archive'].includes(phase) ? phase : null,
    ...(phase === 'verify'
      ? {
          candidateVerifyPassed:
            result?.context?.candidate?.checks?.some(
              (check) =>
                check.result === 'passed' &&
                /\bnpm (?:--prefix \S+ )?run verify\b/i.test(check.name),
            ) ?? false,
        }
      : {}),
    criterionCount: result?.hostStep?.resultTemplate?.entries?.length ?? 0,
    offered: layers.map(({ kind, source, content, reference }) => ({
      kind,
      source,
      delivery:
        typeof content === 'string' && content.trim()
          ? 'inline'
          : reference
            ? 'reference'
            : 'unknown',
    })),
    action: action(result?.hostStep?.resultTemplate?.action),
  };
  if (submission) {
    const summary = String(submission.summary ?? '');
    record.review = {
      action: action(submission.action),
      succeeded: submission.status === 'succeeded',
      ...(submission.status === 'failed'
        ? {
            failed: true,
            rejectedCriteria: Array.isArray(submission.entries)
              ? submission.entries
                  .filter((e) => e?.status === 'failed' && Number.isSafeInteger(e.criterion))
                  .map((e) => e.criterion)
              : [],
          }
        : {}),
      justified: Array.isArray(submission.entries)
        ? submission.entries.filter(
            (e) =>
              e?.status === 'passed' &&
              typeof e.reason === 'string' &&
              e.reason.trim() &&
              !/^<.*>$/.test(e.reason.trim()),
          ).length
        : 0,
      mentionsVerify: /\bnpm (?:--prefix \S+ )?run verify\b/i.test(
        summary + ' ' + JSON.stringify(submission.entries ?? []),
      ),
      references: summary.match(/\b(?:web-front|backend)[@#][a-f0-9]{40,64}\b/g) ?? [],
    };
  }
  return record;
}

function submissionIn(root) {
  const index = process.argv.indexOf('--task-result');
  if (index < 0 || !process.argv[index + 1]) return null;
  const file = fs.realpathSync(process.argv[index + 1]);
  const relative = path.relative(fs.realpathSync(root), file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 1024 * 1024) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

if (
  process.env.RP_TRIAL_ENTRY &&
  process.argv[1] &&
  fs.existsSync(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === process.env.RP_TRIAL_ENTRY
) {
  // Runtime descendants already have their own observer.
  delete process.env.GIT_TRACE2_EVENT;
  process.env.RP_EVAL_RUNTIME = '1';
  const root = process.env.RP_TRIAL_PROJECT;
  const children = recorder(clock());
  watchChildren(children, { git: 0, openspec: 0, strictValidations: 0 });
  const { request, command } = projectCli(process.argv.slice(2));
  let submission,
    output = '',
    errors = '';
  try {
    submission = submissionIn(root);
  } catch {
    /* the CLI diagnoses unreadable inputs */
  }
  const writeError = process.stderr.write;
  process.stderr.write = function (chunk, ...rest) {
    errors = (errors + String(chunk)).slice(-262144);
    return writeError.call(this, chunk, ...rest);
  };
  const write = process.stdout.write;
  process.stdout.write = function (chunk, ...rest) {
    if (output.length < 4 * 1024 * 1024)
      output += String(chunk).slice(0, 4 * 1024 * 1024 - output.length);
    return write.call(this, chunk, ...rest);
  };
  process.on('exit', (code) => {
    try {
      let response = code !== 0 ? readEnvelope(errors) : undefined;
      if (!response) {
        try {
          response = JSON.parse(output);
        } catch {
          /* no structured response */
        }
      }
      const row = {
        ...observeResponse(response, submission, code),
        ...(response && {
          responseBytes: {
            envelope: Buffer.byteLength(JSON.stringify(response)),
            ...Object.fromEntries(
              ['specification', 'context', 'hostStep', 'decision'].map((k) => [
                k,
                response.result?.[k] == null
                  ? 0
                  : Buffer.byteLength(JSON.stringify(response.result[k])),
              ]),
            ),
            inlineSkills: (response.result?.context?.layers ?? []).reduce(
              (n, l) =>
                n +
                (['action-skill', 'augmentation-skill'].includes(l.kind) &&
                typeof l.content === 'string'
                  ? Buffer.byteLength(l.content)
                  : 0),
              0,
            ),
          },
        }),
        step: Number(process.env.RP_TRIAL_STEP) || null,
        command,
        request,
        diagnostic: cliDiagnostic(response),
        exitCode: code,
        shellId: /^[a-f\d-]{36}$/.test(process.env.RP_TRIAL_SHELL_ID)
          ? process.env.RP_TRIAL_SHELL_ID
          : null,
        children: children.operations.map((x) => ({ ...x, ms: Math.round(x.ms) })),
        observedAt: new Date().toISOString(),
      };
      fs.appendFileSync(
        path.join(root, '.state', 'skill-events.jsonl'),
        JSON.stringify(row) + '\n',
      );
    } catch {
      /* missing observations are graded separately, never affect CLI execution */
    }
  });
} else if (process.env.RP_EVAL_LOG && !process.env.RP_EVAL_RUNTIME) {
  const isSpec =
    process.argv[1] &&
    fs.existsSync(process.argv[1]) &&
    fs.realpathSync(process.argv[1]).includes('/@fission-ai/openspec/');
  const tool = isSpec ? 'openspec' : 'node';
  const operation =
    process.argv[1] === '/trial/workspace/verify.cjs'
      ? 'verify-fixture'
      : isSpec &&
          ['new', 'list', 'status', 'validate', 'instructions', 'archive'].includes(process.argv[2])
        ? process.argv[2]
        : undefined;
  let exception;
  process.on('uncaughtExceptionMonitor', (error) => {
    exception = [
      'TypeError',
      'RangeError',
      'SyntaxError',
      'ReferenceError',
      'AssertionError',
      'Error',
    ].includes(error?.name)
      ? error.name
      : 'other';
  });
  process.on('exit', (exit) => {
    try {
      fs.appendFileSync(
        process.env.RP_EVAL_LOG,
        JSON.stringify({
          tool,
          operation,
          exception,
          ...(operation === 'verify-fixture'
            ? {
                viaNpm:
                  process.env.npm_lifecycle_event === 'verify' &&
                  ['run', 'run-script'].includes(process.env.npm_command),
              }
            : {}),
          step: Number(process.env.RP_TRIAL_STEP) || null,
          exit,
        }) + '\n',
      );
    } catch {
      /* telemetry is optional */
    }
  });
}
