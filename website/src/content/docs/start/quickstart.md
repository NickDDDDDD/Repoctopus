---
title: 首次接入项目
description: 初始化多仓或单仓项目，把团队的 Workspace 准备到可开发状态。
---

这页适合为项目做首次接入的人。接入完成后，团队能从一个 Workspace 打开 Agent，并使用同一套配置和规格。请准备 Repoctopus CLI、你平时使用的编码 Agent，以及至少有一个提交的 Git 仓。 [安装 CLI](../install/)

## 1. 选 Workspace

多仓项目建一个独立的 Workspace Git 仓，把它和业务仓检出到同一个父目录。下面以跨仓的 Web 和 Backend 为例。

```text
team-platform/
├── workspace/
├── web/
└── backend/
```

打开 `workspace/` 作为 Agent 的入口。Workspace 保存团队规格、设置和使用指南，前端和后端的实现分别留在 `web/` 和 `backend/`。如果只有一个仓，直接打开业务仓的 Git 根目录。

## 2. 安装个人 Init Skill

在 PowerShell 为你使用的 Agent 安装 `repoctopus-init`。以下命令使用 Codex，其他宿主的参数见下表。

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

在 Agent 打开 Workspace 根目录并新建会话，选择 `repoctopus-init`。告诉 Agent 你实际需要的布局和仓库。

- **多仓**可以说「接入多仓项目，Workspace 用当前仓，业务仓选 web 和 backend」。
- **单仓**可以说「接入当前单仓项目，当前仓也作为 Workspace」。

批准前，核对要使用的仓库路径、团队规格存放位置（OpenSpec Store）和 Skill 安装目标。多个 checkout 指向同一远端时，选你实际要工作的目录。 [通过终端接入](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/project-onboarding.md#使用宿主一次完成接入)

## 4. 核对并共享结果

获批后，先打开生成的 `docs/repoctopus/workspace-guide.md`，确认仓库列表和 Store ID。从同一目录运行只读预览，确认能看到各阶段的 Skill。

```powershell
repoctopus.cmd skill preview --workspace .
```

新开一个 Agent 会话，确认可以选择 `repoctopus`。接下来把共享配置、规格、引导文件，以及批准的宿主 Skill、命令和管理记录提交到 Workspace。多仓接入时，把各业务仓生成的 `openspec/config.yaml` 提交到对应 Git 仓。

接入成果合入团队目标分支后，其他成员就可以加入。团队可以提前配置验收命令，也可以等首个真实需求需要 Verify 时再补齐。 [加入已有团队](../join-team/) · [配置 Verify](../../team/verify/)
