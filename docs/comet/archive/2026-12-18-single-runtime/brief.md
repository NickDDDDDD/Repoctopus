# single-runtime

子任务归档: retire-legacy-runtime

本归档仅覆盖以下已确认验收项。Spec 是 Parent 已确认内容的快照，不表示独立 Child Spec 变更或新增验收。

- A1: 唯一可执行工作流是 tasks-v1。禁止创建、升级、调度和发布 Legacy，保留旧 Run 只读、历史遥测与新 Run 的恢复和手动结束。
- A2: 删除旧命令、协议、Schema 和 Skill 路径，更新产品文档、四份 OpenSpec 与版本元数据。
- A3: 移除旧 Build 编排、执行回执及默认机器证据绑定。保留用户审批、边界保护、团队 Verify Skill 和本地 Archive。
- A4: 减少新流程重复 Git 和 OpenSpec 探测，写入边界不使用过期状态，实测成本如实报告。
- A5: Git 启动拒绝、缺少可执行文件与非法仓库正确区分，并有回归测试。

[Parent Spec](spec.md) · [来源与原始简报](archive-source.md) · [验收记录](verification.md)
