# Human Decision 协议

Repoctopus 使用版本化 `HumanDecisionRequest/Response` 表达必须由人确认的边界。Agent 可以准备材料，不能伪造用户批准。

## 可信通道

Change 生命周期的 Host 可以使用原生提问工具，或在没有此工具时展示对话选项并等待你的真实答复，再通过公开 CLI 回传。Runtime 核对 Run、请求、提案、阶段和允许选项。新 Run 在 Shape 一次确认当前需求、验收标准、隔离和写入约束。修复和功能使用相同的四类材料。Shape 将设计中的改法放在审批开头，保留文档链接、范围和逐项验收。`run next --shape-file <file> --run <id> --auto --json` 内嵌的 `result.decision` 与 `run decision` 的 `result` 用法相同。Shape 的隔离已在提案中固定，回复中不再传入。

Host 负责如实关联真实答复或仍覆盖当前提案的明确委托。CLI 从本机执行上下文取得主体，来源记为 `cli`，另记 `native | conversation` 渠道和授权依据；响应文件不是独立的人类点击证明，也不会被冒充为经过 IDE SDK 认证的会话。默认选项、没有回复和普通 Work Outcome 都不构成批准。

项目配置、交付与需求冲突使用各自原有合同，不由新增生命周期入口批准。没有真实用户交互上下文时，继续使用交互式终端。

## Change 生命周期

以下 PowerShell 命令在 Workspace 根运行。把带尖括号的值替换为实际标识或文件路径，保留引号。Host 遇到 `ask` 时，先用当前 Run ID 读取请求。CLI 的 JSON 外层通过 `result.presentation.messageMarkdown` 提供可直接转发的正文，通过 `result.presentation.codearts` 提供展示状态，通过 `result.presentation.choiceArgv` 提供回传命令。

```powershell
repoctopus.cmd run decision --workspace . --run '<run-id>' --json
```

旧 Run 的 Open 审批时，你应能在对话中直接打开 `proposal.md`、每个能力的 `spec.md`、`design.md` 和 `tasks.md`，每份都附有内容摘要。OpenSpec 若已为该 Change 明确跳过 delta spec，审批中会说明。材料还会列出已经问过并确认的业务问题，或说明 Agent 在哪些文件中找到了足以继续的依据。回答澄清问题后，仍需单独决定是否批准 Open。

旧版完整流程的 Design 审批会再次列出完整材料，并指出相对于已批准 Open 的变化。即使你要求 Agent 简短回答，两次审批仍分别进行。你可以打开原文后批准、要求修改或拒绝。尚未给出当前决定时，Run 保持等待。

