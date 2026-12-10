---
title: 加入已有团队
description: 在本机使用团队现有的 Workspace、OpenSpec Store 和 Agent Skill。
---

请团队提供 Workspace 仓、所需业务仓、CLI 版本和 OpenSpec Store ID。按[安装指南](../install/)装好指定版本。

## 准备本机目录

按 Workspace 的使用指南检出仓库。若本机目录和团队默认路径不同，在 Workspace 的 `.repoctopus/local.yaml` 维护本机路径。团队共享的仓库 ID 仍沿用 `repoctopus.yaml`。

在本机登记团队已有的 OpenSpec Store。这样查规格和 Change 时，CLI 能找到正确的 Workspace checkout。 [Store 登记与本机配置命令](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/project-onboarding.md#新成员接入)

## 打开 Workspace

从 Workspace 根目录打开 Agent，检查可以调用 `repoctopus`。如果团队还没有提交该宿主的入口，按[宿主 Skill 补装步骤](../../team/skills/#更新已有-workspace-的宿主-skill)处理。

用 PowerShell 核对本机安装和团队 Skill。

```powershell
repoctopus.cmd --version
repoctopus.cmd skill preview --workspace .
```

准备开始新需求时，告诉 Agent 本次要做的事、需要改的仓和目标分支。接手已有进度时，提供原 Run ID。 [完成一次 Change](../../workflow/change/) · [恢复 Run](../../workflow/recover/)
