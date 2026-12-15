---
generated_from_state_version: 6
---

# 验证

## 当前结果

- 结果: **验收通过，需要你确认**
- 验证情况: **已完成检查，但需要你确认验证结果**
- 目标周期: 1
- 迭代: 1
- 验证器尝试次数: 1
- 完成时间: 2026-12-15T05:04:04.277Z
- 摘要: A1 至 A6 全部通过。独立核对候选改动、三项 Runtime 检查、current 和 branch 两种隔离模式的升级证据及普通基线。恢复后由原版 v1.0.0 继续同一 Run，经过新的审批、验证与归档，发布结果可恢复且未重复创建。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 用公开 v0.1.10 在 Windows 三仓实包复现归档前修订 Design 的重复派工，记录原 Run、任务、工作包和发布基线。用原版 v1.0.0 对照确认升级阻断。 | 两次 Windows 三仓实验核对了 v0.1.10、v1.0.0 和候选包的 SHA-256。upgrade-result 显示同一 Run 从已通过 Verify 的 Archive 回到 Design，checkEpoch 15 至 17 重派，保留两份完成记录。原版 v1.0.0 的 stock-resume 均因 lifecycle-definition-builtin 变更报 migration_required。 |
| A2 | passed | brief.md | 在同一目录通过受支持的公开入口恢复同一 Run，核对实现身份、状态契约、当前阶段和未决操作。恢复事实可追踪，中断或重复恢复不产生第二次采纳。 | 审阅 recoverDesign 和 commitGuarded，确认原 Run 内校验插件、配置、贡献者、工作流、Skill 与检查点后，在事务中保存 composition.changed。两组实包的 upgrade 和 retry-upgrade 先后返回 adopted true、false，版本相同。基线实验可完成普通流程。 |
| A3 | passed | brief.md | 未知来源或实现、配置和权限变动、不受支持的状态或阶段、未决调用或发布均安全停止。拒绝时不得重写原 Run 或触发远端写入。 | 核对候选绑定的 Runtime 恢复测试、类型与架构检查均通过。实现校验旧配置和写入范围，拒绝未知组合、错误阶段、在途调用及发布。实包错误检出、未复核 HEAD、任务无对应回执均失败，脚本逐次比对原状态不变。恢复入口未执行远端写入。 |
| A4 | passed | brief.md | 验收覆盖失配明确指出原因，重复观察不重派。修正真实前置条件后出现当前设计的独立审批，旧批准不可替代新决定。保留有效工作，变更影响的输入必须重验。 | 两组 next 记录各连续两次指出 backend-marker 的 task:1.2 无效，workId 与重派终点一致。修正后进入 waiting，两次 Design 审批编号不同。保留原 backend 完成记录，仅 web-front 重新执行，两个仓均重新验证。 |
| A5 | passed | brief.md | 用同一安装包实验走完必要的 Build、Verify、Archive 和发布。检查归档规格、实际远端提交、发布回执和同一 Run 的 completed 状态，发布响应丢失和冷重启均不重复发布。 | 独立核对三组 terminal、publication-recovery 和 accepted-verify。原 Run 均 completed，三份发布条目的提交号分别匹配唯一的实验 PR。两次升级只授权新证据。规格发布回执标明 recovered，丢失响应前后写入列表一致。实包脚本另核对归档树、远端分支及冷重启后的文件哈希。 |
| A6 | passed | brief.md | 文档给出已安装 v1.0.0 时应采取的实际步骤、版本限制和失败处理。报告区分复现现场与用户未提供的真实项目。 | 核对 docs/runtime-state.md 与网站恢复指南。文档标清公开 v1.0.0 无恢复命令，需独立候选包，说明备份、审阅提交、修复任务引用、重新批准、续跑与归档核对。本结论限于隔离复现，未操作用户实际项目。 |

## 检查

| 检查 | 命令 | 工作目录 | 状态 | 退出码 | 耗时 |
| --- | --- | --- | --- | ---: | ---: |
| Runtime and upgrade regression tests | node_modules/vitest/vitest.mjs run test/design-upgrade.test.ts test/build-protocol-domain.test.ts test/composition-compatibility.test.ts test/runtime-store.test.ts test/project-composition.test.ts test/workflow-service-composition.test.ts test/plugin-composition.test.ts test/specification-tasks.test.ts test/project-snapshot.test.ts test/change-run-projection-cli.test.ts | . | passed | 0 | 3868 ms |
| Type check | node_modules/typescript/bin/tsc --noEmit | . | passed | 0 | 4808 ms |
| Architecture | scripts/check-architecture.mjs | . | passed | 0 | 744 ms |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- related tests: passed — 48 suites, 450 tests passed including 103 targeted regressions
- static checks: passed — TypeScript, ESLint, architecture, generated artifacts and documentation site
- Windows CLI package round trips: passed — Three separate three-repository experiments. Legacy upgrade on current and branch plus same-version baseline.
- 已知限制: 仅支持两版已审核的内置组合和归档前未领取的 Design 返修。需要单独候选工具，公开 v1.0.0 本身不含恢复命令。
- 已知限制: Windows 实验使用三个独立 Git 仓、隔离 PR 服务和模拟宿主批准。没有报告者九仓的原始状态，未操作其项目。

## 阻塞项

- **user**: The generic Skill bridge cannot prove an independent Verifier execution; user confirmation is required before Archive. — next: `await-user`

## 风险与跳过的工作

- 仅验证指定的 Windows 内置组合和 Verify 后未领取的 Design 返修检查点。实验使用本地 Git 远端与隔离 PR 服务，未验证用户实际项目或生产托管服务。
- 候选包为独立恢复工具。公开 v1.0.0 单独升级无法自动采纳旧 Run。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | A1 至 A6 全部通过。独立核对候选改动、三项 Runtime 检查、current 和 branch 两种隔离模式的升级证据及普通基线。恢复后由原版 v1.0.0 继续同一 Run，经过新的审批、验证与归档，发布结果可恢复且未重复创建。 | 2026-12-15T05:04:04.277Z |



## 结论

A1 至 A6 全部通过。独立核对候选改动、三项 Runtime 检查、current 和 branch 两种隔离模式的升级证据及普通基线。恢复后由原版 v1.0.0 继续同一 Run，经过新的审批、验证与归档，发布结果可恢复且未重复创建。
