# Open 规格预检与返工验证

Tested implementation commit: `e8c08eae8a50276be01973cfebe3af0ade556510`

Package content SHA-256: `417142f61d1c025992c5a7b1ea0d9c709a9e4cc1980bf256f7afefd5e5088f78`

Package files: `497`

Package content bytes: `7022202`

## 原始三份失败输入

2026-11-30 在 Windows 隔离仓中对照发布包 v0.1.6 与当前候选包。发布 tarball SHA-256 为 `b7caf8b5cc32a6f063883415991415d4db42cf696239d075146f79d67832bdab`，候选 tarball 为 `185bd2bc6ded6d4dcc6533ded27fad41f8e7d3a76d294a823b8bbf43ad016c5a`。独立安装后，对旧 Run 运行 `spec validate --change <change> --run <run> --json`。每次对照都比较 Run、checkpoint 和 trajectory 的原始文件摘要。所有查询均保持三份文件字节相同。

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
- 最终安装包用时 337.138 秒完成五仓实验，Run `change-workspace-verify-package-workflow-1084f1a8861b28e9` 达到 `completed`。四项验收均通过，覆盖从初始化到正式规范归档、Build 冷恢复、发布响应丢失、终态恢复。[五仓安装包验收收据](acceptance-receipt.json)。

## 已接受 Design 成果的工作区修复

真实小型用例在 Host 完成 Design 后，两次收到通用 `runtime.planning-observation-unavailable`。用五仓安装包 Host 将 Design 文件保留为未提交，旧候选 `9f6915c4` 在 79.5 秒复现，CLI 返回 `reobserve`。最终候选中，dirty 时 next、status、resume 都给出 `planning.workspace-dirty`。在原分支提交后，这三条命令都给出 `planning.workspace-unpublished`。推送后原 Run 创建独立 Design 审批。同一 Work、已接受成果摘要及 Open 批准摘要贯穿两个修复步骤。独立复审核对了 phase、Work 身份、epoch、accepted 与 succeeded 前置条件，也确认了公开 next 保留实际观测的纠正提示。[各命令实测恢复信息](design-workspace-recovery.json)。

40b085e7 的首次完整 Verify 中 1,363 项通过、4 项跳过。双仓延迟 Verify 与受保护仓场景均在并发开文件时读到了正在替换的 transition.json。采用已独立审查的上游分支提交 ab19e923：锁外仅探测日志是否存在，取得同一写锁后才读取并验证日志内容。确定性交错测试覆盖替换后的日志恢复以及锁内读取校验。

73b3fab5 基座首次完整 Verify 中，修复所针对的两个并发多仓场景全部通过。1,366 项通过、4 项跳过，唯一失败的是执行完整公开技能教程的测试，超过 60 秒测试期限。保持原有期限、断言及安装包，同一用例隔离运行时为 41.83 秒并通过。

该基座随后重新运行完整 npm run verify，1,367 项通过、4 项跳过，16 份严格 OpenSpec 和其余所有 Gate 均通过。

最终候选更新了 Comet 来源清单中本地适配文件的目标哈希，保留上游哈希。已通过 provenance 的 20 个 Comet 派生文件校验及全部其他来源检查。

## 同一严格修复证据的连续回传

旧版 73b3fab5 的真实五仓 CLI 在 67.825 秒复现，首次未更改任务文件的重交使 next 返回新的 execute。最终 tarball 中，第一次错误产生有权修文件的 Work，连续两次新的 submission ID 回传原样文件，都返回 awaiting-correction，保持同一 Work、invocation 和 epoch。Host 再修改并提交、推送 tasks.md，使用同一 invocation 回传后进入独立 Open 审批；五仓全程归档。公开 validateArgv 绑定当前 Run 和变更，以 Repoctopus 严格校验作为证明。[两次原始提交的选取字段](open-repair-replay.json)。

上游源文件、版本、复用的校验器及本地契约见[实现来源](upstream-alignment.md)。

只改 proposal.md 后提交、推送，保留原 tasks.md 的两条具名诊断。93.567 秒的独立安装包回放中，validationDigest 不变，而 changeDigest 改变。Run 为真实新输入生成不同 Work，epoch 从 1 变为 2。[变化前后的实际观测](changed-repair-evidence.json)。

最终源码第一次完整 Verify 有 1,366 项通过、4 项跳过。唯一失败项是单仓初始化安装技能，在已有 30 秒时限外 0.364 秒结束。同一仓、同一命令入口和原有断言隔离运行该用例，执行耗时 4.21 秒并通过。
