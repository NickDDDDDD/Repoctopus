# 从 Shape 到 Archive

新 Run 无需选择 Hotfix 或 Full。修复和功能都使用下方六步流程。旧协议中的 Hotfix 在 Open 审批后进入 Build，Full 还包含 Design 阶段。已存在的旧 Run 按原 ID 恢复。

在已接入的 Workspace 根目录运行。新 Change 默认使用 `tasks-v1`。读 `result.hostStep.kind` 判断当前要做的事，按 `argv` 逐项传参。读当前步骤的 `instruction`，按 `resultTemplate` 替换尖括号占位符并保留预填绑定，审批使用 `decision.responseTemplate`。只提交填写后的模板。真实权限、逐项结论和仓库状态由 Runtime 核对。所有文件路径都可替换。优先使用短英文相对路径。中文需求、审批引用、检查观察和总结写进 UTF-8 JSON。遇到真实路径或参数含非 ASCII 字符时，保留原值，使用 `repoctopus.cmd --args-file args.json` 传入 UTF-8 参数数组，省略可执行文件名。无需临时包装脚本。以下示例将本次 Run 的 UTF-8 JSON 放在已忽略的 `.repoctopus/host-tmp/fix-search/`，与 Runtime 记录分开。

需要核对字段约束时，直接用 `result.detailsArgv` 或运行 `repoctopus.cmd run next --run $run --details --json`，读取 `result.hostStep.inputSchema`。已领取的任务要加原来的 `--runner`。详情只读，不能与 `--auto`、领取或提交组合。查看详情不给予执行权。完整 Run 诊断仍用 `run status`，显式底层命令保留原协议。

文件校验返回 `ok: false` 和 `result.status: "needs-correction"` 时，逐项看 `result.errors`。例如 `checks[0].result` 接受 `passed`、`failed`、`unknown`、`not-run`、`timeout`。修正原文件中列出的字段，保留其他真实结果，按 `result.hostStep.argv` 重新提交。过期版本、执行者不匹配和外部结果未知时，先核对原 Run，禁止自动重复领取、发布或代填通过。

## 1. Shape 一次确认范围

先核对隔离、分支、仓库和可用权限。示例假设已在授权的分支上，目标为 main。已有 Run 用原 ID 执行 `run resume`，不再启动。

```powershell
$change = 'fix-search'
$tmp = ".repoctopus/host-tmp/$change"
New-Item -ItemType Directory -Force -Path $tmp
repoctopus.cmd run start --change $change --target main --isolation branch --auto --json
$run = Read-Host '上一步返回的 runId'
```

启动时自动选择可用隔离方式，选择不明确时先返回选项。已授权且准备好的默认路径共调用六次 CLI。启动返回 result.specification，已有 OpenSpec Change 保留原文。尚需准备 Git 时先用 run isolation 检查选项。功能和修复统一使用 `spec-driven` 的 proposal、规格增量、design 和 tasks。对小修复，简要说明故障和预期行为，在 design 的 Decisions 里写清准备改哪一处、为什么有效、哪些行为保持不变。按官方 Schema 处理没有行为变化的情况。

按创建结果的工件说明填写材料。在每个编号复选框中写明如何验证，已有 `**Acceptance:**` 和 `**Requirements:**` 标注继续生效。按仓库授权提交规划文件并推送 Workspace Change 分支，保持工作区干净。复制启动结果中的 `hostStep.resultTemplate` 填写 Shape。示例中的 web 是已登记的业务仓。纯验证用空的 writeScopes。用户或团队要求独立复核时设 `requireIndependentReview: true`。

```json
{
  "isolation": "branch",
  "writeScopes": [{ "repositoryId": "web", "paths": ["src/search/**", "test/search.ts"] }],
  "constraints": ["保持现有搜索接口，补充中文和空格的回归测试"],
  "requireIndependentReview": false
}
```

```powershell
repoctopus.cmd run next --run $run --shape-file "$tmp/shape.json" --auto --json
```

在同一次审批中说明目标、改法、影响范围、重要取舍、非目标和每项验收条件。若摘要省略了关键选择，从设计原文补足。向用户展示 `result.decision.presentation.messageMarkdown` 和实际选项。CodeArts 追加 `--skill-reference-host codearts` 并遵守[文件展示要求](human-decision.md)。取得真实答复后填写 `result.decision.responseTemplate`，保留请求标识与提案摘要。把决定和真实的交互渠道、授权依据及答复引用写入 response.json。已有宿主能安全提交短参数时也可使用匹配的 `choiceArgv`。仅提交一次。

```powershell
repoctopus.cmd run decide --run $run --response-file "$tmp/response.json" --json
```

## 2. Build 交回提交和检查

获批后按 `result.changeLifecycle.tasks` 及写入范围实施。当前建议任务见 `result.hostStep.currentTask`。范围、公共契约或架构发生实质变化时暂停并重新确认。在 Build 重新提交修订的 Shape 可请求新决定。沿用原 Run，不需要切换模式。

