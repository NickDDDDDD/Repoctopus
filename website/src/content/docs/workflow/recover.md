---
title: 中断后接着做
description: 查明助手在等什么，找回原来的进度，避免重做已完成的工作。
---

昨天两个仓都改完了，今天会话却是空的。先回到昨天使用的 Workspace 和分支。**先查再继续**，这样才能沿用原来的审批和工作结果。

## 先找回编号

在助手里选 `repoctopus`，告诉它「查找正在做的发布渠道需求，先告诉我停在哪里、在等谁」。也可以在 Workspace 终端只读查找。

```powershell
repoctopus.cmd run locate --json
```

- 只有一个匹配项，核对需求名，记下 Run ID。
- 同时有几项工作，按需求名、目录和目标分支确认。找不到时，先检查是否打开了另一个工作树。
- 已经知道变更名，可以加 `--change 变更名` 查看这次任务，包括已经结束的结果。

## 确认停在哪一步

知道 Run ID 后，运行下面两行。后面的命令都在同一窗口复用这个编号。

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run status --workspace . --run $runId --json
```

| 查到的情况 | 你现在该做什么 |
| --- | --- |
| Open 或 Design 在等人 | [打开当前材料再作决定](#等待你确认) |
| 助手中断，任务还在进行 | [继续原来的工作](#恢复原-run) |
| 已完成开发，检查没有通过 | [分清缺配置和真实失败](#verify-缺少配置或检查失败) |
| 已经 `completed` | 查看交付记录，核对远端分支或合并请求即可 |

## 恢复原 Run

在助手里说「继续这个编号的 Run，保留已完成的工作」。从终端恢复时用下面的命令。

```powershell
repoctopus.cmd run resume --workspace . --run $runId --json
```

**核对结果**　编号应当与中断前相同。提示目录或分支不符时，回到当初选择的检出再试。如果创建 PR 时断线，让原 Run 先核对远端结果，不要手工重复创建。

## 从 v0.1.10 恢复归档前的 Design 返修

如果已经通过 Verify，修改规划后助手却反复领取 `specification.plan`，先暂停自动重试。回到原工作目录，用上面的 `run status` 检查是否正在等待领取 Design 工作。已经有审批请求时，直接审阅当前材料。

**版本限制**　公开的 v1.0.0 可以读取旧记录，直接执行 `resume` 可能提示 `migration_required`。以下命令需要维护者提供的独立候选恢复包，公开 v1.0.0 不含该命令。仅支持已核验的内置组合和归档前的 Design 重派。已有在途操作、发布结果未明或配置变化时，请保留现场并先排查。

1. 暂停其它操作该 Run 的助手。核对仓库根目录、分支和远端，确保工作区干净。备份 Workspace 中的运行记录和涉及的 Git 分支。保留已安装的 v1.0.0。
2. 在同一 PowerShell 窗口设置原编号和已核实来源的恢复包路径。命令将恢复包安装到独立临时目录，不替换全局 CLI。

```powershell
$runId = Read-Host '原 Run ID'
$package = Read-Host '恢复包 .tgz 的完整路径'
$tool = Join-Path $env:TEMP ("repoctopus-recovery-" + [guid]::NewGuid())
npm.cmd install --ignore-scripts --no-audit --no-fund --prefix $tool $package
if ($LASTEXITCODE -ne 0) { throw '安装失败，请检查恢复包' }
$bridge = Join-Path $tool 'node_modules/.bin/repoctopus.cmd'
& $bridge run recover-design --workspace . --run $runId --json
```

3. 如果提示业务仓有新提交，请逐仓用 `git log --stat` 和 `git diff` 核对提示中的提交范围。只有确认整个范围都属于本次需求时，才按提示附上 `--reviewed-heads` 重试。值为仓库 ID 和完整提交号，例如 `web-front=完整提交号`，多仓用逗号分隔并用引号包住。受影响的包及其依赖方会重新执行。混入他人提交、超出写入范围或历史分叉时停止，不要强推或重置分支。
4. 若提示 `checked tasks without matching Runtime receipts`，核对列出的任务。编号误改时还原原编号。验收条件确实改过时，只把这些任务在 `tasks.md` 中的勾选从 `[x]` 改回 `[ ]`。提交并推送后重试，让 Runtime 根据重新执行的结果记录完成。保留其他有效任务的勾选。
5. 看到 `adopted: true` 或重复执行得到的 `adopted: false` 后，切回平时使用的 v1.0.0，在原 Workspace 继续同一个 Run。

```powershell
repoctopus.cmd run resume --workspace . --run $runId --json
```

让助手继续当前 Design。看到 `change.design-preflight-blocked` 时，按提示核对任务编号与 Verify 的 `covers`。例如同一任务误改编号时，保留实际需求并修正引用，提交、推送后让助手继续。若验收范围确实变了，请先核对新的验收要求。不要用通配符消除错误。

重新审阅并批准修订后的设计。让助手完成必要的 Build、Verify 和 Archive。用原编号确认状态为 `completed`，核对归档规格、各仓提交和发布回执。中途断开时先恢复原 Run，避免手工重复发起合并请求。

## 等待你确认

如果助手只说「请批准」，却没展示文档，可以回复「先打开本次请求里的材料，说明和上次相比改了什么」。也可在终端读取请求。

```powershell
repoctopus.cmd run decision --workspace . --run $runId --json
```

[核对当前阶段该审的内容](../change/#在关键节点审阅)。助手支持交互选择时，直接在会话答复。必须用终端时，在真实交互窗口执行下面的命令，读完选项再选择。两个入口只需答复一次。

```powershell
repoctopus.cmd run decide --workspace . --run $runId
```

## Verify 缺少配置或检查失败

- **找不到验证配置**　先让团队[补齐 Verify](../../team/verify/)，批准后恢复原 Run。
- **检查命令失败**　打开失败项，对照命令、工作目录和结果。工具没装好就先修环境。页面实际显示错了，再让助手修实现并重新验证相关要求。
- **提示 `migration_required`**　保留现场，使用创建该 Run 的版本恢复。[恢复机制说明](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/runtime-state.md)

## 提取诊断摘要

在 Windows 看板放大对应任务，展开「运行与诊断详情」，点击「复制诊断摘要」。核对并移除不宜公开的项目名、路径或凭据，再附上所用版本、最后一次操作、期待和实际结果，[提交问题](https://github.com/NickDDDDDD/Repoctopus/issues)。
