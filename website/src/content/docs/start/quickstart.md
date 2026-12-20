---
title: 首次接入项目
description: 选定团队打开 Agent 的目录，核对仓库范围，批准并共享接入配置。
---

每个项目由一位团队维护者完成首次接入。先[安装 Repoctopus](../install/)，确认各 Git 仓库至少有一次提交。已有 `repoctopus.yaml` 时，直接[加入已有团队](../join-team/)。

## 1. 选 Workspace

Workspace 是团队存放配置和规格、打开 Agent 的仓库。按项目布局选择打开哪个目录。

- **单仓**　打开业务仓的 Git 根目录。
- **多仓**　准备一个单独的 Git 仓库作为 Workspace，把它与业务仓放在同一级目录，打开 Workspace 根目录。

<details>
<summary>命令行 · 确认当前仓库根目录</summary>

```powershell
git rev-parse --show-toplevel
```

</details>

## 2. 安装个人 Init Skill

Skill 是 Agent 可以调用的一组操作说明。技能列表里已有 `repoctopus-init` 时，跳到下一步。

```text
请用已安装的 Repoctopus 为我当前使用的编码工具安装个人技能 repoctopus-init。先预览安装位置，无法判断工具或版本时问我。只安装这个入口，暂不初始化项目。
```

<details>
<summary>命令行 · 安装个人 Init Skill</summary>

按编码工具选择宿主 ID。Codex 用 `codex`，OpenCode 用 `opencode`，CodeBuddy Code 用 `codebuddy`，CodeArts 码道用 `codearts`，TRAE 国际版用 `trae`，中国版用 `trae-cn`。

```powershell
$entryHost = Read-Host '当前工具的宿主 ID'
repoctopus.cmd skill install-init --entry-hosts $entryHost --preview
```

核对目标目录后，在同一窗口安装。

```powershell
repoctopus.cmd skill install-init --entry-hosts $entryHost
```

</details>

重新打开会话，确认技能列表中有 `repoctopus-init`。如果找不到，核对安装目标与当前工具是否一致。TRAE 需要区分国际版和中国版。

<span id="3-在-agent-里接入"></span>

## 3. 接入项目

按实际布局选择单仓或多仓。在 Agent 里选中 `repoctopus-init` 并发送提示词，或展开「命令行」手动接入。

**单仓项目**

```text
请用 repoctopus-init 接入当前单仓项目，当前仓同时作为 Workspace。先展示仓库路径、规格库位置、要安装的 Agent 入口和将改动的文件，等我批准后再写入。
```

<details>
<summary>命令行 · 接入单仓项目</summary>

在业务仓根目录运行。按上方说明输入宿主 ID，审阅后在终端选择是否批准。

```powershell
$entryHost = Read-Host '宿主 ID'
$prepared = repoctopus.cmd project init --layout single --entry-hosts $entryHost --json | ConvertFrom-Json
if (-not $prepared.ok) { throw '接入准备失败，请先查看诊断' }
repoctopus.cmd project review --request $prepared.result.file
```

</details>

**多仓项目**

```text
请用 repoctopus-init 接入多仓项目，以当前仓为 Workspace。列出同级 Git 仓的路径和远端，让我选择要接入的仓库。同一远端有多个副本时请让我指定目录。展示规格库、Agent 入口和各仓文件改动，等我批准后再写入。
```

<details>
<summary>命令行 · 接入多仓项目</summary>

在独立 Workspace 根目录探测同级仓库，先确认要接入的仓库 ID 和实际路径。

```powershell
repoctopus.cmd project detect --layout multi --scan-root .. --json
```

只选择本次接入的业务仓。同一远端有多个副本时，按诊断用 `--checkout` 指定目录。

```powershell
$entryHost = Read-Host '宿主 ID'
$repositories = Read-Host '业务仓 ID，多个值用逗号分隔'
if (-not $repositories.Trim()) { throw '请明确选择业务仓' }
$prepared = repoctopus.cmd project init --layout multi --scan-root .. --repositories $repositories --entry-hosts $entryHost --json | ConvertFrom-Json
if (-not $prepared.ok) { throw '接入准备失败，请先查看诊断' }
repoctopus.cmd project review --request $prepared.result.file
```

</details>

批准前，核对业务仓范围、共享规格库（OpenSpec Store）的 ID 和位置，以及团队使用的编码工具。发现错误时，告诉 Agent 要改哪一项，再看更新后的清单。

## 4. 核对并共享结果

```text
请对照生成的 Workspace 指南检查仓库清单和 Store ID，预览各阶段的 Skill。逐仓列出需要共享的文件和应留在本机的文件，不提交、不推送，也不启动开发任务。
```

<details>
<summary>命令行 · 预览 Skill 和待提交文件</summary>

在 Workspace 根目录运行。多仓项目还需到各业务仓分别执行 `git status`。

```powershell
repoctopus.cmd skill preview --workspace .
git status
```

</details>

打开新会话，确认能选到日常开发入口 `repoctopus`。如果项目使用可执行插件而无法预览，请让维护者核对插件配置和入口文件。

按团队流程提交共享配置、规格、引导文档、入口文件和管理记录。各业务仓生成的 `openspec/config.yaml` 归各自仓库提交。`.repoctopus/` 下的个人状态留在本机。

合入团队分支后，把 Workspace 地址和[加入指南](../join-team/)发给同事。准备好需求后即可[开始开发](../../workflow/change/)。
