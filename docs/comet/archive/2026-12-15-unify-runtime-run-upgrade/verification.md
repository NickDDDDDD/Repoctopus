---
generated_from_state_version: 8
---

# 验证

## 当前结果

- 结果: **已归档**
- 验证情况: **已完成检查，验证结果已确认**
- 目标周期: 1
- 迭代: 1
- 验证器尝试次数: 1
- 完成时间: 2026-12-15T10:29:14.121Z
- 摘要: 独立核对全部六项、正式文件、运行代码及 Windows 三仓证据。候选与 Runtime 检查匹配，13 组回归、类型和架构检查通过。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 保留原工作流进度和执行来历，已完成 Run 只读，兼容路径复用原有组合判断。 | planRunUpgrade 与原协调器共用 compareCompositions 和依赖范围。executionOrigin 在覆盖前取值。核对实包升级前后 Run、Work、workflowDigest 一致，终态恢复断言原文件哈希未变。 |
| A2 | passed | brief.md | resume 和 next 共用确定的适配规则，支持 #146 的 v0.1.10 归档前 Design 返修，旧入口仍可重试。 | services/workflow-runs.ts 的 resume 与 next 均先调用 prepareRunUpgrade。三仓记录显示旧版返修 epoch 从 15 到 17，next 拒绝未经审核的提交，resume 完成转换，原 recover-design 返回 adopted=false。 |
| A3 | passed | brief.md | 提供不写入的诊断，要求显式核实前移提交，按真实依赖失效，保留有效包和原审批历史。 | runStore.inspect 不执行 journal 恢复。inspect-blocked 和 inspect-ready 的状态版本均为 280，显式核实后只失效一个包。执行记录为前端两次、后端一次，Design 原审批和新审批 ID 均留存。依赖闭包另有测试覆盖。 |
| A4 | passed | brief.md | 安全停止不匹配的转换，失败不得写入或重新发布。 | 核对历史、协议、配置、在途执行及发布守卫和拒绝测试。wrong-checkout、unreviewed、stale-claims 均拒绝，实测脚本逐次核对原状态未改变。 |
| A5 | passed | brief.md | 以原 Run 原子提交转换和历史来源，重复调用不产生第二条采纳记录。 | commitGuarded 锁内重选并复核版本，状态和来源事件共同提交。实际重试仍为状态版本 282，轨迹断言仅有一次升级且来源 Work 一致。 |
| A6 | passed | brief.md | 用 Windows 三仓核对从旧版到当前候选的独立审批、真实归档与重启去重，说明安全边界。 | Windows 三仓实测包 SHA256 为 b734d58be83c388f9382aa909722b3860bdbb1734603ef420ae34f0a2859fee3，包内九个改动的运行源文件均与当前工作区逐字节一致。核对独立 Design 决策、三仓归档回执和终态。丢响应恢复前后 24 条写入记录完全一致。运行说明及网站列明边界。 |

## 检查

| 检查 | 命令 | 工作目录 | 状态 | 退出码 | 耗时 |
| --- | --- | --- | --- | ---: | ---: |
| Upgrade regression tests | node_modules/vitest/vitest.mjs run test/run-upgrade.test.ts test/design-upgrade.test.ts test/runtime-store.test.ts test/composition-compatibility.test.ts test/archive-composition-execution.test.ts test/runtime.test.ts test/skill-composition.test.ts test/project-composition.test.ts test/workflow-service-composition.test.ts test/plugin-composition.test.ts test/specification-tasks.test.ts test/project-snapshot.test.ts test/change-run-projection-cli.test.ts | . | passed | 0 | 39855 ms |
| Type check | node_modules/typescript/bin/tsc --noEmit | . | passed | 0 | 5044 ms |
| Architecture | scripts/check-architecture.mjs | . | passed | 0 | 742 ms |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- Runtime tests: passed — 117 tests in 13 suites passed
- Typecheck, lint, architecture, website: passed — passed
- Windows package: passed — Legacy Design through Archive and cold recovery passed
- 已知限制: 仅为已知协议提供转换，其他未知组合仍会拒绝。Windows 采用隔离 Git、模拟宿主与 PR 服务；current 是早期包，branch 为最终包。

## 阻塞项

_无。_

## 风险与跳过的工作

- 模拟 GitHub PR 服务使用本地环境。业务仓前移时，upgrade-check 的 nextActions 示例没有附带 --reviewed-heads，操作者需按指南在 resume 中显式附加，省略仍会安全拒绝。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | 独立核对全部六项、正式文件、运行代码及 Windows 三仓证据。候选与 Runtime 检查匹配，13 组回归、类型和架构检查通过。 | 2026-12-15T10:29:14.121Z |



## 结论

独立核对全部六项、正式文件、运行代码及 Windows 三仓证据。候选与 Runtime 检查匹配，13 组回归、类型和架构检查通过。