团队升级 CLI 后，也请更新已有 Workspace 中对应宿主的入口 Skill。这样，CodeArts、Codex 等宿主发起审批时会使用当前的展示指引。[更新 Workspace Skill](skills.md#在宿主中调用-repoctopus)

Host 先在普通聊天逐字转发 `presentation.messageMarkdown`，保留所有文件链接，再用原生选项或对话收集选择。读取请求时可用 `--language zh` 或 `--language en` 选择消息语言。分项数据仍在 `presentation.review` 中。

### 在 CodeArts 中打开规划文档

Windows 上的 CodeArts 聊天支持 `file:///` 链接。由该宿主领取的 Open 或 Design 到达审批时，`presentation.codearts.presentArgv` 给出当前请求的打开命令。Host 在提问前执行它，将这个 Workspace 和全部 Provider 文件一起交给安装的 CodeArts。项目原窗口会同时打开各份文档。

```powershell
repoctopus.cmd run present --workspace . --run '<run-id>' --request-id '<request-id>' --proposal-hash '<proposal-hash>' --json
```

`presentation.codearts.status` 为 `opened` 后，可以对照文件和审批消息作出选择。进入待审门的 `run next` 会先在正确工作区打开全部原文，再发出 `ask`。并发推进、关闭进程或已知失败时，同一请求保持等待；使用返回的精确 `run present` 命令手动恢复，或在交互终端查看全文。查询请求或恢复已打开的同一组文件不会再次打开标签。文件改变后应读取当前请求并重新呈现。若 IDE 没有安装、打开失败，或中断后状态停在 `opening`，可在该工作区的真实交互终端运行 `repoctopus.cmd run decide --run '<run-id>'`，逐份查看 Runtime 校验过的全文，然后完成原有选择。只读的 `run decision` 不会打开窗口。展示记录只证明 Runtime 执行了呈现动作，批准仍来自你的独立答复。

### 回传决定

取得真实答复后，Host 从当前 `presentation.choiceArgv` 取出与 `decision` 及适用的 `isolation` 匹配的 `argv`，在当前 Workspace 把参数数组直接交给进程执行。Open 审批显示启动时已绑定的隔离方式。只有 `requiredInputs.approve` 含 `isolation` 时，才在审批中收集隔离选择。Design 使用自己的请求和用户选择。每条命令都带上绑定的 Run、阶段、请求与提案摘要。把 `<actual-reply-reference>` 替换为简短且不含敏感内容的原生回复引用，没有标识时可以使用用户确实选择的简短选项原文。用户在普通对话中作答时使用 `--channel conversation`。此入口固定记录 `user-response`，可直接从 IDE 提交，无需写文件。

普通任务优先将 `responseTemplate` 填入 response.json。保留请求和提案标识，按真实答复填写 decision、适用的 isolation 和 interaction。中文引用写入文件，避免经 Shell 转发。明确委托仍需如实填写授权依据。

```powershell
repoctopus.cmd run decide --workspace . --run '<run-id>' --response-file ./response.json --json
```

响应合同见 [生命周期决定 Schema](schemas/lifecycle-human-decision-response.schema.json)。文件上限 64 KiB，拒绝未知字段；`decision`、渠道、授权依据和答复引用必须填写。Open 与意图替换的批准还要求选择 `current | branch | worktree` 隔离。引用只保存摘要，自由评论不能超过 4096 字符。

共享的规划批准属于同一规格根、Change、阶段和规划语义；每个 Run 仍须有请求参与事实及自己的执行隔离。`authorityScope` 和 `recordedViaRunId` 如实展示原批准来源。若 `requiresSubmission=true`，Host 仍需收集条件输入；不要因共享记录显示 `accepted` 就跳过该 Run 尚未选择的隔离。

接受决定后按返回的 `commands.next` 发起下一次 pull。提交不执行下一项 Agent Work，也不允许 Host 选择目标 phase。若回包丢失，先用原请求身份核对结果：

```powershell
repoctopus.cmd run decision --workspace . --run '<run-id>' --request-id '<request-id>' --proposal-hash '<proposal-hash>' --json
```

相同选择的重试返回原决定；冲突选择或隔离拒绝。`superseded` 是历史事实，不能授权当前内容。没有待决定请求时返回 `none`，读取不会新建审批。

终端回退保持原有用法：

```powershell
repoctopus.cmd run decide --workspace . --run '<run-id>'
```

### Verify 重复失败

自动返工一轮后，如果相同的检查在相同输入下再次失败，Runtime 会暂停当前 Verify。用 `run decision` 查看失败检查、Evidence Attempt 和受影响的工作包。你可以批准一轮返工，或把请求留在等待状态。Agent 可以用原生提问工具收集答复，终端用户可以选择 **Approve one repair** 或 **Leave paused**。

Runtime 只对这次请求执行批准。输入或受影响的工作包变化后，用 `run next` 重新观察，再查看当前请求。

## 项目配置

`project prepare` 把完整候选、reconcile diff、未决项、候选摘要和当前正式配置摘要组成请求。批准后才写 `repoctopus.yaml`。等待期间正式配置变化会使请求失效。流程见 [项目接入](project-onboarding.md)。

```powershell
repoctopus.cmd project review --workspace . --request '<request-file>'
```

## 交付发布

开发 checkpoint 将当前 HEAD 推送到策略远端并核对精确 OID。推送归档分支前，先将验证报告绑定到当前多仓快照并取得本次发布批准。合入由团队成员或托管平台在发布后处理。[交付治理](delivery.md)

```powershell
repoctopus.cmd approval review --workspace . --change '<change-id>'
```

## 权威资料冲突

OpenSpec、设计图、接口契约或其他权威依据出现实质冲突时，Runtime 创建 `requirements-conflict` 请求，不提供默认选择。只暂停冲突节点及其下游；独立分支可以继续。用户选择后应同步相应规范或设计依据，避免后续 Agent 再次遇到同一冲突。

相关 JSON Schema 位于：

- [交付请求](schemas/human-decision-request.schema.json)与[交付响应](schemas/human-decision-response.schema.json)
- [项目配置决定](schemas/project-configuration-decision.schema.json)
- [需求冲突决定](schemas/requirements-conflict-decision.schema.json)
