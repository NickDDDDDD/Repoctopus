# Outcome

缩短 Repoctopus 从发布 PR 到候选封存的等待时间。保留完整测试、精确提交验证和实际发布包的验收。

# Scope

从 main 建立独立工作树。Build 阶段以已有本地原型 7fc60c12 为参考，核对后复用或修正。原型和手工测试只作为输入，Native Runtime 与独立 Verifier 负责本次候选的验收。

## Directory structure

### Created

- test/helpers/ci-groups.ts 和 test/managed-change-*.ts — 管理互斥的测试清单、共享场景逻辑和三个独立测试入口。
- docs/superpowers/reports/release-performance-research.md — 记录基线、Comet 对比和估算条件。
- verification/parallelize-release-verification/ — 记录对应实现提交的验证结果、包摘要和脱敏回执。

### Modified

- .github/workflows/ci.yml 和 vitest.config.ts — 并行运行仓库组和三个场景组，汇总为稳定的 verify 结果。
- .github/workflows/release.yml 和 scripts/ — 一次打包，多个 Windows 任务独立验收，按工件与场景汇总，复核摘要再封存。
- test/ — 保留原有 8 个端到端场景，覆盖分组、封存、失败和重试。
- openspec/specs/product-distribution/spec.md 和 docs/install.md — 明确并行检查和正式候选的使用边界。

# Non-goals

不跳过主线完整 CI，不放宽超时或断言，不变更产品运行行为或默认工作流，不承诺未经实测的云端时长，不推送、合并或发布。

# Acceptance examples

- PR、main push 和手动 CI 均从同一提交构建，8 个托管执行场景分为 3 组独立运行，其余测试默认进入仓库组。四组测试清单不重不漏，本地完整验证仍覆盖所有测试。
- 只有仓库检查和全部托管执行组通过，verify 才能成功。失败、取消或缺组阻止通过，发版仍要求 main 精确提交的成功 CI。
- Prepare 只打包一次 CLI，安装与 npx、同版三仓、Build 升级和 Design 升级并行核对同一工件的 SHA-256。桌面安装器从同一提交独立构建和验收。
- 按工件身份和场景收集回执，完成顺序不影响结果。任一任务失败，或回执缺失、错包、历史来源冲突、桌面摘要不符时不得封存。内部工件不得用于发布。
- 以工作流静态检查、测试清单对比、契约反例和 Windows 实包回执验证方案。记录实测耗时、失败与复测，区分本地测量和云端预估，保留可核验的包摘要。
