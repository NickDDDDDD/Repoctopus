---
title: 让团队要求的检查真正执行
description: 分清助手逐项审查和团队命令必检，学会为项目配置可重复的验收。
---

设置页应该显示什么，已经写进了规格。**谁来证明它做到了？** 新接入的项目默认由助手逐项给出依据。如果团队要求每次交付都必须通过固定测试，再把这些命令登记为必检。

## 先选验收方式

| 你的要求 | 使用方式 | 验收时应该看到 |
| --- | --- | --- |
| 对照每条要求检查本次改动 | 默认的 `host-review` | 助手给出每条要求对应的检查结果和依据 |
| 每次都必须执行团队规定的命令 | 用 `repoctopus-configure-verify` 配置必检 | 逐条审查结果，加上每条必检命令的真实执行记录 |

默认方式会检查依据是否齐全、是否对应本次改动。它不会自动运行一套项目测试。需要强制执行的命令应登记在团队的验证配置（Verify Profile）里。

<span id="提供可以复现的检查"></span>

## 先在各仓里跑通一次

假设后端在 `backend` 测试响应字段，前端在 `web` 测试页面展示。先在各自仓里运行团队平常用的命令，记下执行目录、完整参数和通过标志。检查前端测试是否真的覆盖了「字段缺失时显示未知」。单独编译成功无法证明这一点。

在 Workspace 的助手里选择 `repoctopus-configure-verify`，把下面方括号里的内容替换成刚才跑通的实际命令。

> 把这两条检查设为交付必检。在 backend 根目录运行 [接口测试命令]，验证渠道字段。在 web 根目录运行 [页面测试命令]，验证有值和缺失两种显示。先给我看候选配置。

## 批准前检查工作目录

逐条对照仓库 ID、执行目录、命令参数和是否必需。同一条 `npm test` 在两个仓里可能执行完全不同的测试。确认后批准，检查 `repoctopus.yaml` 中的验证配置，再提交到团队分支。

**下一次验收时**，找出两条命令各自的运行结果。缺少任一条必检记录时，让助手解释是哪一步没有执行。

## 检查命令有没有选对

团队的配置名是 `verify` 时，可以先在 Workspace 预览将要执行的检查。其他名称请换成自己的配置名。

```powershell
repoctopus.cmd evidence plan --workspace . --profile verify --json
```

逐项看工作目录、参数和需要先启动的服务。预览只能说明准备执行什么。真实任务结束后，回到 Verify 查看本次运行的记录。

**想一想**　测试命令返回成功，摘要却写着运行了 0 条用例，可以放心交付吗？

<details>
<summary>核对答案</summary>

先核对测试筛选条件和目录。团队需要阻止空跑时，可以在命令节点设置 `zeroTests: blocking`。识别到运行数为零时，结果会标为未完成。没有可识别的摘要时，工具不会猜测测试数。[支持的测试摘要](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/evidence.md#零测试)

</details>

## 继续等候中的 Run

已有项目的配置缺失或损坏时，会等待修复。向助手提供原 Run ID，在原项目补齐配置后[恢复原 Run](../../workflow/recover/)，仍有效的开发结果可以沿用。普通验收要在该 Run 的 Verify 阶段完成，单独调用 `evidence run` 无法代替。

团队规则写入 `repoctopus.yaml`，个人仓库路径留在 `.repoctopus/local.yaml`。凭据通过启动助手或 CLI 的进程环境提供。[终端配置及 YAML 示例](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/project-onboarding.md#按需配置-verify)
