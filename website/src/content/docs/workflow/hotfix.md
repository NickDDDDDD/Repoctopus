---
title: 使用 Hotfix
description: 修复范围明确的现有缺陷，并保留审批、回归验证和归档。
---

Hotfix 适用于行为已知、改动可控的缺陷，例如保存成功后显示了错误提示。新功能、公开接口或架构变动适合走[完整流程](../change/)。

## 开始一个 Hotfix

在 Workspace 的 `repoctopus` 会话里说「用 Hotfix 修这个问题」，提供可复现现象和期望行为。如果 Agent 先推荐 Hotfix，选定后才会按该模式启动。

**Open → Build → Verify → Archive**

Open 会展示 Proposal、Spec、Design 和 Tasks。你批准已记录的范围后，Runtime 以 `autonomous + direct` 进入 Build。Agent 尽量先复现问题，定位并修复原因，再运行回归检查。Verify 和 Archive 沿用正常的检查和交付步骤。

准备好适用的检出和隔离方式后，也可以从终端明确启动。

```powershell
$changeId = Read-Host '本次 Change ID'
$target = Read-Host '团队目标分支'
$isolation = Read-Host '已准备的隔离方式（current、branch 或 worktree）'
repoctopus.cmd run start --change $changeId --target $target --isolation $isolation --mode hotfix --json
```

## 在同一 Run 升级

如果修复必须改动公开接口、架构或已经批准的范围，先让 Agent 解释为什么需要完整方案。确认升级后，Runtime 在原 Run 派发 Design。审阅并批准新方案后才会继续实现。

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run revise-strategy --run $runId --mode full --json
```

如果只是中断，按[恢复 Run](../recover/)使用原 ID，继续原来的 Hotfix。
