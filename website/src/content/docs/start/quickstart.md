---
title: 首次接入项目
description: 初始化多仓或单仓项目，把团队的 Workspace 准备到可开发状态。
---

准备好 [CLI](../install/) 和你平时使用的编码 Agent。接入完成后，你会得到共享配置、OpenSpec Store 和宿主入口，可以在实际需求到来时发起 Change。

## 1. 选 Workspace

多仓项目使用一个独立的 Workspace Git 仓。把它和业务仓放在同一个父目录下。每个 Git 仓至少有一个提交。

```text
team-platform/
├── workspace/
├── web/
└── backend/
```

Workspace 保存跨仓规格、共享设置和使用指南。前端代码仍在 `web/`，后端代码仍在 `backend/`。

如果项目只有一个仓，直接使用业务仓的 Git 根目录作为 Workspace。

## 2. 安装个人 Init Skill

以下用 Codex 举例。把 `codex` 替换为你正在使用的宿主。

```powershell
repoctopus.cmd skill install-init --entry-hosts codex
```

| 宿主 | 参数 |
| --- | --- |
| Codex | `codex` |
| OpenCode | `opencode` |
| CodeBuddy Code | `codebuddy` |
| CodeArts 码道 | `codearts` |
| TRAE 国际版 | `trae` |
| TRAE 中国版 | `trae-cn` |

## 3. 在 Agent 里接入

打开 Workspace 根目录，在新会话调用 `repoctopus-init`。多仓可以说「用 Repoctopus Init 接入多仓项目，选择 web 和 backend」。单仓可以说「用 Repoctopus Init 接入当前单仓」。

核对 Agent 展示的仓库、OpenSpec Store 和 Skill 安装目标，再批准写入。仓库有多个 checkout 时，确认要使用的实际路径。用终端接入时，见[项目接入命令](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/project-onboarding.md#使用宿主一次完成接入)。

## 4. 核对并共享结果

打开 Workspace 下的 `docs/repoctopus/workspace-guide.md`，确认仓库列表和 Store ID。从 Workspace 根目录运行下面的只读预览。

```powershell
repoctopus.cmd skill preview --workspace .
```

在宿主的新会话确认可以找到 `repoctopus`。把共享配置、规格、引导文件、所选宿主的 Skill 目录及同级 `.repoctopus-workflow-skills/` 管理记录一并提交。多仓接入生成的业务仓 `openspec/config.yaml` 在各自仓里提交。

接入成果合入团队目标分支后，等到有实际需求再[启动 Change](../../workflow/change/)。团队有构建或测试要求时，也可以先[配置 Verify](../../team/verify/)。
