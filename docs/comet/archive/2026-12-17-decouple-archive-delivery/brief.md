# 目标

在 Repoctopus 1.3.0 将新 Run 的本地 Archive 与按授权执行的 Git 交付分开。

# 范围

沿用已确认的四份 OpenSpec 工件和逐项验收，归档只负责合并规格、保存本地结果并提供交付指引。保留历史恢复和遥测。

## 目录结构

### 修改

- app、domains、services、platform、plugins 负责本地归档、状态和交付指引
- skills、docs、openspec、website 负责交付边界与迁移说明
- test、scripts、verification 负责回归验证与安装包对比

# 非目标

不代替用户授权 Git 外部操作，不删除在途旧 Run 的记录，不改变发布版本号或合入分支。

# 验收示例

1. 1.3.0 新 Change 验收通过后可在本地完成 OpenSpec 归档，状态 completed 不依赖 commit、push、远端可用性或 MR。
2. 新流程停止使用发布意图、交付执行器、远端复核、发布日志、回执门禁和多轮全仓快照。按仓提供交付指引，默认保留，Agent 按另行授权处理 Git。
3. 保留范围、分支保护、验收和归档恢复，旧 Run 按原协议收尾。继续支持 SigNoz 和 Dashboard 的 token、Agent 和代码行数。
4. 验证无远端访问、未推送提交、团队 Skill、失败恢复和历史兼容，实测 Windows 三仓并与上轮对比，记录设计与限制。
