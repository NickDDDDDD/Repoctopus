---
title: 核对交付和处理发布中断
description: 批准前核对每个仓库的提交范围，发布后检查回执，遇到中断时避免重复交付。
---

在 Archive 批准前，先看各仓准备交付什么。批准后，再确认远端实际收到了什么。

## 给各仓列一份交付清单

```text
请根据当前 Repoctopus Run 逐仓列出源分支、目标分支、提交范围和计划执行的交付动作。把规格归档和业务改动分开列，标出无关提交、遗漏和未确认的风险。只做核对，等我审阅。
```

确认归档规格与验收结果一致，各仓只含本次改动。发现额外提交时，先核对分支基线，再决定是否批准。

## 发布后检查回执

```text
请只读核对这次 Repoctopus 交付的回执和远端状态。区分业务仓与规格仓，逐仓列出实际源分支、目标分支和远端提交号。标明无法确认的结果，不要重新发布。
```

在桌面打开已完成的 Run，展开「分支交付清单」。规格源分支可能和开发时的 Change 分支不同。即使业务与规格在同一仓库，也要分别核对。

**完整流程和 Hotfix 都在远端提交核对成功后结束。** 按清单在托管平台查找已有 MR，缺少时再手工创建。Run 的 `completed` 不代表 CI、评审或合入已完成。

## 配置 Git 远端

```text
请检查当前 Workspace 的 Repoctopus 交付配置，核对 Git 远端和归档分支前缀，保留已有的检查点策略。逐仓预览推送范围，先给我看差异。
```

保留 `delivery.checkpoint`，在 `delivery.publication` 中指定远端名，例如 `remote: origin`。无需配置平台 API、MR 模板或凭据。[完整配置和交付示例](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/delivery.md#配置与-checkpoint)

升级前已冻结 MR 计划时，保留原配置与原 Run。核对已有交付并明确确认转人工交接，历史 MR 结果未知时先对账。[旧 Run 处理步骤](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/delivery.md#升级已有交付)

## 发布中断或部分仓库没有回执

先用上面的提示词核对每个仓的远端结果。按源分支、目标分支和提交号查找唯一匹配项。没有匹配、匹配到多个或提交号不符时，先查清差异。核对后[恢复原 Run](../recover/#恢复原-run)，避免重复发布。

## 合入前评审要求改代码

```text
请用 Repoctopus 核对已交付 Change 的远端变动。找不到唯一记录时让我选择。对照归档规格，说明评审改动是否影响已约定的行为，并列出需要我确认的差异。
```

<details>
<summary>命令行 · 核对交付后的远端变化</summary>

```powershell
$changeId = Read-Host '已经交付的 Change ID'
repoctopus.cmd change reconcile --workspace . --change $changeId --json
```

</details>

只调整实现时，按核对结果记录无规格影响。公开行为改变时，建立关联原交付的后续 Change 更新约定，保留原 Run 的完成记录。
