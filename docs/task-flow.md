# 从 Shape 到 Archive

修复和功能共用同一条流程。审批前查看 proposal.md、specs、design.md 和 tasks.md，确认行为、方案、写入范围和验收条件。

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

启动时自动选择可用隔离方式，选择不明确时先返回选项。已授权且准备好的默认路径共调用六次 CLI。启动返回 result.specification 时，Change 已就绪。result.repositories 同时列出仓库 ID、相对 Workspace 的路径和启动时的分支，来自本次启动已有的仓库快照。集中读取仍缺的上下文，按返回的指引编写四份文档。除非分支已变化或验收需要核实，无须重新枚举仓库和分支。不要再次执行 spec create 或额外查询 run next。已有 OpenSpec Change 保留原文。尚需准备 Git 时先用 run isolation 检查选项。功能和修复统一使用 `spec-driven` 的 proposal、规格增量、design 和 tasks。对小修复，简要说明故障和预期行为，在 design 的 Decisions 里写清准备改哪一处、为什么有效、哪些行为保持不变。按官方 Schema 处理没有行为变化的情况。

按创建结果的工件说明填写材料。在每个编号复选框中写明如何验证，已有 `**Acceptance:**` 和 `**Requirements:**` 标注继续生效。按仓库授权在 Workspace 的本地 Change 分支提交规划文件，无需推送。复制启动结果中的 `hostStep.resultTemplate` 填写 Shape。示例中的 web 是已登记的业务仓。只列出需要写入的仓库和相对路径。Workspace 仅用于规划或勾选任务时省略该仓库。纯验证用空的 writeScopes。CLI 会在提交前移除显式 paths 为空数组的只读项，不会授予任何路径写权限。缺失路径字段、空字符串和非法路径仍会被拒绝。用户或团队要求独立复核时设 `requireIndependentReview: true`。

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

提交候选时复用提交输出和已有分支信息。Runtime 会将完整提交号提供给 Verify，无须为填写候选再逐仓运行 `git rev-parse` 或 `git diff`。按实际验收需要核对内容。

安全的当前分支可以保留无关草稿。受保护分支、链接工作树、其他活跃变更和显式隔离请求仍按隔离选项处理。只暂存本次授权的文件。验收会检查候选提交、写入范围以及可能被归档覆盖的文件。

获批后按 `result.changeLifecycle.tasks` 及写入范围实施。当前建议任务见 `result.hostStep.currentTask`。范围、公共契约或架构发生实质变化时暂停并重新确认。在 Build 重新提交修订的 Shape 可请求新决定。沿用原 Run，不需要切换模式。

在 Build 提交候选前，可以在 Workspace 中勾选当前 `openspec/changes/<change-id>/tasks.md` 的进度。无论随提交保存还是暂留在工作区，都无须为此新增 Workspace 的 `writeScopes`。任务文本和验收条件仍由规划审批核对，完成情况由 Verify 判定。其他 Change、业务仓同名文件和同一提交里的其他路径仍按原授权检查。

审批时若标准布局的四份文档、元数据、规格预检和 Store 身份仍匹配，复用 Shape 的严格检查结果。Build 和 Verify 在本地读取已批准的四份文档。换行符和围栏代码块外的多余空行不会撤销审批。内容变化或布局无法识别时调用 OpenSpec 核对。审批和归档仍检查实际文档。审批前和提交候选后，若分支只向前增加空提交或写入范围之外的普通说明文档改动（根 README、docs 下的 Markdown），系统保留原审批或验收。修改已授权路径、代码、规格或改写历史仍需重新核对。仓库映射、插件、技能和验收权限变更需要重新确认。资源并发、日志上限、保留天数和遥测地址可以调整。

使用返回的 resultTemplate。保留 runId 和 expectedRevision，写明 summary。checks 和 covers 都可省略。没有执行检查时可提交空数组，执行失败或超时也要保留真实观察。需要关联时按 hostStep.criteria 的序号填写 covers。Runtime 依据批准版本关联任务、验收 ID 和当前各仓 HEAD，再核对候选涉及的文件、祖先和路径。当前目录可以保留无关的已暂存、未暂存和未跟踪文件。候选涉及的文件、明确声明的路径或目录、受影响的正式规格和 OpenSpec 配置如有待提交修改，先提交或隔离。当前 Change 中可以保留上述排版调整和进度勾选。全仓 `**` 授权以实际候选改动判定重叠。切换新分支前仍须使用干净目录。独立复核需填真实的 implementationRunnerId。重做时可参考 rework.reusableChecks，用 reuseReason 说明复用理由。检查可以同名，说明可省略。请报告真实结果。Verifier 根据当前实现重新判断适用性与覆盖范围，必要时补测。

例如，搜索检查确实覆盖前两项时，可以把两行合并为一条。

```json
{
  "checks": [
    {
      "name": "npm test -- search",
      "result": "passed",
      "note": "中文与带空格查询均返回预期记录",
      "covers": [1, 2]
    }
  ]
}
```

检查结果的 note 可省略。复核者根据实际行为判断证据是否充分。保留模板其余字段后再提交。

```powershell
# 已配置宿主会话，使用返回的 hostStep.argv
repoctopus.cmd run next --run $run --candidate-file "$tmp/candidate.json" --auto --json
```

## 3. Verify 逐项验收

由团队 Skill 定义适用的检查。项目可以使用 `pytest`、`go test ./...` 或人工审阅，Runtime 不要求安装 npm 或存在 `verify` 脚本。对照当前提交说明检查覆盖的条件、实际结果和限制。

