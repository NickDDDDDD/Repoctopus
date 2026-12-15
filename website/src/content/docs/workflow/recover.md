---
title: 恢复 Run 与排查
description: 跨会话续跑，查看待审批事项，并提取可分享的诊断摘要。
---

换会话、重启或遇到阻塞时，在原 Workspace 运行 `repoctopus.cmd run locate --json` 查找活动 Run。知道变更名时，加上 `--change 变更名`，也能查看其终态。查找只读，不会推进流程。存在多个候选时先选定变更，找不到时先检查工作目录，不要重复启动。

已知原 Run ID 时，可以直接查看上次停的位置。回到运行它的 Workspace，在 Agent 中说「查看这个 Run 现在需要我做什么」，也可以在终端只读查询。

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run status --workspace . --run $runId --json
```

先看阶段、等待原因和 Runtime 给出的下一步。常见情况可以按下面的顺序处理。

| 看到什么 | 接下来做什么 |
| --- | --- |
| Open 或 Design 等待你的选择 | 打开当前审批请求和材料。 [等待你确认](#等待你确认) |
| Agent 中断，已有工作可以续跑 | [恢复原 Run](#恢复原-run)，沿用已接受的工作和审批。 |
| Build 完成后提示缺 Verify 配置，或检查失败 | 按诊断补配置或修复检查。 [Verify 缺少配置或检查失败](#verify-缺少配置或检查失败) |
| Run 已完成 | 使用原交付结果，在托管平台查看现有 PR 或 MR。 |

## 恢复原 Run

在 Agent 中说「继续这个 Run」，并提供同一个 Run ID。以下命令也能检查并恢复它。

```powershell
repoctopus.cmd run resume --workspace . --run $runId --json
```

Runtime 会核对当前阶段和 checkout。提示 checkout 不符时，先找回原先选定的目录和分支。发布状态未知时，用原 Run 继续，让 Runtime 核对是否已经生成 PR 或 MR。

## 等待你确认

Open 或 Design 正在等待时，先在 Agent 会话打开本次交付件。CLI 也能读取当前请求以及要审阅的材料。

```powershell
repoctopus.cmd run decision --workspace . --run $runId --json
```

确实需要自己在终端回传选择时，使用下面的交互命令。先阅读实际文件和当前提案，再决定批准、修改或拒绝。

```powershell
repoctopus.cmd run decide --workspace . --run $runId
```

## Verify 缺少配置或检查失败

- 缺少验证 Profile 时，在当前 Workspace [配置 Verify](../../team/verify/)，获批后继续原 Run。
- 检查实际失败时，先看失败的命令和它关联的验收项。Runtime 有可能重新派发受影响的工作。
- 出现 `migration_required` 时，使用创建该 Run 的原版本恢复并保留现有证据。 [恢复机制参考](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/runtime-state.md)

## 提取诊断摘要

在 Windows Dashboard 放大目标 Run，展开「运行与诊断详情」，点击「复制诊断摘要」。先核对摘要，再连同版本、碰到问题时的操作和预期结果粘贴到 GitHub Issue。 [打开 Issues](https://github.com/NickDDDDDD/Repoctopus/issues)
