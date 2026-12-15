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
- 完成时间: 2026-12-15T17:15:00.032Z
- 摘要: 独立核验 A1 至 A5 均通过。Runtime 四项检查成功且输入快照稳定，三轮本机 Windows 实包回执与原始文件逐字节一致。对真实升级回执构造的 14 个内存反例均被拒绝。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 保留公开旧包提取的最小协议样本，覆盖五阶段、审批、已有完成事实、在途执行和终态。实际兼容判断变化会触发失败。 | 核查 test/fixtures/run-upgrades/1.0.1.json 共 27 帧，含五阶段、两次人工审批、首包完成后在途执行、发布未知与终态。historical-run-upgrade.test.ts 对每帧调用 planRunUpgrade 并核实执行来源、配置漂移拒绝，普通 CI 经 npm run verify 纳入该测试。Runtime 协议回归通过。 |
| A2 | passed | brief.md | 在第一包完成处换进程并使用候选包，保留 Run、审批、工作包进度，归档与发布不重复。 | 核对 multirepo-package-host.mjs 和 Windows 驱动。v1.0.1 在首包完成后退出，候选以不同进程恢复，核实原 Run、审批记录、计划、完成项、当前工作和检查点。响应丢失恢复后多次调用终态无额外写入。build-upgrade.json 五项通过并 completed。 |
| A3 | passed | brief.md | 保留 #146 真实多仓差异测试，从 v0.1.10 经过旧版阻断对照和新包预览，恢复到归档。 | design-upgrade-acceptance.mjs 用 v0.1.10 在真实多仓修改后触发 Design 返修，验证 v1.0.0 的 migration_required、候选拒绝未核实提交、只读预览、单次转换与保留后端完成项。复核 design-upgrade.json 五项通过并 completed。 |
| A4 | passed | brief.md | 下载并校验固定历史资产，将两轮验收与原有同版门禁一起绑定到同一候选 CLI，拒绝错包、少项、失败和未完成证据。 | Release Prepare 在 seal 前运行同版与两轮升级，历史包按固定 SHA-256 校验，封装时将三轮绑定同一实包，读取时重验升级回执。核对本机 1591197 字节 CLI 摘要 4bcc17bdbf09505ccaf95c95d0c9ba9511ef12683283fddef936682b486e010b，双轮错包、错来源、缺项、失败、未完成、失败子项、重复项共 14 个内存反例全部拒绝。 |
| A5 | passed | brief.md | 公开独立验收命令和补充样本步骤，保留隔离诊断。用本机 Windows 三仓实包和门禁测试验证成功及拒绝路径。 | docs/install.md 和 test/fixtures/run-upgrades/README.md 提供独立命令、来源和样本维护步骤，驱动隔离临时目录并保留分轮回执。核实同版及升级汇总与本机原始回执 SHA-256 一致，分轮回执与汇总内容一致。Runtime 的协议回归、回执、TypeScript 和架构检查均退出 0。 |

## 检查

| 检查 | 命令 | 工作目录 | 状态 | 退出码 | 耗时 |
| --- | --- | --- | --- | ---: | ---: |
| protocol-regression | node_modules/vitest/vitest.mjs run test/release-seal-workflow.test.ts test/release-upgrade.test.ts test/historical-run-upgrade.test.ts test/scoped-run-upgrade.test.ts test/design-upgrade.test.ts test/run-upgrade.test.ts test/release-policy.test.ts test/release-workflow-contract.test.ts test/pre-release-runtime-schema-rejection.test.ts | . | passed | 0 | 3343 ms |
| candidate-receipts | -e const fs=require('fs'),base='verification/verify-release-upgrade-compatibility/';const a=JSON.parse(fs.readFileSync(base+'same-version.json'));const b=JSON.parse(fs.readFileSync(base+'upgrades.json'));Promise.all([import('./scripts/release-policy.mjs'),import('./scripts/upgrade-policy.mjs')]).then(([normal,up])=>{normal.assertWorkflowAcceptance(a,a.candidate);up.assertUpgradeAcceptance(b,a.candidate);console.log('Three Windows runs with the same candidate',a.candidate.digest)}) | . | passed | 0 | 247 ms |
| typescript | node_modules/typescript/bin/tsc --noEmit | . | passed | 0 | 4789 ms |
| architecture | scripts/check-architecture.mjs | . | passed | 0 | 760 ms |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- Windows matrix: passed — 三轮终态 completed，同一候选包 4bcc17bd。
- Regression: passed — 9 个测试文件共 83 项通过，类型、架构、来源及 lint 通过。
- 已知限制: 隔离本机 Git 和模拟 PR 服务，历史包使用公开发布资产。未进行生产发布。

## 阻塞项

_无。_

## 风险与跳过的工作

- 使用隔离 Git 与本机模拟 PR 服务，未执行生产发布。两轮升级复核基于实际回执和驱动源码，未重跑。
- docs/install.md 中的 15 分钟上限按驱动进程分别计时，首包和恢复两个进程各有 900 秒限额，不能视为整轮总时限。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | 独立核验 A1 至 A5 均通过。Runtime 四项检查成功且输入快照稳定，三轮本机 Windows 实包回执与原始文件逐字节一致。对真实升级回执构造的 14 个内存反例均被拒绝。 | 2026-12-15T17:15:00.032Z |



## 结论

独立核验 A1 至 A5 均通过。Runtime 四项检查成功且输入快照稳定，三轮本机 Windows 实包回执与原始文件逐字节一致。对真实升级回执构造的 14 个内存反例均被拒绝。
