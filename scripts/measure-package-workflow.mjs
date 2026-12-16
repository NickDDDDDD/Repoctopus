import assert from 'node:assert/strict';

// Compare the same inclusive command window on both packages. Command times include
// process startup and nested work. Gaps between commands are not evidence of human wait.
export function measureWorkflow(commands) {
  const isCli = ({ argv }) => /(?:^|[\\/])repoctopus\.js$/u.test(argv[0]);
  const action = (name) => (item) => isCli(item) && item.argv[1] === 'run' && item.argv[2] === name;
  const start = commands.findIndex(action('start'));
  const end = commands.findIndex(action('archive-prepare'));
  assert(start >= 0 && end > start, 'Missing run start or archive-prepare boundary');
  const window = commands.slice(start, end + 1);
  const time = ({ startedAt }) =>
    typeof startedAt === 'number' ? startedAt : Date.parse(startedAt);
  const result = {
    cliCalls: 0,
    failedCliCalls: 0,
    statusCalls: 0,
    cliMs: 0,
    gitMs: 0,
    nodeCheckMs: 0,
    wallMs: time(commands[end]) - time(commands[start]) + commands[end].elapsedMs,
    humanWaitMs: null,
  };
  assert(Number.isFinite(result.wallMs) && result.wallMs >= 0);
  for (const item of window) {
    assert(Number.isFinite(item.elapsedMs) && item.elapsedMs >= 0);
    if (isCli(item)) {
      if (item.exit !== 0) result.failedCliCalls++;
      result.cliCalls++;
      if (action('status')(item)) result.statusCalls++;
      result.cliMs += item.elapsedMs;
    } else if (item.command === 'git') result.gitMs += item.elapsedMs;
    else {
      assert.equal(item.argv[0], '-e', 'Unclassified engineering command');
      result.nodeCheckMs += item.elapsedMs;
    }
  }
  return { ...result, engineeringMs: result.gitMs + result.nodeCheckMs };
}
