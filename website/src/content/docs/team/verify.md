---
title: 用团队 Skill 指导 Verify
description: 把团队检查方法交给 Verifier，逐项核实候选结果，在 CI 设置合入条件。
---

新项目直接使用 Verify，无需准备命令清单。Verifier 读取当前提交和批准的验收条件，检查每项行为并给出判断依据。

<span id="提供可以复现的检查"></span>

## 让团队方法出现在审查中

按[项目 Skill 的配置示例](../skills/)创建项目方法。写明在哪个仓库运行哪些命令、预期看到什么、怎样判断失败或跳过。例如，要求在前端仓运行组件测试，核对用例数量，并在后端仓复现接口响应。

在 Workspace 的 `repoctopus.yaml` 中追加绑定。这里假设团队方法名为 `team-verify`。

```text
请把 team-verify 追加到 lifecycle.skillBindings 的 bindings 列表。使用 schemaVersion 1，id 和 skill 均为 team-verify，target 为 evidence.verify，role 为 guidance，order 为 20。保留已有绑定，检查实际加载顺序并展示配置差异。
```

运行 `repoctopus.cmd skill preview --workspace .`，确认 `evidence.verify` 的默认代码审查之后出现团队方法。要替换默认方法，选择 `role: augmentation-replacement` 和 `slot: verify-review`。

## 核对验收结论

检查每条结论引用的实际观察。失败、未执行和结果未知的检查应明确记录。尚未证实的验收项交回 Build 修复。必须阻止合入的测试应设为 CI 必需检查。Skill 可以指导执行，无法保证每条命令都已运行。

## 迁移旧团队配置

先用旧配置收尾已有 Run。将原命令和判断条件迁入团队 Skill，确认绑定后删除 `profiles` 和启动脚本里的 `--profile`。新 Change 遇到旧机器配置会提示迁移。已归档的 Run 保留原有记录。
