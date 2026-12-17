# 状态、轨迹与恢复

## Change Run 是唯一生命周期权威

一个 Workspace/change 只有一个由二者确定性派生的权威 Change Run。新建 Change 默认使用 `tasks-v1`，按 `Shape → Build ⇄ Verify → Archive` 推进。未标记该协议的旧 Run 继续使用原 Open、Design 和 Build 协议，按原阶段查询。详见 [CLI 顺序与恢复](task-flow.md)。

`phase`、`status`、`checkEpoch`、当前 Work、Task progress、wait、blocker、Evidence 和 next actions 都来自同一条 accepted trajectory。Specification、Delivery、CLI、Desktop 与 OTLP 只能提交事实或读取 `ChangeRunProjection`，不能维护另一套阶段状态。

在 Workspace 根目录用原 Run ID 查看状态。

```powershell
$runId = Read-Host '原 Run ID'
repoctopus.cmd run status --workspace . --run $runId --json
```

文本和 JSON 输出使用同一投影。`freshness.stateVersion` 与 `freshness.trajectoryOffset` 表示投影对应的持久版本；看到等待或阻断时应处理投影给出的 next action，不能通过编辑 `.repoctopus/`、分支名或 MR 状态跳过转换。

### 当前 Run 的恢复与结束

在 tasks-v1 的 Build 中，已有提交可用 `run recover --run <id> --to verify` 预览，独立复核时带上真实实施者 `--runner <id>`。Verify 已提交成功且仍匹配当前候选时可用 `--to archive` 结算，保留团队 Skill 指导下已完成的审查结论。两者都沿用正常转换，无需 evidence-file。要直接停止 Shape、Build、Verify 或 Archive，使用 `--to end`。预览后追加 `--confirm <confirmation> --reason "<原因>"`，若状态或提交变化请重新预览。本地结束保留代码与未决事实，标记 manually_ended，不触发发布、撤销或补记成功。

### 旧 Run 的恢复与结束

1.2.0 允许计划写入空的 `writeScopes[i].paths`。新计划和实际派发都会指明出错的包和字段。若前一个包仍为 `submitted`，先在原 Run 执行一次 `repoctopus run next --run <id>`，让 Runtime 按原调用身份核验结果。合法完成记录只结算一次。遇到无效后继包时可以修正计划，或用已完成实现的真实证据交接。不要重做已完成的包。

在 Workspace 根目录先预览。下例的 `$target` 可选 `verify` 或 `archive`。

```powershell
$target = 'verify'
repoctopus.cmd run recover --run $runId --to $target --json
# 按 resultTemplate 准备证据，核对每个仓库的 HEAD、路径和 missing
repoctopus.cmd run recover --run $runId --to $target --evidence-file recovery.json --json
$confirm = Read-Host '核对以上预览后输入 confirmation'
repoctopus.cmd run recover --run $runId --to $target --evidence-file recovery.json --confirm $confirm --reason '已核对实现与提交，跳过旧编排' --json
```

保留模板中 `candidate.taskIds` 和 `candidate.commits` 的真实值。每条 `candidate.checks` 写清检查名称、实际结果、观察记录和覆盖的 `acceptanceIds`。交接要求检查通过并完整覆盖验收项。已有授权边界按仓库分别核对。缺少旧计划时仅确认实际改动的路径。范围变化、失败或结果未知时，按 `missing` 核实原操作，再重新预览。

- `verify` 创建真实的 Verify Work。团队配置了必检节点时走这条路径。
- `archive` 仅适用于单个 host-review 节点。文件另需 `review` 数组，每项填写 `acceptanceId`、实际通过的 `status`（`passed`）和引用覆盖该项检查名称的 `evidenceRef`。确认后将返回的 `reviewId` 传给 `run archive-prepare --evidence-attempt`。交接保留独立评审依据，不生成普通 Verify 通过收据，也不自动推送。
- 仅需停止本地 Build、Verify 或 Archive 时，先执行 `repoctopus run recover --run <id> --to end --json`，核对未决事实后再追加 `--confirm <confirmation> --reason "<原因>"`。即使无收据、远端不可用或发布结果未知，也能记录终态 `manually_ended`。该操作不取消外部请求，不归档或清理工作区。按原 Run ID 仍可查看历史。

