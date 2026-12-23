# 从 Shape 到 Archive

修复和功能共用同一条流程。审批前查看 proposal.md、specs、design.md 和 tasks.md，确认行为、方案、写入范围和验收条件。

在已接入的 Workspace 根目录运行。新 Change 默认使用 `tasks-v1`。读 `result.hostStep.kind` 判断当前要做的事，按 `argv` 逐项传参。读当前步骤的 `instruction`，按 `resultTemplate` 替换尖括号占位符并保留预填绑定，审批使用 `decision.responseTemplate`。只提交填写后的模板。真实权限、逐项结论和仓库状态由 Runtime 核对。所有文件路径都可替换。优先使用短英文相对路径。中文需求、审批引用、检查观察和总结写进 UTF-8 JSON。遇到真实路径或参数含非 ASCII 字符时，保留原值，使用 `repoctopus.cmd --args-file args.json` 传入 UTF-8 参数数组，省略可执行文件名。无需临时包装脚本。以下示例将本次 Run 的 UTF-8 JSON 放在已忽略的 `.repoctopus/host-tmp/fix-search/`，与 Runtime 记录分开。

需要核对字段约束时，直接用 `result.detailsArgv` 或运行 `repoctopus.cmd run next --run $run --details --json`，读取 `result.hostStep.inputSchema`。已领取的任务要加原来的 `--runner`。详情只读，不能与 `--auto`、领取或提交组合。查看详情不给予执行权。完整 Run 诊断仍用 `run status`，显式底层命令保留原协议。

文件校验返回 `ok: false` 和 `result.status: "needs-correction"` 时，逐项看 `result.errors`。例如 `checks[0].result` 接受 `passed`、`failed`、`unknown`、`not-run`、`timeout`。修正原文件中列出的字段，保留其他真实结果，按 `result.hostStep.argv` 重新提交。过期版本、执行者不匹配和外部结果未知时，先核对原 Run，禁止自动重复领取、发布或代填通过。

## 1. Shape 一次确认范围

已有独立开发分支时，直接在各仓使用现有分支并选 `current`。需要新建一组受管工作树时，可以按仓库覆盖默认分支。下面的示例在主 Workspace 执行，未列出的仓库使用 `--branch`，省略它则使用 `change/<id>`。Runtime 在创建之前检查所有仓库和分支。已存在的分支不会被接管。

```powershell
'{"backend":"feature/BE-175","web":"feature/FE-175"}' | Set-Content "$env:TEMP/branches.json" -Encoding utf8
repoctopus worktree prepare --target main --change fix-search --branch plan/fix-search --branches-file "$env:TEMP/branches.json" --json
```

在返回的 Workspace 路径内使用 `worktree` 隔离。下文演示直接使用现有分支的场景。

先核对隔离、分支、仓库和可用权限。示例假设已在授权的分支上，目标为 main。已有 Run 用原 ID 执行 `run resume`，不再启动。

```powershell
$change = 'fix-search'
$tmp = ".repoctopus/host-tmp/$change"
New-Item -ItemType Directory -Force -Path $tmp
repoctopus.cmd run start --change $change --target main --isolation branch --auto --json
$run = Read-Host '上一步返回的 runId'
```

启动时自动选择可用隔离方式，选择不明确时先返回选项。已授权且准备好的默认路径共调用六次 CLI。启动返回 result.specification 时，Change 已就绪。result.repositories 同时列出仓库 ID、相对 Workspace 的路径和启动时的分支，来自本次启动已有的仓库快照。集中读取仍缺的上下文，按返回的指引编写四份文档。除非分支已变化或验收需要核实，无须重新枚举仓库和分支。不要再次执行 spec create 或额外查询 run next。已有 OpenSpec Change 保留原文。尚需准备 Git 时先用 run isolation 检查选项。功能和修复统一使用 `spec-driven` 的 proposal、规格增量、design 和 tasks。对小修复，简要说明故障和预期行为，在 design 的 Decisions 里写清准备改哪一处、为什么有效、哪些行为保持不变。按官方 Schema 处理没有行为变化的情况。

