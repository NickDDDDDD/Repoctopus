---
title: 本地归档与独立 Git 交付
description: 核对本地归档结果，按授权逐仓交付。未授权时保留工作区。
---

新 Run 在验收通过后执行本地归档。运行 `repoctopus.cmd run archive --run <id> --json`，查看 `hostStep.archive` 和 `hostStep.gitDelivery`。归档只更新本地规格。保留当前工作区和无关修改。

## 给各仓列一份交付清单

```text
请核对本次归档的规格路径和各仓分支、基线与实际提交。分开列出已提交、未提交和未推送的内容。保留无关改动，按已有授权处理 Git 操作。
```

## 发布后检查回执

```text
请逐仓核对实际 Git 提交和获授权的远端操作。区分已完成、未执行和结果未知的操作。先只读查看已有分支或 MR，避免重复发布。
```

新 Run 的 `completed` 只说明本地归档完成。历史 Run 中已保存的分支交付回执仍可查看。以下发布恢复说明适用于历史 Run。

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
