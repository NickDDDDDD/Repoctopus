// The model supplies data only. The fixture owns files, approvals and command execution.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const cases = {
  alias: [
    'Set the web property named alias to the string q. Set the backend property named canonical to the string query. Both use boolean caseSensitive true.',
    { alias: 'q', caseSensitive: true },
    { canonical: 'query', caseSensitive: true },
  ],
  pagination: [
    'Both use pageSize 20 and maxSize 100. Web adds firstPage 1. Backend adds offset 0.',
    { firstPage: 1, maxSize: 100, pageSize: 20 },
    { maxSize: 100, offset: 0, pageSize: 20 },
  ],
  contract: [
    'Web uses field displayName. Backend maps source display_name to target displayName. Both set legacy false.',
    { field: 'displayName', legacy: false },
    { legacy: false, source: 'display_name', target: 'displayName' },
  ],
};
export function line(value) {
  assert(value && Object.getPrototypeOf(value) === Object.prototype);
  return (
    'export default ' +
    JSON.stringify(
      Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, value[k]]),
      ),
    ) +
    ';'
  );
}
export function subject(id, { root, evidence, packageRoot }) {
  assert(Object.hasOwn(cases, id));
  const [request, web, api] = cases[id];
  const file = (role) => path.join(evidence, 'subject-' + role + '.json');
  const read = (role) => JSON.parse(fs.readFileSync(file(role), 'utf8'));
  const skill = fs.readFileSync(path.join(packageRoot, 'skills/entry/repoctopus/SKILL.md'), 'utf8');
  function ask(role, payload) {
    const cwd = path.join(root, 'model-' + role);
    fs.mkdirSync(cwd);
    const input = [
      'Isolated evaluation. No tools. Return one JSON object without markdown. The host handles approval, commits and CLI. Never invent checks.',
      skill,
      request,
      JSON.stringify(payload),
    ].join('\n');
    const r = spawnSync(
      'codex',
      [
        'exec',
        '--ephemeral',
        '--ignore-user-config',
        '--sandbox',
        'read-only',
        '--skip-git-repo-check',
        '--model',
        process.env.RP_EVAL_MODEL,
        '--json',
        '-',
      ],
      {
        input,
        cwd,
        encoding: 'utf8',
        timeout: 150000,
        windowsHide: true,
        maxBuffer: 4000000,
      },
    );
    assert.equal(r.status, 0, 'Codex ' + role + ' unavailable: ' + (r.error?.code ?? r.status));
    const events = r.stdout
      .trim()
      .split(/\r?\n/)
      .map((x) => JSON.parse(x));
    assert(!events.some((e) => e.item?.type === 'command_execution'), 'Unexpected tool use');
    const usage = events.find((e) => e.type === 'turn.completed')?.usage;
    const thread = events.find((e) => e.type === 'thread.started')?.thread_id;
    assert(
      thread &&
        Number.isSafeInteger(usage?.input_tokens) &&
        Number.isSafeInteger(usage.output_tokens),
    );
    const answer = JSON.parse(events.findLast((e) => e.item?.type === 'agent_message')?.item.text);
    fs.writeFileSync(file(role), JSON.stringify({ answer, usage, thread }));
    return answer;
  }
  return {
    request,
    expected: { 'web-front': line(web), backend: line(api) },
    documents(capability) {
      return {
        'proposal.md':
          '# Proposal\n\n## Why\n\n' +
          request +
          '\n\n## What Changes\n\n- Add settings modules.\n\n## Capabilities\n\n### New Capabilities\n\n- ' +
          capability +
          ': Align application settings across both business repositories.\n\n## Impact\n\nweb-front and backend only.\n',
        'design.md':
          '# Design\n\n## Decisions\n\nExport static settings in src/settings.js. ' +
          request +
          '\n',
        'tasks.md':
          '# Tasks\n\n## 1. Settings\n\n- [ ] 1.1 Verify web-front src/settings.js against the contract.\n- [ ] 1.2 Verify backend src/settings.js against the contract.\n',
        ['specs/' + capability + '/spec.md']:
          '# Settings\n\n## Purpose\n\nKeep application settings consistent across the web client and backend API for every supported consumer.\n\n## ADDED Requirements\n\n### Requirement: Settings contract\nBoth modules MUST meet the following settings contract. ' +
          request +
          '\n\n#### Scenario: Load settings\n- **WHEN** the applications start\n- **THEN** ' +
          request +
          '\n',
      };
    },
    build(step, approval) {
      const a = ask('builder', {
        step,
        approval,
        task: 'Simulated user approved both settings modules. Return ONLY three keys: web-front and backend containing exact flat JSON settings objects (no extra keys), plus summary string. Host serializes default JS exports.',
      });
      assert(typeof a.summary === 'string' && a.summary.trim());
    },
    proposed(name) {
      return line(read('builder').answer[name]);
    },
    summary() {
      return read('builder').answer.summary;
    },
    review(template, files) {
      const a = ask('reviewer', {
        template,
        files,
        task: 'Review web-front then backend. Return entries array of two objects with status passed or failed and concrete reason each.',
      });
      assert.notEqual(read('builder').thread, read('reviewer').thread);
      assert.equal(a.entries.length, 2);
      for (const e of a.entries)
        assert(e.status === 'passed' && typeof e.reason === 'string' && e.reason.trim());
    },
    reason(i) {
      return read('reviewer').answer.entries[i].reason;
    },
    usage() {
      const [b, r] = ['builder', 'reviewer'].map((role) => read(role).usage);
      return {
        inputTokens: b.input_tokens + r.input_tokens,
        outputTokens: b.output_tokens + r.output_tokens,
      };
    },
  };
}