按创建结果的工件说明填写材料。在每个编号复选框中写明如何验证，已有 `**Acceptance:**` 和 `**Requirements:**` 标注继续生效。在 Workspace 保存规划文件即可，审批无需 Git 提交或推送。复制启动结果中的 `hostStep.resultTemplate` 填写 Shape。单仓省略 `repositories` 时默认允许实施。多仓按角色授权，示例只授权 web 实施。其他业务仓默认只读（reference），Workspace 默认只维护规划和归档（requirements）。Workspace 同时承载产品代码时明确设为 implementation。无需声明文件路径，在 design.md 写清预计涉及的模块。`repositories: []` 仅保留 Workspace 的规划职责。用户或团队要求独立复核时设 `requireIndependentReview: true`。

```json
{
  "isolation": "branch",
  "repositories": [{ "repositoryId": "web", "role": "implementation" }],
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

工作树的 `--target` 与启动目标一致。按仓覆盖起点用 `--bases-file`，覆盖新分支名用 `--branches-file`。默认使用已缓存的远端分支，再尝试同名本地分支。按需加 `--fetch`，显式沿用当前检出才用 `--base HEAD`。核对每仓返回的基线提交。

收到修改意见时，先用原请求答复 `revise`，再改资料和重新提交 Shape。已提前修改可保留文件，重新送审。多仓按 `repositories` 指定角色，旧版 `writeScopes` 不能转成新授权。只有失败或已手动结束的任务才可显式用 `run start --restart` 重用 Change ID，原 Run 和审批保留，新 Run 重新审批。

## 2. Build 交回实现摘要和检查

普通候选可以全部未提交，也可以包含已有提交、暂存和未暂存的修改。向 Verify 提交的是实施报告，不用为交接创建 Git 提交。

安全的当前分支可以保留无关草稿。受保护分支、链接工作树、其他活跃变更和显式隔离请求仍按隔离选项处理。验收会检查工作区差异、写入范围以及可能被归档覆盖的文件。

获批后按 `result.changeLifecycle.tasks` 及仓库授权实施。当前建议任务见 `result.hostStep.currentTask`。范围、公共契约或架构发生实质变化时暂停并重新确认。在 Build 重新提交修订的 Shape 可请求新决定。沿用原 Run，不需要切换模式。

在 Build 提交候选前，可以在 Workspace 中勾选当前 `openspec/changes/<change-id>/tasks.md` 的进度。无需单独提交任务进度。Verify 通过后可以直接归档。返工时重新提交候选。任务文本和验收条件仍由规划审批核对。合理的关联修改由 Verify 对照批准内容审查，无需调整路径权限。

审批时若标准布局的四份文档、元数据、规格预检和 Store 身份仍匹配，复用 Shape 的严格检查结果。Build 和 Verify 在本地读取已批准的四份文档。换行符和围栏代码块外的多余空行不会撤销审批。内容变化或布局无法识别时调用 OpenSpec 核对。审批和归档仍检查实际文档。审批时以当前各仓 HEAD 为实施起点。候选发生变化时，由 Verifier 判断哪些结论需要更新，补验后再归档。仓库映射、插件、技能和验收权限变更需要重新确认。资源并发、日志上限、保留天数和遥测地址可以调整。

使用返回的 resultTemplate。保留 runId 和 expectedRevision，写明 summary。checks 和 covers 都可省略。没有执行检查时可提交空数组，执行失败或超时也要保留真实观察。需要关联时按 hostStep.criteria 的序号填写 covers。Runtime 依据批准版本关联任务和验收 ID，不按提交历史、路径或祖先关系判定业务归属。Verifier 从 reviewScope 读取各仓角色、分支、起点和约束，比较实际候选的净差异，核实遗漏、未提交内容、参考仓改动及团队同步。无关的用户草稿可以保留。受影响的正式规格和配置仍须避免归档覆盖。独立复核需填真实的 implementationRunnerId。重做时可参考 rework.reusableChecks，用 reuseReason 说明复用理由。检查可以同名，说明可省略。请报告真实结果。Verifier 根据当前实现重新判断适用性与覆盖范围，必要时补测。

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

由团队 Skill 定义适用的检查。项目可以使用 `pytest`、`go test ./...` 或人工审阅，Runtime 不要求安装 npm 或存在 `verify` 脚本。对照当前工作区说明检查覆盖的条件、实际结果和限制。

Host 可以在会话环境里声明真实的 `REPOCTOPUS_RUNNER` 和逗号分隔的 `REPOCTOPUS_HOST_CAPABILITIES`。此时直接使用返回的 `hostStep.argv`，不要从 `detailsArgv` 复制身份参数。普通候选和 Verify 结果用 `--auto` 提交时，都可以省略 `--runner`，复用当前宿主声明的身份。提交结果时仍校验领取人和动作，不能换一个会话代交。缺少任一环境变量、未指定 `--auto` 或需要独立复核时，提交结果必须显式传入原复核者的 `--runner`。显式指定其他 Runner 时必须单独声明其能力才能同步领取。两者只在当前进程环境匹配时生效，不把权限保存到 Run。显式参数优先，独立复核保持分离。

普通场景在上述会话中同时领取 Verify。未配置会话时，可以单独按 claim 的 argv 领取，也可以在提交候选时显式提供 `--runner` 和 `--host-capabilities`。若需独立复核，提交候选时省略 runner 和 host-capabilities，由另一执行者按 claim 的 argv 领取。仅在 executionAcquired 为 true 时开始。

先阅读 result.context.layers 中的内置规则、团队指导和引用资源。以 reviewScope 中的基线核对工作区净差异，结合暂存、未暂存和未跟踪文件判断完整性。逐项判断 candidate.checks 中已有的通过结果能否覆盖当前版本与范围，能复用时说明检查名称、结果和依据。缺失或失效的检查在提交结论前执行并查看输出。若无法确认必需的结果，如实报告失败或未知。提交后补跑无法为已提交的结论提供依据。无需另填阅读声明。保留 action，填写真实 status 和 summary。成功时每项填写 passed 和 reason，说明如何核对实际行为，以及失败或缺失的检查是否影响结论。失败用 failed，不确定用 unknown。局部失败只填受影响的条目，例如 `{"criterion":2,"status":"failed","reason":"异常输入返回 500"}`。其余任务保留完成状态。全局失败或结果未知时省略 entries 并说明原因。按要求填写实际 mcpCalls，无调用填空数组。Runtime 用原领取记录核对执行人、输入和 Skill 摘要，自动生成提交标识。失败、未知或漏项都不能通过。

```powershell
repoctopus.cmd run next --run $run --task-result "$tmp/review.json" --auto --json
```

Verifier 根据批准的验收标准审查当前候选，逐项解释结论。团队可通过 [项目 Skill](skills.md#提供项目-skill) 补充检查方法。Runtime 核对候选、授权、审查身份和逐项结果，合入前必须通过的检查交给 CI。使用 `run next --task-result` 提交验收结果。结果未知先恢复原 Run，禁止重复执行副作用。

## 4. Archive 本地归档

当返回 `hostStep.kind=archive`，按其 argv 执行。可以附上真实宿主和用量文件。收到 `hostStep.kind=done` 和本地归档结果后，直接报告 Run ID 和归档 ID，无需再查 run status。

```powershell
repoctopus.cmd run archive --run $run --agent-host codex --json
```

Runtime 在本地验证并归档 OpenSpec 规格。读取 `result.hostStep.archive.changedFiles` 和 `result.hostStep.gitDelivery.repositories`。归档结果保留在当前 Workspace。Agent 优先遵守当前任务的明确要求，其次执行个人 Git 偏好。默认 manual，跳过额外 Git 和远端探测。首次归档后的 commit 和 push 只适用于获准范围，核对结果后逐仓报告。缺少目标或交付失败时单独处理，保留已完成的本地归档。详见[交付与恢复](delivery.md)。

## 如何减少重复检查

生成的 `AGENTS.md` 让 Agent 按需查阅本地指南，团队自定义规则仍然适用。已初始化的工作区可以用 `repoctopus project refresh-guides --preview --json` 预览更新。确认范围后运行 `repoctopus project refresh-guides --json`，再按返回的 `project review` 指引提交负责人的实际决定。升级 CLI 不会自动改写已有指南。

启动时一次读取 `result.specification` 和 `result.repositories`。即使 `run next --details` 不再附带指导，也应复用 `run start --auto` 已准备好的 Change。只有手动启动才提供备用创建命令，使用前确认文档确实缺失。启动响应保留四份 OpenSpec 官方说明、模板、项目上下文和规则。按给出的路径补读相关文件和项目要求，避免重复执行 `openspec instructions` 或回显整个启动响应。如果宿主截断了输出，从保存的 JSON 里选取缺失文档的完整内容。换会话、变更项目规则或工作区后重新确认适用性。

目标分支是交付目的地，普通需求无需逐阶段证明其提交号。Shell 刚查询过的仓库和分支信息可直接供脚本使用。用户或团队明确要求核对时保留必要的前后对照。发生切换分支、合并、变基、外部变更或证据不足时重新核对受影响的仓库。Verify 直接使用 `reviewScope` 的分支、基线和仓库角色。

同一个已配置会话连续提交并领取时，`context.review.context` 为 `continuation`。刚提交的摘要与通过项备注可从 `result.detailsArgv` 返回的完整 packet 取回。另行领取、实施者不同或要求独立复核时返回 `full`。缺少上下文时读取详情，再判断哪些观察仍然有效。

`missingChecks` 列出没有关联检查的验收项序号，`needsAttention` 列出关联过非通过结果的序号，`unlinkedChecks` 统计没有注明覆盖项的检查。序号从 1 开始。提示为空仍须复核实际交付。可复用与当前提交匹配的观察，必要时对相关仓库执行 `git diff <base> <head>`，有合并或不确定归属时继续查证。遵守团队复核要求。

## 团队开发中的远端更新

审批后，其他人向目标分支合入提交，或者本机执行 `git fetch` 更新 `origin/main`，可以继续当前 Run。启动只检查本地分支、仓库配置和目标名称。准备好依赖和已登记的仓库后，可以离线完成从启动到本地归档的整个流程。无需预先发布方案或业务分支。显式交付时再确认远端目标、同步和推送权限。

开发中可以同步上游。仅远端推进不影响当前候选。合并或 rebase 后，在候选摘要里说明同步内容，便于 Verify 结合实际历史排除上游改动。基线失效时重建审查范围。无法确定归属时报告 unknown，越权或夹带改动应判失败，纠正后重新提交。

四份文档的编写指导在创建或按需查询时读取。审批在写入前核对一次当前提案。模板措辞和同协议的工具版本变化不会单独撤销审批。修改已批准的方案、任务或仓库授权需要重新确认。归档只严格检查当前变更及受影响的规格。工作流没有 CI 阶段，不要求团队配置 CI，也不会等待流水线结果。需要单独检查整个规格库时，维护者可在项目根目录运行 `openspec validate --all --strict`。

单纯的 HEAD 变化不阻塞工作流。验收后涉及本次交付的实际内容发生变化时，先复核受影响的验收项。归档只对可能覆盖的规划文件、受影响规格及配置检查待处理修改。

Build 在接收候选前检查本轮提交涉及的路径，包括 Runtime 产物。不会为此枚举所有历史跟踪文件。自动领取 Verify 时复用同一次命令已确认的工作项。另一次命令领取、更新 Run 或提交验收结论时仍检查当前绑定及规划。

## 超时和重试

```powershell
repoctopus.cmd run status --run $run --json
repoctopus.cmd run next --run $run --auto --json
```

先读状态。仅在有待结算的结果时执行第二条。它只推进同一次 Work 内的已提交结果和验收，遇到新输入、人工决定、无进展、结果未知或归档边界即停。原提交已经生效就跟随新的 hostStep。纠错时保持 action，修改原文件并按返回的 argv 重交。提交标识由 Runtime 生成。决定超时用原 request-id 和 proposal-hash 查询。远端结果未知时先核对，避免重复写入。结束后清理本次临时文件。

旧协议 Run 和旧版交接记录仅支持读取。先在原工作区执行 `repoctopus run status --run <id> --json`，按 [历史 Run](runtime-state.md#历史-run) 核对启动版本和恢复路径。
