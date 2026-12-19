// Times direct CLI children only. Never capture arguments, environment or output.
const cp = require('node:child_process'),
  fs = require('node:fs'),
  path = require('node:path');
if (process.env.RP_EVAL_TRACE && path.basename(process.argv[1] || '') === 'repoctopus.js') {
  const timer = require('./timing.cjs').clock();
  const recorder = require('./operations.cjs').recorder(timer);
  const count = { git: 0, openspec: 0, strictValidations: 0, stateWrites: 0, cursorWrites: 0 };
  // Count completed atomic replacements. Never store file names, paths or content.
  const fsp = require('node:fs/promises');
  const rename = fsp.rename;
  fsp.rename = async function (from, to) {
    await rename.call(this, from, to);
    if (typeof to !== 'string' || !to.includes(path.join('.repoctopus', 'runs') + path.sep)) return;
    const name = path.basename(to);
    if (['run.json', 'transition.json', 'trajectory.jsonl', 'checkpoint.json'].includes(name))
      count.stateWrites++;
    if (name === 'telemetry-cursor.json') count.cursorWrites++;
  };

  watchChildren(recorder, count);
  process.on('exit', () =>
    fs.appendFileSync(
      process.env.RP_EVAL_TRACE,
      JSON.stringify({
        command: process.argv[3],
        operations: recorder.operations.map((x) => ({ ...x, ms: Math.round(x.ms) })),
        ...count,
        processMs: Math.round(performance.now()),
        ...timer.read(),
      }) + '\n',
    ),
  );
}

module.exports = { watchChildren };
function watchChildren(recorder, count) {
  function observe(file, args) {
    const name = path
      .basename(file)
      .toLowerCase()
      .replace(/\.(cmd|exe)$/, '');
    if (name === 'git') {
      count.git++;
      return recorder.start('git', args ?? []);
    }
    if (
      name === 'openspec' ||
      (name === 'node' && args?.some((x) => /(^|[\\/])openspec\.(js|mjs|cjs)$/.test(x)))
    ) {
      count.openspec++;
      if (args?.includes('validate') && args.includes('--strict')) count.strictValidations++;
      const index =
        name === 'node' ? args.findIndex((x) => /(^|[\\/])openspec\.(js|mjs|cjs)$/.test(x)) : -1;
      return recorder.start('openspec', args?.slice(index + 1) ?? []);
    }
  }
  const original = cp.ChildProcess.prototype.spawn;
  cp.ChildProcess.prototype.spawn = function (options) {
    const finish = observe(options.file, options.args?.slice(1));
    if (finish) this.once('exit', finish).once('close', finish);
    return original.call(this, options);
  };
  const sync = cp.spawnSync;
  cp.spawnSync = function (file, args, ...rest) {
    const finish = observe(file, args);
    try {
      return sync.call(this, file, args, ...rest);
    } finally {
      finish?.();
    }
  };
  require('node:module').syncBuiltinESMExports();
}
