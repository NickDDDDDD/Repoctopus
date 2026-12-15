import type { practice } from './practice';

type Slide = {
  title: string;
  lead: string;
  points?: [string, string][];
  quiz?: keyof typeof practice;
  command?: string;
  notes: string;
};

export const chapters: { topic: string; minutes: string; slides: Slide[] }[] = [
  {
    topic: '找到团队入口',
    minutes: '00–05',
    slides: [
      {
        title: '把一个需求交给多个仓',
        lead: '设置页要显示发布渠道。前端和后端分属两个仓，谁来保证它们说的是同一件事？',
        points: [
          ['Workspace', '团队从这里打开助手，共享配置和规格。'],
          ['Change', '描述这次要交付的结果，覆盖所有相关仓。'],
          ['Run', '记录这一次的进度、决定和证据。'],
        ],
        notes:
          '先请大家说说平时怎么对齐前后端，再介绍三个词。全程用模拟材料，不需要在生产仓创建任务。',
      },
      {
        title: '新同事从哪里开始？',
        lead: '同事给了你一个已经有 repoctopus.yaml 的团队仓。版本已核对，打开前端仓却没发现团队入口。',
        quiz: 'existing',
        notes:
          '让大家先举手，再选答案。团队首次接入用 repoctopus-init，日常开发用 repoctopus。单仓可以直接使用业务仓。',
      },
      {
        title: '用三条命令检查准备情况',
        lead: '已安装 CLI 的电脑，在团队 Workspace 的 PowerShell 中查看。没有演示仓也可以口头回答。',
        command:
          'repoctopus.cmd --version\nrepoctopus.cmd skill preview --workspace .\nrepoctopus.cmd run locate --json',
        notes:
          '分别请三个人解释版本、Skill 来源和活动任务。没有活动任务是正常结果。安装、升级和个人路径在文档的准备开发环境部分。',
      },
    ],
  },
  {
    topic: '审阅范围和方案',
    minutes: '05–13',
    slides: [
      {
        title: '先约定看得见的结果',
        lead: '在 web 的设置页只读展示 backend 的发布渠道。没有这个字段时显示「未知」。',
        points: [
          ['接口有值', 'channel 为 beta，页面显示 beta。'],
          ['旧版接口', '没有 channel 字段，页面显示「未知」。'],
          ['范围边界', '只展示，用户不能在这里切换渠道。'],
        ],
        notes:
          '给两人一组 30 秒，把自己的一个需求说成输入、输出、边界。完整流程经过 Open、Design、Build、Verify、Archive。',
      },
      {
        title: 'Open　能批准这份规格吗？',
        lead: '助手写下「设置页展示渠道，管理员可以从下拉菜单切换渠道，保存后更新服务端配置」。',
        quiz: 'scope',
        notes:
          '先指出多出的写操作。让一名同事说出怎么要求修改。把提案、规格、设计和任务四份材料打开审阅，材料生成不等于批准。',
      },
      {
        title: 'Design　测试能发现写死的值吗？',
        lead: '修订后的范围已经批准。助手准备用接口测试和前端编译来验收。假设页面永远显示 beta。',
        quiz: 'checks',
        notes:
          '让大家用反例攻击测试方案。明确完整流程需要第二次审阅。最好再试一个不是 beta 的返回值。',
      },
    ],
  },
  {
    topic: '选择开发方式',
    minutes: '13–18',
    slides: [
      {
        title: '先决定在哪里改，再决定谁来改',
        lead: '开发方式和测试顺序分别选择。仓库数量不会替你作决定。',
        points: [
          ['目录隔离', '专用分支用 current。同目录另开分支用 branch。并行保留目录用 worktree。'],
          ['谁来实施', '依赖紧密可由当前助手顺序做。边界清晰且工具支持时，可以分给子助手。'],
          ['谁来证明', 'TDD 先写失败用例。直接实施也要跑适用检查，提交验收依据。'],
        ],
        notes:
          '举例讨论两个仓共享一个尚未确定的接口时为什么不一定并行。请同事给出一条支持自己选择的事实。',
      },
      {
        title: '已知错误需要走多长的流程？',
        lead: '支付确实成功，回执也是成功，页面却按错误状态显示「付款失败」。约定明确，问题只在文案映射。',
        quiz: 'short',
        notes:
          'Hotfix 需要用户选定，Open 批准后直接 Build，再 Verify、Archive。追问如果要改公共接口怎么办。原 Run 升级，进入 Design 再批准。',
      },
    ],
  },
  {
    topic: '验证和交付',
    minutes: '18–23',
    slides: [
      {
        title: 'Verify　页面有截图，接口测了吗？',
        lead: '团队要求接口测试必须通过。报告只提供一张设置页截图，旁边写着「界面显示正常」。',
        quiz: 'mandatory',
        notes:
          '普通验收要逐项提供依据。团队登记的必检要有真实执行记录。请大家指出该去哪个仓查命令。',
      },
      {
        title: 'Archive　远端有可能已经收到了',
        lead: '你核对了各仓范围、源分支和目标分支。助手尝试创建合并请求时断线，没有拿到回复。',
        quiz: 'resume',
        notes:
          '先用 run locate 或 run status 找回原任务。恢复时核对远端事实。仅推送的团队要根据回执手工创建合并请求。完成交付不保证合入。',
      },
    ],
  },
  {
    topic: '维护团队工作流',
    minutes: '23–28',
    slides: [
      {
        title: '团队规则真的用上了吗？',
        lead: '团队把 API 兼容性规则绑定到 build.check，助手确认读取了它。',
        quiz: 'guidance',
        notes:
          '让大家说出规则和实际执行的区别。规则放在项目 Skill，绑定到 repoctopus.yaml，预览顺序，查看下一次审查结果。',
      },
      {
        title: '桌面上的进度停在 Build',
        lead: '一条任务显示「过期」，另一个项目还在刷新。现在能断定助手卡住了吗？',
        quiz: 'stale',
        notes:
          '演示放大任务、查看子助手和复制诊断。琥珀色提示代表等待决定，回到助手会话审阅。复制操作不会批准或发送。',
      },
      {
        title: '两次回退，平均是多少？',
        lead: 'SigNoz 里有三次任务。一次完成前回退两次，一次直接完成，另一次仍在等待。',
        quiz: 'metric',
        notes:
          '把等待的任务放进未结束分布。完成后才能算入回退分母。进一步追问缺少 Token 字段是不是等于零。',
      },
    ],
  },
  {
    topic: '换成自己的任务',
    minutes: '28–30',
    slides: [
      {
        title: '请同事说出接下来怎么做',
        lead: '两人一组，选一个手上的真实任务。先不看命令，再用文档核对。',
        points: [
          ['从哪里开始', '在哪个目录打开助手？已有任务怎么找到？'],
          ['何时能批准', '说出一个范围边界和一个能揭穿错误实现的反例。'],
          ['怎样算交付', '每个仓要核对什么？怎样知道远端有没有合入？'],
        ],
        notes: '互换角色，轮流给反馈。课后请团队维护者用一条真实的必检记录和看板数据复盘。',
      },
    ],
  },
];
