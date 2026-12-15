---
generated_from_state_version: 13
---

# 验证

## 当前结果

- 结果: **已归档**
- 验证情况: **已完成检查，验证结果已确认**
- 目标周期: 1
- 迭代: 2
- 验证器尝试次数: 1
- 完成时间: 2026-12-15T05:23:01.080Z
- 摘要: 独立验收 A1 至 A6 通过。复用同候选的 Runtime 检查记录，复核 Windows 三仓 current、branch 两条升级路径及同版本基线。受支持的旧 Run 能通过独立恢复包接回未修改的 v1.0.0，重新审批、验证并完成归档和发布。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 用公开 v0.1.10 在 Windows 三仓实包复现归档前修订 Design 的重复派工，记录原 Run、任务、工作包和发布基线。用原版 v1.0.0 对照确认升级阻断。 | 核实三个 tgz 的 SHA-256 与 Windows 实包记录。current 与 branch 的 upgrade-result 均显示原 Run 完成 Verify 后回 Design，checkEpoch 从 15 递增到 17，工作编号更换。stock-resume 显示原版 v1.0.0 拒绝 lifecycle-definition-builtin 的未声明替换。 |
| A2 | passed | brief.md | 在同一目录通过受支持的公开入口恢复同一 Run，核对实现身份、状态契约、当前阶段和未决操作。恢复事实可追踪，中断或重复恢复不产生第二次采纳。 | 审阅 recoverDesign 的 commitGuarded 事务、composition.changed 记录与日志回放路径，核对来源、目标、贡献者、配置与 Skill 限制。两组 upgrade、retry-upgrade 均为先采纳后跳过，状态版本保持 281，既有 Run 与工作保留。Runtime Store 崩溃恢复测试和同版本实包基线通过。 |
| A3 | passed | brief.md | 未知来源或实现、配置和权限变动、不受支持的状态或阶段、未决调用或发布均安全停止。拒绝时不得重写原 Run 或触发远端写入。 | 核对状态、配置摘要、分支与远端身份、Git 历史及范围检查，写入发生在全部校验之后。两组 wrong-checkout、unreviewed、stale-claims 明确拒绝，实包脚本逐次比对原状态。回归测试覆盖未知实现、在途调用、未决发布与不支持的检查点。恢复入口没有远端写入调用。 |
| A4 | passed | brief.md | 验收覆盖失配明确指出原因，重复观察不重派。修正真实前置条件后出现当前设计的独立审批，旧批准不可替代新决定。保留有效工作，变更影响的输入必须重验。 | 两组实包各有两次 task:1.2 覆盖诊断，均保持原 workId。修正后用户决策进入 waiting，新的 requestId 与第二次 Design 决策一致。原有两份完成凭据中保留一份，backend 只执行一次，web-front 执行两次，两仓均重新 Verify。 |
| A5 | passed | brief.md | 用同一安装包实验走完必要的 Build、Verify、Archive 和发布。检查归档规格、实际远端提交、发布回执和同一 Run 的 completed 状态，发布响应丢失和冷重启均不重复发布。 | 独立运行 audit.mjs 并比对三组终态、发布与验证记录。每组原 Run 均 completed，三个发布提交逐一匹配唯一实验 PR。规格回执为 recovered，恢复没有追加写入。两组升级发布分别只引用新证据 8cf9e7f4 和 434522be。实包脚本核验归档树、远端引用和重启后的状态哈希。 |
| A6 | passed | brief.md | 文档给出已安装 v1.0.0 时应采取的实际步骤、版本限制和失败处理。报告区分复现现场与用户未提供的真实项目。 | 网站恢复指南标明原版 v1.0.0 不含 recover-design，列出隔离安装候选包、备份、提交审阅、任务引用修复、重新审批及切回正式版的步骤。docs/runtime-state.md 说明支持边界和两种隔离方式的复验方法。 |

## 检查

| 检查 | 命令 | 工作目录 | 状态 | 退出码 | 耗时 |
| --- | --- | --- | --- | ---: | ---: |
| Runtime and upgrade regression tests | node_modules/vitest/vitest.mjs run test/design-upgrade.test.ts test/build-protocol-domain.test.ts test/composition-compatibility.test.ts test/runtime-store.test.ts test/project-composition.test.ts test/workflow-service-composition.test.ts test/plugin-composition.test.ts test/specification-tasks.test.ts test/project-snapshot.test.ts test/change-run-projection-cli.test.ts | . | passed | 0 | 3729 ms |
| Type check | node_modules/typescript/bin/tsc --noEmit | . | passed | 0 | 4768 ms |
| Architecture | scripts/check-architecture.mjs | . | passed | 0 | 742 ms |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- related tests: passed — 48 suites, 450 tests passed including 103 targeted regressions
- static checks: passed — TypeScript, ESLint, architecture, generated artifacts and documentation site
- Windows CLI package round trips: passed — Three separate three-repository experiments. Legacy upgrade on current and branch plus same-version baseline.
- 已知限制: 仅支持两版已审核的内置组合和归档前未领取的 Design 返修。需要单独候选工具，公开 v1.0.0 本身不含恢复命令。
- 已知限制: Windows 实验使用三个独立 Git 仓、隔离 PR 服务和模拟宿主批准。没有报告者九仓的原始状态，未操作其项目。

## 阻塞项

_无。_

## 风险与跳过的工作

- 证据来自 Windows 隔离复现与本地 Git、PR 服务，未操作用户真实项目。独立恢复包仍为候选，仅适用于已核验组合和指定的待领取检查点。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | A1 至 A6 全部通过。独立核对候选改动、三项 Runtime 检查、current 和 branch 两种隔离模式的升级证据及普通基线。恢复后由原版 v1.0.0 继续同一 Run，经过新的审批、验证与归档，发布结果可恢复且未重复创建。 | 2026-12-15T05:04:04.277Z |
| 1 | 1 | 1 | recovery | — | The user chose to revise the implementation after Verify stopped. | 2026-12-15T05:19:31.561Z |
| 1 | 2 | 1 | pass | — | 独立验收 A1 至 A6 通过。复用同候选的 Runtime 检查记录，复核 Windows 三仓 current、branch 两条升级路径及同版本基线。受支持的旧 Run 能通过独立恢复包接回未修改的 v1.0.0，重新审批、验证并完成归档和发布。 | 2026-12-15T05:23:01.080Z |



## 结论

独立验收 A1 至 A6 通过。复用同候选的 Runtime 检查记录，复核 Windows 三仓 current、branch 两条升级路径及同版本基线。受支持的旧 Run 能通过独立恢复包接回未修改的 v1.0.0，重新审批、验证并完成归档和发布。