升级只识别已审阅的历史 catalog。旧 OpenSpec 1.14.3 的批准会按原 provider 和原策略重算语义摘要，内容一致时才沿用。保留旧协议读取和核验逻辑是为了处理已持久化的批准与未决调用，新建 Run 直接使用 `tasks-v1`。

每个 Run 都保存在 `.repoctopus/runs/<run-id>/`：

| 文件                    | 含义                                                     |
| ----------------------- | -------------------------------------------------------- |
| `workflow.json`         | 启动时冻结的 Workflow Package 与摘要                     |
| `project-snapshot.json` | 启动时冻结的多仓事实                                     |
| `run.json`              | 当前 Run State                                           |
| `trajectory.jsonl`      | 按顺序追加的领域事件                                     |
| `checkpoint.json`       | 当前状态版本、轨迹偏移、关键摘要和已接受 Evidence Bundle |
| `transition.json`       | 尚未完成转换的 Journal；正常完成后删除                   |
| `transition.lock`       | 跨进程转换锁；正常完成后删除                             |
| `telemetry-cursor.json` | 已成功发送的最后一个轨迹序号                             |

可选的 `agent-coordination.json` 只保存有界的 handoff/上下文压缩提示。它不进入 Run、Checkpoint 或 OpenSpec 四类工件，不能授权写入、声明 Task 完成或覆盖真实 execution checkpoint；缺失或 stale 只意味着 Runner 要重新核对事实。

## 身份分层与失效范围

Runtime 不再用一个聚合 planning snapshot 授权所有后续状态。Change Run v2 分别保存 planning semantic、validation observation、approval authority、composition、Build Configuration、Build Plan、execution checkpoint、verification input 和 publication provenance 身份。每个身份只有一个领域 owner；代码固定的依赖矩阵决定哪些后继事实依赖它。

CLI 的 `run status` 和桌面读取已提交的状态。需要继续工作时，`run next` 和 `run resume` 从当前 checkpoint 出发，按所在阶段核对 Git、规格和有效的验证输入，再返回当前 Work、等待或恢复步骤。当前输入等价时可复用原工作。相同幂等标识提交不同内容时返回冲突。

Design 返工会把现有 Build Protocol 标记为 `suspended-for-design`。该候选保留 Configuration、Plan 和 package completion，但不可 claim 或 dispatch。新 Design 批准后，Runtime 从 Configuration 开始逐层重验；配置仍兼容时直接回到 Plan，新 Plan 只保留 package identity 和输入都匹配的 completion。无法证明精确范围时，Runtime 使用保守失效或 Human Decision，不静默采用旧 completion。

除下文列出的已验证转换外，预发布旧 Run 保持只读并返回 `migration_required`。当前 Store 只验证当前 schema，不使用第二套 legacy reader 解释旧授权；审计工具可以保留和导出原始字节，但不能把它转换成当前执行权。Runtime 不提供 v1/v2 双读、自动转换、Store 修复命令或用当前内容重组旧 packet。

## 受管 Work 与 continuation

`run next` 每次只解析 Runtime 已选定的当前 Action，并返回 `execute | reobserve | ask | wait | reconcile | done`。完整 `WorkExecutionPacket` 按 Runtime contract、阶段 action Skill、Specification Provider protocol、augmentation Skills、Method Profile、change inputs 的固定顺序装配。claim 前，Runtime 先把深冻结 packet 以 create-or-verify 方式写入 `.repoctopus/runs/<runId>/packets/<packetDigest>.json`，再通过 Run CAS 绑定唯一 identity，最后才允许 Host 取得正文。Run、checkpoint、trajectory、日志和 OTLP 只保存 packet/context digest；私有 packet 文件是唯一正文恢复源。

`run status --json` 的 `result.continuation` 是版本化公共合同。它只投影已经提交的 checkpoint 和最新匹配的 `continuation.selected` 事实；状态查询不会读取 packet 正文、探测 Host、扫描 Git 或追加 trajectory。以下示例表示 Runtime 已提交一个尚未 claim 的 Build Work：

```json
{
  "schemaVersion": 2,
  "continuation": "execute",
  "workId": "build.execute:example",
  "attempt": null,
  "checkEpoch": 4,
  "reason": "work-unclaimed"
}
```

