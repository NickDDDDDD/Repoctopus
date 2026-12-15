---
title: 常用 CLI 命令
description: 在终端查找任务、确认待审材料、继续工作，区分查看和修改状态的命令。
---

想知道该不该点批准，先查当前请求。想接着做，先核对编号。下面是 Windows PowerShell 的速查表。macOS 和 Linux 使用 `repoctopus`，变量按你的终端语法设置。

## 启动前

先在任意目录用 `repoctopus.cmd --version` 核对版本。下面的项目命令都在 **Workspace 根目录** 执行。

| 只读操作 | 命令 |
| --- | --- |
| 查命令用法 | `repoctopus.cmd run --help` |
| 查团队规则、来源和顺序 | `repoctopus.cmd skill preview --workspace . --json` |
| 找回进行中的任务 | `repoctopus.cmd run locate --json` |

想知道新任务能用哪些隔离方式时，只需预览，不会启动任务。

```powershell
$changeId = Read-Host '计划使用的变更名'
$target = Read-Host '目标分支'
repoctopus.cmd run isolation --change $changeId --target $target --json
```

## 检查规格

沿用上面的 `$changeId`，对已有变更运行下面两条命令。第一条查看四类材料和影响范围，第二条严格校验。校验通过后仍需人审阅当前内容。

```powershell
repoctopus.cmd spec inspect --workspace . --change $changeId --json
repoctopus.cmd spec validate --workspace . --change $changeId --json
```

## 已有任务先查状态

```powershell
$runId = Read-Host '从 locate 结果复制的 Run ID'
repoctopus.cmd run status --run $runId --json
```

以下命令都使用这个窗口里的 `$runId`。按需要选一条，**不要按顺序全部执行**。

| 你要做什么 | 命令 | 会产生的影响 |
| --- | --- | --- |
| 打开请求和审批材料 | `repoctopus.cmd run decision --run $runId --json` | 只读 |
| [生成问题报告](../../workflow/recover/#提取诊断摘要) | `repoctopus.cmd run diagnose` | 仅有一个明确的活跃任务时生成本地脱敏 Markdown，否则列出候选。加 `--preview` 只查看候选，加 `--run $runId` 指定任务 |
| 继续原来的任务 | `repoctopus.cmd run resume --run $runId --json` | 核对并恢复 |
| 在真实终端答复审批 | `repoctopus.cmd run decide --run $runId` | 确认后记录决定 |

Verify 失败时，从助手提供的 `run next` 诊断里取得本次检查编号。它和 Run ID 用途不同。

```powershell
$attemptId = Read-Host '验证 Attempt ID'
repoctopus.cmd evidence inspect --attempt $attemptId --json
```

## 助手说的三个词

- **Workspace**　你在哪个仓打开助手。里面有共享配置和规格。
- **Change**　你们约定交付什么。一个需求可以涉及多个仓。
- **Run**　这次工作走到了哪里。恢复时用它的编号。

不确定如何处理结果时，按[中断与排查指南](../../workflow/recover/)判断下一步。编写工具集成时，可用 `--args-file <file>` 传入 JSON，用 `--progress` 查看长命令的耗时提示。[宿主回传字段与 JSON Schema](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/host-outcomes.md)
