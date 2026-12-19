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
- 完成时间: 2026-12-19T21:53:57.666Z
- 摘要: 七项验收通过。修订包固定 7/7、受控模型 3/3、团队自主 2/2、草稿和越界复测通过。新旧包同版 Eval 各两轮全部样本的主动 Git 均值 34.5 到 33.5，Token 364279 到 338216。旧包一轮未能证明团队检查复用。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | Verify 对照已批约束和实际交付复核范围，复用仍有效的观察，只补缺口，保留团队要求及越界识别。 | Verify Skill 要求核对授权、实际变化和团队规则。草稿保留、真实上游合并、越界注入及返工均有独立判断。 |
| A2 | passed | brief.md | 复用候选提交与基线，避免逐仓重复查询身份或重复查看同一变更。 | 交接保留分支、基线和提交。无需为候选元数据探测 HEAD。团队样本仍有 main 检查，未使用 Runtime 限制 Agent。 |
| A3 | passed | brief.md | 由已有检查派生缺失、需关注和未关联提示，不增加持久化字段、命令或硬门禁。 | CLI 测试验证缺失、混合通过和超时、未关联计数。未新增校验门禁。 |
| A4 | passed | brief.md | 同一次连续交接精简重复上下文，独立审查、恢复和详情保留完整信息。 | 同一命令连续交接可省略通过备注，另行领取、独立审查和身份不符保留完整候选。详情只读测试通过。 |
| A5 | passed | brief.md | 精简入口和 Shape 引导，按需补读，减少重复探索。 | 启动引导明确 Change 已存在。修订包团队和草稿复测均为六次 CLI 与零 Shell 失败。 |
| A6 | passed | brief.md | Eval 区分直接、脚本、Git 内部、项目脚本及 Runtime 调用，保留可安全归因的用途。 | Docker 探针将 Git maintenance、npm 生命周期和脚本分别归因，失败命令也去重。Runtime 仍单独计量。 |
| A7 | passed | brief.md | Eval 记录阶段输出、重复读取与缓存用量，标明观测局限，运行真实场景并与上轮比较，重点分析 Agent Git 和 Token。 | 核对工具字节、重复输出、缓存和逐 turn 记录。新版 Eval 配对实测比较已保存在 final/team-comparison，历史对比见 final/history。 |

## 检查

| Agent 报告的检查 | 结果 | 执行与证据 | 验收项 | 执行原因 |
| --- | --- | --- | --- | --- |
| npm run verify | passed | 在当前开发工作树执行。1283 项通过、4 项跳过。16 个规格通过。类型、Lint、构建、架构及生成物检查通过。见 ../results/dev140/lean-review-20261220/full.log。 | A1, A2, A3, A4, A5 | — |
| npm run eval:regressions and vitest run test/cli-task-flow.test.ts | passed | 六个历史回归和修订后的 12 项 CLI 回归通过。见 ../results/dev140/lean-review-20261220/regressions.log 和 ../results/dev140/lean-review-20261220/final/unit.log。 | A1, A2, A3, A4, A5 | — |
| npm run test:eval and npm run eval:docker --login | passed | 最终 55 项通过。Docker 离线验证和 Git 归因探针通过。见 ../results/dev140/lean-review-20261220/final/tests.log、../results/dev140/lean-review-20261220/login-check.log、../results/dev140/lean-review-20261220/trace-check.txt。 | A6, A7 | — |
| npm run eval -- run / verify | passed | 最终开发包固定 7/7，受控真实模型 3/3，报告复核通过。见 ../results/dev140/lean-review-20261220/final/fixed-verify.log、../results/dev140/lean-review-20261220/final/controlled-verify.log。 | A1, A2, A3, A4, A5, A7 | — |
| Docker autonomous and workflow | passed | 团队修订包 2/2、旧包 1/2。首次八场景七项通过，越界多轮驳回被旧判据误判，修正后原样回放通过。修订包用户草稿保护和越界场景实测通过。见 ../results/dev140/lean-review-20261220/final/team-comparison 和 ../results/dev140/lean-review-20261220/final/scope。 | A1, A2, A5, A6, A7 | — |

- npm run verify · reused · Builder #0
- npm run eval:regressions and vitest run test/cli-task-flow.test.ts · reused · Builder #1
- npm run test:eval and npm run eval:docker --login · reused · Builder #2
- npm run eval -- run / verify · reused · Builder #3
- Docker autonomous and workflow · reused · Builder #4

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- npm run verify: passed — 在当前开发工作树执行。1283 项通过、4 项跳过。16 个规格通过。类型、Lint、构建、架构及生成物检查通过。见 ../results/dev140/lean-review-20261220/full.log。
- npm run eval:regressions and vitest run test/cli-task-flow.test.ts: passed — 六个历史回归和修订后的 12 项 CLI 回归通过。见 ../results/dev140/lean-review-20261220/regressions.log 和 ../results/dev140/lean-review-20261220/final/unit.log。
- npm run test:eval and npm run eval:docker --login: passed — 最终 55 项通过。Docker 离线验证和 Git 归因探针通过。见 ../results/dev140/lean-review-20261220/final/tests.log、../results/dev140/lean-review-20261220/login-check.log、../results/dev140/lean-review-20261220/trace-check.txt。
- npm run eval -- run / verify: passed — 最终开发包固定 7/7，受控真实模型 3/3，报告复核通过。见 ../results/dev140/lean-review-20261220/final/fixed-verify.log、../results/dev140/lean-review-20261220/final/controlled-verify.log。
- Docker autonomous and workflow: passed — 团队修订包 2/2、旧包 1/2。首次八场景七项通过，越界多轮驳回被旧判据误判，修正后原样回放通过。修订包用户草稿保护和越界场景实测通过。见 ../results/dev140/lean-review-20261220/final/team-comparison 和 ../results/dev140/lean-review-20261220/final/scope。
- 已知限制: 每包仅两次团队自主样本，旧包有一次未通过，历史 Git 计数口径不同。无法据此证明稳定降本。
- 已知限制: Shell 输出字节与模型输入分别观测，不估算单步 Token。初版八项自主场景和后续针对性复测分包记录。

## 阻塞项

_无。_

## 风险与跳过的工作

- 两次样本不能证明稳定提速，旧记录没有独立的 Git 内部归因。
- 历史团队单次总 Token 334181，本次两轮均值高约 1.2%。越界案例复核两次驳回，CLI 增为 10 次。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | 七项验收通过。修订包固定 7/7、受控模型 3/3、团队自主 2/2、草稿和越界复测通过。新旧包同版 Eval 各两轮全部样本的主动 Git 均值 34.5 到 33.5，Token 364279 到 338216。旧包一轮未能证明团队检查复用。 | 2026-12-19T21:53:57.666Z |



## 结论

七项验收通过。修订包固定 7/7、受控模型 3/3、团队自主 2/2、草稿和越界复测通过。新旧包同版 Eval 各两轮全部样本的主动 Git 均值 34.5 到 33.5，Token 364279 到 338216。旧包一轮未能证明团队检查复用。