使用返回的 resultTemplate。保留 runId 和 expectedRevision，写明 summary。checks 和 covers 都可省略。没有执行检查时可提交空数组，执行失败或超时也要保留真实观察。需要关联时按 hostStep.criteria 的序号填写 covers。Runtime 依据批准版本关联任务、验收 ID 和当前各仓 HEAD，再核对干净状态、祖先和路径。独立复核需填真实的 implementationRunnerId。复用以前的检查仍要核对 rework.reusableChecks 并说明 reuseReason。

例如，搜索检查确实覆盖前两项时，可以把两行合并为一条。

```json
{"checks":[{"name":"npm test -- search","result":"passed","note":"中文与带空格查询均返回预期记录","covers":[1,2]}]}
```

保留模板其余字段后再提交。

```powershell
$runner = Read-Host '实际复核者 ID'
repoctopus.cmd run next --run $run --candidate-file "$tmp/candidate.json" --runner $runner --host-capabilities repository.read,process.execute,evidence.write --auto --json
```

## 3. Verify 逐项验收

上一步同时领取 Verify。若需独立复核，提交候选时省略 runner 和 host-capabilities，由另一执行者按 claim 的 argv 领取。仅在 executionAcquired 为 true 时开始。

阅读 result.context 里的当前任务和所有必读 Skill 后，将 skillsRead 设为 true。保留 action，填写真实 status 和 summary。成功时每项填写 passed 和 reason，说明如何核对实际行为，以及失败或缺失的检查是否影响结论。失败用 failed，不确定用 unknown。这两种情况省略 entries 并说明阻塞原因。按要求填写实际 mcpCalls，无调用填空数组。Runtime 用原领取记录核对执行人、输入和 Skill 摘要，自动生成提交标识。失败、未知或漏项都不能通过。

```powershell
repoctopus.cmd run next --run $run --runner $runner --task-result "$tmp/review.json" --auto --json
```

Verifier 根据批准的验收标准审查当前候选，逐项解释结论。团队可通过 [项目 Skill](skills.md#提供项目-skill) 补充检查方法。Runtime 核对候选、授权、审查身份和逐项结果，合入前必须通过的检查交给 CI。需要结构化问题、委托凭据或精确控制重试时，保留原有 work-claim 和 work-outcome 接口。结果未知先恢复原 Run，禁止重复执行副作用。

## 4. Archive 按仓交付

核对 `archive-prepare` 的 intent 模板和 evidenceAttempt。填写 Workspace Change 源分支的实际远端 OID，逐仓核实授权、源分支、目标和提交说明，只保留获准交付的业务仓。多项交付要填写拆分原因，单项删除 businessSplitReason。核实目标包含批准的业务仓基线，提交范围内没有无关文件。纯验证可使用只读范围，当前分支交付协议仍要求至少一个获准写入的业务仓。没有可交付仓时请保留验收结果，不填虚假交付项。详见[交付与恢复](delivery.md)。

```powershell
# 仅在获明确授权后执行 hostStep.authorizedArgv，保留其中的版本号
repoctopus.cmd run archive --run $run --intent "$tmp/intent.json" --confirm-publish $revision --agent-host codex --json
```

默认内置动作会连续检查意图、关闭规格、发布分支并返回 branchHandoff。Runtime 直接执行这两项内置动作，宿主无需领取或填写归档结果。若发布结果未知，保留原 Run 和策略，按当前 hostStep 对账，不要重新发起归档。团队扩展或异常会停在当前步骤，按 hostStep 继续。没有授权时不得调用。以下分步入口可供单独审查，已发布后不要重复执行。

```powershell
repoctopus.cmd run archive-prepare --run $run --evidence-attempt $evidenceAttempt --intent "$tmp/intent.json" --json
```

依次处理 `specification.close` 和 `delivery.publish`。**每次**按当前 hostStep 领取、审查并提交该次 Work 的 outcome，用相同的 --task-result 模板回报，归档无需填写验收条目。仅在授权后执行返回的 `run archive-publish --run <id> --work-attempt <n> --json`。第一次返回关闭结果及下一项工作，第二次核对最终回执。使用真实的 `--agent-host`，自定义策略须沿用相同 `--policy`。团队凭 `branchHandoff` 手动核对或创建 MR。

## 超时和重试

```powershell
repoctopus.cmd run status --run $run --json
repoctopus.cmd run next --run $run --auto --json
```

先读状态。仅在有待结算的结果时执行第二条。它只推进同一次 Work 内的已提交结果和验收，遇到新输入、人工决定、无进展、结果未知或发布边界即停。原提交已经生效就跟随新的 hostStep。重试相同内容保留原身份和 submission-id。决定超时用原 request-id 和 proposal-hash 查询。远端结果未知时先核对，避免重复写入。结束后清理本次临时文件。

未标记 tasks-v1 的旧 Run 沿用原有 Open、Design 和工作包协议。只在需要兼容旧协议的测试或接入时显式指定 `run start --protocol legacy`。
