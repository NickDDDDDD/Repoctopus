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
- 完成时间: 2026-12-20T05:25:10.714Z
- 摘要: 7 项均通过。固定场景两包各 7/7。最终包受控模型 3/3，自主团队 4/4，模拟上游推进 1/1。自然题面的 Git 和 Token 下降，明示主分支要求时 Git 持平，不能断言重读下降。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 普通自主场景使用自然题面，主分支和交付安全仍由独立判分器检查，专项题面保留显式约束。 | 普通多仓题移除显式 main 要求，可选 --keep-main 做同包对照。独立判分保留本地与远端主分支断言。最终包上游推进题通过。 |
| A2 | passed | brief.md | Eval 区分 Agent、Git 自维护、项目脚本、Runtime 和独立判分。场景和团队要求提供解释，不推断每条命令的动机。 | 登录模式明细区分直接、脚本、Git 内部、项目、Runtime 与判分。团队判分独立记录 18 次 Git，未算进 Agent。 |
| A3 | passed | brief.md | 保留完整 OpenSpec 官方说明、模板、项目上下文和规则，优先复用当前启动响应，避免重复获取。 | 七组 1.4 开发包的启动响应逐项核验，完整 specification 均为 18127 字节且内容相同。恢复及详情不再提示重复创建，手动启动保留入口。 |
| A4 | passed | brief.md | 精简入口 Skill，按当前动作提供指导，保留审批、恢复、独立审查和交付边界。 | 分阶段提供提示，入口 Skill 从 7837 缩到 5818 字节。工作区指南按需读取，保留团队自定义规则、审批、独立复核、返工和交付边界。 |
| A5 | passed | brief.md | 引导按工作区和候选复用 Git 观察，出现变化时按需复查，Runtime 不新增探测、缓存或校验门禁。 | 沿用已观察的仓库与候选，不新增校验或缓存。七组固定样本 Runtime Git、OpenSpec 和 CLI 数量与旧包逐组相同。自然团队 Agent Git 均值从 21 到 17。 |
| A6 | passed | brief.md | Eval 识别同阶段重复 Git 查询、重复读取与响应回显，保留缺测语义及隐私边界。 | 正例验证重复 ref、文件别名、响应与完整指导回显，未采集保留缺测。两轮自然题面的观测重读均为零，未据此声称下降。 |
| A7 | passed | brief.md | 同一版 Eval 验证新旧开发包、自然与专项题面，包含真实模型和离线回归，对照 Git、读取、Token 及验收结果。 | 新版 Eval 验证开发包和上轮包，分开记录自然及明示要求和中间版本失败。两轮自然题总 Token 均值下降 12.9%，未缓存输入下降 20.8%。受控三题和真实上游场景通过。 |

## 检查

| Agent 报告的检查 | 结果 | 执行与证据 | 验收项 | 执行原因 |
| --- | --- | --- | --- | --- |
| npm run verify | passed | 1283 tests passed with 4 skipped, Eval 59/59 and OpenSpec 16/16. An OTLP replay test failed on one run then passed in isolation and in the full rerun. | A1, A2, A3, A4, A5, A6, A7 | — |
| eval:regressions and Docker offline login smoke | passed | Six historical cases and isolated Docker smoke passed. Positive controls detect repeated reads and repeated response output. | A2, A6, A7 | — |
| Same-harness packaged fixtures and verify | passed | 77f36fc8 and d4b8d226 each passed 7/7. Identical CLI, Runtime Git and OpenSpec counts in every pair. All official specification payloads match at 18127 bytes. Each latest fixture has guidance on progress commit timing in Build and Archive. | A3, A4, A5, A7 | — |
| Logged-in Docker model experiment | passed | Same-harness natural team prompt 2/2 each. Agent Git 21 vs 17, main 0 each, repeated cat reads and instructions 0 each, tokens 354557.5 vs 308704.5, uncached inputs 29798.5 vs 23612.5. Both team skills passed. Final package passed controlled models 3/3 and simulated upstream advancement through Archive. Interim builds exposed a post-Verify task commit and spec create after details. Both cases were addressed with focused guidance and regressions. | A1, A2, A3, A4, A5, A6, A7 | — |
| Constrained paired team model runs | passed | Final package 2/2, old package 1/2. Both 35.5 Git across both attempts, main queries 9 each. Total tokens 353725.5 vs 312515 across completed attempts. Passed-only 300015 vs 312515. One old project check unverified despite Archive. | A1, A2, A5, A6, A7 | — |

