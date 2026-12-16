---
title: 常用 Agent 提示词
description: 复制一段提示词给 Agent，预览工作目录、检查规格、查询进度或继续已有任务。
---

在 Workspace 打开 Agent，选择 `repoctopus`。按当前目标复制一段即可。首次使用先看[安装](../../start/install/)、[接入项目](../../start/quickstart/)或[加入团队](../../start/join-team/)。

## 启动前

```text
请只读检查这个 Repoctopus 项目的版本、仓库、分支和本地改动，预览可用的工作区隔离方式并解释原因。缺少需求名或目标分支时问我。不要切换分支、写文件或启动任务。
```

准备开始时，选择[完整开发流程](../../workflow/change/)或[修复已知缺陷](../../workflow/hotfix/)。

## 检查规格

```text
请检查当前 Repoctopus Change 的提案、规格、设计和任务，列出涉及的仓库并做严格校验。无法唯一确认 Change 时让我选择。告诉我有哪些遗漏、冲突或待决定的问题，暂不修改或批准。
```

## 已有任务先查状态

```text
请只读查找这个 Workspace 的 Repoctopus 任务。列出 Run ID、需求名、当前阶段和等待原因。需要我审批时展示当前请求和材料。不要推进任务或替我决定。
```

## 继续已有任务

```text
请用 repoctopus 继续原 Run，先核对目录、分支和任务编号。目标不明确时让我选择。沿用有效的工作结果，等待我做需要人工确认的决定，不要新建任务或重复发布。
```

## 排查与交付

- [排查 Verify 失败](../../workflow/recover/#verify-缺少配置或检查失败) · [生成本地诊断报告](../../workflow/recover/#提取诊断摘要)
- [审阅交付范围](../../workflow/deliver/) · [核对发布回执](../../workflow/deliver/#发布后检查回执) · [预览工作树回收](../../workflow/change/#交付后回收工作树)

<span id="助手说的三个词"></span>

## 三个常用名词

- **Workspace** 是你打开 Agent 的仓库，存放共享配置和规格。
- **Change** 记录一次需求的范围与验收标准，可以涉及多个仓库。
- **Run** 记录一次执行的进度。恢复时用 Run ID 找到它。