终态具有绝对优先级：可验证的持久 Change Run 与 Checkpoint 已是 `completed` 时，完整状态、`run resume`、`run next` 和 CLI envelope 固定返回 `done/terminal`、空 Work/attempt 和空 next actions。历史 `continuation.selected` 或 `reconciliationRequired` 标志不能覆盖终态；旧标志可以保留为审计事实，恢复不会删除它、改写启动快照或重新生成完成回执。正常完成后产生的 branch、HEAD 或远端 MR 变化不再激活原 Run 的开发恢复，交付影响由独立的 `change reconcile` 处理。

终态恢复先读取必要持久事实并完成原 Journal 的恢复，再核对 Run、Checkpoint 和轨迹属于同一提交。文件缺失、损坏或版本不一致仍明确报错，不能仅凭一个 `completed` 字段跳过完整性检查。重复恢复不增加 Run 状态版本或 Work 执行；若中断前已有提交的遥测尚未发出，仍按原 Cursor 补发，不产生新的开发事件。

CLI 不在 Runtime 判断终态前探测当前业务 checkout；已完成后移走业务目录不会阻止 `resume`。没有实际项目观察时，恢复结果省略可选的 `reconciliation`，表示未观察，而非仓库没有变化；调用者明确提供了当前 snapshot 时，仍返回真实差异。活动 Run 继续由 Service 真实采集当前项目，缺失或不可读的 checkout 仍阻断执行。

可信终态同时重算持久 Workflow 正文与原始项目 snapshot 的摘要。损坏正文但保留原 digest 标签同样报错，不能只通过两个标签相等来推断事实完整。

非终态 replay 必须同时匹配当前 Run、state version、Work、attempt 与 check epoch；旧 revision 或旧 epoch 的 null-work 事实只保留为审计历史，不再参与 CLI、Desktop 或 Runtime status 的当前投影。活动 Run 的未授权 branch、path、remote、ownership 或未知外部结果仍按原规则拦截，终态优先不构成新的执行授权。

`reobserve` 表示 Host Outcome 已知且保持不变，只需重试 Specification Provider/Store 观察；它保留原 Work、attempt、check epoch、invocation、Outcome、Receipt 与 Skill consumption，绝不调用 Host reconciliation。Open 的严格 Provider 校验成功后，Work 进入 `validated`，纯 continuation classifier 将其投影为 `reobserve/open-gate-pending`，下一次 `run next` 直接继续 planning gate。某次观测失败仍返回 `reobserve/open-observation-unavailable`，并以 `provider-validation | planning-gate` 标识失败位置。`reconcile` 只表示 Host 或外部副作用结果未知。`reconcile`、`awaiting-correction` 和 `ask` 同时产生有界 CLI diagnostic code；`reason` 只能取公开枚举，不能包含路径、Provider 正文或自由错误消息。真正的 `next` 或 `resume` 才执行 packet/Host 动态核验；Runtime 先把选择提交为 trajectory fact，再让 CLI、Desktop 与 OTLP 读取同一结果。

恢复时，Project Snapshot 差异分为 `same | content | identity`。仅 HEAD/worktree 变化属于 `content`：Runtime 完整报告差异，但由 Open、Design、Build、Verify 或 Archive 各自的 authority 精确重验依赖，不设置全局 `reconciliationRequired`。仓库增删、Project/root、path、remote、branch、拓扑、diagnostics 或无法分类的变化属于 `identity`，默认继续 fail closed 并要求全局 reconciliation。唯一的 branch 例外是 Runtime 已用 rejected Build Plan 明确要求 Runner 修正受保护的精确 write-set：只有 candidate、旧 Binding、保护策略与 branch-only diff 全部吻合时，typed authorized rebind 才能在同一 Run 返回 Configure；它不会把 identity 差异伪装成 `content`。`changed` 仅供展示，不是阻断条件。

claim、context delivery、Host invocation、Outcome、Validator 与 lifecycle transition 都写入同一个 Run aggregate 和追加式 trajectory。ActionStore 和 packet store 是先写的不可变内容库，不拥有 attempt 或下一步；CAS 前的孤立内容没有执行权。恢复始终按 checkpoint identity 读取原 packet，不重新读取当前 Skill、Provider 指令或 OpenSpec 文件。恢复分类遵循以下边界：未调用可重交同一 attempt；重复 pull 返回同一 claim、packet 和 invocation，只补做尚未完成的 context-delivery checkpoint；活跃 Host 返回 `wait`；未知副作用返回 `reconcile`；可证明未执行才创建下一 attempt；已有 Outcome 从 Validator 继续；Human Decision 保留原 proposal hash。旧 checkpoint 或缺失/损坏 packet 明确进入 `migration-required` 或 `content-missing-or-corrupt`，不得用当前内容重组兼容。

