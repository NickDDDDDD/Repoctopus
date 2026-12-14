# 按批准的行为逐项验收验证报告

Tested implementation commit: `27740134432473847f775fdeb27108340445c883`

Package content SHA-256: `941f299ee6dab0e0a062c7745e80ef73db8f8f6503d7464d6fe7319010aa47b1`

Package files: `512`

Package content bytes: `7277537`

## 验收及审查

受管宿主的成功结果须覆盖当前所有验收标识。缺项、重复、过期候选、未知结果或空引用均不通过。绑定同一候选的条目可共享证据。未定位的广域失败阻断归档，保留完成包。独立审查后补充失败节点诊断，以及混合失败和上游阻塞的覆盖。

宿主对证据引用的真实性负责。Runtime 核对身份与完整性，团队必检仍核验机器回执。

## 验证范围

- Build 运行 `node node_modules/vitest/vitest.mjs run test/verification-review.test.ts test/managed-work-executor.test.ts test/verify-repair-domain.test.ts`。
- Verify 使用 `node node_modules/vitest/vitest.mjs run test/verification-review.test.ts test/acceptance-coverage.test.ts test/acceptance-trace.test.ts test/managed-work-executor.test.ts test/verify-repair-domain.test.ts test/evidence-service.test.ts`。检查结果由 Comet 的实际回执记录。
- 实包验收使用本地隔离 Git 和模拟托管端点，不向外部项目发布。见 [团队检查验收](../separate-host-checks-from-required-verify/team.json) 与 [普通验收](../separate-host-checks-from-required-verify/ordinary.json)。
