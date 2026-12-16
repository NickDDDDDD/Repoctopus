# Specification Provider

Repoctopus 通过唯一的 Cordis `specification` Service 读取、校验和关闭规格变更。Workflow 使用稳定领域契约，不读取 `openspec/` 路径，也不解析 OpenSpec CLI 输出。当前内置 Provider 使用 OpenSpec `2.4.1`。

## Workspace、Store 与实现仓

- **Workspace** 是团队使用 Repoctopus 的入口，保存 `repoctopus.yaml`、Change 产物和工作流文档，团队也在这里发起最终 Change MR。单仓项目以业务仓作为 Workspace。多仓项目使用与业务仓同级的独立 Git 仓库作为 Workspace。
- **OpenSpec Store** 是 Workspace 中规格树的逻辑身份，不要求再建立第二个 Git 仓。`store: team-platform` 这类 ID 由团队自定义，但必须是 lowercase kebab-case。
- **实现仓** 保存产品代码并交付业务分支。它们的 `openspec/config.yaml` 只是可选 pointer，方便人在该目录直接运行 OpenSpec；Repoctopus Runtime 始终使用 Workspace 配置中的显式 Store identity，不依赖 pointer 猜测权威根。

Store registration 是每台机器的本地登记，不随 Git clone 同步。首次接入先判断 Workspace 是否已有健康 OpenSpec Root：缺失时由 `project review` 通过固定 OpenSpec `init` 创建最小根并重新验证；健康后才通过 `store register` 幂等登记当前 checkout。已有部分根、metadata 冲突或相同 Store ID 指向另一 checkout 时接入会阻断，不会自动覆盖。每位团队成员、CI 节点和开发机都要各自登记，并用下面的只读命令核对路径：

```powershell
$storeId = Read-Host 'repoctopus.yaml 中的团队 Store ID'
npx.cmd --yes --package=@fission-ai/openspec@2.4.1 openspec store list --json
npx.cmd --yes --package=@fission-ai/openspec@2.4.1 openspec context --store $storeId --json
npx.cmd --yes --package=@fission-ai/openspec@2.4.1 openspec doctor --store $storeId --json
```

### 注销本机 Store 登记

先停止使用该 Workspace 的 CLI 和 Desktop Host。OpenSpec 2.4.1 优先使用当前目录所属的同名 checkout。核对 `store list` 登记路径与 `context` 实际路径均指向准备注销的 checkout，再在同一终端运行下面的命令。

```powershell
npx.cmd --yes --package=@fission-ai/openspec@2.4.1 openspec store unregister $storeId --json
```

`unregister` 只移除本机登记，保留 checkout 和规格文件。`store remove` 会删除 Store 目录。需要删除或调整业务仓的 pointer 时，单独走 Git 评审。

## 规划产物与决策记录

默认 Full 使用 `spec-driven`，包含 Proposal、Delta Specs、Design 和 Tasks。用户明确选择 Hotfix 且确认没有规格级行为变化时，使用 `quick-fix`，只需 `proposal.md` 和 `tasks.md`。范围、契约或架构变化时需重新确认。Provider 以 OpenSpec 的 Schema 和完成状态为准，缺文件不会触发模式切换。

首次创建用 `repoctopus spec create --change <id> --json`，已确认的 Hotfix 追加 `--mode hotfix --no-spec-change`。已有 Change 直接检查并填写现有工件。接入方调用 `specification.createChange({ changeId })` 创建 Full。Hotfix 还要传入 `mode: 'hotfix', userSelected: true, specBehaviorChanged: false`。首次使用时将随包的 Schema 写入 `openspec/schemas/quick-fix/`，请随变更一起提交。保留项目默认 Schema 与既有变更，遇到同名不同内容的模板会停止。也可用 `localPreset` 指定已链接、Schema 匹配的本地 Preset。`lifecycleActions(changeId, hook)` 按需读取项目和所选 Preset 的指令，包含 `auto` 在内的指令均不产生必检结果。

Provider 把工件规范化为 `ready | skipped | missing`。`ready` 需要官方输出路径和内容摘要。`skipped` 只接受 OpenSpec 官方 status 明确声明的 Delta Specs，仍占 Full 的一个工件位置。`missing` 不能满足规划条件。OpenSpec `issues[].level` 大小写无关地映射为 `info | warning | error`。未知级别或 `valid=true` 同时包含 error 时校验失败。

