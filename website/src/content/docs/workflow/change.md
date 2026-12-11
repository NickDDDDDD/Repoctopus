---
title: 完成一次 Change
description: 从实际需求开始，审阅规格和方案，再验证并交付各仓的实现。
---

这页以一个跨仓需求为例：**让 Web 设置页显示 Backend 返回的发布渠道**。你可以把这个例子换成手头的实际需求。完成后，你能看到验证结果，以及各仓准备好的 PR 或 MR。

在已接入的 Workspace 打开 Agent，选择 `repoctopus`。描述要交付的结果、涉及的仓和目标分支。例如「在 web 的设置页展示 backend 返回的发布渠道，目标分支是 main。验收时确认页面显示和接口返回一致」。记下 Agent 返回的 Run ID。

如果只修复范围明确的已有缺陷，可以选择较短的流程。 [使用 Hotfix](../hotfix/)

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

### Open · 确认要交付什么

Agent 会核对需求和现有代码，给你看 Proposal、Spec、Design 和 Tasks。例如先确认「只展示渠道，不增加编辑功能」，再批准这一版范围和验收标准。

### Design · 确认怎么做和怎么验

核对相对 Open 的变化。例如后端应复用哪个接口，前端如何处理缺少渠道的情况，以及用什么检查证明两端一致。Agent 还会推荐执行模式和测试方式。审阅这份具体方案后再批准。

Open 和 Design 各有一次审批，先打开当前请求里的材料再决定。宿主能显示选项时可在会话中答复。 [在终端查看待审批请求](../recover/#等待你确认)

### Build · 让 Agent 实施

Agent 按工作包修改各仓，执行检查并记录评审结果。Runtime 发出明确的决定请求时才需要你处理，例如计划涉及跨仓顺序风险。

### Verify · 看验收结果

确认团队配置的检查确实运行。例如浏览器或测试读到的渠道与接口返回一致。如果缺少 Verify 配置，先补齐再续跑原 Run。实际检查失败时，查看失败命令及受影响的验收项。 [配置 Verify](../../team/verify/) · [恢复或排查](../recover/)

### Archive · 审阅并交付

审阅本次规格归档和各仓要发布的内容，批准后检查生成的 PR 或 MR。确认 Run 已记录交付结果后，在托管平台按团队流程处理评审与合入。换会话时提供原 Run ID。 [恢复已有 Run](../recover/)

## 看懂执行策略

完整流程会在 Design 推荐执行和测试两个选项。你可以结合变更规模和验收方式确认。

| 选项 | 含义 |
| --- | --- |
| `autonomous` | 当前 Agent 执行工作包。 |
| `subagent-driven-development` | 主 Agent 把适合独立执行的工作包交给子 Agent，再汇总结果。 |
| `tdd` | 先建立会失败的回归检查，再实现并验证通过。 |
| `direct` | 直接实现，再执行约定的测试和回归检查。 |

Runtime 会按阶段准备当前可用的 Skill，团队也能[加上自己的规则](../../team/skills/)。范围明确的现有缺陷可以走 [Hotfix](../hotfix/)。
