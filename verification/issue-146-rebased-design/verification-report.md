# #146 · 目标分支前进后的 Design 恢复

Tested implementation commit: `ae85211f41aece2704584b7e5433ada2ddb2e039`

Package content SHA-256: `48e76600318b798a9f9d96245f0067e7df68c69a0d72eb398142ea756373c363`

Package files: `514`

Package content bytes: `7351389`

## 复现和边界

[现场反馈](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7741392426)指出，目标前进后业务分支经过 rebase，旧 checkpoint 到 HEAD 的路径包含了同事已合入目标的文件。旧基点和当前 HEAD 的共同祖先也不能证明哪些提交已存在于目标中。

- 正常 Build 仍拒绝历史改写。仅在旧 Run 尚未交接时，`run recover-design` 可以接收逐仓 `--reviewed-targets 仓库ID=目标分支@完整OID`。未提供目标的仓库保留原范围检查。
- 通过原发布远端核实目标身份和提交号，校验原绑定基点与已有外部输入的历史关系。源 HEAD 仍按 `--reviewed-heads` 单独核对。目标与源相同、重复或过时的确认均被拒绝。
- 沿用 Archive 的 Git 观察方法，检查 `target..HEAD` 的源端提交路径和 `target...HEAD` 的树差异。只承认满足批准写入范围的修改，包含越界后又撤销的提交仍被拒绝。保存原 checkpoint、复核目标与源 HEAD 的关联，在新 checkpoint 记录目标 OID。Archive 必须确认真实目标包含该提交，并再次核验实际 PR 范围。
- 重新验证受影响的工作包及其依赖方，保留独立包的有效回执。保留原 Design 失败回执，重试后必须重新经过人工审批。

## 验证

初始两项范围回归在修改前失败。修复后通过 20 个测试文件共 273 项测试、类型检查、架构检查和 lint。真实 Git 用例包含 rebase 后目标再次前进，以及源分支添加越界文件后又撤销。此前并行的扩展测试 66 项中 65 项通过，一项跨进程测试在修改源码期间报告生命周期插件实现身份变化。固定实现后单独重跑该用例通过，未放宽插件身份校验。

[.7 预发布 CLI](https://github.com/NickDDDDDD/Repoctopus/releases/tag/v1.0.3-issue146.7) 从上述提交重建，压缩包逐字节一致，公开下载核对 SHA-256 `a82aa6cc078933d16961ba9dcb6f5d4413bba9bce65b06440bdb46c40370854a`、SHA256SUMS、npx 版本和恢复命令入口。

Windows 三个隔离 Git 仓使用 `--design-upgrade`、`REPOCTOPUS_UPGRADE_ISOLATION=branch` 和 `REPOCTOPUS_UPGRADE_REBASE=1`，`REPOCTOPUS_UPGRADE_FAILED_DESIGN` 指向 v1.0.2 包。在 v0.1.10 运行至归档前返修，v1.0.2 写入失败提交。仅在本地实验远端模拟同事推进目标、业务分支真实 rebase 和历史替换。未操作用户仓库，未修改 Run 文件。

复核失败路径覆盖错误分支、缺少目标、目标 OID 错误、缺少当前源 HEAD 审阅、缺少任务完成回执。恢复后核对同一 Run、交接幂等、首次失败回执保留、第二次尝试、Design 重新审批与独立后端完成事实。

完整 Windows 实包验收耗时 479 秒，同一 Run 经过 Verify 和 Archive 到达 `completed`。本地模拟发布服务只创建 3 条 PR，响应丢失后的恢复与终态重试均未增加 PR。仅完成 CLI 专项验收，未运行正式发布 CI。已提供[试用步骤](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7741743347)，仍需用户在原九仓项目确认。
