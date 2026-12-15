---
title: 什么时候用 Hotfix
description: 用一个已知缺陷判断能否缩短流程，并在范围扩大时保留原来的工作。
---

原来的规格已经写清「没有渠道时显示未知」，上线后页面却显示 `undefined`。你能复现，而且只需要修正旧行为。这是适合 **Hotfix** 的例子。

如果需求变成「让管理员能切换渠道」，团队需要确定权限、写接口和审计方式。即使只加一个按钮，也应走[完整流程](../change/)。

<span id="开始一个-hotfix"></span>

## 请助手复现已有缺陷

在 Workspace 里选择 `repoctopus`，把下面的例子换成你遇到的问题。

> 这次走 Hotfix。用不含 channel 字段的旧响应打开设置页，实际显示 undefined，按已有约定应显示「未知」。请先复现，再修正显示，并确认有渠道时仍显示原值。

如果助手先推荐 Hotfix，你明确选择后才会启动。接着审阅 Open 里的提案、规格、方案和任务，确认修复边界足够小。

## 少了哪一步

| 流程 | 批准 Open 后 |
| --- | --- |
| 完整流程 | 单独审阅并批准 Design，再实现 |
| Hotfix | 按 Open 里已审阅的方案直接实现 |

Hotfix 由当前助手直接修复（`autonomous + direct`）。看回归结果时，核对「旧响应显示未知」和「有值时照常显示」两项。仍然需要 Verify 和 Archive。

<span id="在同一-run-升级"></span>

## 修着修着发现要改接口

先停下来确认扩大的范围。让助手在**同一次 Run** 升级到完整流程，拿到新的 Design 并审阅后再继续。仅仅是会话中断时，[恢复原 Run](../recover/) 就够了。

<details>
<summary>在终端手动启动或升级</summary>

只有确认要启动真实修复、目标分支和隔离方式已准备好时，才运行下面这段。

```powershell
$changeId = Read-Host '本次 Change ID'
$target = Read-Host '目标分支'
$isolation = Read-Host '隔离方式（current、branch 或 worktree）'
repoctopus.cmd run start --change $changeId --target $target --isolation $isolation --mode hotfix --json
```

已有 Hotfix 需要升级时，只运行下面这段。

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run revise-strategy --run $runId --mode full --json
```

</details>
