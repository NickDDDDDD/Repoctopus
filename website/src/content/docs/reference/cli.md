---
title: 提示词与 CLI 命令
description: 使用 Agent 或命令行预览工作目录、检查规格、查询进度或继续已有任务。
---

在 Workspace 根目录打开 Agent，选择 `repoctopus` 并复制提示词。也可以展开「命令行」，在 PowerShell 里完成同一步骤。两种方式选一种即可。首次使用先看[安装](../../start/install/)、[接入项目](../../start/quickstart/)或[加入团队](../../start/join-team/)。

## 个人偏好

`repoctopus preferences` 查看本机当前账户的配置。可分别调整[看板](../../team/dashboard/)和[归档后 Git 交付](../../workflow/deliver/)，也可以一起设置。

```powershell
repoctopus preferences --dashboard auto --git manual
```

## 启动前

团队维护者可[复制完整升级提示词](../../team/refresh-guides/#让-agent-完整升级)，一次更新 CLI、内置 Skill、项目引导和个人 Init Skill。日常开发前可用下面的提示词核对工作目录。

```text
请只读检查这个 Repoctopus 项目的版本、仓库、分支和本地改动，预览可用的工作区隔离方式并解释原因。缺少需求名或目标分支时问我。不要切换分支、写文件或启动任务。
```

<details>
<summary>命令行 · 核对版本、规则和隔离方式</summary>

在 Workspace 根目录打开 PowerShell。以下命令只读取项目状态。

```powershell
repoctopus.cmd --version
repoctopus.cmd run --help
repoctopus.cmd skill preview --workspace . --json
repoctopus.cmd run locate --json
```

确定变更名和目标分支后，预览本次可用的隔离方式。

```powershell
$changeId = Read-Host '计划使用的变更名'
$target = Read-Host '目标分支'
repoctopus.cmd run isolation --change $changeId --target $target --json
```

</details>

通过[统一入口](../../workflow/change/)启动。修复缺陷时参考[具体示例](../../workflow/hotfix/)。

## 按模板提交结果

新 Run 读取 `result.hostStep`。保留模板预填的绑定，用真实值替换尖括号占位符。按 `resultTemplate` 填写 UTF-8 JSON，把路径作为单个参数传递。以下三条命令分别用于准备好的 Shape、已批准且实现完成的 Build，以及中断后有待结算结果时。按当前阶段使用。

```powershell
$runId = Read-Host 'Run ID'
repoctopus.cmd run next --run $runId --shape-file ".repoctopus/host-tmp/shape.json" --auto --json
repoctopus.cmd run next --run $runId --candidate-file ".repoctopus/host-tmp/candidate.json" --auto --json
repoctopus.cmd run next --run $runId --auto --json
```

`--auto` 只连续结算已经授权的步骤。已准备的分支使用 `run start --change <id> --target <branch> --auto` 一并选择隔离并取得四份 OpenSpec 材料的要求。候选检查和覆盖范围可选，复核者逐项说明 reason。提交候选时可一并提供执行者和能力，验收成功后按 hostStep.argv 使用 `run archive --run <id>` 完成本地归档。分步执行时，用 `run next --runner <id> --host-capabilities <实际能力> --auto` 领取，逐项核对后用相同 runner 和 `--task-result <file> --auto` 回报。发布仍需明确授权。[完整调用顺序和字段](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/task-flow.md)

需要核对字段时可按 `result.detailsArgv` 执行 `run next --run <id> --details --json`，查看当前步骤的 `inputSchema`。使用当前步骤返回的命令。宿主已提供会话身份且无需独立复核时，可自动沿用执行者。详情只读，不推进、不重新领取。收到 `needs-correction` 时按 `result.errors` 修正原文件，使用 `result.hostStep.argv` 重新提交。过期任务或发布结果未知时先核对原 Run。

## 检查规格

```text
请检查当前 Repoctopus Change 的提案、规格、设计和任务，列出涉及的仓库并做严格校验。无法唯一确认 Change 时让我选择。告诉我有哪些遗漏、冲突或待决定的问题，暂不修改或批准。
```

<details>
<summary>命令行 · 查看并严格校验规格</summary>

```powershell
$changeId = Read-Host '已有 Change ID'
repoctopus.cmd spec inspect --workspace . --change $changeId --json
repoctopus.cmd spec validate --workspace . --change $changeId --json
```

</details>

## 已有任务先查状态

```text
请只读查找这个 Workspace 的 Repoctopus 任务。列出 Run ID、需求名、当前阶段和等待原因。需要我审批时展示当前请求和材料。不要推进任务或替我决定。
```

<details>
<summary>命令行 · 查找任务和待审材料</summary>

```powershell
repoctopus.cmd run locate --json
```

核对编号后查询状态。只有在等审批时才需要查看当前请求。

```powershell
$runId = Read-Host 'Run ID'
repoctopus.cmd run status --run $runId --json
```

```powershell
$runId = Read-Host '等待审批的 Run ID'
repoctopus.cmd run decision --run $runId --json
```

要亲自答复，审阅材料后在交互终端执行。若已经在 Agent 会话中答复，跳过此步。

```powershell
$runId = Read-Host '等待审批的 Run ID'
repoctopus.cmd run decide --run $runId
```

</details>

## 继续已有任务

```text
请用 repoctopus 继续原 Run，先核对目录、分支和任务编号。目标不明确时让我选择。沿用有效的工作结果，等待我做需要人工确认的决定，不要新建任务或重复发布。
```

<details>
<summary>命令行 · 恢复原 Run</summary>

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run resume --run $runId --json
```

</details>

## 排查与交付

- [排查 Verify 失败](../../workflow/recover/#verify-缺少配置或检查失败) · [生成本地诊断报告](../../workflow/recover/#提取诊断摘要)
- [审阅交付范围](../../workflow/deliver/) · [核对发布回执](../../workflow/deliver/#发布后检查回执) · [预览工作树回收](../../workflow/change/#交付后回收工作树)

<details>
<summary>命令行 · 检查验证证据或生成诊断报告</summary>

需要本地脱敏报告时，先加 `--preview` 查看候选。确认只有一个目标时运行下面的命令，指定任务的方法见[诊断指南](../../workflow/recover/#提取诊断摘要)。

```powershell
repoctopus.cmd run diagnose
```

</details>

<span id="助手说的三个词"></span>

## 三个常用名词

- **Workspace** 是你打开 Agent 的仓库，存放共享配置和规格。
- **Change** 记录一次需求的范围与验收标准，可以涉及多个仓库。
- **Run** 记录一次执行的进度。恢复时用 Run ID 找到它。
