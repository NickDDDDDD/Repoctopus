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
- 完成时间: 2026-12-19T16:23:27.754Z
- 摘要: 四项实现与对照工作已验收。保留真实场景未通过的结论，不用补造证据或二次消耗模型。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | Verify 提交前处理内置与团队要求，明确检查顺序和同一候选已有结果的复用，未验证不得声称通过。保留独立复核，不增加 Runtime 校验。 | 复核 8e2119bb 的 Verify Skill、CLI 模板和指引。内置优先，先查团队规则并核对提交和结果，缺失或失效先补跑。CLI 测试 12 项通过，独立复核仍保留。 |
| A2 | passed | brief.md | Shape 优先使用已有规格及仓库上下文，减少发现往返。Build 与 Verify 使用已有提交、分支和检查信息，减少重复 Git 探测，仍核验实际内容。 | Docker 实测启动带出三仓路径和分支，未增加 Runtime 探测。Shape 探索 3 到 2，Agent Git 38 到 28，验收两仓提交号核对通过。 |
| A3 | passed | brief.md | 离线覆盖验收失败后修正、有效结果复用、遗漏团队检查及时序纠正及失败恢复，验证不会把窗口外成功当成本次执行。 | 固定 repair、team、offline 通过。46 项 Eval 测试通过，覆盖遗漏、拒绝后的候选隔离、旧记录和嵌套入口。Docker 离线验证 Python 调用 npm 与直接脚本可区分。 |
| A4 | passed | brief.md | 用同一题目跑一次真实团队自主 Agent，对照上一轮，记录 Skill 判定、调用与成本、改进建议。保留真实结果，不发布 1.4.0。 | 真实同题 gpt-6-astra 一轮，结果和上次均为未通过。保留原始判定，复核时间线及成本，CLI 6 到 6，Shell 12 到 11，归档后一次失败。结果在 verify-guidance-20261220/comparison/review.md。未发布。 |

## 检查

| Agent 报告的检查 | 结果 | 执行与证据 |
| --- | --- | --- |
| npm run verify | passed | 1283 passed, 4 skipped, 16 specs. Final Eval-only changes checked separately by 46/46 test:eval. Both package and tracer E2E passed. |
| Offline workflow and Docker checks | passed | repair, team, offline passed. Login isolation and Python to npm lifecycle positive/negative controls passed without model calls. |
| Single matched sample comparison and replay integrity | passed | Matched model, prompt, fixture, Codex and project Skill. Preserved original failed judge outcome. Current CLI 6, Shell 11, Git 28 agent + 52 runtime. Earlier late check vs current script-only in comparison/replay.json. |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- npm run verify: passed — 1283 passed, 4 skipped, 16 specs. Final Eval-only changes checked separately by 46/46 test:eval. Both package and tracer E2E passed.
- Offline workflow and Docker checks: passed — repair, team, offline passed. Login isolation and Python to npm lifecycle positive/negative controls passed without model calls.
- Single matched sample comparison and replay integrity: passed — Matched model, prompt, fixture, Codex and project Skill. Preserved original failed judge outcome. Current CLI 6, Shell 11, Git 28 agent + 52 runtime. Earlier late check vs current script-only in comparison/replay.json.
- 已知限制: 真实团队样本失败。team-page-review 通过，repoctopus-team-verify 缺少 npm 入口证据。归档后一次 Python 失败未确定具体原因。已补离线嵌套调用回归，未追加模型运行。

## 阻塞项

_无。_

## 风险与跳过的工作

- 真实样本团队检查脚本通过且被引用，旧记录缺少 npm 入口证明。新观测仅在离线 Docker 对照中验证。单样本不支持性能结论。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | 四项实现与对照工作已验收。保留真实场景未通过的结论，不用补造证据或二次消耗模型。 | 2026-12-19T16:23:27.754Z |



## 结论

四项实现与对照工作已验收。保留真实场景未通过的结论，不用补造证据或二次消耗模型。
