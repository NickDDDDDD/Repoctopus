// Preload only in the disposable legacy CLI child. Interrupt after its own
// durable submission write without editing Run state or manufacturing a receipt.
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { syncBuiltinESMExports } from 'node:module';
import assert from 'node:assert/strict';

const cwd = process.cwd();
const runId = process.argv[process.argv.indexOf('--run') + 1];
assert(path.basename(path.resolve(cwd, '../..')).startsWith('rpwm-'));
assert(process.argv.includes('work-outcome'));
const run = path.resolve(cwd, '.repoctopus', 'runs', runId, 'run.json');
const read = fs.readFile;
fs.readFile = async function (file, ...args) {
  const data = await read(file, ...args);
  if (typeof file === 'string' && path.resolve(file) === run) {
    const state = JSON.parse(data.toString());
    if (
      state.workExecution?.status === 'submitted' &&
      state.workExecution.pendingSubmission &&
      state.changeLifecycle?.currentWork?.kind === 'specification.plan'
    )
      process.exit(86);
  }
  return data;
};
syncBuiltinESMExports();
