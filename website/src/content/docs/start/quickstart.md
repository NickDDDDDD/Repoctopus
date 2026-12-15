---
title: 首次接入项目
description: 让团队从同一个目录打开助手，确认各仓路径并共享接入结果。
---

如果同事给你的仓库里已经有 `repoctopus.yaml`，直接[加入已有团队](../join-team/)。下面的操作由首次接入项目的成员做一次。

你需要[装好 CLI](../install/)，准备能用的编码助手和已有提交的 Git 仓。这里用一个网站举例，前端在 `web`，接口在 `backend`。接入只准备开发环境，无需启动试验任务。

## 1. 选 Workspace

多仓项目用一个独立 Git 仓存放团队配置和需求文档。把它和业务仓放在同一级目录。这个供团队打开助手的仓就是 **Workspace**。

```text
team-platform/
├── workspace/   ← 在这里打开助手和终端
├── web/         ← 前端实现
└── backend/     ← 接口实现
```

在 `workspace/` 运行 `git rev-parse --show-toplevel`。输出应当指向这个仓本身。如果指向父目录，先核对仓库布局。只有一个仓时，直接在业务仓根目录做下面的步骤。

单仓项目举例，假设前后端都在同一份 Git 历史里。即使有两个子目录，也只需要打开最外面的仓。

```text
shop/            ← 在这里打开助手和终端
├── frontend/
└── server/
```

[拿不准怎么选？用三个场景练习](../../lessons/choose/)

## 2. 安装个人 Init Skill

Skill 是助手可以调用的一组操作说明。项目本身还没有入口，所以先让你电脑上的助手学会「接入项目」。例如使用 Codex，在 PowerShell 运行以下命令。

```powershell
repoctopus.cmd skill install-init --entry-hosts codex
```

使用其他助手时，将末尾的 `codex` 换成表里的值。

| 你打开的工具 | 参数 |
| --- | --- |
| Codex | `codex` |
| OpenCode | `opencode` |
| CodeBuddy Code | `codebuddy` |
| CodeArts 码道 | `codearts` |
| TRAE 国际版 | `trae` |
| TRAE 中国版 | `trae-cn` |

如果只想查看安装目标，先在安装命令末尾加 `--preview`。

新开会话，在助手的技能列表找到 `repoctopus-init`。没找到时，确认安装参数对应当前使用的工具，重启编辑器后再查。

## 3. 在 Agent 里接入

选中 `repoctopus-init`。多仓团队可以这样说，把仓名换成你实际用的名字。

> 接入多仓项目。当前仓作为 Workspace。只选同级的 web 和 backend。先给我看将使用的目录和准备写入的文件。

单仓项目用「接入当前单仓项目，当前仓也作为 Workspace」。

**批准前，检查三个容易选错的地方。**

1. 业务仓路径是否正确？同一个远端有多个副本时，选择这次要开发的实际目录。
2. 规格存在哪儿？核对共享规格库（OpenSpec Store）的 ID 和位置。团队可以把规格放在 Workspace。
3. 入口会写给哪些助手？确认团队实际使用的工具在清单里。

选错时先让助手修正预览。核对无误再批准写入。[终端接入说明](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/project-onboarding.md#使用宿主一次完成接入)

## 4. 核对并共享结果

先打开 `docs/repoctopus/workspace-guide.md`，核对仓库列表和 Store ID。再在 Workspace 运行这条只读命令。

```powershell
repoctopus.cmd skill preview --workspace .
```

能看到各步骤加载的 Skill，且新会话中能选到 **`repoctopus`**，说明日常开发入口已经就绪。以后用它开始工作。

预览提示项目含可执行插件而不可用时，先按指南核对仓库、规格位置和入口，再找团队维护者确认。

逐仓查看 `git status`。把共享配置、规格、引导文档、已批准的入口文件和管理记录提交到 Workspace。各业务仓生成的 `openspec/config.yaml` 分别提交到对应仓。`.repoctopus/` 中的个人状态留在本机。

等这些提交合入团队分支，把 Workspace 地址和[加入指南](../join-team/)发给同事。可以先[练习审阅需求](../../lessons/review/)，有真实任务时再[开始开发](../../workflow/change/)。