Host 可以在会话环境里声明真实的 `REPOCTOPUS_RUNNER` 和逗号分隔的 `REPOCTOPUS_HOST_CAPABILITIES`。此时直接使用返回的 `hostStep.argv`，不要从 `detailsArgv` 复制身份参数。普通候选和 Verify 结果用 `--auto` 提交时，都可以省略 `--runner`，复用当前宿主声明的身份。提交结果时仍校验领取人和动作，不能换一个会话代交。缺少任一环境变量、未指定 `--auto` 或需要独立复核时，提交结果必须显式传入原复核者的 `--runner`。显式指定其他 Runner 时必须单独声明其能力才能同步领取。两者只在当前进程环境匹配时生效，不把权限保存到 Run。显式参数优先，独立复核保持分离。

普通场景在上述会话中同时领取 Verify。未配置会话时，可以单独按 claim 的 argv 领取，也可以在提交候选时显式提供 `--runner` 和 `--host-capabilities`。若需独立复核，提交候选时省略 runner 和 host-capabilities，由另一执行者按 claim 的 argv 领取。仅在 executionAcquired 为 true 时开始。

先阅读 result.context.layers 中的内置规则、团队指导和引用资源。用 candidate.commits 指定的版本核对实际改动。逐项判断 candidate.checks 中已有的通过结果能否覆盖当前版本与范围，能复用时说明检查名称、结果和依据。缺失或失效的检查在提交结论前执行并查看输出。若无法确认必需的结果，如实报告失败或未知。提交后补跑无法为已提交的结论提供依据。无需另填阅读声明。保留 action，填写真实 status 和 summary。成功时每项填写 passed 和 reason，说明如何核对实际行为，以及失败或缺失的检查是否影响结论。失败用 failed，不确定用 unknown。局部失败只填受影响的条目，例如 `{"criterion":2,"status":"failed","reason":"异常输入返回 500"}`。其余任务保留完成状态。全局失败或结果未知时省略 entries 并说明原因。按要求填写实际 mcpCalls，无调用填空数组。Runtime 用原领取记录核对执行人、输入和 Skill 摘要，自动生成提交标识。失败、未知或漏项都不能通过。

```powershell
repoctopus.cmd run next --run $run --task-result "$tmp/review.json" --auto --json
```

Verifier 根据批准的验收标准审查当前候选，逐项解释结论。团队可通过 [项目 Skill](skills.md#提供项目-skill) 补充检查方法。Runtime 核对候选、授权、审查身份和逐项结果，合入前必须通过的检查交给 CI。使用 `run next --task-result` 提交验收结果。结果未知先恢复原 Run，禁止重复执行副作用。

## 4. Archive 本地归档

当返回 `hostStep.kind=archive`，按其 argv 执行。可以附上真实宿主和用量文件。收到 `hostStep.kind=done` 和本地归档结果后，直接报告 Run ID 和归档 ID，无需再查 run status。

```powershell
repoctopus.cmd run archive --run $run --agent-host codex --json
```

Runtime 在本地验证并归档 OpenSpec 规格。读取 `result.hostStep.archive.changedFiles` 和 `result.hostStep.gitDelivery.repositories`。归档结果保留在当前 Workspace。默认报告归档结果后结束。“可以推送”仅表示授权。没有交付要求时，跳过额外 Git 和远端探测。明确要求交付时只在授权范围内执行，核对结果后按仓报告。缺少目标或交付失败时单独处理，保留已完成的本地归档。详见[交付与恢复](delivery.md)。

## 团队开发中的远端更新

审批后，其他人向目标分支合入提交，或者本机执行 `git fetch` 更新 `origin/main`，可以继续当前 Run。启动只检查本地分支、仓库配置和目标名称。准备好依赖和已登记的仓库后，可以离线完成从启动到本地归档的整个流程。无需预先发布方案或业务分支。显式交付时再确认远端目标、同步和推送权限。

Runtime 依据本地候选提交和批准的范围验收。若执行 pull、merge、rebase 或切换分支导致本地候选 HEAD 或绑定变化，先核对实际差异，再按当前步骤更新候选或恢复原工作区。无关的草稿可以保留。与候选路径、明确声明的写入范围、受控规范或配置冲突的改动仍需处理。提交历史中新增后又撤销的越界文件也会被识别。

四份文档的编写指导在创建或按需查询时读取。审批在写入前核对一次当前提案。模板措辞和同协议的工具版本变化不会单独撤销审批。修改已批准的方案、任务或写入范围需要重新确认。归档只严格检查当前变更及受影响的规格。工作流没有 CI 阶段，不要求团队配置 CI，也不会等待流水线结果。需要单独检查整个规格库时，维护者可在项目根目录运行 `openspec validate --all --strict`。

只读仓库的 HEAD 可以前进，实际候选仓库仍需保持已验收的提交。无关文件的隐藏索引标志不阻塞验收，候选文件、明确写入路径和受控配置上的隐藏标志仍需处理。

Build 在接收候选前检查本轮提交涉及的路径，包括 Runtime 产物。不会为此枚举所有历史跟踪文件。自动领取 Verify 时复用同一次命令已确认的工作项。另一次命令领取、更新 Run 或提交验收结论时仍检查当前绑定及规划。

## 超时和重试

```powershell
repoctopus.cmd run status --run $run --json
repoctopus.cmd run next --run $run --auto --json
```

先读状态。仅在有待结算的结果时执行第二条。它只推进同一次 Work 内的已提交结果和验收，遇到新输入、人工决定、无进展、结果未知或归档边界即停。原提交已经生效就跟随新的 hostStep。纠错时保持 action，修改原文件并按返回的 argv 重交。提交标识由 Runtime 生成。决定超时用原 request-id 和 proposal-hash 查询。远端结果未知时先核对，避免重复写入。结束后清理本次临时文件。

旧协议 Run 和旧版交接记录仅支持读取。需要继续执行时，请在原工作区使用 1.3.0。
