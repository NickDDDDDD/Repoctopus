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
- 完成时间: 2026-12-18T04:23:51.361Z
- 摘要: 验收 3/3 通过，保留最终校验与异常恢复，支持交替分阶段计时。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 正常 Verify 提交只执行一次完整规划检查，外部变更或异常恢复仍安全处理。 | 成功路径在受保护写入前重新读取规划一次，task-flow-service 测试验证调用一次、不可读取时重试、语义变化回 Shape。新包 8 个样本的 Verify 各 9 次 OpenSpec。 |
| A2 | passed | brief.md | 固定输入支持交替多轮、成功样本中位数、按阶段拆分 CLI、内部 Git 与 OpenSpec 和外部工程耗时，避免并行重复计时。 | bench 串行交替四轮，10 项 Eval 测试覆盖调度、重叠计时和成功样本中位数。16 个样本的阶段总耗时和调用次数均能对齐原始计时窗口。 |
| A3 | passed | brief.md | 用相同工具对照 1.3.0 与本地新包，报告通过率、调用量、耗时和局限，不消耗模型测试 Token。 | 两版通过率各 8/8，team 中位数 29.177 → 25.677 秒，default 25.805 → 23.166 秒。两份 plan 的 model 与 codex 均为空。记录见 verification/retire-legacy-runtime/verify-eval.md。 |

## 检查

| Agent 报告的检查 | 结果 | 执行与证据 |
| --- | --- | --- |
| Vitest | passed | 项目根目录运行 vitest run，覆盖 task-flow-service、cli-task-flow、work-execution-recovery、specification-planning-service、specification-planning-approval、service-recovery、evidence-recovery 共 7 个文件 92 项。去重断言修改前复现两次，修改后一次。规划不可用重试，语义变化回 Shape。 |
| Eval tests | passed | 根目录 npm run test:eval 10 项通过，包含区间并集、配对顺序、禁止模型场景、窗口与中位数及报告核验。 |
| Build and static checks | passed | 根目录 npm run typecheck、npm run lint、npm run build、npm pack --ignore-scripts 及改动代码的 Prettier、git diff --check 通过。Eval JS 不在 TypeScript lint 项目内，另用 ESLint JS recommended 加 Node 全局变量检查 8 个文件通过。 |
| Eval bench | passed | 根目录 npm run eval -- bench 两个包，team,default 各四轮。两份 verify 各 8/8；16 份原始样本逐项核对阶段计时、Git、OpenSpec 合计及时间并集。详见 verification/retire-legacy-runtime/verify-eval.md。 |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- Vitest: passed — 项目根目录运行 vitest run，覆盖 task-flow-service、cli-task-flow、work-execution-recovery、specification-planning-service、specification-planning-approval、service-recovery、evidence-recovery 共 7 个文件 92 项。去重断言修改前复现两次，修改后一次。规划不可用重试，语义变化回 Shape。
- Eval tests: passed — 根目录 npm run test:eval 10 项通过，包含区间并集、配对顺序、禁止模型场景、窗口与中位数及报告核验。
- Build and static checks: passed — 根目录 npm run typecheck、npm run lint、npm run build、npm pack --ignore-scripts 及改动代码的 Prettier、git diff --check 通过。Eval JS 不在 TypeScript lint 项目内，另用 ESLint JS recommended 加 Node 全局变量检查 8 个文件通过。
- Eval bench: passed — 根目录 npm run eval -- bench 两个包，team,default 各四轮。两份 verify 各 8/8；16 份原始样本逐项核对阶段计时、Git、OpenSpec 合计及时间并集。详见 verification/retire-legacy-runtime/verify-eval.md。
- 已知限制: 仅 Windows 本地两种固定场景各四轮。未做任何模型或独立 Agent 测试。Archive 中位数略升。

## 阻塞项

_无。_

## 风险与跳过的工作

- 只覆盖本地固定输入各四轮，归档阶段中位数略升，跨版变化包含其他开发改动。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | 验收 3/3 通过，保留最终校验与异常恢复，支持交替分阶段计时。 | 2026-12-18T04:23:51.361Z |



## 结论

验收 3/3 通过，保留最终校验与异常恢复，支持交替分阶段计时。
