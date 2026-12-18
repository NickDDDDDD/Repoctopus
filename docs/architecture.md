# 插件内核架构

Repoctopus 使用 Cordis 作为唯一应用 Runtime。Cordis 管理 Context、Service、依赖、Fiber、Effect 与 Loader；Repoctopus 不再建立同层的产品 Runtime 或第二套依赖容器。确定性 Engine 保持纯函数，跨进程 Run、Evidence、Action 和 Delivery 事实保存在 `.repoctopus/`。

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

## 各层职责

- `domains/` 保存纯 Engine、Aggregate、事实类型和确定性规则，不读取 Cordis Context。
- `services/` 定义直接继承 Cordis `Service` 的产品契约与注册表。
- `plugins/` 提供 Service Provider、Contributor 和 Application Plugin。
- `platform/` 实现文件、Git、进程、浏览器与 OpenTelemetry 机制。
- `app/` 负责 App Boot 和外部协议，不拥有工作流状态转换规则。

一对一能力使用 Service Provider。一对多能力使用 Contributor，通过 `ctx.effect(() => registry.register(value))` 登记；所属 Fiber 卸载时登记自动撤销。依赖等待、激活顺序与级联卸载由 Cordis 处理，composition compiler 不复制这套状态机。

## Bootstrap 与 Project composition

`bootstrap` composition 不要求正式项目配置，只装载项目探测、配置接入、来源检查和浏览器诊断。`project` composition 在有效 `repoctopus.yaml` 存在时增加 Run、Action、Evidence、Delivery、Skill、Specification、Archive Publication、Consistency Reconciliation 与 Telemetry。每个公共命令都创建并关闭短生命周期 App；核心产品没有 Runner composition、监听端口、Webhook Route、Event Inbox 或后台轮询。

公共入口都必须经 App Boot。当前已切换的真实调用链为：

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

Change Run 的 checkout 准备属于 Runner：Runner 先建立并公开 source branch 或 worktree，Project adapter 只观察 Git，Runtime 再以 `ChangeStartBinding` 校验 Workspace Repository、attached source branch、target branch、remote identity 和多仓 topology。该校验发生在 RunStore initialize、Skill/Work 记录和 Desktop activation 之前；Runtime 不执行 `git switch`、创建 branch 或创建 worktree。绑定身份刻意排除本机 path、HEAD、dirty/worktree digest 和观察时间，因此正常开发不会伪装成新 Run；source、target、remote 或 topology 漂移则 fail closed。

多仓业务写权限在 Build Plan 后再收紧：Runtime 从全部 package write scopes 求精确可写仓集合，用 Run 启动时冻结的 protected branch patterns 和 target branch 核对当前 Execution Binding。只读仓可以停留在 target branch；任一可写仓匹配受保护模式时，Plan 以通用 `outcome-rejected` 保持可纠正且不创建 Execute Work。Runner 将 finding 中的相关仓切到并公开合法 source branch/worktree 后，`run next` 或进程重启后的 `run resume` 都从 rejected candidate、旧 Binding、保护策略和当前 snapshot 生成同一个 typed authorized-rebind evidence，原子退役旧 Plan checkpoint并回到 Configure。Runtime 不执行 Git 副作用；超出精确 write-set 的 branch、path、remote、topology、Host 或 capability 变化仍进入通用 reconciliation。Build 前置校验与 Delivery checkpoint 共用 `domains/delivery/branch-policy.ts`，避免开发授权和提交保护产生两套 glob 语义。

Execution Binding 只回答“哪个 Host 可以在哪些 checkout/branch 上执行”，初始 HEAD 是授权基线而不是永远不变的完成版本。Build Protocol 以 Runtime-owned workspace checkpoint 记录实际进度：每个 Package 只能让其 write scope 对应仓库保持不变或 fast-forward，其他仓库必须保持精确 HEAD；合法进度不会触发 Configure，也不会清空 Plan。Build Check 冻结最新 checkpoint，并在接收审查结果前重新观察所有仓库。这样既允许正常 commit/push，又不会把并发修改或历史重写吸收到 Package Evidence。

Build Configure 在冻结 Binding 前按仓库输入策略检查所有登记 checkout 的 Git index 和 HEAD。已绑定的 Run 可以在两个包之间接纳同一 Workspace 的一笔纯运行时输出清理提交。Runtime 从 Git 对象确认直接前驱与删除范围，并复核当前执行、已批准规划和各仓 checkout。若工作树还留有已接受包生成的 Tasks 勾选，Runtime 用 Provider 指定的文件和受管完成事实核对字节。受保护事务一次写入 checkpoint、同包的新 Work 和接受记录，并只清理由同一 Git 冲突产生的 blocker。

## 单工作流边界

Shape 读取官方 OpenSpec 指令和四份规划文档，批准后固定范围和验收项。Build 由 Agent 执行。Runtime 核对提交、受保护分支和写入边界。检查结果允许缺失或失败，Verify 复核者说明实际风险并逐项作答。Verify 是唯一需要宿主任务包的阶段。团队方法通过 Skill 提供。失败回到 Build，范围变化回到 Shape。

项目快照与执行绑定共享一次 Git 读取，独立 worktree 分开读取。规划清单与严格校验在同一次读取中共享 OpenSpec 状态。写入前重新观察，避免把过期状态带进审批和归档。Archive 只更新本地规格。交付需另行授权。

1.4.0 开发版只执行 tasks-v1。旧协议 Run 和由旧协议交接的 Run 保留状态、轨迹、Dashboard 与遥测查询。请在原工作区用 1.3.0 完成或结束旧任务。不要修改状态文件或重新创建同名 Change。

## 与上游来源的关系

Cordis Core 4.0.5 与 Plugin Loader 1.0.6 的未修改发布快照位于 `third_party/`，固定在 DSH `dsh-v0.2.1-rc.5` 对应提交。DSH 的 Skill Registry 作为精确版本依赖使用；DSH Agent、Session、Workspace 和 fire-and-forget Webhook Runtime 不进入产品运行时。默认分支审计身份与发布依赖身份分开固定，未发布的 Cordis/Loader 源码不会伪装成 npm 发布快照。

Comet `0.5.1` / 独立审计的 `master` 提交是 Engine、受保护转换、文件安全、Evidence、Journal、Checkpoint、恢复、Receipt 和 Change 生命周期的源码或行为来源，不是 Repoctopus 的运行时父应用。Repoctopus 按团队 Workspace、多仓、Publication Receipt 和 Cordis 组合边界选择采用、改写或原生实现。OpenSpec 是可替换 Specification Provider 的当前实现；Matt Skills 是固定内容来源。机器身份、逐文件摘要和采用方式分别记录在 `third_party/cordis-upstream.json`、`third_party/dsh-adoption.json`、`third_party/comet/source-manifest.json` 与 Matt Skills manifest；0.5.1 增量判断见[Comet 审计](../third_party/comet/0.5.1-audit.md)，跨上游能力判断见[上游对齐审计](../third_party/upstream-alignment-audit.md)。

Change lifecycle 的扩展面使用四类有类型的 Cordis 契约：Lifecycle Definition、Work Contributor、Validator Contributor 和 Lifecycle Extension。它们分别注册、卸载并进入 composition/Run 身份快照；Extension 只能声明 definition 已开放的 checkpoint，不能取得核心 transition 权限。这里没有另建通用 Capability Resolver，也没有把 Comet Workflow Application shell 搬进产品；DSH 仅使用已固定发布包和已登记的 Cordis 发布快照，不引用未发布的 Agent、Session 或应用源码。
