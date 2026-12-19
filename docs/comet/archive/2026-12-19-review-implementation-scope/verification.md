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
- 完成时间: 2026-12-19T21:07:36.379Z
- 摘要: 五项验收通过。最终开发包的 18 个 Eval 样本均成功，覆盖 7 个固定场景、3 个受控模型及 8 个自主场景，未发现可比质量回退。两轮默认耗时未见明显变化。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 单仓默认推导，多仓按实施、需求和参考角色授权，移除业务文件白名单，保留受保护分支、只读参考和受管写入边界。 | 审批只记录角色和约束。单仓推导、未知和重复仓、受保护分支拒绝、只读参考仓及工作项权限测试通过。 |
| A2 | passed | brief.md | Build 不因合入上游、合理的附带改动、历史改写或无关未提交文件阻断，退役按历史路径、祖先和文件类型推断归属的规则。 | 真实 Git 合并、历史改写、撤回提交测试通过。自主 merge 保留第二父节点及同事文件，dirty 保留用户草稿和暂存状态。 |
| A3 | passed | brief.md | Verify 获得审批约束、角色、基线及候选提交，审查净变更及未交付内容，能区分上游与越界并对不确定结果拒绝放行。 | 确认安装包精简响应中的 reviewScope 包含起点和角色。scope 场景首次提交夹带文件后，Verify 仅驳回第二项，原 Run 移除文件后重验并归档。 |
| A4 | passed | brief.md | 多仓支持独立分支，保留原有通用分支和隔离行为，更新使用指引。 | 历史回归 #175 用两个真实 Git 仓独立创建 plan/demo 和 feature/BE-175，检查冲突时不提前创建工作树。 |
| A5 | passed | brief.md | 新版 Eval 覆盖正常同步和真正的越界，执行离线回归及真实 Docker Agent 验证，与上一轮同场景记录比较，报告缺口和限制。 | 已核对 7+3 个固定及受控样本的回放和 8 份自主评估。上版复测默认 Git 49 到 41，返工 62 到 50。团队自主同为 6 次 CLI、0 次 Shell 失败。 |

## 检查

| Agent 报告的检查 | 结果 | 执行与证据 | 验收项 | 执行原因 |
| --- | --- | --- | --- | --- |
| npm run verify | passed | 开发工作树通过类型、Lint、构建、1283 项测试（另 4 项跳过）、51 项 Eval、架构和生成检查。16 份规格严格验证。记录位于 ../results/dev140/scope-review-20261220/final/full.log。 | A1, A2, A3, A4 | — |
| npm run eval:regressions and real Git rebase | passed | 6 个历史 Issue 覆盖 #175。12 个仓库测试通过，含真实 merge、rebase 和撤回修改。额外验证每仓独立分支预检。 | A2, A4 | — |
| Docker Eval with signed-in Codex | passed | 最终包 2ba50b6c。7 个固定场景、3 个受控模型场景回放通过。gpt-6-astra 的 8 个自主场景全部通过，包含同事合并及首次夹带文件被拒后在原 Run 修复。结果见 final/quality/workflow.md。 | A2, A3, A5 | — |
| Paired default and prior team replay | passed | 同一评估器重测上版 0f02b501。两轮交替默认中位数 14869 到 14537.5 ms，Git 49 到 41，CLI 6，OpenSpec 23。团队自主单次两版均通过，Runtime Git 52 到 43，Agent Git 25 到 35。 | A5 | — |

- npm run verify · reused · Builder #0
- npm run eval:regressions and real Git rebase · reused · Builder #1
- Docker Eval with signed-in Codex · reused · Builder #2
- Paired default and prior team replay · reused · Builder #3

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- npm run verify: passed — 开发工作树通过类型、Lint、构建、1283 项测试（另 4 项跳过）、51 项 Eval、架构和生成检查。16 份规格严格验证。记录位于 ../results/dev140/scope-review-20261220/final/full.log。
- npm run eval:regressions and real Git rebase: passed — 6 个历史 Issue 覆盖 #175。12 个仓库测试通过，含真实 merge、rebase 和撤回修改。额外验证每仓独立分支预检。
- Docker Eval with signed-in Codex: passed — 最终包 2ba50b6c。7 个固定场景、3 个受控模型场景回放通过。gpt-6-astra 的 8 个自主场景全部通过，包含同事合并及首次夹带文件被拒后在原 Run 修复。结果见 final/quality/workflow.md。
- Paired default and prior team replay: passed — 同一评估器重测上版 0f02b501。两轮交替默认中位数 14869 到 14537.5 ms，Git 49 到 41，CLI 6，OpenSpec 23。团队自主单次两版均通过，Runtime Git 52 到 43，Agent Git 25 到 35。
- 已知限制: 自主每题一轮，越界场景有风险提示，非盲测。跨 Agent 会话恢复未测。
- 已知限制: 未发布或合并。首次试包发现精简 CLI 未传审查范围，补齐后用最终包重测。

## 阻塞项

_无。_

## 风险与跳过的工作

- 单次模型行为不能推导稳定检出率。越界题提示存在干扰，跨 Agent 会话恢复未测。
- 团队自主同条件单轮 Token 315397 到 334181，上轮原始记录 298463。审查上下文增加，尚无成本下降结论。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | 五项验收通过。最终开发包的 18 个 Eval 样本均成功，覆盖 7 个固定场景、3 个受控模型及 8 个自主场景，未发现可比质量回退。两轮默认耗时未见明显变化。 | 2026-12-19T21:07:36.379Z |



## 结论

五项验收通过。最终开发包的 18 个 Eval 样本均成功，覆盖 7 个固定场景、3 个受控模型及 8 个自主场景，未发现可比质量回退。两轮默认耗时未见明显变化。
