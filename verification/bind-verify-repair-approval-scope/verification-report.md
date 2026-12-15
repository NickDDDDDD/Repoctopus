# 返工审批与实际影响范围一致验证报告

Tested implementation commit: `27740134432473847f775fdeb27108340445c883`

Package content SHA-256: `941f299ee6dab0e0a062c7745e80ef73db8f8f6503d7464d6fe7319010aa47b1`

Package files: `512`

Package content bytes: `7277537`

## 验收及审查

原始回归在四包场景中确认首次观察为单包、随后扩大到四包时没有请求决定。修复后局部范围稳定时保留三个包。观察变化时原 Attempt 与 Bundle 不变，返回 reobserve。初始影响全量时要求独立决定。独立审查后增加了领域层的实际失效列表核对和可恢复的漂移返回。

受控测试使用真实验证服务、影响分析和领域转换，模拟存储与输入指纹。它不测量文件系统竞态发生概率。

## 验证范围

- Build 运行 `node node_modules/vitest/vitest.mjs run test/repair-approval-scope.test.ts test/verify-repair-domain.test.ts test/verify-repair-production.test.ts test/lifecycle-human-decisions.test.ts`。
- Verify 使用 `node node_modules/vitest/vitest.mjs run test/repair-approval-scope.test.ts test/verify-repair-production.test.ts test/verify-repair-domain.test.ts test/build-protocol-domain.test.ts test/lifecycle-human-decisions.test.ts test/lifecycle-human-decision-domain.test.ts`。检查结果由 Comet 的实际回执记录。
- 实包验收使用本地隔离 Git 和模拟托管端点，不向外部项目发布。见 [团队检查验收](../separate-host-checks-from-required-verify/team.json) 与 [普通验收](../separate-host-checks-from-required-verify/ordinary.json)。
