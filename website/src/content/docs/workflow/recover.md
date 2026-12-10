---
title: 恢复 Run 与排查
description: 跨会话续跑，查看待审批事项，并提取可分享的诊断摘要。
---

拿到原 Run ID 后，回到运行它的 Workspace。你可以在 Agent 会话说「继续这个 Run」，或使用下面的 CLI。先查看，再决定是否恢复。

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run status --workspace . --run $runId --json
repoctopus.cmd run resume --workspace . --run $runId --json
```

Runtime 会核对当前状态、阶段和 checkout。沿用原 Run 可以保留已接受的工作和审批。若当前 checkout 与绑定不同，先找回已选的目录和分支，再按诊断提示继续。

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
- 发布结果未知时，保留并恢复当前 Run，由 Runtime 核对已有发布结果。
- 出现 `migration_required` 时，使用创建该 Run 的原版本恢复并保留现有证据。 [恢复机制参考](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/runtime-state.md)

## 提取诊断摘要

在 Windows Dashboard 放大目标 Run，展开「运行与诊断详情」，点击「复制诊断摘要」。先核对摘要，再连同版本、碰到问题时的操作和预期结果粘贴到 GitHub Issue。 [打开 Issues](https://github.com/NickDDDDDD/Repoctopus/issues)
