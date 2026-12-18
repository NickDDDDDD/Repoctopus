// One monotonic clock per CLI process. Each interval is the union of active children.
function clock(now = () => performance.now()) {
  const clocks = {
    git: { active: 0, ms: 0 },
    openspec: { active: 0, ms: 0 },
    combined: { active: 0, ms: 0 },
  };
  return {
    start(tool) {
      const since = now();
      const timers = [clocks[tool], clocks.combined];
      for (const t of timers) if (t.active++ === 0) t.start = since;
      return () => {
        const end = now();
        for (const t of timers) if (--t.active === 0) t.ms += end - t.start;
        return end - since;
      };
    },
    read() {
      const duration = (t) => (t.active ? null : Math.round(t.ms));
      return {
        gitMs: duration(clocks.git),
        openspecMs: duration(clocks.openspec),
        childMs: duration(clocks.combined),
      };
    },
  };
}
exports.clock = clock;
