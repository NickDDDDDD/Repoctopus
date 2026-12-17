---
generated_from_state_version: 8
---

# 验证

## 当前结果

- 结果: **已归档**
- 验证情况: **已在实现会话中完成验收**
- 目标周期: 1
- 迭代: 1
- 验证器尝试次数: 1
- 完成时间: 2026-12-17T09:14:48.088Z
- 摘要: 默认路径和团队路径统一为 Verifier 审查，迁移、历史恢复和安装验证通过。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 新 Change 统一由 Verifier 按候选和逐条验收标准作结论，退役新流程中的验证 Profile、执行计划、机器指纹、证据包、DAG、缓存与派生证明，Archive 不再复算机器证据。 | prepareTaskReview 直接使用候选和验收标准，tasks-submitted 限定审查绑定。四组安装验证的检查点均无已接受 Bundle，轨迹只有 tasks-reviewed，归档重验报告与候选。 |
| A2 | passed | brief.md | 团队通过现有 Verify guidance 或 verify-review 插槽提供检查方法，项目接入、CLI、Skill、配置示例和文档统一引导，已有机器配置给出可执行的迁移提示，不静默放行。 | 实际安装后，Verify 上下文含团队 guidance，两仓对照检查各执行一次。项目接入与 CLI 集成用例验证省略 profiles 和旧配置迁移错误。网站链接和操作示例通过校验。 |
| A3 | passed | brief.md | 旧 Run 保留安全收尾和直接结束手段，保留授权、候选、独立审查、四份 OpenSpec 文档、发布保护与 SigNoz 和 Dashboard 遥测。 | 旧 Run 身份与恢复、独立复核、桌面启动与远程 OTLP 测试通过。未推送场景完成三仓推送并核实 OID，归档记录 codex、47 个测试 token 和 0 行变更。 |
| A4 | passed | brief.md | 以自动化回归、Windows 三仓安装验证和实测对比覆盖默认与团队 Skill 路径、过期配置及恢复。 | 最终安装包四次独立三仓运行通过。团队高层归档为 6 次 CLI、79 次 Git、8 次 OpenSpec、0 次 instructions。全量 1739 项通过，4 项跳过，15 份规格通过。 |

## 检查

| Agent 报告的检查 | 结果 | 执行与证据 | 验收项 | 执行原因 |
| --- | --- | --- | --- | --- |
| npm run verify | passed | 1739 passed, 4 skipped, 15 specs passed. verification/retire-machine-verification/verification-report.md | A1, A2, A3, A4 | — |
| Windows installed package | passed | Four three-repository scenarios passed. Both direct paths used six CLI calls and eight OpenSpec subprocesses at archive. | A1, A2, A3, A4 | — |
| website build | passed | 16 Markdown pages exported and links checked. | A2 | — |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- npm run verify: passed — 1739 passed, 4 skipped, 15 specs passed. verification/retire-machine-verification/verification-report.md
- Windows installed package: passed — Four three-repository scenarios passed. Both direct paths used six CLI calls and eight OpenSpec subprocesses at archive.
- website build: passed — 16 Markdown pages exported and links checked.
- 已知限制: 强制合入条件由 CI 执行。保留独立 Evidence 工具与 legacy 协议。未发布。

## 阻塞项

_无。_

## 风险与跳过的工作

- 项目 Skill 由宿主执行，强制合入条件需要 CI。历史协议与独立诊断工具仍保留。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | 默认路径和团队路径统一为 Verifier 审查，迁移、历史恢复和安装验证通过。 | 2026-12-17T09:14:48.088Z |



## 结论

默认路径和团队路径统一为 Verifier 审查，迁移、历史恢复和安装验证通过。
