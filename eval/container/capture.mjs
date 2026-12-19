// Receives only the prompt. The sibling serving Responses holds the credential.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import fs from 'node:fs';
import assert from 'node:assert/strict';

assert(fs.existsSync('/.dockerenv') && process.getuid() !== 0, 'Expected non-root Docker runner');
fs.mkdirSync(process.env.CODEX_HOME, { recursive: true, mode: 0o700 });
const prompt = fs.readFileSync(0, 'utf8');
const child = spawn('codex', process.argv.slice(2), {
  stdio: ['pipe', 'pipe', 'inherit'],
});
child.stdin.end(prompt);
const done = new Promise((resolve) => child.once('close', resolve));
for await (const line of createInterface({ input: child.stdout })) {
  try {
    const event = JSON.parse(line);
    process.stdout.write(
      JSON.stringify({ ...event, observedMs: Math.round(performance.now()) }) + '\n',
    );
  } catch {
    process.stdout.write('invalid-event\n');
  }
}
process.exitCode = (await done) ?? 1;