成功的 Build submission 不等于 accepted Outcome。内嵌 Host、外部 `work-outcome` 和 reconcile 得到的已知 candidate 都先写 `submitted`，再由同一 acceptance coordinator 按 Work 注册表处理。结构或领域错误清除 pending、追加有界 rejected history 并保持原 Work、claim、attempt、checkEpoch、invocation 和 packet 为 `awaiting-correction`；修正版使用新的 submission ID。Provider、Store 或 Validator 暂时失败保留原 pending submission，不追加 rejected history。只有 guarded validated commit 能建立 `validated` checkpoint；进程若在该 commit 后、lifecycle observation 前退出，下一次 pull 直接消费 validation record，不重调 Host。

进程外 Host 的 Outcome 必须同时匹配原 invocation ID、Host ID 和 packet digest。受保护操作还必须携带活动 session identity；跨 Run/Work、过期 session、越仓或越 scope 操作全部 fail closed。Repoctopus 不是 OS 沙箱，旁路文件变化只能成为 drift，不能形成受管 Receipt。

## 旧 Run 的 Build 内部协议

Build phase 固定执行 `Configure → Plan → Plan Evidence → Execute → Check`。Runtime 选择当前 Action；Host 只能执行当前 Work 并返回结构化 Outcome。`auto_transition` 只决定 Runner 是否继续调用 `run next`，不允许 Host 跳过 Action 或直接进入 Verify。

| Action        | Runtime 接受的结果                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Configure     | Runtime 观察 checkout facts、协调 Host identity 与 `current\|branch\|worktree` 隔离绑定                                         |
| Plan          | OpenSpec Tasks 到有界 Work Packages 的执行投影，包括依赖、仓库、write scope 和验收引用                                          |
| Plan Evidence | Task/acceptance coverage、DAG、Strategy、Binding、Host、scope、composition 和报告 owner 校验；有界高风险计划建立 Human Decision |
| Execute       | 当前 package 的验收、测试、实现和可选受管子代理委派 Evidence                                                                    |
| Check         | 全部 package、Task acceptance、测试、独立 standard review 和仓库事实                                                            |

启动 trigger 中的 `buildStrategyPreference` schema 2 只记录显式输入，两轴允许缺项；它不是批准。Design Work 通过 `build-strategy-candidate` 返回完整建议与理由，Runtime 将候选、原 submission 来源和当前请求保存在原 Design gate checkpoint。可信 Design receipt 先持久化，Run 在重验后的同一次 CAS 接受规划与 Strategy；响应丢失按原请求恢复。后期读取批准后的 BuildProtocol Strategy，不再从 trigger 重新推导策略。
旧协议的 `BuildStrategy` 冻结执行方式、测试方式、标准审查和隔离意图。完整流程在 Design 批准策略，Hotfix 在 Open 批准时绑定 `autonomous + direct` 预设。

每个不可变 `WorkDescriptor` 声明当前 Action 所需的 capability。`WorkDispatcher` 在 claim、packet ownership 和 invocation 建立前比较 Host 的明确声明。能力不足只阻断当前 Work，并记录不含 capability 文本或 Host identity Metric label 的 `work.claim-capability-rejected`。Runtime 不会从 Work requirements 反向补齐 Host 声明。

`ExecutionBinding` schema v3 只记录 Runtime 在 Configure 观察并验证的协调 Host identity、repository/branch/HEAD、ownership 和 opaque local overlay reference；它不记录 Configure invocation 的 capability list 或 digest。绝对路径只保存在本机 overlay，不进入可移植状态或 OTLP。Configure 成功后自动进入 Plan，不建立第二次常规人工批准。Plan、Execute 与 Check Outcome 只绑定原 claim/invocation/submission identity，并重新验证 Binding 自己拥有的事实；后续 Work 使用更小或不同的合法 capability 集合不会重建 Binding。旧 Binding schema 明确返回 `migration_required`，不双读旧 capability identity。

隔离意图不包含 delivery target branch，也不包含逐仓 branch map。前者属于 `ChangeStartBinding`/Delivery，后者属于可重建的 `ExecutionBinding`；否则 Workspace 的功能分支、只读仓 `main` 和不同名称的业务功能分支会被错误要求同名。Open 只验证 topology、repository identity 和隔离形态。Plan 形成精确 write scopes 后才对可写仓执行 protected-branch 检查；只读仓可以继续停留在 target branch。

