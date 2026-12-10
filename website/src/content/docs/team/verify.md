---
title: 配置 Verify
description: 使用项目真实的构建和测试命令验证 Change 的验收条件。
---

在 Workspace 使用 `repoctopus-configure-verify`，为团队配置真实运行的构建、测试或检查命令。可以在首次接入后配置，也可以等某条 Run 提示缺少配置时补齐。

## 提供可以复现的检查

告诉 Agent 哪些仓要验证、命令在什么目录运行、哪些验收条件由哪些命令检查。多仓项目可以分别声明前端构建、后端测试和需要的跨仓依赖。

打开 Agent 生成的候选，核对实际命令参数、运行目录和必需检查。批准后，它会更新 Workspace 根目录的 `repoctopus.yaml`。将配置按团队流程提交并推送。

## 继续等候中的 Run

新 Workspace 可以先做 Open、Design 和 Build。若 Build Check 通过后没有 Verify Profile，Runtime 会等待配置。补齐后使用原 Run ID 恢复，可以沿用仍有效的 Build 结果。有效的 Verify 证据是归档的前置条件。

| 配置 | 放置位置 |
| --- | --- |
| 团队共享的验证、交付、仓库 ID 和 Skill 绑定 | Workspace 的 `repoctopus.yaml` |
| 本机仓库路径和本机覆盖 | `.repoctopus/local.yaml` |
| 托管平台凭据 | 启动 CLI 或 Agent 的进程环境 |

[终端配置及 YAML 示例](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/project-onboarding.md#按需配置-verify) · [恢复 Run](../../workflow/recover/)
