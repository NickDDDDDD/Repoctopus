---
title: 升级后更新 Workspace 引导
description: 团队维护者升级 Repoctopus 后，在每个 Workspace 预览、审批并共享引导文件的更新。
---

**团队维护者在每个 Workspace 检查一次。** [升级 CLI](../../start/install/#从旧版升级)只会更新本机工具，仓库里的引导文件保持原样。维护者合入更新后，其他成员同步团队分支即可获取新指南。

## 预览并更新

在存放 `repoctopus.yaml` 的 Workspace 根目录打开 Agent，发送下面的提示词。也可以展开「命令行」自行操作。两种方式选一种即可。

```text
请使用当前版本的 Repoctopus 检查并更新 Workspace 引导文件。先预览需要更新的内容，没有变化就结束。有变化时等我批准后再更新，保留团队自定义内容，不修改项目配置、Skill 和已有任务。
```

<details>
<summary>命令行 · 预览并申请刷新引导</summary>

在 Workspace 根目录查看可用命令。如果列表里没有 `refresh-guides`，请看下方的旧版操作。

```powershell
repoctopus.cmd project --help
```

先只读预览。状态为 `current` 时到此结束。

```powershell
repoctopus.cmd project refresh-guides --preview --json
```

需要刷新时，准备请求并在交互终端核对文件清单。批准后重新执行上面的预览。

```powershell
$pending = repoctopus.cmd project refresh-guides --json | ConvertFrom-Json
if (-not $pending.ok) { throw '引导刷新准备失败，请先查看诊断' }
if ($pending.result.status -eq 'awaiting_confirmation') {
  repoctopus.cmd project review --request $pending.result.file
}
```

</details>

## 批准前核对范围

| 文件 | 更新内容 |
| --- | --- |
| `README.md` | 项目入口、仓库清单和使用指南链接 |
| `AGENTS.md` | Agent 启动、恢复和审批工作流的规则 |
| `docs/repoctopus/workspace-guide.md` | 当前版本的 Workspace 使用指南 |

确认本次只创建缺失的引导文件或更新 Repoctopus 标记内的内容。**团队自定义内容请放在标记外。** 如果标记内有手工修改，先把要保留的内容移到区块外，再重新预览。若工具要求重新接入项目，先查看[旧版操作](#旧版没有独立刷新入口时)。

## 把更新共享给团队

批准后再预览一次，确认结果为 `current`。检查文件差异，只提交有变化的引导文件，按团队流程合入共享分支。不要提交 `.repoctopus/` 下的本机审批记录。

需要更新编码工具的入口和工作流 Skill 时，请[单独更新宿主 Skill](../skills/#更新已有-workspace-的宿主-skill)。

## 旧版没有独立刷新入口时

旧版通过完整接入流程重新生成引导，可能同时更新规格库登记、业务仓指向和 Skill。愿意一起检查这些变动时，再发下面的提示词。

```text
请按 Repoctopus 的旧版接入流程刷新现有 Workspace 引导。先核对项目布局、Store ID 和宿主，用项目探测结果和现有 repoctopus.yaml 准备新审批，不要重新初始化。逐项展示引导以外的影响，遇到仓库或配置差异先停下。等我明确批准后再应用，最后列出各仓文件变化。
```

<details>
<summary>命令行 · 旧版通过接入审批刷新</summary>

从 Workspace 根目录操作。多仓项目要求 Workspace 和各登记仓都是同一父目录的直接子目录。请核对探测范围，确认没有额外仓库再继续。

```powershell
$storeId = Read-Host '团队 Store ID'
$entryHosts = Read-Host '宿主 ID，多个值用逗号分隔'
$layout = Read-Host '项目布局（single 或 multi）'
if ($layout -notin @('single', 'multi')) { throw '请输入 single 或 multi' }
$scanRoot = if ($layout -eq 'single') { '.' } else { '..' }
$detected = repoctopus.cmd project detect --layout $layout --scan-root $scanRoot --entry-hosts $entryHosts --store $storeId --json | ConvertFrom-Json
if (-not $detected.ok) { throw '项目探测失败，请先查看诊断' }
$detected.result.file
```

检查上一步返回的草稿，在同一窗口用现有配置准备并审阅请求。核对 Store、业务仓指向和 Skill 后再决定是否批准。

```powershell
$prepared = repoctopus.cmd project prepare --workspace . --draft $detected.result.file --candidate repoctopus.yaml --json | ConvertFrom-Json
if (-not $prepared.ok) { throw '引导刷新准备失败，请先查看诊断' }
repoctopus.cmd project review --workspace . --request $prepared.result.file
```

</details>
