// Counts direct CLI children only. Never capture arguments, environment or output.
const cp = require('node:child_process'),
  fs = require('node:fs'),
  path = require('node:path');
if (process.env.RP_EVAL_TRACE && path.basename(process.argv[1] || '') === 'repoctopus.js') {
  const count = { git: 0, openspec: 0 };
  function observe(file, args) {
    const name = path
      .basename(file)
      .toLowerCase()
      .replace(/\.(cmd|exe)$/, '');
    if (name === 'git') count.git++;
    if (
      name === 'openspec' ||
      (name === 'node' && args?.some((x) => /(^|[\\/])openspec\.(js|mjs|cjs)$/.test(x)))
    )
      count.openspec++;
  }
  const original = cp.ChildProcess.prototype.spawn;
  cp.ChildProcess.prototype.spawn = function (options) {
    observe(options.file, options.args);
    return original.call(this, options);
  };
  const sync = cp.spawnSync;
  cp.spawnSync = function (file, args, ...rest) {
    observe(file, args);
    return sync.call(this, file, args, ...rest);
  };
  require('node:module').syncBuiltinESMExports();
  process.on('exit', () =>
    fs.appendFileSync(
      process.env.RP_EVAL_TRACE,
      JSON.stringify({ command: process.argv[3], ...count }) + '\n',
    ),
  );
}
