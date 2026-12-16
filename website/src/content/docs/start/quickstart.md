---
title: 首次接入项目
description: 选定团队打开 Agent 的目录，核对仓库范围，批准并共享接入配置。
---

首次接入由一位成员完成。先[安装 Repoctopus](../install/)，确认各 Git 仓库至少有一次提交。已有 `repoctopus.yaml` 时，直接[加入已有团队](../join-team/)。

## 1. 选 Workspace

Workspace 是团队存放配置和规格、打开 Agent 的仓库。按项目布局选择打开哪个目录。

- **单仓**　打开业务仓的 Git 根目录。
- **多仓**　准备一个单独的 Git 仓库作为 Workspace，把它与业务仓放在同一级目录，打开 Workspace 根目录。

## 2. 安装个人 Init Skill

Skill 是 Agent 可以调用的一组操作说明。技能列表里已有 `repoctopus-init` 时，跳到下一步。

```text
请用已安装的 Repoctopus 为我当前使用的编码工具安装个人技能 repoctopus-init。先预览安装位置，无法判断工具或版本时问我。只安装这个入口，暂不初始化项目。
```

重新打开会话，确认技能列表中有 `repoctopus-init`。如果找不到，核对安装目标与当前工具是否一致。TRAE 需要区分国际版和中国版。

## 3. 在 Agent 里接入

选中 `repoctopus-init`，按实际布局发送其中一段。

**单仓项目**

```text
请用 repoctopus-init 接入当前单仓项目，当前仓同时作为 Workspace。先展示仓库路径、规格库位置、要安装的 Agent 入口和将改动的文件，等我批准后再写入。
```

**多仓项目**

```text
请用 repoctopus-init 接入多仓项目，以当前仓为 Workspace。列出同级 Git 仓的路径和远端，让我选择要接入的仓库。同一远端有多个副本时请让我指定目录。展示规格库、Agent 入口和各仓文件改动，等我批准后再写入。
```

批准前，核对业务仓范围、共享规格库（OpenSpec Store）的 ID 和位置，以及团队使用的编码工具。发现错误时，告诉 Agent 要改哪一项，再看更新后的清单。

## 4. 核对并共享结果

```text
请对照生成的 Workspace 指南检查仓库清单和 Store ID，预览各阶段的 Skill。逐仓列出需要共享的文件和应留在本机的文件，不提交、不推送，也不启动开发任务。
```

打开新会话，确认能选到日常开发入口 `repoctopus`。如果项目使用可执行插件而无法预览，请让维护者核对插件配置和入口文件。

按团队流程提交共享配置、规格、引导文档、入口文件和管理记录。各业务仓生成的 `openspec/config.yaml` 归各自仓库提交。`.repoctopus/` 下的个人状态留在本机。

合入团队分支后，把 Workspace 地址和[加入指南](../join-team/)发给同事。准备好需求后即可[开始开发](../../workflow/change/)。
