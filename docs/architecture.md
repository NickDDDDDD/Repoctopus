# 插件内核架构

Repoctopus 使用 Cordis 作为唯一应用 Runtime。Cordis 管理 Context、Service、依赖、Fiber、Effect 与 Loader；Repoctopus 不再建立同层的产品 Runtime 或第二套依赖容器。确定性 Engine 保持纯函数。跨进程的执行状态保存在工作区的 `.repoctopus/`，团队共享的 OpenSpec 规格随项目版本管理。产品页的[工作流架构图解](https://nickdddddd.github.io/Repoctopus/reference/architecture/)从分层、调用和恢复三个角度说明这些边界。

```text
CLI / IDE / API Application Plugin
                 │ versioned request / result
                 ▼
┌────────────────────────────────────────────────────────────┐
│ App Boot                                                   │
│ 领域配置 → 静态准入 → composition digest → Cordis Loader   │
└──────────────────────────┬─────────────────────────────────┘
                           ▼
┌────────────────────────────────────────────────────────────┐
│ Cordis Context / Service / Fiber / Effect                  │
│                                                            │
│ Project     CommandRouter     WorkflowRuns     RunStore     │
│ Evidence   Delivery   Specification   Consistency          │
│ Archive Publication   Human Decision   Telemetry            │
│       ▲ Provider               ▲ Contributor               │
└───────┼────────────────────────┼────────────────────────────┘
        │                        │
        ▼                        ▼
┌──────────────────┐   ┌─────────────────────────────────────┐
│ Pure domains     │   │ Platform mechanisms                 │
│ Engine / rules   │   │ file / Git / process / browser/OTel │
│ state / facts    │   │ lock / Journal / atomic write       │
└──────────────────┘   └─────────────────────────────────────┘
```

Repoctopus 的整体架构还包含独立的工作流评估系统（Eval）。产品侧接受真实需求并形成 Run，评估侧在隔离工作区执行同一份产品包，形成可比较的样本。两者的状态和权限彼此独立。

```text
产品运行    Agent 宿主 → CLI / Cordis → Run Store + OpenSpec → 本地归档
                                ↓ 观测事件
                         浏览器看板 / SigNoz

评估系统    包 + 场景 → 隔离工作区中的 CLI → 仓库结果 + 工具轨迹
                  ↑                               ↓
              修订后复测 ← 分析与版本比较 ← 独立判分器
```

## 各层职责

- `domains/` 保存纯 Engine、Aggregate、事实类型和确定性规则，不读取 Cordis Context。
- `services/` 定义直接继承 Cordis `Service` 的产品契约与注册表。
- `plugins/` 提供 Service Provider、Contributor 和 Application Plugin。
- `platform/` 实现文件、Git、进程、浏览器与 OpenTelemetry 机制。
- `app/` 负责 App Boot 和外部协议，不拥有工作流状态转换规则。

一对一能力使用 Service Provider。一对多能力使用 Contributor，通过 `ctx.effect(() => registry.register(value))` 登记；所属 Fiber 卸载时登记自动撤销。依赖等待、激活顺序与级联卸载由 Cordis 处理，composition compiler 不复制这套状态机。

## Bootstrap 与 Project composition

`bootstrap` composition 不要求正式项目配置，只装载项目探测、配置接入、来源检查和浏览器诊断。`project` composition 在有效 `repoctopus.yaml` 存在时增加 Run、Action、Evidence、Delivery、Skill、Specification、Archive Publication、Consistency Reconciliation 与 Telemetry。工作流命令使用短生命周期 App。浏览器看板按需启动本机回环服务，核心 Run 的推进不依赖看板或常驻进程。

进入工作流的命令通过 App Boot 装配服务，CommandRouter 将请求分派给对应的处理器。

```text
run start/status/next/resume/archive/recover
CLI → App Boot → CommandRouter → run.* Contributor → WorkflowRuns Service

evidence plan/run/status/resume/inspect/clean
CLI → App Boot → CommandRouter → evidence.* Contributor → EvidenceCoordinator Service

project detect/prepare/review 与 browser/provenance 维护
CLI → App Boot → CommandRouter → 对应 Contributor → ProjectOnboarding 或 BrowserMaintenance Service
                   detect → 显式 scan root → Git Project Provider

run archive → WorkflowRuns → OpenSpec 本地归档

change reconcile / run start preflight
CLI → short-lived Project composition → completed Publication Receipts → authoritative platform facts
                                     → bounded impact review / optional follow-up Change
```

静态 Plugin Descriptor 只用于 import 前准入、来源、权限类别、状态兼容和审计。运行期依赖仍由插件自身的 Cordis `inject` 声明。内置插件的 `codeDigest` 由其登记的实际源码文件计算。

项目配置只选择 Provider 身份和 Credential 变量名。composition digest 会绑定选择与非秘密配置，但不会读取或散列 Credential 值。普通命令按需创建并关闭短生命周期 App。帮助、版本、未知参数和缺失参数在 composition 前处理，因此不会读取项目、访问网络或创建 `.repoctopus/`。

## Run、Engine 与 RunStore

Run 是跨进程持久化 Aggregate，不对应一个长期 Fiber。每个命令可以创建新的 App 与 Service Fiber，再从 RunStore、Transition Journal、Checkpoint 和不可变 packet store 恢复。这个边界采用 Comet reserve/execute/commit 的思想：锁内确定并绑定意图，锁外调用 Host，锁内按原身份提交结果；Repoctopus 没有引入 Comet SDK 或第二套状态目录。

Engine 只根据 Workflow、Run State 和已经核对的事实计算下一状态。RunStore 负责同一 Run 的写锁、状态版本、Journal、原子提交、Trajectory、Checkpoint、幂等和崩溃重放。WorkflowRuns 负责应用用例与 Engine 调用，不得绕过 RunStore 写入状态。

Agent 在启动前准备获准的本地开发分支或工作树。各仓可以使用不同分支，业务仓无需先推送。Runtime 绑定获准的仓库、分支和隔离方式。工作区无关草稿可以保留。其他成员向远端目标分支合入代码不会自动使本地候选失效。主动合入、变基或本地编辑改变了验收范围时，复核者重新检查受影响的条目。

在 tasks-v1 中，Shape 批准各仓角色、约束和隔离。单仓默认负责实施，多仓未授权的业务仓为只读参考。具体文件属于实现细节。受管 Work 的操作权限和受保护分支策略仍然生效。

审批时记录各仓起点。Build 交回实施报告，Verify 使用分支、角色和基线审查工作区，覆盖已提交、暂存、未暂存和新增文件。Runtime 绑定的是工作区身份和验收任务，文件内容归属、上游同步以及旧检查是否仍有效由 Verifier 判断。

### 从入口到状态转换

`app/cli/main.ts` 根据 `run next` 的输入区分规划、实施候选、验收回报和只读查询。规划和候选分别通过 `run.shape.prepare` 与 `run.candidate.submit` 分派。工作流服务核对当前 Run、任务和候选身份后，将可接受的结果交给 Run Store。持久化后，CLI 从当前状态生成宿主的下一步指令。

`app/cli/task-advance.ts` 只连续结算同一个 Work 和检查轮次。遇到新任务、外部决定或不再变化的状态时停止。只读详情提供当前输入约束，恢复 Shape 不再下发重复创建 Change 的命令。宿主执行期间释放状态锁，返回时核对原始身份，避免把旧执行结果写到新的尝试。

## 单工作流边界

Shape 读取官方 OpenSpec 指令和四份规划文档，批准后固定范围和验收项。Build 由 Agent 执行。Runtime 保留仓库角色、检出身份和受保护分支约束。检查结果允许缺失或失败，Verify 复核者说明实际风险并逐项作答。Verify 是唯一需要宿主任务包的阶段。团队方法通过 Skill 提供。失败回到 Build，范围变化回到 Shape。

项目快照与执行绑定共享一次 Git 读取，独立 worktree 分开读取。规划清单与严格校验在同一次读取中共享 OpenSpec 状态。写入前重新观察，避免把过期状态带进审批和归档。Archive 只更新本地规格。首次归档后 CLI 读取个人偏好，Agent 根据用户指令和授权范围决定是否在各仓提交、推送。默认手动交付，查询和重放不触发 Git 写入。

1.4.0 只执行 tasks-v1。旧协议 Run 和由旧协议交接的 Run 保留状态、轨迹、Dashboard 与遥测查询。请在原工作区按[历史 Run 指引](runtime-state.md#历史-run)核对启动版本和恢复方式。不要修改状态文件或重新创建同名 Change。

## 观测与评估的边界

工作流事件通过 Observation Pipeline 转成观测记录。本机浏览器页面读取工作区保留的事件，远端目标通过 OTLP 接收团队允许上传的字段。看板显示的阶段和计数用于观测，Run Store 仍是执行状态的来源。观测配置及数据保留见[遥测](telemetry.md)。

## 工作流评估系统（Eval）

`eval/` 位于产品 Runtime 之外。评估输入是可安装的候选包、场景和执行条件。固定驱动检查真实 CLI 和恢复路径，受控模型分别承担实施与复核，自主模型在隔离工作区选择工具和调用顺序。登录模式下本机 Codex 负责推理，评估工具把操作送到断网 Docker 工作区。容器不挂载用户项目或登录文件。

- **执行与判分**。`eval/autonomous.mjs` 组织自主实验，`eval/container/workspace.mjs` 检查实际仓库与归档，`eval/skill-trial.mjs` 判定团队方法的下发、读取线索和行为。Agent 自述不能单独证明行为通过。
- **采集与归因**。`eval/agent-costs.mjs` 区分直接命令、脚本子进程、Git 内部维护和项目脚本。Runtime 与独立判分的调用分别计数。`eval/read-observer.mjs` 使用单次调用内的文件编号来识别重复读取，不保存私有路径或正文。未覆盖的读操作不能据此推断。
- **比较与反馈**。`eval/workflow.mjs` 先检查样本身份、通过结果和覆盖，再比较调用数、活跃时间与用量。`eval/prompt-contrast.mjs` 单独控制题面差异。`eval/insights.mjs` 记录可核对的事件和待验证的解释。评估结论用于修改模板、Skill 或实现，随后以同一题面复测，不参与用户 Run 的审批或归档。

例如，1.4.0 的真实模型实验发现已存在的 Change 在查看 Shape 详情后出现重复创建。修复将备用命令限定在手动启动路径，保留完整 OpenSpec 指导，以 CLI 回归和同题模型复测共同验证。评估报告和产品状态分别保存，详见[评估设计与指标](../eval/README.md)。

## 与上游来源的关系

Cordis Core 4.0.5 与 Plugin Loader 1.0.6 的未修改发布快照位于 `third_party/`，固定在 DSH `dsh-v0.2.1-rc.5` 对应提交。DSH 的 Skill Registry 作为精确版本依赖使用；DSH Agent、Session、Workspace 和 fire-and-forget Webhook Runtime 不进入产品运行时。默认分支审计身份与发布依赖身份分开固定，未发布的 Cordis/Loader 源码不会伪装成 npm 发布快照。

Comet `0.5.1` / 独立审计的 `master` 提交是 Engine、受保护转换、文件安全、Evidence、Journal、Checkpoint、恢复、Receipt 和 Change 生命周期的源码或行为来源，不是 Repoctopus 的运行时父应用。Repoctopus 按团队 Workspace、多仓、Publication Receipt 和 Cordis 组合边界选择采用、改写或原生实现。OpenSpec 是可替换 Specification Provider 的当前实现；Matt Skills 是固定内容来源。机器身份、逐文件摘要和采用方式分别记录在 `third_party/cordis-upstream.json`、`third_party/dsh-adoption.json`、`third_party/comet/source-manifest.json` 与 Matt Skills manifest；0.5.1 增量判断见[Comet 审计](../third_party/comet/0.5.1-audit.md)，跨上游能力判断见[上游对齐审计](../third_party/upstream-alignment-audit.md)。

Change lifecycle 的扩展面使用四类有类型的 Cordis 契约：Lifecycle Definition、Work Contributor、Validator Contributor 和 Lifecycle Extension。它们分别注册、卸载并进入 composition/Run 身份快照；Extension 只能声明 definition 已开放的 checkpoint，不能取得核心 transition 权限。这里没有另建通用 Capability Resolver，也没有把 Comet Workflow Application shell 搬进产品；DSH 仅使用已固定发布包和已登记的 Cordis 发布快照，不引用未发布的 Agent、Session 或应用源码。
