# Human Decision 协议

Repoctopus 使用版本化 `HumanDecisionRequest/Response` 表达必须由人确认的边界。Agent 可以准备材料，不能伪造用户批准。

## 可信通道

Shape 审批前，Agent 先在当前对话里把四类 OpenSpec 材料串成一段简短说明，讲清用户会看到哪些变化、涉及哪些仓库、准备怎么改、有哪些风险、怎么验收。涉及流程分支或跨服务调用时，可配一张 Mermaid 流程图或时序图。即使聊天工具无法渲染图表，也能从文字读懂方案。重新送审时，Agent 会指出相对上次的修改。摘要只在会话中展示，原文链接和完整验收条件仍随审批请求展示。

Change 生命周期的 Host 可以使用原生提问工具，或在没有此工具时展示对话选项并等待你的真实答复，再通过公开 CLI 回传。Runtime 核对 Run、请求、提案、阶段和允许选项。新 Run 在 Shape 一次确认当前需求、验收标准、隔离和写入约束。修复和功能使用相同的四类材料。Shape 将设计中的改法放在审批开头，保留文档链接、范围和逐项验收。`run next --shape-file <file> --run <id> --auto --json` 内嵌的 `result.decision` 与 `run decision` 的 `result` 用法相同。Shape 的隔离已在提案中固定，回复中不再传入。

Host 负责如实关联真实答复或仍覆盖当前提案的明确委托。CLI 从本机执行上下文取得主体，来源记为 `cli`，另记 `native | conversation` 渠道和授权依据；响应文件不是独立的人类点击证明，也不会被冒充为经过 IDE SDK 认证的会话。默认选项、没有回复和普通 Work Outcome 都不构成批准。

项目配置、交付与需求冲突使用各自原有合同，不由新增生命周期入口批准。没有真实用户交互上下文时，继续使用交互式终端。

## Change 生命周期

以下 PowerShell 命令在 Workspace 根运行。把带尖括号的值替换为实际标识或文件路径，保留引号。Host 遇到 `ask` 时，先用当前 Run ID 读取请求。CLI 的 JSON 外层通过 `result.presentation.messageMarkdown` 提供可直接转发的正文，通过 `result.presentation.codearts` 提供展示状态，通过 `result.presentation.choiceArgv` 提供回传命令。

```powershell
repoctopus.cmd run decision --workspace . --run '<run-id>' --json
```

Shape 展示 proposal.md、设计、行为规格和任务清单。检查仓库、分支、写入范围和约束。隔离方式随 Shape 提交，决定文件只需记录实际答复。填写返回的 responseTemplate 并保留请求标识。

```powershell
repoctopus.cmd run decide --run $run --response-file response.json --json
```

响应字段见[生命周期决定 Schema](schemas/lifecycle-human-decision-response.schema.json)。等待真实答复或确认已有授权覆盖当前提案。提案变化后重新读取当前请求。