Runtime 本版不创建、切换或删除 checkout；Runner 先准备 checkout，再把当前事实交给 Configure。同一 Strategy 下协调 Host identity、checkout、ownership、isolation 或 local overlay 漂移会自动选择新的 Configure Work，建立新 Binding revision，并只失效依赖旧 Binding state 的 Plan/Evidence/未执行 Work。Strategy 不变时复用原 Design 决定。当前 Work 暂时没有兼容 Host 时保持该 Work pending；它不是 Binding drift。越界 ownership、错误 isolation 或不兼容 composition 仍然 fail closed。

`tasks.md` 是需求分解与完成 claim 的语义权威。`BuildPlan` 是 Run 内的执行投影，可以把一个 Task 拆成多个 package，或把多个强耦合 Task 合为一个 package；它不会写回 OpenSpec，也不是第五类规划工件。Plan revision 只使受影响 package 的 Evidence 失效，保留摘要仍匹配的 completion。Task checkbox 一旦完成就保持完成；最新 Plan 和 Check Evidence 决定当前实现是否仍有效。

## 转换协议

1. 原子取得 `transition.lock`；仍存活的持有者使竞争写入等待，进程已经退出的陈旧锁可以回收。
2. 重新读取锁内 Run 和 Workflow，校验事件属于当前 Run，并对比普通存储 CAS `stateVersion`。生命周期推进另由 machine-owned `checkEpoch` 建立证据 fence；Work、Action、Outcome、Validator 与 Evidence 必须绑定当前 epoch，普通遥测写入造成的 CAS 变化不会使验证证据失效。
3. 原子写入 `transition.json` 并刷盘。
4. 写入完整且以换行结束的 `trajectory.jsonl`。
5. 原子写入 `run.json`。
6. 原子写入 `checkpoint.json`，包括本次状态已经接受的 Evidence Bundle ID。
7. 删除 Journal 并释放转换锁。

重启后只要 Journal 存在，Runtime 会检查已经完成的步骤并继续执行缺失步骤。相同事件不会重复追加。轨迹缺少最终换行、包含无效 JSON、序号断裂或重复事件 ID 时，Runtime 返回损坏诊断，不会静默截断证据。

## Composition 兼容

Run、Checkpoint 和 Trajectory 保存完整 composition 身份。写转换前，WorkflowRuns 只比较当前 checkpoint dependency closure 中实际使用的 Provider、Contributor、definition、code 和 config identity：摘要相同则继续；catalog 精确声明唯一直接前驱且 checkpoint 范围匹配时记录一次 adoption；无法证明兼容时返回 `migration_required`。未进入 closure 的 Contributor 变化不影响 continuation，已经 claim 的 Work 始终使用原 packet。`migration_required` 仍允许 `status` 和 `doctor` 读取，不允许 `next`、`record` 或 `resume` 写入。

普通插件重载由 Cordis Loader 先卸载旧 Fiber，再激活新 Fiber。Run 不依赖旧 Fiber 的内存对象，恢复依据始终是 Store、Journal 与 Checkpoint。

Archive 的兼容性依赖包含实际规格关闭与发布 Provider；Work 的 capability 名称不能代替 Provider authority。即使当前 Work 只做规格关闭，受保护的发布实现发生不兼容变化也会在执行前被阻断。兼容采纳后，原审批、Verify Input、Bundle、冻结 Archive input 和发布 Journal 保持原身份，受保护入口从最新 Run 取得本次执行组合并交给 Delivery 核对。冻结的 `planningCompositionDigest` 保存历史来源，不要求当前执行代码与历史完全相同；原 `evidenceCompositionDigest` 仍用于核对 Bundle 归属。

执行者观察 Run 后，若另一进程改变了组合，旧执行者不能继续执行副作用。恢复仍使用公开 `run resume`、`run next` 和 `run archive-publish --work-attempt <integer>`，不手改 Store、覆盖冻结摘要或重新批准相同设计；结果未知时继续观察与协调，不盲重发。

每次 commit 后立即 push 的规则不变。提交和远端 OID 属于代码或发布坐标；插件组合摘要来自登记源码和配置，两者分别核验。仅提交进度或报告不等于替换 Runtime 实现，也不能通过延迟 push 规避真实发布漂移。

