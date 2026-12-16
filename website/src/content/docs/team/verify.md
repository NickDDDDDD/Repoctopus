---
title: 设置交付前的必检项目
description: 选择团队要求执行的检查，审核配置，并确认本次验收有真实的执行记录。
---

新接入的项目默认由 Agent 逐条对照验收条件提供依据（`host-review`）。如果团队要求每次交付前都运行指定测试，需要把它们加入验证配置（Verify Profile）。

<span id="提供可以复现的检查"></span>

## 选择必检项目

在 Workspace 选择 `repoctopus-configure-verify`。如果已有任务在等待配置，告诉 Agent 你要继续哪一次 Run。

```text
请用 repoctopus-configure-verify 读取各仓现有的构建、测试和 CI 配置，找出可复现的检查，让我选择哪些必须通过。列出每项检查的仓库、执行目录、参数、依赖和覆盖的验收条件。保留无关设置，先给我看候选配置，等我批准后再写入。
```

<details>
<summary>命令行 · 提交候选配置供审批</summary>

准备好包含 `id` 和 `nodes` 的候选 Profile 文件后，在 Workspace 根目录运行。如果某次 Run 正等待补齐配置，输入它的编号。

```powershell
$profileFile = Read-Host '候选 Profile 文件路径'
$runId = Read-Host '等待配置的 Run ID，没有则直接回车'
$scope = @()
if ($runId) { $scope = @('--run', $runId) }
$prepared = repoctopus.cmd project configure-verify --candidate $profileFile @scope --json | ConvertFrom-Json
if (-not $prepared.ok) { throw '准备失败，请先查看 CLI 诊断' }
repoctopus.cmd project review --request $prepared.result.file
```

</details>

## 批准前检查工作目录

核对每项检查是否在正确的仓库运行，需要的服务能否启动，测试范围是否覆盖团队要求。批准后，检查 `repoctopus.yaml` 的变动，按团队流程提交。个人路径留在本机，凭据通过进程环境提供。

## 检查命令有没有选对

```text
请预览当前 Workspace 的 Repoctopus 验证计划，逐项核对仓库、目录、参数和服务依赖。如果已有本次 Run 的验证记录，再对照计划列出实际结果、测试数量和缺失项。把尚未执行的检查单独标出。
```

<details>
<summary>命令行 · 预览验证计划</summary>

配置名为 `verify` 时直接运行。使用其他名称时，替换 `--profile` 后的值。

```powershell
repoctopus.cmd evidence plan --workspace . --profile verify --json
```

</details>

预览只说明计划。验收时，逐项查找本次 Run 的真实执行记录。如果测试数为零，先检查筛选条件和目录。团队需要拦截空跑时，可要求 Agent 设置 `zeroTests: blocking`。工具无法识别测试摘要时，仍需核对原始结果。[支持的测试摘要](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/evidence.md#零测试)

## 继续等候中的 Run

补齐配置后[恢复原 Run](../../workflow/recover/#恢复原-run)，沿用仍然有效的成果。必须在该 Run 的 Verify 阶段完成验收，单独试跑的结果不能代替本次记录。
