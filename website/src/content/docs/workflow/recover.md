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

## 升级后继续原任务

回到原 Workspace，暂停其他正在处理这个 Run 的助手，保留运行记录和 Git 分支。先用 `repoctopus.cmd --help` 检查当前 CLI 是否列出 `run upgrade-check`。支持该命令时可先只读检查。

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run upgrade-check --workspace . --run $runId --json
```

| 结果 | 下一步 |
| --- | --- |
| `same` 或 `compatible` | 按正常流程继续，仍需通过当前任务的检查 |
| `convert` | 核对将重做的包，使用下方命令继续，Runtime 会再次检查并转换原 Run |
| `blocked` | 按原因处理。未知协议请保留现场，用原版本排查 |
| `terminal` | 已结束，查看原结果即可 |

```powershell
repoctopus.cmd run resume --workspace . --run $runId --json
```

遇到新增业务提交时，请按下节方法逐仓审核。确认全部属于本次需求后，把提示的 `--reviewed-heads` 参数附在 `run resume` 命令上。需要预览时也可把同一参数传给 `run upgrade-check`。不可跳过新的审批或重放结果未知的发布。

## 从 v0.1.10 恢复归档前的 Design 返修

从 v1.0.1 起，CLI 内置 `run recover-design`。如果 v0.1.10 的 Run 已通过 Verify，归档前改过规划，助手反复领取 `specification.plan`，请先暂停自动重试。v1.0.0 没有这条命令。如果使用 v1.0.1、v1.0.2 或 v1.1.0，需要按下列步骤显式交接。支持上方统一续跑入口的新版可直接使用上方流程。

**先判断是否适用。** 普通中断按上面的 `run resume` 继续。此命令只处理已核验的内置组合，当前的 Design 返修工作必须尚未领取。已经有审批请求时直接审阅材料。有在途操作、发布结果未明或配置变化时保留现场，先排查原因。

**旧的认领记录挡住交接时**，v1.0.1 仍会拒绝恢复。请先[升级到 v1.0.2](../../start/install/#从旧版升级)，再执行下方的交接命令。工具会核实旧任务确实已被新任务替换，并检查是否仍有未决结果。若仍提示 `migration_required`，请保留原记录，并提供脱敏后的状态、两份 Work ID 的末尾与检查轮次。不要删除认领、提交虚构的失败结果或分享令牌。

1. 暂停其他操作该 Run 的助手。备份 Workspace 运行记录和涉及的 Git 分支，核对各仓根目录、分支、远端和未提交改动。
2. [升级 CLI](../../start/install/#从旧版升级) 后，在原 Workspace 打开 PowerShell。确认版本支持恢复，并用原编号核对当前阶段和 Work。

```powershell
repoctopus.cmd --version
$runId = Read-Host '原 Run ID'
repoctopus.cmd run status --workspace . --run $runId --json
```

确认符合上面的条件且各仓干净后，在同一窗口执行交接。

```powershell
repoctopus.cmd run recover-design --workspace . --run $runId --json
```

3. 如果提示业务仓有新提交，请逐仓用 `git log --stat` 和 `git diff` 核对提示中的提交范围。只有确认整个范围都属于本次需求时，才按提示附上 `--reviewed-heads` 重试。值为仓库 ID 和完整提交号，例如 `web-front=完整提交号`，多仓用逗号分隔并用引号包住。受影响的包及其依赖方会重新执行。混入他人提交、超出写入范围或历史分叉时停止，不要强推或重置分支。
4. 若提示 `checked tasks without matching Runtime receipts`，核对列出的任务。编号误改时还原原编号。验收条件确实改过时，只把这些任务在 `tasks.md` 中的勾选从 `[x]` 改回 `[ ]`。提交并推送后重试，让 Runtime 根据重新执行的结果记录完成。保留其他有效任务的勾选。
5. 看到 `adopted: true` 或重复执行得到的 `adopted: false` 后，使用同一版本的 CLI 在原 Workspace 继续同一个 Run。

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
- **提示 `migration_required`**　先核对上面的 v0.1.10 Design 返修条件。其他情况请保留现场，使用创建该 Run 的版本恢复。[恢复机制说明](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/runtime-state.md)

## 提取诊断摘要

在工作区手动调用 `repoctopus-dignos`，无需打开看板或输入 Run ID。目标明确时直接生成报告，否则在宿主的单选列表中选择任务。不支持单选的宿主可用对话编号。只有历史记录时，也能选择之前失败或已结束的任务。

生成后会返回 `.repoctopus/diagnostics/` 下新建的 Markdown 路径。若 Git 未忽略报告，命令会拒绝写入。

打开文件，检查脱敏内容，填写复现步骤、预期和实际表现，避免包含凭据或私有信息。复制正文后，手动[提交问题](https://github.com/NickDDDDDD/Repoctopus/issues)。
