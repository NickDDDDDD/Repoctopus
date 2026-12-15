# 宿主只读定位与续跑指引验证报告

Tested implementation commit: `27740134432473847f775fdeb27108340445c883`

Package content SHA-256: `941f299ee6dab0e0a062c7745e80ef73db8f8f6503d7464d6fe7319010aa47b1`

Package files: `512`

Package content bytes: `7277537`

## 验收及审查

只读查找测试覆盖明确指定、未知变更、多个候选、已完成与待恢复的事务。CLI 端到端在原 Open 决策点验证查找和冷恢复。独立审查发现成功提交的 Archive 需要执行发布核对，已修正并通过真实恢复分类器的测试，未知宿主结果不重放。

本次宿主审批用 CLI 交互夹具验证，未在不同 IDE 逐个手工复验。

## 验证范围

- Build 运行 `node node_modules/vitest/vitest.mjs run test/host-step.test.ts test/locate-change.test.ts test/runtime-recovery.test.ts test/work-execution-recovery.test.ts`。
- Verify 使用 `node node_modules/vitest/vitest.mjs run test/locate-change.test.ts test/host-step.test.ts test/work-execution-recovery.test.ts test/runtime-recovery.test.ts test/lifecycle-human-decisions.test.ts test/managed-work-executor.test.ts`。检查结果由 Comet 的实际回执记录。
- 实包验收使用本地隔离 Git 和模拟托管端点，不向外部项目发布。见 [团队检查验收](../separate-host-checks-from-required-verify/team.json) 与 [普通验收](../separate-host-checks-from-required-verify/ordinary.json)。
