---
title: 核对分支交付，发起评审
description: 查看每个业务仓和规格仓的远端提交，处理部分成功与中断。
---

**看到 completed 后，下一步是团队评审。** 完整流程和 Hotfix 都在获批的分支完成推送并核实远端提交后结束。Repoctopus 不替团队创建 MR 或合入代码。

## 按清单核对每个仓

让助手列出本次交付清单，或在桌面的已完成 Run 中展开「分支交付清单」。在托管平台找到对应仓库，逐行确认源分支的最新提交号，再核对目标分支。例如，一次前后端联动可能产生三行记录。

| 角色和仓库 | 源分支示例 | 目标分支 | 评审内容 |
| --- | --- | --- | --- |
| 业务 · web | feat/order-search | main | 页面与测试 |
| 业务 · backend | feat/order-search | main | 接口与测试 |
| 规格 · Workspace | repoctopus/archive/order-search | main | 归档记录、规格与验收结果 |

以回执中的实际分支名和提交号为准。规格源分支可能和开始开发时不同。即使规格和代码在同一仓，也要分别核对。已有对应 MR 时打开它，缺少时再手工创建。评审、CI 和最终合入进度以托管平台为准。

## 配置远端

保留 `repoctopus.yaml` 中的 `delivery.checkpoint`。在 `delivery.publication` 指定 Git 远端，例如 `remote: origin`。无需配置平台 API 或 MR 凭据。团队有分支命名限制时可设置 `archiveBranchPrefix`。[查看完整配置和交付示例](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/delivery.md#配置与-checkpoint)

## 一个仓成功，另一个仓没收到响应

[恢复原 Run](../recover/#恢复原-run)。助手按仓核对远端提交，只补做缺失的操作。若远端不可达，先恢复访问。若提交号不符或夹带未授权提交，先查明差异。不要强推或新开任务重发。

升级前已经批准了自动创建 MR 的旧计划时，保留原配置，核对已有交付，并明确确认改为人工交接。历史 MR 操作结果未知时先对账。[查看旧 Run 的处理步骤](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/delivery.md#升级已有交付)

## 评审又要求改代码

原 Run 保留已交付事实。若改动影响公开行为，例如原本允许缺字段，现在要求必填，建立关联原交付的新 Change 更新规格。
