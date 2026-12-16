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

## 确认停在哪一步

| 当前情况 | 你该做什么 |
| --- | --- |
| 正在等审批 | [打开当前材料](#等待你确认) |
| 会话中断，任务尚未结束 | [恢复原 Run](#恢复原-run) |
| 刚换了 Repoctopus 版本 | [检查升级兼容性](#升级后继续原任务) |
| 验证受阻 | [区分配置问题和检查失败](#verify-缺少配置或检查失败) |
| 发布中断或已完成 | [核对交付记录](../deliver/) |

## 恢复原 Run

```text
请用 repoctopus 继续原来的 Run。先核对编号、工作目录和分支，无法唯一确定时问我。保留仍然有效的结果，遇到审批时展示材料并等我决定。发布结果不明确时先核对远端，不要重发或新建任务。
```

<details>
<summary>命令行 · 继续原 Run</summary>

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run resume --workspace . --run $runId --json
```

</details>

确认恢复后的编号与中断前一致。目录或分支不符时，回到原来的工作目录再继续。

## 等待你确认

```text
请打开当前 Repoctopus Run 的待审批请求，展示本次材料、相对上次的变化和可选操作，说明每个选择的影响。等我明确答复，不要代我批准。
```

<details>
<summary>命令行 · 查看请求并亲自答复</summary>

先只读查看当前请求。

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run decision --workspace . --run $runId --json
```

审阅完成后，如需在终端答复，在同一交互窗口执行。已在 Agent 会话中答复时跳过此步。

```powershell
repoctopus.cmd run decide --workspace . --run $runId
```

</details>

[按阶段核对材料](../change/#在关键节点审阅)，只对当前有效的请求答复一次。工具要求交互确认时，按它展示的选项亲自选择。

## Verify 缺少配置或检查失败

```text
请检查当前 Run 最近一次 Verify 的记录，区分配置缺失、环境问题和实际检查失败。列出受影响的验收条件、执行目录、失败原因和证据位置，提出修复与复验计划。
```

<details>
<summary>命令行 · 查看本次验证证据</summary>

请使用本次验证记录中的 Attempt ID。

```powershell
$attemptId = Read-Host '验证 Attempt ID'
repoctopus.cmd evidence inspect --attempt $attemptId --json
```

</details>

缺少配置时，先[补齐 Verify](../../team/verify/)。环境或实现有问题时，修复后在原 Run 复验。遇到 `migration_required` 时，保留现场并检查下方的版本要求。

## 升级后继续原任务

先暂停其他正在处理这个 Run 的 Agent，备份本机运行记录和相关分支。用准备接续任务的版本检查兼容性。

```text
请只读检查当前 Repoctopus 版本能否继续原 Run。先核对版本和 Run ID，再检查是否支持升级预检。告诉我兼容性结果、受影响的任务和需要复核的新提交。暂不转换记录或恢复执行。
```

<details>
<summary>命令行 · 只读检查升级兼容性</summary>

先运行 `repoctopus.cmd run --help`。支持 `run upgrade-check` 时执行下面的命令。

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run upgrade-check --workspace . --run $runId --json
```

提示新增提交时，在对应仓用 `git log --stat` 和 `git diff` 核对指定范围。确认后，按诊断将 `--reviewed-heads` 和核对过的完整提交号传给预检或恢复命令。

</details>

| 结果 | 下一步 |
| --- | --- |
| `same` 或 `compatible` | [恢复原 Run](#恢复原-run) |
| `convert` | 核对需要重做的工作，确认后恢复原 Run，系统会再次检查并转换 |
| `blocked` | 按原因排查。协议未知时保留现场，用原版本检查 |
| `terminal` | 查看原结果，无需恢复 |

出现新增提交时，要求 Agent 逐仓展示差异。仅在你核对整个范围后，才能用已审阅的完整提交号继续。混入无关改动或历史分叉时先停下，不要强推或重置分支。

## 归档已经推送，Run 仍在等待

仅在 Runtime 提示 `run recover-archive` 时使用。先备份原 Run，确认关闭结果已被接受，检查归档提交与原分支。查不到真实远端提交或有操作在途时，请保留现场。

```powershell
$runId = Read-Host '原 Run ID'
$archiveCommit = Read-Host '已核对的归档提交完整哈希'
repoctopus.cmd run recover-archive --workspace . --run $runId --archive-commit $archiveCommit --json
```

成功后[恢复原 Run](#恢复原-run)。仓库、配置或归档内容核对失败时，先按诊断定位差异，不要手动改运行记录或再次归档。

## 从 v0.1.10 恢复归档前的 Design 返修

仅当 v0.1.10 的任务已通过 Verify、归档前修订过规划，且反复要求执行 `specification.plan` 时，才需要排查旧版交接。新版支持升级预检时，优先按[升级后继续原任务](#升级后继续原任务)处理。

```text
请核对原 Run 是否符合 Repoctopus 旧版 Design 返修恢复条件。检查当前版本、待领取的工作、旧认领记录、未决结果和各仓改动。先说明是否能安全交接和需要备份的内容，等我确认后再处理。不要删除认领记录或伪造结果。
```

<details>
<summary>命令行 · 检查并交接旧版 Design 返修</summary>

先确认版本、当前阶段和工作状态。

```powershell
repoctopus.cmd --version
$runId = Read-Host '原 Run ID'
repoctopus.cmd run status --workspace . --run $runId --json
```

仅在下方版本和交接条件都满足、没有操作在途且已备份时，在同一窗口执行交接。成功后按[恢复原 Run](#恢复原-run)继续。

```powershell
repoctopus.cmd run recover-design --workspace . --run $runId --json
```

</details>

- v1.0.0 不支持专用恢复。v1.0.1、v1.0.2 和 v1.1.0 需要显式交接。旧认领阻挡 v1.0.1 时，先[升级到 v1.0.2 或兼容的新版本](../../start/install/#从旧版升级)。
- v1.2.0 可以核对中断前已提交的 Design 结果，保留原提交继续校验，无需重新录入。业务分支变基或已经合入时，先核对提交和目标分支，再按[恢复机制说明](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/runtime-state.md)显式提交已审阅的范围。
- 已有审批请求时先审阅。返修工作已被领取、仍有操作在途、发布结果不明或配置变化时，先排查，保留原记录。
- 已勾选任务缺少回执时，先核对任务编号和验收范围。编号误改就还原。确实改过验收条件时，只取消对应任务的勾选，按团队流程提交并推送后再试。设计预检受阻时，核对任务编号与 `covers` 的对应关系。
- 交接成功后，用同一版本恢复原 Run，重新审阅设计并核对后续验收与交付。仍提示 `migration_required` 时，保留脱敏状态、相关 Work ID 末尾和检查轮次。[恢复机制说明](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/runtime-state.md)

## 提取诊断摘要

在 Workspace 主动选择 `repoctopus-dignos`。不知道 Run ID 也可以从候选任务中选择。

```text
请用 repoctopus-dignos 为我要排查的任务生成本地脱敏报告。任务不明确时让我选择。告诉我文件路径、首个已知异常和缺失的信息，不要上传报告。
```

<details>
<summary>命令行 · 选择任务并生成本地报告</summary>

```powershell
repoctopus.cmd run diagnose --preview
```

```powershell
$runId = Read-Host '需要诊断的 Run ID'
repoctopus.cmd run diagnose --run $runId
```

</details>

在 `.repoctopus/diagnostics/` 打开报告。如果 Git 没有忽略报告，工具会拒绝写入。分享前核对脱敏内容，补充复现步骤、预期和实际表现，去除凭据和私有信息，再手动[提交问题](https://github.com/NickDDDDDD/Repoctopus/issues)。
