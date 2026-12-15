---
generated_from_state_version: 11
---

# 验证

## 当前结果

- 结果: **已归档**
- 验证情况: **已完成检查，验证结果已确认**
- 目标周期: 1
- 迭代: 2
- 验证器尝试次数: 1
- 完成时间: 2026-12-15T14:37:01.512Z
- 摘要: 独立核对当前候选 fac7feea 的正式需求、main..HEAD 差异及四份 Runtime 检查日志。检查输入前后一致，A1 至 A5 全部通过。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 全局、阶段、工作与旧绑定混用时只加载适用的指导，按顺序去重，保留旧式排序和替换，归档和发布也能处理指导。 | 核对 domains/skill/composition.ts 和 archive-input.ts，简写按全局、阶段、工作首次出现合并并保留显式绑定及替换。scope-regression 的组合及九类预览测试通过，lifecycle-e2e 单仓用例检查每个执行包只收到一次团队指导并走完关闭和发布。 |
| A2 | passed | brief.md | MCP 支持服务名和工具列表。同名服务采用最近层的完整声明，其他服务继续继承，无配置时保持原行为。 | resolveWorkScope 按服务覆盖整份声明，未配置时省略 mcpCapabilities。九类预览核对 docs 从服务到阶段工具再缩至 read，保留 search。work-definition.ts 将同一组合写入能力，不改变写入范围。 |
| A3 | passed | brief.md | 非法目标、重复声明、空列表和夹带连接信息的配置被拒绝。改变有效组合可由冻结摘要识别。 | project-configuration/config.ts 限定内置阶段、工作、唯一非空列表和可用字段。配置反例和独立容器验证工具变更改变摘要的测试均通过，workflow-runs.ts 重新编译并与冻结摘要对比。 |
| A4 | passed | brief.md | 缺少工具的外部宿主领取失败，受管授权拒绝越界调用，启用 MCP 后成功提交需提供回执，允许明确报告未调用，拒绝越界和畸形回执。 | 外部宿主单仓和多仓均验证缺少 mcp:docs:lookup 时无法领取，补齐后提交成功。work-guard 与 managed-work-executor 共享身份与授权判断，回归覆盖合法、空、缺失、越界、畸形和超长回执及拒绝时脱敏。 |
| A5 | passed | brief.md | 示例解释配置、宿主能力和权限边界。类型检查、相关单测、单仓全流程和多仓宿主验证有可核对的结果。 | 已核对 docs/skills.md、docs/examples/repoctopus.yaml、JSON Schema 和 verification/add-scoped-skills-and-mcp/verification-report.md。候选四项检查均退出 0，日志哈希吻合。package-content 复现 515 个文件，typecheck 通过，scope-regression 25 个文件共 259 项通过，lifecycle-e2e 选中 3 项均通过，另 7 项未选中。 |

## 检查

| 检查 | 命令 | 工作目录 | 状态 | 退出码 | 耗时 |
| --- | --- | --- | --- | ---: | ---: |
| 复现合入包内容 | run check:managed-execution-report | . | passed | 0 | 18641 ms |
| 类型检查 | node_modules/typescript/bin/tsc --noEmit | . | passed | 0 | 5195 ms |
| 技能、配置、授权、恢复和预览回归 | node_modules/vitest/vitest.mjs run test/project-configuration.test.ts test/runtime-work-guard.test.ts test/team-skill-composition-service.test.ts test/managed-work-executor.test.ts test/skill-composition.test.ts test/work-capability-authority.test.ts test/skill-composition-observability.test.ts test/e2e/skill-preview.e2e.test.ts test/work-execution- test/work-context.test.ts test/build-work.test.ts test/skill-run-binding.test.ts test/skill-registry.test.ts test/skill-provider.test.ts test/project-composition.test.ts test/host-step.test.ts test/archive-composition-execution.test.ts test/workspace-guides.test.ts | . | passed | 0 | 63371 ms |
| 单仓全流程和多仓宿主 | node_modules/vitest/vitest.mjs run test/managed-change-execution.e2e.test.ts test/external-build-host-capability.e2e.test.ts -t one business rep\|external Build Host Work-scoped | . | passed | 0 | 226847 ms |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- 构建与静态检查: passed — npm run build、typecheck、lint、check:generated、check:architecture、check:brand、check:provenance
- 单仓全流程与多仓宿主: passed — 三项端到端用例通过，覆盖归档和发布。
- 回归与恢复: passed — 修复恢复测试夹具后扩展回归全部通过，此前的检查只作开发期参考。独立合入工作树校验 158 项、解包预览 3 项及包内容报告通过。
- 已知限制: 宿主负责实际工具调用与凭据，Runtime 无法识别未上报的外部调用。
- 已知限制: 测试使用受控宿主，没有连接第三方 MCP 服务。

## 阻塞项

_无。_

## 风险与跳过的工作

- 宿主负责连接、凭据和实际工具隔离。受控宿主验证未接入第三方 MCP 服务，运行时无法识别宿主隐瞒的调用。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 0 | recovery | — | Runtime checks completed, but their input changed before acceptance. Preserve the original receipts and approve a new Builder candidate; do not replay the old checks. | 2026-12-15T14:29:07.225Z |
| 1 | 1 | 0 | recovery | — | The user chose to repair the implementation after Runtime checks stopped. | 2026-12-15T14:29:23.080Z |
| 1 | 2 | 1 | pass | — | 独立核对当前候选 fac7feea 的正式需求、main..HEAD 差异及四份 Runtime 检查日志。检查输入前后一致，A1 至 A5 全部通过。 | 2026-12-15T14:37:01.512Z |



## 结论

独立核对当前候选 fac7feea 的正式需求、main..HEAD 差异及四份 Runtime 检查日志。检查输入前后一致，A1 至 A5 全部通过。
