# Repoctopus v1.0.1 发布候选验证

Tested implementation commit: `a303a7436fb6852d6db9eb7ce18511f3df5af8a4`

Package content SHA-256: `40f32eb9977cf44c3dcfd28ae8b97195e8bd70b92841f05927a241c5e60319a6`

Package files: `514`

Package content bytes: `7322142`

## Windows 实包验收

在 Windows x64、Node.js 24.21.0 和 npm 11.19.0 下，从合入 #154 的 `2c9ca4d8` 只更新版本与锁文件，打包得到 SHA-256 为 `d60bf0beb5935c1c7883dad7b64d1a463d7b5990223342edcfa95d5964e2c27b` 的 CLI。逐项核对本报告绑定的发布包，514 个条目中仅 `docs/runtime-state.md` 的使用说明发生变化，运行代码、配置和 Skill 一致。安装和恢复指南已通过站点构建、链接及锚点校验。

- 两轮专项使用公开 v0.1.10，在 current 和 branch 隔离下分别复现 Verify 后任务编号与覆盖引用失配、Design 反复重派。普通 resume 会拒绝跨版本接管。升级后用内置 recover-design 完成交接，错误分支、未核实的新提交、无凭据的完成勾选均被拦截。修正引用并重新批准 Design，保留未受影响的后端包，在原 Run 归档。
- 六轮稳定性场景覆盖 v1.0.0 首包完成后直接升级续跑、完整流程、Hotfix、审批重放与只读仓漂移、完成包输入变化和外部提交隔离。
- 八轮均在独立三仓或四仓环境运行真实 CLI、Git 推送、检查和 OpenSpec 归档。模拟规格 PR 已创建但响应丢失，恢复和终态重试后共 24 条模拟 PR，没有重复创建。宿主答复由脚本驱动，远端为本地 Git 和模拟 PR 服务，未访问报告人的九仓或验证其全部配置。
