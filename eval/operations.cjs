// Only these public operation labels may leave the CLI process. Never use
// an argument value (repository, path, change, ref, etc.) as a trace key.
const purposes = {
  git: {
    status: '读取分支与工作区改动',
    'rev-parse': '定位仓库、工作树或提交',
    'remote get-url': '读取已配置的远端地址',
    'check-ref-format': '校验分支命名',
    'ls-files -v': '检查隐藏的索引项',
    'ls-tree': '枚举提交中的文件',
    'merge-base': '查找共同祖先',
    'ls-files': '列出索引文件',
    'merge-base --is-ancestor': '核对候选提交的祖先关系',
    'log --name-only': '枚举提交涉及的路径',
    'diff --numstat': '统计代码增删行数',
    diff: '比较文件差异',
    'worktree list': '定位已登记的工作树',
    'symbolic-ref': '读取符号引用',
    branch: '查询或操作分支',
    'ls-remote': '查询远端引用',
    fetch: '获取远端引用',
    push: '推送提交',
    show: '读取提交内容',
    config: '访问 Git 配置',
    other: '其他 Git 操作',
  },
  openspec: {
    context: '确认当前 OpenSpec 上下文',
    'store list': '核对登记的 Store',
    list: '枚举活动变更',
    'new change': '创建变更',
    status: '读取变更结构及完成状态',
    'instructions proposal': '获取提案指引',
    'instructions design': '获取设计指引',
    'instructions specs': '获取规格指引',
    'instructions tasks': '获取任务指引',
    show: '读取变更内容',
    'validate change': '校验变更',
    'validate spec': '校验正式规格',
    validate: '执行校验',
    archive: '执行正式归档',
    other: '其他 OpenSpec 操作',
  },
};

function classify(tool, args) {
  let i = 0;
  if (tool === 'git') {
    while (i < args.length && args[i].startsWith('-')) {
      if (['-C', '-c', '--git-dir', '--work-tree'].includes(args[i])) i++;
      i++;
    }
  }
  const cmd = args[i],
    sub = args[i + 1],
    dict = purposes[tool];
  const end = args.indexOf('--', i + 1);
  const flags = args.slice(i + 1, end < 0 ? args.length : end);
  if (cmd === 'validate' && tool === 'openspec') {
    const type = flags.indexOf('--type');
    if (type >= 0 && ['spec', 'change'].includes(flags[type + 1]))
      return 'validate ' + flags[type + 1];
  }
  for (const label of Object.keys(dict)) {
    const [verb, qualifier] = label.split(' ');
    if (
      cmd === verb &&
      qualifier &&
      (qualifier.startsWith('-') ? flags.includes(qualifier) : sub === qualifier)
    )
      return label;
  }
  return typeof cmd === 'string' && !cmd.includes(' ') && Object.hasOwn(dict, cmd) ? cmd : 'other';
}

// Duration is cumulative per invocation, including parallel work. The union
// clocks still measure actual time with at least one active child.
function recorder(timer) {
  const operations = [];
  function start(tool, args) {
    const command = classify(tool, args);
    let item = operations.find((x) => x.tool === tool && x.command === command);
    if (!item) {
      item = { tool, command, count: 0, ms: 0 };
      operations.push(item);
    }
    item.count++;
    const stop = timer.start(tool);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      item.ms += stop();
    };
  }
  return { start, operations };
}
module.exports = { purposes, classify, recorder };
