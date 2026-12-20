---
title: 中断后接着做
description: 找回原任务，查明等待原因，处理审批、升级、验证失败和诊断。
---

回到原来的 Workspace 和分支，选择 `repoctopus`。先查进度，确认是同一项工作后再继续。

## 先找回编号

```text
请只读查找当前 Workspace 的 Repoctopus 任务，列出需求名、Run ID、工作目录、目标分支、当前阶段和等待原因。有多个候选时让我选择。不要启动或推进任务。
```

<details>
<summary>命令行 · 定位并查看原 Run</summary>

在原 Workspace 执行。已知需求名时，可给第一条命令加 `--change` 并传入变更名，查找已结束的任务。

```powershell
repoctopus.cmd run locate --json
```

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run status --workspace . --run $runId --json
```

</details>

知道需求名或 Run ID 时可以一并发给 Agent。找不到任务时，核对是否打开了原来的工作树，是否需要查询已结束的记录。

## 中断后继续

先在原工作区查看状态。确认是同一任务后，按当前步骤的提示恢复。

```powershell
$run = Read-Host 'Run ID'
repoctopus.cmd run status --run $run --json
repoctopus.cmd run resume --run $run --json
```

如果实现已经提交，可以从 Build 恢复到 Verify。启用独立复核时追加 `--runner` 并填写真实实施者。已有匹配的成功复核时，可以从 Verify 恢复到 Archive。选择 end 会结束当前任务，保留文件、分支与未决事项，规格仍未归档。

```powershell
$to = Read-Host '选择 verify、archive 或 end'
$preview = repoctopus.cmd run recover --run $run --to $to --json | ConvertFrom-Json
$preview.result | ConvertTo-Json -Depth 12
```

核对预览、风险和目标后再执行确认。工作区或状态已变化时重新预览。

```powershell
$reason = Read-Host '本次恢复原因'
repoctopus.cmd run recover --run $run --to $to --confirm $preview.result.confirmation --reason $reason --json
```

## 等待你确认

在 Agent 会话核对当前请求的提案、行为规格、设计、任务和允许写入的仓库。说明需要修改的内容，或者明确批准。若请求已经变化，请按最新材料重新决定。

## Verify 缺少配置或检查失败

核对每个验收项的实际结果、尚未运行的检查和团队绑定的 Verify Skill。检查失败时，保留失败原因并回到 Build 修正。需要独立复核时由另一执行者验收。不要把没有运行的检查写成通过。

## 提取诊断摘要

在工作区运行以下命令，核对要诊断的 Run 和脱敏范围。向团队分享前再复核一次内容。

```powershell
repoctopus.cmd run diagnose --preview
```

## 历史 Run

1.4.0 只执行 `tasks-v1`。旧协议 Run 和由旧协议交接的 Run 保留状态、轨迹、Dashboard 与遥测查询。请在原工作区用 1.3.0 完成或结束旧任务。不要修改状态文件或重新创建同名 Change。

```powershell
$run = Read-Host '旧任务的 Run ID'
npx.cmd --yes --ignore-scripts --legacy-peer-deps --package=https://github.com/NickDDDDDD/Repoctopus/releases/download/v1.3.0/repoctopus-1.3.0.tgz repoctopus run status --run $run --json
```
