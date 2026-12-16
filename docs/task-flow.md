# 从 Shape 到 Archive

在已接入的 Workspace 根目录运行。新 Change 默认使用 `tasks-v1`。读 `result.hostStep.kind` 判断当前要做的事，按 `argv` 逐项传参。所有文件路径都可替换。以下示例将本次 Run 的 UTF-8 JSON 放在已忽略的 `.repoctopus/host-tmp/fix-search/`，与 Runtime 记录分开。

## 1. Shape 一次确认范围

先核对隔离、分支、仓库和可用权限。示例假设已在授权的分支上，目标为 main。已有 Run 用原 ID 执行 `run resume`，不再启动。

```powershell
$change = 'fix-search'
$tmp = ".repoctopus/host-tmp/$change"
New-Item -ItemType Directory -Force -Path $tmp
repoctopus.cmd run isolation --change $change --target main --isolation branch --json
repoctopus.cmd run start --change $change --target main --isolation branch --json
$run = Read-Host '上一步返回的 runId'
repoctopus.cmd spec create --change $change --json
```

已有 OpenSpec Change 跳过创建。Full 默认采用 spec-driven 的 proposal、delta specs、design 和 tasks。用户明确选择局部修复且确认行为契约不变时，给 `run start` 添加 `--mode hotfix`，给 `spec create` 添加 `--mode hotfix --no-spec-change`。此时 quick-fix 只用 proposal.md 和 tasks.md，首次创建还需提交随包的 Schema。

按创建结果的工件说明填写材料。每项任务下缩进写 `**Acceptance:** 可观察条件`。按仓库授权提交规划文件并推送 Workspace Change 分支，保持工作区干净。复制启动结果中的 `hostStep.resultTemplate` 填写 Shape。示例中的 web 是已登记的业务仓。纯验证用空的 writeScopes。Hotfix 另填 `specBehaviorChanged: false`。用户或团队要求独立复核时设 `requireIndependentReview: true`。

```json
{
  "isolation": "branch",
  "writeScopes": [{ "repositoryId": "web", "paths": ["src/search/**", "test/search.ts"] }],
  "constraints": ["保持现有搜索接口，补充中文和空格的回归测试"],
  "requireIndependentReview": false
}
```

```powershell
repoctopus.cmd run next --run $run --shape-file "$tmp/范围 确认.json" --auto --json
```

向用户展示 `result.decision.presentation.messageMarkdown` 和实际选项。CodeArts 追加 `--skill-reference-host codearts` 并遵守[文件展示要求](human-decision.md)。取得真实答复后使用匹配的 `choiceArgv` 或补全 `result.decision.responseTemplate` 中的决定、交互渠道、授权依据和回复引用。仅选一种方式提交。

```powershell
repoctopus.cmd run decide --run $run --response-file "$tmp/decision.json" --json
```

## 2. Build 交回提交和检查

获批后按 `result.changeLifecycle.tasks` 及写入范围实施。当前建议任务见 `result.hostStep.currentTask`。范围、公共契约或架构发生实质变化时暂停并重新确认。在 Build 重新提交修订的 Shape 可请求新决定。保持原 Run 的模式，不能把规格级变化当作 Hotfix。

候选模板预填当前 revision、所有任务 ID、仓库 ID 和验收 ID。为每个仓库填写当前干净的 HEAD，包括没有改动的仓库。用真实的检查名称、结果及观察替换占位值。一个检查可覆盖多个条件。独立复核还要填写实际实施者的 `candidate.implementationRunnerId`。返工时对照 `rework.reusableChecks`，只为未受影响且内容相同的检查填写 `reuseReason`。

```powershell
repoctopus.cmd run next --run $run --candidate-file "$tmp/候选 结果.json" --auto --json
```

## 3. Verify 逐项验收

当 `hostStep.kind` 为 `claim` 时，替换其 argv 中的 runner 和 host-capabilities。使用实际稳定的执行者 ID 和宿主可提供的能力，按逗号分隔。独立复核必须由不同的执行者完成。以下命令中的 attempt 和能力以当前返回值为准。

```powershell
$runner = Read-Host '实际复核者 ID'
repoctopus.cmd run work-claim --run $run --adapter manual --attempt 1 --runner $runner --host-capabilities repository.read,process.execute,evidence.write --json
```

仅在 `executionAcquired: true` 时执行。按顺序读取 packet 中的 Skill 与资源。对照原验收条件核实每个条目，确实通过后将 status 设为 passed，evidenceRef 必须是覆盖该条件的候选检查名称。把填好的 `result.hostStep.resultTemplate` 保存在 review.json。按 `result.hostStep.argv` 提交，保留原 invocation、Host 和 packet 摘要。填入稳定的 submission-id、真实状态、摘要和实际读取的 Skill 层摘要。有 MCP 要求时按真实调用填写，未调用填 none。

为避免 shell 拆分参数，可把填好的 argv **去掉开头的 repoctopus** 后保存为 UTF-8 字符串数组。保留单独的 `--auto` 和 `--json` 元素，文件路径作为一个元素。以下两种写法任选其一。

```powershell
repoctopus.cmd --args-file "$tmp/验收 参数.json"
repoctopus.cmd run work-outcome --run $run --invocation-id $invocation --host-id $hostId --packet-digest $packetDigest --submission-id $submission --status succeeded --summary '已逐项复核搜索行为' --consumed-layers $layers --result-file "$tmp/review.json" --auto --json
```

失败或未知时按实际状态提交，省略成功的 review.json。失败可用 `--findings-file` 提供具体问题和受影响的 taskIds。普通返工回 Build。团队必检仍由 Runtime 执行。收到 `outcomeCorrection` 时沿用原 invocation 和 packet，修正内容后更换 submission-id。

## 4. Archive 按仓交付

核对 `archive-prepare` 的 intent 模板和 evidenceAttempt。填写 Workspace Change 源分支的实际远端 OID，逐仓核实授权、源分支、目标和提交说明，只保留获准交付的业务仓。多项交付要填写拆分原因，单项删除 businessSplitReason。核实目标包含批准的业务仓基线，提交范围内没有无关文件。纯验证可使用只读范围，当前分支交付协议仍要求至少一个获准写入的业务仓。没有可交付仓时请保留验收结果，不填虚假交付项。详见[交付与恢复](delivery.md)。

```powershell
repoctopus.cmd run archive-prepare --run $run --evidence-attempt $evidenceAttempt --intent "$tmp/intent.json" --json
```

依次处理 `specification.close` 和 `delivery.publish`。**每次**按当前 hostStep 领取、审查并提交该次 Work 的 outcome，无需 Verify 的 result-file。仅在授权后执行返回的 `run archive-publish --run <id> --work-attempt <n> --json`。第一次返回关闭结果及下一项工作，第二次核对最终回执。使用真实的 `--agent-host`，自定义策略须沿用相同 `--policy`。团队凭 `branchHandoff` 手动核对或创建 MR。

## 超时和重试

```powershell
repoctopus.cmd run status --run $run --json
repoctopus.cmd run next --run $run --auto --json
```

先读状态。仅在有待结算的结果时执行第二条。它只推进同一次 Work 内的已提交结果和验收，遇到新输入、人工决定、无进展、结果未知或发布边界即停。原提交已经生效就跟随新的 hostStep。重试相同内容保留原身份和 submission-id。决定超时用原 request-id 和 proposal-hash 查询。远端结果未知时先核对，避免重复写入。结束后清理本次临时文件。

未标记 tasks-v1 的旧 Run 沿用原有 Open、Design 和工作包协议。只在需要兼容旧协议的测试或接入时显式指定 `run start --protocol legacy`。