普通设计决定、实施约束和偏差写入当前 change 的 `design.md`，测试结果进入 Evidence 和正式验证报告。需要长期约束多个组件、难以回退或影响公共契约、持久数据、安全及团队边界的架构变更，应为该工作单独建立一个普通 change；这不是特殊的 change 类型。该 change 的 Design 记录背景、备选方案、取舍、迁移与回退方式，并通过正常评审确认。纯内部架构调整没有改变可观察行为时，OpenSpec change 使用 `skip_specs: true`，不虚构 delta spec；行为契约改变时才同时更新 delta specs。归档后的 change 保留决策历史，`docs/architecture.md` 只描述当前架构，不再维护独立 ADR 或实施日志权威。

## 检查与校验变更

在 Workspace 根目录运行。将命令中带尖括号的值替换成实际标识，保留 PowerShell 引号。

```powershell
repoctopus.cmd spec inspect --workspace . --change '<change-id>' --json
repoctopus.cmd spec validate --workspace . --change '<change-id>' --json
```

`spec inspect` 返回规范化的 change 身份、规划产物状态、受影响能力和语义摘要。结果不暴露 Provider 的绝对路径。

Shape 与旧版的 Open、Design gate 不直接拼接 `inspect`、目录或 CLI 输出，而只消费版本化 `SpecificationPlanningManifest`。该契约由 Provider 映射 change、Specification Root、Provider/schema identity、Proposal、Delta Specs、Design、Tasks、会影响 Provider 行为的 Change-local 元数据与受影响能力，并计算稳定 `semanticDigest`；OpenSpec 的文件路径和命令结果不会进入 Engine 或持久 Run。Provider contract test 会验证四类工件完整、元数据语义变化会改变摘要、摘要可重算且序列化结果不泄露 checkout 路径。

`spec validate` 始终执行严格校验。传入 `--run <run-id>` 时，CLI 核对当前 Workspace、Run 和 Change 的归属，并返回本次严格校验的结果。Runtime 在接受 Shape 或旧版的 Open、Design 时记录该阶段的有效规格证据。恢复时继续核对已绑定的 Provider 身份和版本。

## 公开 Change 分支与规划批准

新 Run 先将规划文件提交并在授权范围内推送到 Workspace Change 分支。每个 checkbox 下缩进填写 `**Acceptance:** 可观察条件`。用 `run next --run <id> --shape-file <file> --auto --json` 获取当前 Shape 决定。获批后直接按任务实施并提交 [候选与检查](task-flow.md)，无需构造计划或工作包。

### 旧 Run 的 Open 和 Design

规划完成后，将 Workspace 中当前的 Change 分支推送到远端。准备批准时，工作区必须检出该分支并保持干净，本地 HEAD 必须与远端 OID 一致。使用本次工作的真实 Run ID。

```powershell
git push -u origin HEAD
repoctopus.cmd spec approval prepare --workspace . --run '<run-id>' --json
repoctopus.cmd run decision --workspace . --run '<run-id>' --json
repoctopus.cmd run decide --workspace . --run '<run-id>'
```

Design Work 完成后，`spec approval prepare --run` 返回同一 Run 的当前 Design 请求，展示实际执行模式、TDD、理由和偏好来源。它不从默认参数创建另一份配置，不创建 MR，也不能替代当前 Work。尚未形成候选时，先沿 Run 返回的 continuation 完成 Design。需要改变策略时使用 `run revise-strategy`，不能通过 prepare 覆盖它。

Open 先创建或修复完整四件套，严格校验后在 `open/waiting` 形成第一次请求；批准才进入 Design。Design 在同一四件套上深化工程决策和任务，再严格校验并在 `design/waiting` 形成第二次独立请求；批准才进入 Build。两次都用 `run decide` 提交 `approve`、`revise` 或 `reject`，并按 phase 分库存储，不能互相冒充。Host 先用 `run decision --run <run-id> --json` 读取材料，通过原生提问或对话取得真实决定，再用 `run decide --response-file` 回传；没有真实用户交互上下文时使用上述终端模式。完整合同及信任边界见 [人工决定](human-decision.md)。Git 作者和 MR 状态不能代替用户决定。

