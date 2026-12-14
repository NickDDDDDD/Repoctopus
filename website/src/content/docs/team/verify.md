---
title: 配置 Verify
description: 使用项目真实的构建和测试命令验证 Change 的验收条件。
---

在 Workspace 使用 `repoctopus-configure-verify`，为团队登记能真正检查验收条件的命令。你可以在接入后提前做，也可以在某条 Run 提示缺少配置时补齐。

## 提供可以复现的检查

例如，要确认 Web 设置页展示的渠道与 Backend 接口一致，就告诉 Agent 接口测试在哪个仓运行，前端检查怎么启动，以及预期比较什么。命令和目录用项目实际能运行的值。

打开 Agent 生成的候选，核对命令参数、运行目录和必需检查。批准后，确认 Workspace 的 `repoctopus.yaml` 出现对应的 Verify Profile，再按团队流程提交并推送。

## 继续等候中的 Run

新 Workspace 默认使用 `host-review`。宿主在 Verify 对每条验收标准提供当前候选的检查结果和依据。Runtime 核对完整性与来源，不会替宿主运行项目命令。团队通过 `repoctopus-configure-verify` 换成必检命令后，仍需逐项审查，且每条必检都要有真实的机器证据。原配置缺失或损坏时不会自动降级。

已有 Workspace 缺少 Profile 时，补齐后使用原 Run ID 恢复，可以沿用仍有效的 Build 结果。普通验收需要绑定运行中的 Verify，不能单独运行 `evidence run`。

| 配置 | 放置位置 |
| --- | --- |
| 团队共享的验证、交付、仓库 ID 和 Skill 绑定 | Workspace 的 `repoctopus.yaml` |
| 本机仓库路径和本机覆盖 | `.repoctopus/local.yaml` |
| 托管平台凭据 | 启动 CLI 或 Agent 的进程环境 |

[终端配置及 YAML 示例](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/project-onboarding.md#按需配置-verify) · [恢复 Run](../../workflow/recover/)
