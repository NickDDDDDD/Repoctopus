import { createHash } from 'node:crypto';
import { posix } from 'node:path';

// Per invocation only. Persist ordinal aliases and bounded categories, never the
// lookup keys, paths, content or hashes. Successful cat is a read, not proof of use.
const key = (s) => createHash('sha256').update(s).digest('hex');
function category(path) {
  const leaf = posix.basename(path);
  if (
    [
      'SKILL.md',
      'README.md',
      'repoctopus.yaml',
      'settings.json',
      'tasks.md',
      'proposal.md',
      'design.md',
      'spec.md',
      'package.json',
    ].includes(leaf)
  )
    return leaf;
  return leaf.endsWith('.json') ? 'json' : 'other';
}

export function readObserver() {
  const files = new Map(),
    responses = new Set(),
    instructions = new Map();
  function file(path) {
    const id = key(path);
    if (!files.has(id)) files.set(id, files.size + 1);
    return { id: files.get(id), kind: category(path) };
  }
  return {
    cat(step, args) {
      if (!step || !/^cat(?: |$)/.test(step.command)) return;
      step.reads = [];
      for (const arg of args) {
        if (arg.startsWith('-')) continue;
        if (!/^[-./\w]{1,512}$/.test(arg) || (!step.cwd && !arg.startsWith('/'))) {
          step.readsPartial = true;
          continue;
        }
        const path = posix.resolve(step.cwd ?? '/', arg);
        if (path.startsWith('/trial/') || path.startsWith('/opt/node_modules/repoctopus/skills/'))
          step.reads.push(file(path));
      }
    },
    output(stdout) {
      if (typeof stdout !== 'string') return;
      let envelopes = 0,
        repeatedEnvelopes = 0,
        repeatedEnvelopeBytes = 0;
      // Match individual CLI lines even when another command changes the rest
      // of stdout. When the same instructions are printed as plain text or
      // pretty JSON, count repetitions separately (these sizes can overlap).
      for (const line of stdout.split('\n')) {
        const text = line.trim();
        if (!text.startsWith('{') || !text.includes('"protocolVersion"')) continue;
        let e;
        try {
          e = JSON.parse(text);
        } catch {
          continue;
        }
        if (!e?.protocolVersion || typeof e.command !== 'string' || typeof e.ok !== 'boolean')
          continue;
        envelopes++;
        const id = key(text);
        if (responses.has(id)) {
          repeatedEnvelopes++;
          repeatedEnvelopeBytes += Buffer.byteLength(text);
        }
        responses.add(id);
        const artifacts = e.result?.specification?.artifacts;
        if (Array.isArray(artifacts))
          for (const { instruction } of artifacts.slice(0, 8).filter(Boolean)) {
            if (
              typeof instruction === 'string' &&
              instruction.length >= 128 &&
              instructions.size < 32 &&
              !instructions.has(instruction)
            )
              instructions.set(instruction, 0);
          }
      }
      let repeatedInstructions = 0,
        repeatedInstructionBytes = 0;
      for (const [instruction, seen] of instructions) {
        const quoted = JSON.stringify(instruction);
        const matches = stdout.split(quoted).length - 1 + stdout.split(instruction).length - 1;
        const repeats = Math.max(0, matches - (seen ? 0 : 1));
        repeatedInstructions += repeats;
        repeatedInstructionBytes += repeats * Buffer.byteLength(instruction);
        instructions.set(instruction, seen + matches);
      }
      return {
        envelopes,
        repeatedEnvelopes,
        repeatedEnvelopeBytes,
        repeatedInstructions,
        repeatedInstructionBytes,
      };
    },
  };
}
