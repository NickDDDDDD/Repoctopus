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
