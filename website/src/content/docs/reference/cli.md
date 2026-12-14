---
title: 常用 CLI 命令
description: 在实际 Workspace 中查询状态、检查入口和恢复已有 Run。
---

除安装和版本检查外，从 Workspace 根目录运行这些命令。以下使用 PowerShell 的 `repoctopus.cmd`。macOS 和 Linux 使用 `repoctopus`。

| 我想做什么 | 命令 |
| --- | --- |
| 查版本 | `repoctopus.cmd --version` |
| 查命令组帮助 | `repoctopus.cmd run --help` |
| 查团队 Skill 和装填顺序 | `repoctopus.cmd skill preview --workspace . --json` |
| 启动前看隔离选项 | `repoctopus.cmd run isolation --change $changeId --target $target --json` |
| 查看 Run 的阶段和等待原因 | `repoctopus.cmd run status --run $runId --json` |
| 恢复原 Run | `repoctopus.cmd run resume --run $runId --json` |
| 读取当前审批请求 | `repoctopus.cmd run decision --run $runId --json` |
| 在真实交互终端回传审批 | `repoctopus.cmd run decide --run $runId` |
| 查看失败的验证节点 | `repoctopus.cmd evidence inspect --attempt $attemptId --json` |

将表中的变量设为本次 Change 的实际值。Verify 失败时，从 `run next` 的诊断中取得 `$attemptId`。例子和完整操作顺序见[完成一次 Change](../../workflow/change/)与[恢复 Run](../../workflow/recover/)。

编写宿主集成时，可用 `--args-file <file>` 从 JSON 读取参数，长命令可用 `--progress` 查看耗时提示。[查看 Host Outcome 字段和 JSON Schema](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/host-outcomes.md)