请求中的 `proposalHash` 是用户实际审核内容的稳定身份，覆盖 change、Specification Root、Provider/schema、规划语义摘要、能力集合和目标分支。响应必须同时匹配当前 Run 的 `requestId` 与 `proposalHash`；批准记录还生成绑定主体、决定和时间的 `approvalHash`。旧请求、跨 Run 响应或任一受保护事实被篡改时都必须拒绝，不能靠重新包装响应沿用批准。

批准生效时，Provider 从官方 `tasks.md` 解析 checkbox 任务。编号是稳定 `taskId`；规范化后的任务文字、层级、`Blocked by` 依赖、Acceptance criteria 和 Requirement mappings 共同形成 `taskRevision`。每条 Acceptance 还由 Task、规范化文本、Requirement mappings 和官方来源形成 `acceptanceId`，供 Verify Evidence 精确引用。checkbox 完成状态、CRLF/LF、等价 Markdown 强调、空白以及元数据声明顺序不改变 task revision、Acceptance identity 或 Tasks semantic digest；任一任务语义、层级、依赖、验收或需求映射变化则必须改变。重复 Acceptance 会被拒绝，不会静默折叠。

Open 审批前，Provider 会先在内存中把每份 delta 应用到对应的主规格，再对预期归档内容执行 OpenSpec 严格校验。新增能力的 `## Purpose` 应解释这项能力服务谁、解决什么问题。简短的占位句可能导致成品规格校验失败。此时主规格仍保持原样，可按诊断修改原 Change 并在同一 Run 继续。

每个 checkbox Task 下都要有缩进的 `**Acceptance:** <可观察条件>`。有规格需求可关联时，再用同级的 `**Requirements:** <需求引用>` 标明映射。同一行的多个验收条件用分号分隔。Open Work 会指出需要修复的工件和原因。遇到未提交或未推送的规划变更时，核对并同步指定 Workspace 的 Git 状态；遇到 Provider 暂时不可用时，恢复服务后在原 Run 重试。诊断会区分需要修改文件和需要重试观测的情况。

Design 成果已提交给 Runtime 后，`run next`、`run status` 和 `run resume` 能指出工作区尚未提交、尚未推送或检出了错误分支。按提示恢复正确的已发布 Change 分支，再运行 `run next`，即可在原 Run 请求 Design 审批。接受的 Design 成果和 Open 决定保持有效。

checkbox 是单调 completion claim，不是测试结果。Runtime 把 Tasks 投影成 Run-local BuildPlan：一个 Task 可以拆成多个 Work Packages，多个强耦合 Task 也可以合并为一个 package。只有当前 Plan 中覆盖某个 Task 的全部 required package 都具有验收和测试 Evidence，Provider 才写入 checkbox，并在 `.repoctopus/specification-task-receipts/` 保存与 `taskRevision + workId` 绑定的来源 Receipt；该 sidecar 不是第五类 OpenSpec 工件。

BuildPlan 保存 package DAG、repository binding、write scope、acceptance refs、expected outcomes 和 Validator profile。它只决定如何执行已经批准的 Tasks，不能新增需求或修改 Task 语义。纯执行调整通过 Plan revision 留在 Build；Task、Acceptance 或 Requirement mapping 改变时，Runtime 返回 Design。后续返工不会取消已勾选 checkbox，当前有效性由最新 Plan、package completion 和 Build Check Evidence 决定。

`planningGuidance` 把已审核的方法规则只读映射到 Provider 声明的四类官方工件：已解决上下文被综合进现有工件，最少公共测试缝进入 Design，tracer-bullet、验收验证和 expand/migrate/contract 顺序进入 Tasks。该指导明确禁止额外规划工件和 tracker 发布；它不复制 OpenSpec 模板，也不执行原始 `to-spec`/`to-tickets` Skill。

批准只授权当前 `PlanningSemanticIdentity`。四类工件、Provider/schema、Specification Root、受影响能力、planning policy 或目标分支改变时，下一次门禁会生成新请求；完整 Cordis composition、无关项目配置、source branch 表示或 published OID 不属于规划语义。严格校验结果使用独立 validation observation identity，Human Decision 使用独立 approval authority identity。

