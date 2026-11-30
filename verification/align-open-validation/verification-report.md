# Open 规格预检与返工验证

Tested implementation commit: `9f6915c4b323a4243ad4bd91792fc931a690336b`

Package content SHA-256: `f19950fec2f2757cc0c6d60b17210345c939cea4647cac40baa9c01e70d24026`

Package files: `497`

Package content bytes: `7009027`

## 原始三份失败输入

2026-11-30 在 Windows 隔离仓中对照发布包 v0.1.6 与当前候选包。发布 tarball SHA-256 为 `b7caf8b5cc32a6f063883415991415d4db42cf696239d075146f79d67832bdab`，候选 tarball 为 `f856bb0b459b6c906ec82bc278d78358257c94c714f937658cfb0a96200e4917`。独立安装后，对旧 Run 运行 `spec validate --change <change> --run <run> --json`。每次对照都比较 Run、checkpoint 和 trajectory 的原始文件摘要。所有查询均保持三份文件字节相同。

| 原样本 | 发布包 | 候选包 |
| --- | --- | --- |
| fix-csv-bom | 成功，无诊断 | 退出 1，指出 CSV 规格的 Purpose 短于 50 字符 |
| add-shipping-quote | 成功，无诊断 | 退出 1，指向运费 delta 和 proposal |
| add-reservation-ledger | 成功，无诊断 | 退出 1，指向库存 delta 和 proposal |

原始实验的 Open、Design、Verify 曾经全部通过，三者最后都被真实 Archive 拒绝。本次保留原 Run，读取同一变更重新核验；没有在旧 Run 继续执行业务写入。[可重放命令](replay.mjs) · [候选包原始诊断](field-replay.json)

## 回归与独立审查

- 发布版短 Purpose 的 TDD 断言返回 `true`，与期待的 `false` 不同。候选包由上游严格成品规范校验生成具体诊断。合成失败和校验错误均指向对应规范。
- 真实 managed Open 中，移除任务 1.1 的两个标记后，next 和 status 均返回两个具名任务错误。点击审批前没有生成 Design Work。模拟 Provider 和远端超时会重观测原 invocation，保留已提交的 Outcome。
- 独立审查发现完整退役后合法空 Store 被错误拦截。用仅有一项能力的临时仓复现后，改为在官方校验成功时接受空数组。归档的目录移动和退役文档删除仍须逐项证明。另一个回归用两条规范化后身份相同的需求定位错误 spec.md。
- 第二项审查发现切回目标分支会变成无法重试成功的观察。真实 Git 仓覆盖目标 checkout、首次未发布、脏工作区、本地领先、已同步，以及远端无法访问。前三种可修复工作区状态得到对应原因码，无法读取远端继续要求重观测。
- 最终安装包用时 432.948 秒完成五仓实验，Run `change-workspace-verify-package-workflow-1084f1a8861b28e9` 达到 `completed`。四项验收均通过，覆盖从初始化到正式规范归档、Build 冷恢复、发布响应丢失、终态恢复。[最终安装包验收收据](acceptance-receipt.json)。

上游源文件、版本、复用的校验器及本地契约见[实现来源](upstream-alignment.md)。