- npm run verify · reused · Builder #0
- eval:regressions and Docker offline login smoke · reused · Builder #1
- Same-harness packaged fixtures and verify · reused · Builder #2
- Logged-in Docker model experiment · reused · Builder #3
- Constrained paired team model runs · reused · Builder #4

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- npm run verify: passed — 1283 tests passed with 4 skipped, Eval 59/59 and OpenSpec 16/16. An OTLP replay test failed on one run then passed in isolation and in the full rerun.
- eval:regressions and Docker offline login smoke: passed — Six historical cases and isolated Docker smoke passed. Positive controls detect repeated reads and repeated response output.
- Same-harness packaged fixtures and verify: passed — 77f36fc8 and d4b8d226 each passed 7/7. Identical CLI, Runtime Git and OpenSpec counts in every pair. All official specification payloads match at 18127 bytes. Each latest fixture has guidance on progress commit timing in Build and Archive.
- Logged-in Docker model experiment: passed — Same-harness natural team prompt 2/2 each. Agent Git 21 vs 17, main 0 each, repeated cat reads and instructions 0 each, tokens 354557.5 vs 308704.5, uncached inputs 29798.5 vs 23612.5. Both team skills passed. Final package passed controlled models 3/3 and simulated upstream advancement through Archive. Interim builds exposed a post-Verify task commit and spec create after details. Both cases were addressed with focused guidance and regressions.
- Constrained paired team model runs: passed — Final package 2/2, old package 1/2. Both 35.5 Git across both attempts, main queries 9 each. Total tokens 353725.5 vs 312515 across completed attempts. Passed-only 300015 vs 312515. One old project check unverified despite Archive.
- 已知限制: Two rounds per team prompt. Ordinary Agent Git 21 to 17, but all completed constrained runs averaged 35.5 for both packages. One old constrained run archived without verifiable team check evidence. Do not infer stable savings.
- 已知限制: Only observable outer cat reads and exact echoes are counted. No reduction demonstrated for repeated reads. One help invocation was tagged non-JSON despite exit 0. Startup failures including HTTP 429 were retried and excluded from cost comparisons.
- 已知限制: No release, push or merge. Existing workspaces keep their current guides until refreshed.

## 阻塞项

_无。_

## 风险与跳过的工作

- Two rounds per team prompt. Ordinary Agent Git 21 to 17, but all completed constrained runs averaged 35.5 for both packages. One old constrained run archived without verifiable team check evidence. Do not infer stable savings.
- Only observable outer cat reads and exact echoes are counted. No reduction demonstrated for repeated reads. One help invocation was tagged non-JSON despite exit 0. Startup failures including HTTP 429 were retried and excluded from cost comparisons.
- No release, push or merge. Existing workspaces keep their current guides until refreshed.

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | 7 项均通过。固定场景两包各 7/7。最终包受控模型 3/3，自主团队 4/4，模拟上游推进 1/1。自然题面的 Git 和 Token 下降，明示主分支要求时 Git 持平，不能断言重读下降。 | 2026-12-20T05:25:10.714Z |



## 结论

7 项均通过。固定场景两包各 7/7。最终包受控模型 3/3，自主团队 4/4，模拟上游推进 1/1。自然题面的 Git 和 Token 下降，明示主分支要求时 Git 持平，不能断言重读下降。