Change Run 还冻结 Lifecycle Definition、Work Contributor、Validator、Extension、`EffectiveSkillComposition` 与 Specification Provider 身份。团队 guidance/replacement 的角色、顺序、binding/slot、Provider 内容和资源摘要随 Run 固定；当前 Work packet 只装入该 Work 的冻结层。恢复时摘要相同才继续，活动 Provider 内容或合同漂移会在 claim 前 fail closed。核心 transition、Validator 或写入范围不兼容时进入只读 `migration_required`。仅显式支持的旧协议在指定 Run 续跑时转换，不扫描历史目录，也没有 successor Run。

## 恢复时的多仓核对

`run resume` 会重新执行只读 Project Probe，将远端身份、路径、分支、HEAD 和工作树摘要与启动快照比较。`same` 与已由阶段 authority 处理的 `content` 可以继续；未知 identity drift 会设置 sticky `reconciliationRequired`，Engine 拒绝产生新动作。受保护写仓修正使用显式 authorized-rebind/checkpoint 路径：Runtime 证明当前 diff 正是前一 rejected Plan 要求的修正后，记录授权摘要、清除仅与该摘要匹配的 reconciliation 投影、提升 check epoch并派发唯一 Configure Work。重复 `resume` 按相同 evidence 幂等；任何新增无关差异都会重新 fail closed。

第一阶段没有提供“忽略变化继续”的命令。使用者需要恢复原仓库状态；同一活动 change 不会通过创建并列 Run 绕过旧决策。

Verify/Archive 恢复在通用启动 HEAD 检查前使用同一 Evidence authority 判定。有效内容等价的提交保留已接受证据；发布坐标由独立 Archive checkpoint 冻结。Branch、remote、路径或 ownership 漂移仍阻断。参见 [Evidence 输入与恢复](evidence.md)。

## 诊断

`doctor` 只读检查 Run、Checkpoint、Trajectory、来源清单和遥测 Cursor 的一致性。发现未完成 Journal 时只报告并提示使用 `run resume`，不会完成转换、删除损坏轨迹或猜测正确状态。

安装包的来源诊断依据随包发布的来源清单、受保护文件摘要和实际安装的 DSH 生产依赖身份；不要求工具开发仓的 `package-lock.json`、Electron 开发依赖或 `scripts/prepare-desktop.mjs`。在 Workspace 中执行 `repoctopus doctor --workspace . --run <run-id> --json`，可从结构化错误中的依赖或资源位置定位问题；必需资源缺失、内容被修改或生产依赖版本不符仍会返回失败，不会自动修改 Run 或修复安装。

维护者在源码 checkout 中使用 `npm run check:provenance` 检查开发锁文件、依赖 integrity、禁止依赖和开发准备资源；该审计保留在标准 `npm run verify` 中。源码审计通过与安装包诊断通过是两份独立证据，包 E2E 还会在生产依赖隔离安装后验证 `doctor` 的健康、损坏与恢复场景。

## 交付状态

每个 change 的交付状态位于 `.repoctopus/deliveries/<change-id>/`：

| 文件              | 含义                                     |
| ----------------- | ---------------------------------------- |
| `state.json`      | 当前交付快照、批准、逐动作结果和合入证据 |
| `history.jsonl`   | 追加式交付事件                           |
| `transition.json` | 尚未完成的交付状态转换 Journal           |
| `transition.lock` | 跨进程交付锁；进程退出后的陈旧锁可回收   |

新 Run 的 `localArchive.status` 从 `pending` 变为 `archived` 时，Run 进入 `completed`。本地归档只保存归档位置、改动清单和统计。中断时用 `.repoctopus/local-archives/` 下的临时记录恢复，完成写入后清除该记录。Git 交付由 Agent 根据已有授权逐仓处理。运行状态不说明提交、推送或 MR 结果。

历史 Run 未设置 `localArchive` 时沿用创建时的协议。已经进入发布流程的 Run 必须核对完整 `PublicationReceipt`，不等待 MR 合入。旧 Delivery 状态仍可只读诊断和迁移。后续远端变化由 `change reconcile` 或下一次 `run start` 有界拉取。需要规格补偿时创建普通后续 Change。

## 跨版本续跑

