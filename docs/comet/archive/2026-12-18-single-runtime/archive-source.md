# 归档材料来源

- Parent Run: retire-legacy-runtime
- Archive Action: retire-legacy-runtime:13
- Contract: retire-legacy-runtime:1
- Candidate: 2bffd95d70683547f17987016dd816a31a98c402
- Verifier: 01a27e43-bdd2-7462-af3b-e8c664d26e66
- Integration Action: retire-legacy-runtime:12

- brief.md
- specs/single-runtime/spec.md

## Parent 原始简报

# 1.4.0 单工作流开发
## 目标
落实已确认的七项退役与优化计划，日常操作沿用 Comet Native 的高层交互。1.3.0 是最后一个旧 Run 执行版本。旧 Run 如需处理请使用 1.3.0 在原工作区收尾。新 Run 使用 Shape、Build、Verify 和本地 Archive。
## 范围和决定
先更新 scripts、eval、发布验证与 CI，再集成 Runtime、CLI、领域、平台、文档及测试。保留多仓写入边界、历史只读、Dashboard、SigNoz、团队 Skill、分支保护和 tasks-v1 恢复。验收按用户原始授权自动推进。
## 非目标
不发布、不创建标签、不推送开发分支、不重写用户存量数据。不把评估校验移入运行时。
## 验收
- A1 唯一可执行工作流是 tasks-v1。禁止创建、升级、调度和发布 Legacy，保留旧 Run 只读、历史遥测与新 Run 的恢复和手动结束。
- A2 删除旧命令、协议、Schema 和 Skill 路径，更新产品文档、四份 OpenSpec 与版本元数据。
- A3 移除旧 Build 编排、执行回执及默认机器证据绑定。保留用户审批、边界保护、团队 Verify Skill 和本地 Archive。
- A4 减少新流程重复 Git 和 OpenSpec 探测，写入边界不使用过期状态，实测成本如实报告。
- A5 Git 启动拒绝、缺少可执行文件与非法仓库正确区分，并有回归测试。
- A6 CI、Release 和 Eval 退役旧执行、跨旧版本升级及发布夹具，验证新流程与实际包，保留相关历史回归。
- A7 用同一评估器和任务从官方 1.3.0 与本地 1.4.0 开发包实测，报告质量、性能、用量、失败和限制，不发版、不打标签。
