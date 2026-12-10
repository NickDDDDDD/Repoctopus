---
title: 完成一次 Change
description: 从实际需求开始，审阅规格和方案，再验证并交付各仓的实现。
---

在已接入的 Workspace 根目录打开 Agent，调用 `repoctopus`，告诉它这次要交付的结果、相关仓和目标分支。可以直接描述一个真实需求，例如「让前端展示后端返回的发布渠道，目标分支是 main」。后续会话用 Agent 返回的 Run ID 继续。

Change 是一起交付的规格和任务。Run 记录这次执行的进度、审批和验证结果，帮助团队恢复到同一位置。

## 选择工作区隔离

隔离决定本次 Run 在哪套 Git checkout 上执行。启动前，Agent 会检查实际目录并给出选择。

| 方式 | 适用场景 |
| --- | --- |
| 当前检出 `current` | 现有工作目录干净，当前分支可用于交付。 |
| 同目录新分支 `branch` | 需要单独的变更分支，可以在当前目录串行开发。 |
| 独立工作树 `worktree` | 同时推进多个 Change，各自保有独立目录。 |

明确要并行时会选择 worktree。当前有未提交改动或其他活动 Change 时，Agent 会展示可用选项。工作开始后，同一个 Run 续跑时保留已选的隔离和绑定。你可以在 Workspace 里只读预览。

```powershell
$changeId = Read-Host '本次 Change ID'
$target = Read-Host '团队目标分支'
repoctopus.cmd run isolation --change $changeId --target $target --json
```

## 在关键节点审阅

| 阶段 | Agent 和 Runtime 做什么 | 你需要做什么 |
| --- | --- | --- |
| **Open** | 核对需求和现有代码，准备 Proposal、Spec、Design 和 Tasks。 | 打开 Agent 展示的材料，确认需求范围与验收标准。 |
| **Design** | 细化工程方案、验证计划和执行策略。 | 审阅相对 Open 的变化，批准方案及策略。 |
| **Build** | 按工作包实现、验证当前实现并记录审查结果。 | 处理 Runtime 明确发出的决定，例如涉及交付风险的计划。 |
| **Verify** | 运行团队配置的实际检查并保存结果。 | 缺验证配置时补齐，有返工时查看具体失败与检查证据。 |
| **Archive** | 准备归档和各仓的交付内容。 | 审阅交付并批准发布。之后在托管平台处理 PR 或 MR 的审查与合入。 |

Open 或 Design 时，等 Agent 展示本次审批的文档再决定。宿主支持原生选项时，可以直接在会话答复。需要使用终端时，按[恢复与排查](../recover/#等待你确认)打开当前请求。

## 看懂执行策略

完整流程会在 Design 推荐执行和测试两个选项。你可以结合变更规模和验收方式确认。

| 选项 | 含义 |
| --- | --- |
| `autonomous` | 当前 Agent 执行工作包。 |
| `subagent-driven-development` | 主 Agent 把适合独立执行的工作包交给子 Agent，再汇总结果。 |
| `tdd` | 先建立会失败的回归检查，再实现并验证通过。 |
| `direct` | 直接实现，再执行约定的测试和回归检查。 |

Runtime 会按阶段准备当前可用的 Skill，团队也能[加上自己的规则](../../team/skills/)。范围明确的现有缺陷可以走 [Hotfix](../hotfix/)。
