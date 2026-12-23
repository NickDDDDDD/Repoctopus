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
# 含空格、中文的原因用 UTF-8 参数数组传给 Windows 包装器
$file = New-TemporaryFile
try {
  @('run','recover','--run',$run,'--to',$to,'--confirm',$preview.result.confirmation,'--reason',$reason,'--json') | ConvertTo-Json | Set-Content -LiteralPath $file.FullName -Encoding utf8
  repoctopus.cmd --args-file $file.FullName
} finally {
  Remove-Item -LiteralPath $file.FullName
}
```

## 等待你确认

在 Agent 会话核对当前请求的提案、行为规格、设计、任务和允许写入的仓库。说明需要修改的内容，或者明确批准。若请求已经变化，请按最新材料重新决定。

**先答复，再修改。** 审批人要求修改时，保留原 requestId 和 proposalHash，用原请求的答复模板提交 `revise`。随后修改文档，再提交 Shape。已经改过文件也可以提交真实的修改或拒绝意见。旧批准不能授权新内容。`needs-correction` 只表示输入字段有误。

若文件已改且需要审阅新方案，在原目录核对 `shape.json` 的 Run ID 和各仓角色，然后重新送审。无需回退已提交的文件，也不用结束任务。

```powershell
$run = Read-Host '原 Run ID'
repoctopus.cmd run next --run $run --shape-file .\shape.json --auto --json
```

## 失败或手动结束后重启

仅当原任务失败或已手动结束，并且仍要完成同一需求时，在原 Workspace 使用支持 `--restart` 的版本。先确认分支起点正确。重启沿用现有文件与 Change ID，生成独立 Run ID，重新确认范围和审批。它不会修正已有分支的基线，也不继承旧批准。普通启动会定位到最近一次尝试。

```powershell
$change = Read-Host '原 Change ID'
$target = Read-Host '原目标分支'
$isolation = Read-Host '原隔离方式 current、branch 或 worktree'
repoctopus.cmd run start --change $change --target $target --isolation $isolation --restart --auto --json
```

## Verify 缺少配置或检查失败

核对每个验收项的实际结果、尚未运行的检查和团队绑定的 Verify Skill。检查失败时，保留失败原因并回到 Build 修正。需要独立复核时由另一执行者验收。不要把没有运行的检查写成通过。

## 提取诊断摘要

在工作区运行以下命令，核对要诊断的 Run 和脱敏范围。向团队分享前再复核一次内容。

```powershell
repoctopus.cmd run diagnose --preview
```

## 历史 Run

在原工作区运行 `repoctopus.cmd run status --run <id> --json`，查看 `nextActions`。1.4 系列只执行 `tasks-v1`。旧协议任务保留只读查询。当前 CLI 无法复用旧模板的 `writeScopes` 授权。出现版本差异时，先核对启动版本和 `Get-Command repoctopus.cmd -All`。启动记录缺失时查原安装或诊断报告。若是同协议配置变化，先检查团队 Skill、工作流和仓库绑定。

如提示 `run work-content` 等命令已退役，当前任务用 `repoctopus.cmd run next --run <id> --details --json` 只读查看下一步。历史任务按提示临时调用原版本。以下示例仅适用于确认由 1.3.0 启动的任务。确认状态和检出目录正确后，可在同一命令中把 `run status` 换成 `run resume`。保留原 Run 文件。

```powershell
$run = Read-Host '旧任务的 Run ID'
npx.cmd --yes --ignore-scripts --legacy-peer-deps --package=https://github.com/NickDDDDDD/Repoctopus/releases/download/v1.3.0/repoctopus-1.3.0.tgz repoctopus run status --run $run --json
```
