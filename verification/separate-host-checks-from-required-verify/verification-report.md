# 区分宿主普通验收和团队必检验证报告

Tested implementation commit: `27740134432473847f775fdeb27108340445c883`

Package content SHA-256: `941f299ee6dab0e0a062c7745e80ef73db8f8f6503d7464d6fe7319010aa47b1`

Package files: `512`

Package content bytes: `7277537`

## 验收及审查

通过新的最小接入、既有项目配置保留、补配 Profile、宿主回执及独立命令测试。独立审查后补齐配置 Schema、禁止必检降级、拒绝无归属的宿主证据尝试，并将审查回执标识纳入证据摘要。

Windows 候选包通过三仓团队检查路径，两个仓库执行各自的必检命令。独立普通验收场景不安装项目命令，在前端与后端实际核对标记文件和提交。两种配置均验证首包后进程重启、发布响应丢失、原 Run 续跑、终态恢复。

## 验证范围

- Build 运行 `node node_modules/vitest/vitest.mjs run test/evidence-service.test.ts test/project-config.test.ts test/workspace-guides.test.ts test/verification-review.test.ts`。
- Verify 使用 `node node_modules/vitest/vitest.mjs run test/evidence-service.test.ts test/project-onboarding.test.ts test/project-detection.test.ts test/e2e/project-onboarding-flow.e2e.test.ts test/workspace-guides.test.ts test/verification-review.test.ts --maxWorkers=2`。检查结果由 Comet 的实际回执记录。
- 实包验收使用本地隔离 Git 和模拟托管端点，不向外部项目发布。见 [团队检查验收](../separate-host-checks-from-required-verify/team.json) 与 [普通验收](../separate-host-checks-from-required-verify/ordinary.json)。