Change 分支每次仍必须已公开、工作区干净且本地 HEAD 与远端 OID 一致。stable repository ID 优先标识仓库；平台 Adapter 只按平台明确规则规范化 remote，无法证明等价时返回 publication reconciliation。推送非规划 commit 只刷新 `PublicationProvenanceIdentity`，不会撤销相同规划语义的批准。后续 Delivery approval 单独授权 Business MR 和最终 Change MR 的发布；全部远端身份形成完整 Publication Receipt 后原 Run 完成，所有 MR 仍由人或托管平台合入。因此三个事实不能互相替代：

Build 或 Verify 每次继续前都会重新核对 planning semantic identity。发生变化时，Runtime 追加有界 invalidation fact、退役当前 execution，并把 Build Protocol 暂停为不可调度候选后返回 Design；它不删除 Tasks、Configuration、Plan 或 completion。新批准按 Configuration → Plan → package completion → Evidence 重验，只失效依赖变化输入的后继。Trajectory 和 OTLP 记录 classification、disposition、scope、retained/invalidated counts 与 continuation。官方 Tasks checkbox 不进入 planning semantic identity，因此有效的任务完成更新不会触发返工。

旧版未分 Open/Design scope 的 planning approval 不参与当前定位；当前协议只读取按 phase 隔离的新状态，旧文件保持字节不变并可由审计工具只读查看。

- **公开 Change 分支**：保存共享工作与精确远端版本，不代表人已同意方案。
- **规划批准**：允许开始实现当前快照，不授权发布或合入任何 MR。
- **最终 Change MR**：呈现已经关闭的完整 Change，供最终人工评审与合入，不是实施期间的工作区。

## 把规格校验加入 Evidence

在 `repoctopus.yaml` 的 Evidence Profile 中加入 `specification` 节点：

```yaml
profiles:
  - id: verify
    nodes:
      - id: specification
        type: specification
        repository: workspace
        changeId: example-change
        strict: true
      - id: tests
        type: command
        repository: workspace
        dependsOn: [specification]
        executable: npm
        args: [test]
```

Specification 节点直接调用当前 Provider。验证失败会生成 `verified` Evidence Receipt，并阻断依赖节点；调用方不能用自述成功替代该 Receipt。

## 关闭与发布协议

Archive 在推送归档分支前调用 `prepareClosure`，把以下事实绑定到不可变计划：

- change 语义摘要和 Specification Provider 身份；
- 已通过的 Verify Evidence 与 Delivery plan 摘要；
- 目标规格基线摘要；
- 发布预检冻结的 `sourceOid`；隔离 checkout 从该 OID 创建，不随主工作树 HEAD 前移；
- 受影响能力和允许修改的规格路径。

`close` 会在执行前重新生成计划并比较摘要。OpenSpec Provider 只通过官方 `archive --yes --json` 生命周期同步主规格并归档 change。成功结果写入 `.repoctopus/specification/closures/`；相同计划重放时返回原结果，不重复归档。

随后 Delivery 推送业务分支和包含关闭结果的归档分支。Specification Closure identity 与全部远端 publication item 一起进入 `PublicationReceipt`；Receipt 完整且可重算时原 Change Run 才完成。团队手工核对、创建 MR 并合入。发布后的语义偏差通过后续 consistency review 和普通新 Change 补偿，不修改已归档 change。

## 替换 Provider

一个 project composition 必须恰好提供一个 `specification` Service。零个 Provider 会触发缺少服务诊断；两个 Provider 会触发权威冲突。兼容 Provider 必须实现 `inspect`、`validate`、`evidenceProjection`、`closureExecutionStarted`、`prepareClosure` 和 `close`，并返回 `repoctopus.specification/v1alpha1` 类型。

OpenSpec 是首个内置 Provider，不是 Workflow 写死的规格体系。Provider 可以使用不同的规格工具，并把自己的产物规范化为稳定领域契约；专有目录、文件名和 CLI 输出不得成为 Workflow 分支条件。更换 Provider 只影响新 Run，已有 Run 保留原 Provider 快照；如果新 Provider 无法兼容旧快照，Runtime 必须停止并进入迁移诊断。

## 权威资料冲突

规格、设计图、接口契约或其他权威资料出现实质冲突时，Repoctopus 生成 `requirements-conflict` Human Decision。请求列出冲突来源和受影响步骤，不提供默认选择。

用户选择后还必须提供已经同步权威资料的摘要。没有该摘要，受影响步骤保持暂停。这条规则防止 Agent 仅选择设计图或规格后继续实现，却把冲突留给后续 Agent。