`run upgrade-check --run <id> --json` 只读预览组合兼容性。terminal 表示终态，same 表示组合一致，compatible 表示依赖范围内的变化可由原有规则处理，convert 表示命中受支持的转换，blocked 表示没有可用路径或前置条件不满足。组合通过仍须核对当前 Work、Skill、Provider 和授权。预览不签发执行许可。

`run resume` 与 `run next` 在继续旧 Run 前选择同一转换。遵循 Comet Native 的历史协议适配方式，转换按已审核实现和历史状态匹配，不相信安装包版本号。先只读规划，再在 Run 事务中重新选择并核验，转换后的状态和来源事件一起提交。事件保留旧工作流摘要、Work、执行尝试及组合身份，原审批、回执与已受理的结果不被重写。写入竞争时重新查询；已提交的同一转换不重放。终态沿用原有只读路径。

### v0.1.10 归档前 Design 返修

从 v1.0.1 开始提供专用入口。支持统一续跑的版本仍保留该入口。按有序插件实现、配置、工作流定义、贡献者和 Skill 快照校验，在 Run Store 的受保护事务中写入一次 `composition.changed`。旧配置含发布参数，新版把发布策略留给 Archive。先按旧规则重算校验，再派生新版执行配置和 trigger 身份，保留旧摘要、旧 Skill 快照与原 Work。当前派发的 Work 通常须未领取。下述中断恢复仅适用于能核实原始提交的 Design。

正式版 v1.0.1 遇到任何残留认领都会拒绝交接。从 v1.0.2 起，Runtime 会在同一个受保护事务中检查旧记录。如果最新认领属于同一 Run 的旧 Design 工作，轨迹证明它早于最后一次重新派发，原工作已被替换且没有待处理结果，交接可以撤销旧记录。`composition.changed` 的 `executionRetirement` 保留新旧 Work ID、检查轮次和旧尝试编号。校验失败不写入，重复执行不重复撤销。

从 v1.2.0 起，若 Design 结果已写入后发生中断，Runtime 核对原认领、Work、调用、提交摘要和轨迹。证据匹配时，保留该提交，交给正常校验器处理。失败结果仍按失败处理。仍在调用、结果未知或身份不符时停止。不要编辑 `.repoctopus` 或重复提交。

业务仓有变基或已集成的提交时，先核对来源和目标的完整历史。用 `run upgrade-check` 预览，确认后用 `run recover-design` 提交同一组 `--reviewed-heads` 和 `--reviewed-targets`，分别填写 `仓库ID=源提交号` 和 `仓库ID=目标分支@目标提交号`，多仓用逗号分隔。交付前会再查远端，已证明集成的仓不重复发布。

仅当已接受关闭结果且有人在原授权分支推送了对应 OpenSpec 归档时，才按提示使用 `run recover-archive --run <原运行ID> --archive-commit <完整提交号>`。它会从已验证输入重放归档并核对文件树、配置、任务和真实远端，成功后在原 Run 恢复交付。额外文件、未授权分支或未知写入不能靠这个命令放行。

历史必须包含 Verify 成功、归档前规划漂移和当前 Design 重派。已有关闭、发布或在途执行不得采纳。业务仓前移时，操作者必须核对并显式指定每个新 HEAD，Runtime 检查快进和整个提交范围，使用既有 Build 依赖失效规则重新执行受影响的包。恢复前也会核对 OpenSpec 任务回执。改过验收条件的已勾选任务缺少对应版本的完成凭据时，先还原误改的标识或重新打开该任务，避免把旧勾选当作新任务的完成事实。归档仍需通过正式审批、Gate 和发布策略校验。

使用 v1.0.1、v1.0.2 或 v1.1.0 时，在原 Workspace 核对 Run 状态后显式执行 `repoctopus.cmd run recover-design --workspace . --run $runId --json`，成功后用同一 CLI 执行 `run resume`。支持 `run upgrade-check` 的版本可直接使用统一续跑流程。

维护者在 Windows 用 `npm run test:windows-multirepo-package-e2e -- <候选包> --design-upgrade <公开0.1.10包> <公开1.0.0包>` 复验。默认按 `branch` 隔离验收。复测 #146 使用的 `current` 隔离时，在 PowerShell 中先运行 `$env:REPOCTOPUS_UPGRADE_ISOLATION = "current"`。脚本按发布摘要核实两个对照包，确认原 v1.0.0 无法接管后，使用候选包从预览、提交核实、续跑一直到终态。实验使用本机隔离的 Git 远端，验收期间不应访问 MR API。
