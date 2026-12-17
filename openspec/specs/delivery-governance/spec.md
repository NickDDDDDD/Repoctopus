# delivery-governance Specification

## Purpose

定义 Repoctopus 如何在多仓开发中自动保存本地检查点、把验证结果绑定为可批准的交付快照，并以可恢复、可审计且不自动合入的方式发布代码和 MR。

## Requirements

### Requirement: 本地归档和 Git 交付独立

1.3.0 新 Run MUST 在创建时固定本地归档语义。以下涉及远端发布的执行器、日志、恢复和回执要求仅约束历史发布协议或显式独立交付工具。新 Archive MUST NOT 以这些操作为前提。

#### Scenario: 未授权外部交付

- **WHEN** 规格已在本地归档且没有外部交付授权
- **THEN** 保留工作区并输出各仓分支、基线、候选和规格路径，不暂存、不提交、不推送、不创建 MR

#### Scenario: 已授权独立 Git 操作

- **WHEN** 用户委托了提交、推送或 MR
- **THEN** Agent 按仓核实实际结果。交付失败独立恢复，不回退已完成的归档，也不以 completed 声称交付成功


### Requirement: Change 显式选择交付仓库

Repoctopus MUST 要求每个交付 change 显式列出受影响仓库、源分支、目标分支和期望远端动作，不得把扫描到的其他脏仓库自动加入交付集合。

#### Scenario: 未选择的仓库存在修改

- **WHEN** 项目快照发现未被 change 选择的仓库存在 staged、unstaged 或 untracked 修改
- **THEN** Runtime 报告警告并保持该仓库不在提交、验证和发布计划中

#### Scenario: 选择不存在的仓库

- **WHEN** change 引用的仓库不在当前项目快照中
- **THEN** Runtime 阻断交付准备并指出缺失的仓库身份

### Requirement: 自动 checkpoint commit 由策略控制

Repoctopus MUST 只在项目策略显式启用自动提交、当前分支不受保护、提交格式有效且匹配改动的快速检查通过时创建 checkpoint commit；每次 checkpoint 都必须把当前精确 HEAD 普通 push 到策略指定远端、建立 upstream 并在远端 OID 核对成功后才返回成功。创建与发布该 checkpoint 不需要人工批准。

#### Scenario: 功能分支满足自动提交条件

- **WHEN** 选定仓库位于允许的功能分支且提交信息与快速检查满足策略
- **THEN** Runtime 创建 commit、发布源分支、建立 upstream，并记录本地与远端相同的提交身份和检查结果

#### Scenario: 新功能分支还没有改动

- **WHEN** 选定仓库位于尚未发布的允许功能分支且工作树干净
- **THEN** Runtime 不创建空 commit，但立即发布当前 HEAD、建立 upstream，并把远端核对结果作为 checkpoint receipt 返回

#### Scenario: commit 后首次 push 失败

- **WHEN** Runtime 已创建 commit，但网络、权限或进程中断导致远端核对没有成功
- **THEN** checkpoint 不得报告成功；重试必须在不创建重复 commit 的情况下发布并核对现有 HEAD

#### Scenario: 当前分支受到保护

- **WHEN** 选定仓库当前分支匹配项目策略中的保护分支
- **THEN** Runtime 拒绝自动提交与发布且不修改 Git 历史

#### Scenario: 自动提交配置不完整

- **WHEN** 项目未启用自动提交、未配置提交格式或没有有效远端
- **THEN** Runtime 不创建 commit 并返回可操作的配置诊断

### Requirement: 验证报告先于交付快照提交

Repoctopus MUST 在请求批准前生成验证报告、通过项目验证要求并把报告与实现提交为本地 checkpoint，使交付集合中的每个仓库都具有可重复捕获的代码状态。

#### Scenario: 报告尚未提交

- **WHEN** 验证报告或属于本次 change 的实现仍未进入本地 commit
- **THEN** Runtime 不生成待批准快照并返回未完成项

#### Scenario: 验证失败

- **WHEN** 项目配置要求的验证命令存在失败结果
- **THEN** Runtime 保留失败证据且不创建 Human Decision 请求

### Requirement: 交付快照绑定全部批准事实

Repoctopus MUST 使用稳定摘要绑定 change、选定仓库代码树、源与目标分支、远端基线、验证报告、交付策略和远端动作计划；相同规范输入必须产生相同摘要。

#### Scenario: 多仓快照生成

- **WHEN** 所有选定仓库和验证结果满足交付准备条件
- **THEN** Runtime 生成包含逐仓事实与整体 `sha256` 摘要的不可变交付快照

#### Scenario: 快照规范输入相同

- **WHEN** Runtime 对键顺序或扫描顺序不同但语义相同的输入生成快照
- **THEN** 两次生成的整体摘要相同

### Requirement: 人工批准通过结构化决策交互完成

Repoctopus MUST 发布版本化 `HumanDecisionRequest` 并只接受由可信 Adapter 或交互式 CLI 返回的 `HumanDecisionResponse`；请求必须展示验证报告、仓库集合、目标分支和计划的远端动作。

#### Scenario: IDE 支持原生交互

- **WHEN** 当前 IDE Adapter 声明支持 Human Decision 交互
- **THEN** Adapter 展示批准、要求修改和拒绝选项并把用户选择映射为结构化响应

#### Scenario: IDE 不支持原生交互

- **WHEN** 当前 Adapter 不支持 Human Decision 交互但存在交互式终端
- **THEN** Runtime 保持待批准状态并提供 CLI 评审入口，不要求用户复制摘要命令

#### Scenario: 没有可信交互通道

- **WHEN** Runtime 无法确认响应来自可信用户交互上下文
- **THEN** Runtime 拒绝记录批准且 Agent 不得代替用户批准

### Requirement: 批准绑定快照并在漂移后失效

Repoctopus MUST 记录批准决定、可信主体、时间和快照摘要，并在代码树、验证报告、仓库选择、分支、远端基线、策略或动作计划变化后拒绝使用旧批准。

#### Scenario: 批准后没有漂移

- **WHEN** 发布前重新捕获的事实与已批准快照一致
- **THEN** Runtime 允许执行该快照的远端动作计划

#### Scenario: 任一仓库发生漂移

- **WHEN** 已批准交付集合中的任一仓库代码树或分支与快照不同
- **THEN** Runtime 把批准标记为失效并返回需要重新验证的差异

#### Scenario: 目标基线发生漂移

- **WHEN** 远端目标分支已不再指向快照绑定的基线
- **THEN** Runtime 阻断发布且不得静默变基或强推

### Requirement: 多仓发布计划可恢复且幂等

Repoctopus MUST 为 Business Delivery 与最终 Specification publication 分别保存其职责范围内的稳定意图和结果，按稳定顺序执行普通 push 和 MR create-or-recover/create-or-adopt，并由最终 Publication Receipt 组合所有项；跨仓步骤部分完成后不得自动回滚已发布远端事实，对同一 Run 的显式重试 MUST 先查询远端并从第一个未确认项继续。规格候选 checkout 只能在其发布 Journal completed 后清理；计划完成不要求任一 MR 合入。

#### Scenario: 中途发布失败

- **WHEN** 一个仓库的远端动作失败且此前仓库已有动作成功
- **THEN** Runtime 保存部分 Publication Intent/Receipt、停止后续动作并明确说明不存在跨仓事务回滚

#### Scenario: 从失败点继续

- **WHEN** 失败原因解决后恢复同一交付计划
- **THEN** Runtime 核对已完成动作并从第一个未确认发布项继续

#### Scenario: 规格关闭与业务发布使用同一工作树

- **WHEN** Workspace 仓同时承载业务 source branch 与已验证的隔离 Specification Closure candidate
- **THEN** Delivery 要求业务 worktree 完全 clean，并只从隔离 checkout 发布规格项；不得把 Closure changedFiles 排除在业务清洁范围之外

#### Scenario: MR 创建响应丢失

- **WHEN** 托管平台已经创建 MR 但 Runtime 未持久化成功响应
- **THEN** Adapter 以仓库、源分支、目标分支和精确 head OID 查询并复用唯一 MR identity

#### Scenario: 业务 MR 已发布但规格 push 失败

- **WHEN** 一个或多个 Business Delivery 已有精确 Receipt，而 Specification publication 尚未完成
- **THEN** Run 保持 Archive 可重试；重试复用业务 Receipt 并从规格 Journal 继续，不重复创建业务 MR

### Requirement: MR 由平台端口管理但不自动合入

Repoctopus MUST 通过平台无关端口创建或采用 MR，并读取完成精确发布与后续一致性审查所需的 head、base、state 和 identity；Runtime 与任何 Adapter 都不得执行 merge、force-push、rebase 或删除远端分支。

#### Scenario: GitHub 仓库发布

- **WHEN** 已批准计划为 GitHub 仓库创建或采用 MR
- **THEN** GitHub Adapter 使用托管平台 API 完成动作并返回稳定 MR identity、base、head branch 和 head OID

#### Scenario: MR 已由人合入

- **WHEN** 人已经 push 经过验证的 head，并在 Runtime 恢复前创建甚至合入同 repository/base/head/head OID 的唯一 MR
- **THEN** Runtime 采用该 MR 并记录 `human-created` provenance，不要求 MR 由原 Agent 或 Runner 创建，也不把合入状态作为额外完成条件

#### Scenario: 请求自动合入

- **WHEN** 工作流或调用方要求 Repoctopus 执行 merge
- **THEN** Runtime 拒绝该动作并保持人工合入边界

### Requirement: 平台能力不足产生明确诊断

Repoctopus MUST 区分平台未配置、权限不足、套餐不支持和暂时故障；分支保护不可用时必须报告真实降级状态，不得把本地检查或 CI 失败伪装成服务端保护。

#### Scenario: 私有仓库套餐不支持分支保护

- **WHEN** 托管平台明确返回当前套餐不支持分支保护
- **THEN** Runtime 记录非阻断能力警告并把服务端保护状态标记为不可用

### Requirement: 交付状态不泄露凭据

Repoctopus MUST 从受控凭据提供器读取托管平台凭据，并禁止把 Token、Authorization Header、Cookie、完整远端 URL 凭据或环境变量值写入配置、快照、Journal、日志和遥测属性。

#### Scenario: 平台请求失败

- **WHEN** 包含认证信息的平台请求返回错误
- **THEN** Runtime 只记录脱敏错误类别、平台、仓库身份和请求关联身份

### Requirement: 合入后机器发布使用独立策略

Repoctopus MUST 让合入后 workspace 收尾动作使用明确的机器身份、允许路径、提交格式、远端和 MR 更新策略；该策略不得扩大原交付批准对业务仓库或 merge 动作的授权。

#### Scenario: 收尾策略缺少允许路径

- **WHEN** Post-merge Run 准备提交但项目没有有效收尾允许列表
- **THEN** 系统采取 fail-closed，不创建 commit 或远端动作

#### Scenario: 机器准备执行 merge

- **WHEN** 收尾动作计划包含 MR merge、force push、分支删除或目标分支变更
- **THEN** Delivery Guardrail 拒绝计划，即使合入后验证已经通过

### Requirement: 未决定的批准请求可由新快照安全取代

Repoctopus MUST 在尚无可信人工决定且未开始任何远端动作时，允许重新准备同一 change：语义相同的快照 MUST 幂等返回原请求；发生代码、报告、Evidence、策略或远端基线漂移时，系统 MUST 用新请求取代旧请求并在历史中记录被取代的请求与快照身份。旧请求的响应 MUST 被拒绝。已经批准、拒绝或开始远端动作的状态不得被重新准备静默覆盖。

#### Scenario: 相同快照重复准备

- **WHEN** Delivery 正等待批准，重新准备得到相同快照摘要
- **THEN** 系统返回原状态和请求身份，不追加重复事件

#### Scenario: 人工决定前报告发生变化

- **WHEN** Delivery 正等待批准、尚无人工决定和远端动作，重新验证后的报告生成不同快照
- **THEN** 系统生成新的 Human Decision 请求，记录旧请求被取代，并拒绝随后到达的旧请求响应

#### Scenario: 已经批准后尝试覆盖

- **WHEN** Delivery 已记录人工决定或已经开始远端动作
- **THEN** 系统拒绝用新的准备请求覆盖现有状态，继续使用显式漂移与重新验证流程

### Requirement: Delivery 以公开 Change 分支承载规划和收尾

Repoctopus MUST 在 Design approval 前登记 Workspace Repository 中已发布的 Change 分支、目标分支、远端和精确远端 OID，并把该分支作为规划产物、规格关闭结果和远端并发控制的载体；此阶段不得要求或创建 Change MR。Change 分支 OID 是 publication provenance 和远端并发栅栏，不得替代 Specification Provider 的规划语义摘要。

#### Scenario: 规划分支已公开但尚无 Change MR

- **WHEN** 四类规划产物通过 Provider 校验且 Change 分支已普通 push 并核对远端 OID
- **THEN** Change Run 可以请求 Design approval，且远端动作计划不包含 Change MR 创建

#### Scenario: Change 分支尚未公开

- **WHEN** Change 只有本地分支或远端 OID 无法核对
- **THEN** Runtime 阻断 Design approval 和后续 Archive 发布，并返回需要发布 Change 分支的诊断

#### Scenario: Change 分支远端发生漂移

- **WHEN** Archive Action 读取到的远端 Change 分支 OID 不等于该 Action 锁定的发布输入
- **THEN** Runtime 使相关 Action authorization 或发布计划失效，不执行隐式 rebase、force push 或覆盖；Design approval 仅在规划语义同时变化时失效

### Requirement: Business MR 默认一个并允许显式完整集合

Repoctopus MUST 默认把一个 Change 规划为一个 Business MR；需要多个时，Delivery MUST 记录非空拆分理由和有限、完整的 Business MR 集合，并把集合身份、仓库、源分支、目标分支与远端动作绑定到批准快照。

#### Scenario: 单仓 Change 使用默认交付

- **WHEN** Change 没有声明多仓或分阶段拆分理由
- **THEN** Runtime 生成只包含一个 Business MR 的交付计划

#### Scenario: Change 显式使用多个 Business MR

- **WHEN** Change 因多仓、独立可验证的有序交付或必要补充修复声明多个 Business MR，并给出拆分理由和完整集合
- **THEN** Runtime 接受该集合并分别跟踪每个 MR，不把任务列表自动拆成多个 MR

#### Scenario: 多 MR 计划缺少拆分理由

- **WHEN** Delivery 声明多个 Business MR 但没有非空拆分理由
- **THEN** Runtime 拒绝准备批准快照并要求确认是否缩减为默认单 MR

#### Scenario: 批准后追加 Business MR

- **WHEN** 已批准交付快照的 Business MR 集合新增、删除或替换成员
- **THEN** Runtime 使旧批准失效并要求对新的完整集合重新验证和批准

### Requirement: 最终 Change MR 只在规格关闭后创建

Repoctopus MUST 在同一 Change Run 的 Archive 阶段确认 Verify Evidence 有效、主规格同步且 Change 已归档后，通过平台端口创建或幂等采用一个最终 Change MR；该 MR 只承载允许的规格、验证和关闭结果，创建后不等待合入。

#### Scenario: Change 仍在实施

- **WHEN** 当前实现没有满足 Verify Gate 或规格关闭后置条件
- **THEN** Runtime 保持当前 Build、Verify 或 Archive 状态且不创建最终 Change MR

#### Scenario: Change 已完成规格关闭

- **WHEN** Archive Work 取得有效规格关闭结果且业务发布项已准备
- **THEN** Runtime 发布登记的 Change 分支、创建或采用最终 Change MR，并把精确 item 写入 Publication Receipt

#### Scenario: 最终 MR 创建响应丢失

- **WHEN** 平台已经创建最终 Change MR 但 Runtime 没有持久化成功响应
- **THEN** Adapter 按仓库、源分支、目标分支和精确 head OID查询并复用唯一匹配 MR，不创建重复 MR

#### Scenario: 最终 MR 差异包含业务代码

- **WHEN** 最终 Change MR 相对目标分支包含允许规格、验证和关闭路径之外的修改
- **THEN** Archive Guardrail 拒绝发布并保留可定位的越权路径诊断

### Requirement: Change 协作不由动作身份独占

Repoctopus MUST 把 change 视为团队共享工作单元，允许不同成员或 Agent 继续实现、修复、验证与收尾；系统不得从 Change 分支作者、Business MR 作者、最终 Change MR 作者、Git 作者、Bot 身份或 Runner 身份推导独占 Change owner。动作身份只用于授权、审计和诊断。

#### Scenario: 成员代为发布 Change 分支

- **WHEN** 一个成员提交规划产物并发布 Change 分支，但业务特性由其他成员实现
- **THEN** 系统仍按 change 与交付角色建立关系，不把分支发布者视为特性所有者或个人补偿筛选条件

#### Scenario: 其他成员修复已有 Change

- **WHEN** 另一成员在已经登记的 change 中修复 Bug、补测试或更新规格
- **THEN** Repoctopus 接受该成员产生的受审计动作，不因 change 最初由其他人创建而拒绝

#### Scenario: 配置尝试按动作身份独占 Change

- **WHEN** 团队配置声明 `changeOwner`、`mrAuthor`、`branchAuthor`、`runnerOwner` 或等价候选过滤字段
- **THEN** 配置校验拒绝未知所有权字段，不把动作身份升级为 Change 发现或执行权限

#### Scenario: 团队替换 Runner identity

- **WHEN** 团队替换部署中的 Runner identity，且新 Runner 读取同一持久 Delivery 与平台权威事实
- **THEN** Repoctopus 允许新 Runner 继续查询和恢复，不因执行身份变化转移或丢失 Change 所有权

### Requirement: 旧 Delivery 只能生成显式只读迁移计划

Repoctopus MUST 允许查询 v2 Delivery 状态和权威旧 Change MR 事实，但 MUST NOT 复用旧批准、Evidence Bundle 或平台副作用直接写成 v3 状态；Built-in Provider 必须拒绝 v2 的决定、刷新、协调、发布和 Post-merge 写操作。

#### Scenario: 尚未尝试远端交付动作

- **WHEN** v2 Delivery 仍处于发布前状态且全部动作尝试次数为零
- **THEN** Runtime 返回 `reprepare_required` 计划，列出 v3 草案缺失字段和新的规划、验证与交付批准，不修改 Delivery Store 或平台 MR

#### Scenario: 旧 Change MR 仍开放

- **WHEN** v2 Delivery 已产生远端交付事实且权威查询确认旧 Change MR 仍开放
- **THEN** Runtime 返回 `manual_decision_required`，要求人决定保留旧流程还是人工关闭后迁移，不自动关闭、更新或替换该 MR

#### Scenario: 旧 Change MR 已关闭、已合入或映射漂移

- **WHEN** 权威查询发现旧 Change MR 已关闭、已合入、head 无法核对或源目标分支不匹配
- **THEN** Runtime 返回 `repair_required`，保留旧 Change 分支、Business MR identity 和目标 OID 供人工修复，不生成可直接执行的 v3 Intent

### Requirement: Delivery 作为 Archive 执行能力而非生命周期权威

Repoctopus MUST 把 Delivery plan、Git/MR Intent、Receipt、平台事实和并发栅栏作为 Change Run Archive Work 的输入与执行结果；Delivery 不得拥有与 Change Run 平行的 phase、实施准入、规划批准、验证完成或规格关闭状态。策略要求的危险远端动作批准只能授权对应 Action，不能替代 Design approval 或 Verify Gate。

#### Scenario: Delivery 已准备但 Design 未批准

- **WHEN** 调用方准备了仓库和 MR 草案但 Change Run 仍处于未批准 Design
- **THEN** Runtime 可以返回只读计划诊断，但不得发布分支、创建 Business MR 或把 Delivery 状态解释为实施准入

#### Scenario: 远端发布动作需要人工确认

- **WHEN** 项目策略要求用户确认一个已验证 Archive 发布计划
- **THEN** Human Decision 只绑定该 Action 的输入和副作用，确认后仍由同一 Archive Work 推进，不建立独立 Delivery lifecycle

### Requirement: Publication Receipt 证明交付完成

Delivery MUST 为每个业务仓和 Workspace 规格仓生成版本化 Publication item，并以顺序无关摘要组成唯一 Publication Receipt；Receipt MUST 绑定 Change、权威 runId、Delivery snapshot、Verify evidence、规格关闭摘要、repository、remote、base、head branch、published head OID、MR identity 和 provenance，且不得包含 lifecycle generation、凭据、MR body、完整 diff 或绝对路径。

#### Scenario: 所有发布项精确匹配

- **WHEN** 每个预期分支的远端 OID 和唯一 MR 的 head/base 都匹配已批准输入与同一 runId
- **THEN** Delivery 签发完整 Publication Receipt 供 Archive terminal Validator 使用

#### Scenario: 同一仓库包含多个业务 MR

- **WHEN** 已批准 Delivery snapshot 为同一 repository 登记多个有明确拆分理由的 MR
- **THEN** Receipt 保留每个 MR 的独立 item，且 canonical digest 不受查询返回顺序影响

#### Scenario: Receipt 来自另一 Run

- **WHEN** Archive Validator 收到 changeId 相同但 runId 不匹配的 Publication Receipt
- **THEN** Runtime 拒绝完成当前 Run并报告身份差异，不按文件时间、generation 或 MR 状态选择替代 Receipt

### Requirement: 外部发布动作以稳定身份恢复

每个 push 和 MR create-or-recover/create-or-adopt MUST 具有由 runId、Change、repository、base、head 与精确 head OID 组成的稳定身份；Publication 与 Specification Closure Journal 必须按 runId 和逻辑 publication item 定位。结果未知时必须先观察远端再决定复用、创建或阻断，不得盲重试或通过递增 generation 重发。

#### Scenario: 恢复查询发现唯一等价结果

- **WHEN** 另一短生命周期执行者从同一 runId Journal 发现唯一 MR 的 repository/base/head/head OID 与稳定身份一致
- **THEN** 它复用远端结果并补写同一逻辑 Receipt，无需原开发者或 Runner identity 在线

#### Scenario: 恢复查询发现歧义或不等价结果

- **WHEN** 查询得到多个候选，或唯一候选的 runId、base、head OID 不匹配
- **THEN** Runtime fail-closed 并报告差异，不覆盖远端、不自动分配替代发布或新 generation

### Requirement: 规格发布与调用者工作树隔离

Repoctopus MUST 只在 Closure Receipt 指定的隔离 candidate checkout 中为最终规格项创建 commit，并使用独立 archive source branch 发布；同一物理仓中的 Business Delivery MUST 继续从已验证实现 branch/OID 和完全 clean 的对应 worktree 发布，不得把 Closure changedFiles 作为调用者工作树的临时脏路径例外。

#### Scenario: Workspace 仓同时承载业务实现与规格

- **WHEN** Business Delivery 与 Specification publication 使用同一 repositoryId 和物理 Git 仓
- **THEN** 业务项从验证过的 source branch/OID 发布，规格项从 detached candidate commit 发布，两者不会改变对方的 branch、HEAD 或 index

#### Scenario: 调用者工作树已有额外修改

- **WHEN** Business source worktree 在 Archive 时包含任何 staged、unstaged 或 untracked 修改
- **THEN** Business Delivery 仍因不 clean 而阻断，不因路径与 Closure Receipt 重合而放行

### Requirement: 规格发布使用可恢复完成 Journal

Repoctopus MUST 在创建规格 commit 前持久化稳定 Publication intent，并以 canonical CAS Journal 单调记录 `prepared`、`committed`、`pushed` 和 `completed`；每次重试 MUST 先观察 candidate commit、remote branch OID 和精确 MR identity，等价则采纳、缺失才执行、漂移或歧义则 fail-closed。

#### Scenario: commit 成功后进程中断

- **WHEN** candidate checkout 已产生精确 archive commit，但 Journal 仍为 prepared
- **THEN** 重试核对单一 parent、changedFiles 和 commit message 后采纳该 OID，不创建第二个 commit

#### Scenario: push 响应丢失

- **WHEN** archive remote branch 已指向 Journal commit，但本地尚未记录 pushed
- **THEN** 重试通过 `ls-remote` 采纳相同 OID，不重复或 force push

#### Scenario: MR 创建响应丢失

- **WHEN** 平台已有唯一 repository/head/base/head OID 完全匹配的 MR，但 Journal 尚未 completed
- **THEN** 重试采纳该 MR 并记录 recovered provenance；零个才创建，多个或任一身份漂移均阻断

#### Scenario: completed Journal 重放

- **WHEN** checkout 已清理但 Journal、remote branch 和 MR 仍精确匹配
- **THEN** 重试返回 Journal 保存的同一 Publication item，不生成新 commit、分支、MR 或不稳定 Receipt 字段

### Requirement: Archive 在副作用前验证审批身份

Runtime MUST 在创建 specification closure Work 前验证有效 Design planning approval 的 repository/remote/source/target coordinates 与实时远端 Change branch，并在执行任何 push 或 MR 前重复同一只读校验。Design approval 的 OID 表示 Design 边界，不得被误当作 Build 后实现 OID；Archive 的最终 OID MUST 同时匹配实时远端 source branch 与 isolated closure candidate baseOid。若旧兼容实现已经产生 isolated closure 但尚未开始远端 publication，Runtime MAY 在同一 Run 中将冻结的错误 `remoteOid` 纠正为该共同证明的值；除该 OID 外的任何输入变化 MUST 被拒绝，且纠正后 MUST 创建新 epoch 的受管 publication Work。

#### Scenario: 错误 OID 在规格关闭前被拒绝

- **WHEN** Archive intent 的 Change branch OID 与有效 Design approval 或实时远端 source branch 不一致
- **THEN** Runtime 在创建 specification closure Work 前拒绝 preflight，且不产生 closure、push 或 MR 副作用

#### Scenario: 已关闭规格但尚未发布时纠正 OID

- **WHEN** 兼容升级恢复一个已有 isolated closure、没有 Publication Receipt 的 Archive，且 Design approval 的 branch coordinates 一致、实时远端 OID 等于 closure candidate baseOid，冻结输入仅该 OID 错误
- **THEN** Runtime 保持 runId 与 closure 不变，递增 checkEpoch并建立新的 delivery publication Work；业务交付、Evidence、policy、branch 名或 target 的变化均被拒绝

#### Scenario: 实时远端已越过本地 closure baseline

- **WHEN** publication 前只读校验发现实时 Change branch 已前进，旧 approval 与 isolated closure candidate 都不再匹配待发布实现，且尚未放行任何远端 publication 动作
- **THEN** Runtime 在同一 runId 内使旧 approval、Evidence、Archive input 与本地 closure candidate 失效，递增 checkEpoch回到 Design并要求重新批准和验证

### Requirement: 开发授权与交付检查必须共用受保护分支语义

Build Plan 的 source branch 授权与 Delivery checkpoint 的 protected branch 检查 MUST 使用同一纯领域模式匹配语义。精确名称、`*` 和 `?` pattern 在两个边界 MUST 返回相同结果，不得由平台 Adapter 与 Runtime Service 各自维护实现。

#### Scenario: release 通配模式

- **WHEN** 团队策略包含 `release/*` 且 branch 为 `release/2026.11`
- **THEN** Build Plan 写授权与 Delivery checkpoint 均把该 branch 判定为受保护

#### Scenario: 合法功能分支

- **WHEN** branch 为 `codex/change-a` 且不匹配任何 protected pattern
- **THEN** 两个边界均不因 protected branch policy 拒绝该 branch

### Requirement: Change branch 与 Publication 必须共享同一远端身份

Repoctopus MUST 让 Planning approval 中的 Change branch 与 Archive publication 中的 Workspace Repository 使用同一规范化 Git remote identity。配置内 `repositoryId` MUST 只作为 Repoctopus 拓扑标识，不得被推断为平台稳定仓库 ID 或替代 remote identity。

#### Scenario: 多仓 Change 进入 Archive publication

- **WHEN** Planning approval 与 Project snapshot 观察同一 Workspace Repository 的同一 Git remote，但配置内 repository id 是团队自定义名称
- **THEN** 两个边界生成相同 remote identity，Archive 可以继续验证与发布，不得因自定义 repository id 和远端 URL 字符串不同而拒绝

#### Scenario: Change branch 指向另一远端

- **WHEN** Archive intent 的 Change branch remote identity 与 Project snapshot 的 Workspace Repository remote identity 不同
- **THEN** Runtime 在任何 push、MR 或规格关闭发布副作用前 fail closed

#### Scenario: 已冻结 Archive 使用了配置别名

- **WHEN** 修复前的 Archive 已完成本地隔离 Closure、尚未产生远端 publication，且当前有效 Design approval 只把同一路由的配置别名规范化为真实 Git remote identity
- **THEN** Runtime 可以仅重绑定批准的 remote identity 与 Closure base OID、重发 `delivery.publish` Work，并保持业务交付、Evidence、策略与 Closure identity 不变

### Requirement: 外部发布恢复必须区分确定未执行与结果未知

Repoctopus MUST 在执行 MR create-or-observe 时持久化稳定 Publication Intent，并根据平台可证明的执行事实把失败分类为 `not-applied` 或 `unknown`。只有平台明确拒绝且证明请求未执行时，Runtime 才能在后续显式 Archive pull 中以同一 runId、publicationId、repository、base、head 和精确 head OID 再次调用 create；网络/超时、HTTP 5xx、成功响应不可解析、创建后核验失败或其他无法证明未执行的结果 MUST 保持 unknown，只允许观察、采用或人工修复，不得盲重放。

#### Scenario: 平台明确拒绝 MR 创建

- **WHEN** GitHub 或其他 Adapter 返回可证明请求未执行的 4xx 拒绝，并且远端观察仍没有精确匹配 MR
- **THEN** Journal 保留原稳定 intent、operation identity、attempt 和拒绝诊断，回到可显式重试的发布 checkpoint；当前调用不循环重试，修正原因后的下一次 pull 先观察再最多调用 create 一次

#### Scenario: MR 创建响应结果未知

- **WHEN** create 请求发生传输中断、HTTP 5xx、2xx 响应不可解析、创建后 status 核验失败或其他无法证明未执行的错误
- **THEN** Journal 进入 unknown 并保留原 invocation；后续恢复只按 repository/base/head/head OID 观察并采用唯一匹配 MR，零匹配时仍不再次调用 create

#### Scenario: 未知结果后观察到唯一 MR

- **WHEN** Journal 为 unknown，平台随后返回唯一且 repository、base、head 和精确 head OID 全部匹配的 MR
- **THEN** Runtime 以 `recovered` provenance 完成同一 publication item，不创建第二个 MR 或改变 publication identity

#### Scenario: 失败无法分类

- **WHEN** 第三方 Adapter 抛出没有可靠 effect certainty 的异常
- **THEN** Runtime 默认按 unknown fail closed，不从错误 message、HTTP 文本或 Agent 判断推导 not-applied

### Requirement: 发布恢复诊断必须有界且可操作

Repoctopus MUST 为外部发布失败保存受限 stage、certainty、platform code 与恢复动作，并通过 CLI、trace 和审计事件关联原 Work/Publication identity；Metric labels MUST 只使用低基数枚举。Token、Authorization header、Cookie、完整响应 body、带凭据 URL、绝对路径和任意错误 message MUST NOT 进入 Journal、Metric labels 或公开状态。

#### Scenario: 确定未执行需要修正配置

- **WHEN** MR create 因认证、权限、配置、冲突或限流被明确拒绝
- **THEN** CLI 指示操作者修正原因后重新拉取同一 Archive Work，并明确当前调用未自动重试

#### Scenario: 结果未知需要协调

- **WHEN** MR create 的执行结果未知
- **THEN** CLI 指示按原 repository/base/head/head OID 观察、采用唯一人工 MR 或提供权威未执行证明，不建议新建 Run、手改 Store 或直接重放 create

### Requirement: Windows 受管规格归档支持长路径

Repoctopus MUST 在 Git for Windows 支持的文件名与路径范围内完成受管规格 checkout 的创建、观察、清理及规格发布的变更检查、索引和提交，即使 Windows 未开启系统长路径设置且 Git 持久配置未启用长路径；归档自身增加目录层级不得要求用户缩短 Workspace 或 Change 名称。非 Windows 平台 MUST 保持原有 Git 行为。

#### Scenario: 隔离 checkout 的路径超过默认目录边界

- **WHEN** 已冻结的规格树位于合法 Workspace，受管 checkout 增加的目录层级使 Git for Windows 默认路径处理失败
- **THEN** Runtime 使用自身的长路径支持创建 checkout，并继续按同一冻结 OID 进行规格关闭

#### Scenario: 归档文件超过默认完整路径边界

- **WHEN** 主规格同步及 Change 归档后的文件路径超过默认边界，但仍属于受管允许路径且可由底层 Git 和文件系统访问
- **THEN** Runtime 能完成真实索引、提交、普通 push 和精确发布核验，并只在原 Journal 完成后清理 checkout

#### Scenario: 非 Windows 平台执行相同归档

- **WHEN** 相同规格归档在非 Windows 平台执行
- **THEN** Runtime 保持既有 Git 参数语义及发布结果，不要求额外平台设置

### Requirement: 长路径支持不得修改宿主配置与检查契约

Repoctopus MUST 将长路径适配限制在自身管理的规格归档 Git 子进程内，不修改仓库本地、全局、系统 Git 配置或操作系统设置，不污染父进程环境，也不改写 check policy 的精确命令。长路径支持 MUST 保留冻结 OID、允许路径、受管根目录和调用者工作树隔离检查。

#### Scenario: 归档成功或失败后配置保持不变

- **WHEN** 受管规格归档使用长路径支持成功、失败或被中断
- **THEN** 用户的持久 Git 配置、系统设置和父进程环境保持原值，调用者 branch、HEAD 和 index 不因规格提交而改变

#### Scenario: 路径支持不扩大授权

- **WHEN** checkout identity、冻结 OID 或待提交路径不满足原授权约束
- **THEN** Runtime 仍拒绝对应操作，不以长路径支持放行越权 checkout 或提交

#### Scenario: 用户检查命令显式调用 Git

- **WHEN** check policy 指定一个包含 Git 的验证命令
- **THEN** 验证仍使用已派发的精确 argv 和环境契约，不因归档适配被隐式添加 Git 参数或环境覆盖

### Requirement: 归档路径失败沿原交付身份恢复

Repoctopus MUST 在路径操作失败时保留原 Run、有效完成事实、已接受验证证据和已存在的关闭或发布 Journal，不签发虚假完成结果。修复实现经现有组合权威精确采纳后，MUST 从公开 Archive 入口继续采用原冻结交付身份并按现有观察与采纳规则处理已发生的副作用，不通过新建 Run、重复审批或重放已确认发布来绕过失败。

#### Scenario: checkout 创建失败后修复并恢复

- **WHEN** 路径失败发生在规格关闭及远端发布之前，且修复后原冻结输入仍有效
- **THEN** 同一 Run 可从公开入口继续，保留原工作包和 Verify 证据，不伪造失败时尚不存在的 Closure 或 Publication Receipt

#### Scenario: 已提交或部分发布后重新进入

- **WHEN** 恢复的 Journal 已保存规格提交或部分远端发布事实
- **THEN** Runtime 先核验并采用精确匹配结果，只执行尚未确认的步骤，不重复创建 commit、业务 MR 或规格 MR

#### Scenario: 底层仍无法处理路径

- **WHEN** 底层工具或文件系统仍拒绝路径，或原冻结输入已经漂移
- **THEN** Runtime 保留失败与已发生的副作用，返回可操作诊断，不报告归档完成、不自动更改用户配置或选择新发布身份

### Requirement: Archive 执行组合与冻结交付来源分离

Runtime MUST 由既有组合兼容性权威决定当前实现能否接续 Archive，并在受保护副作用入口核对已采纳 Run 与实际执行组合一致。冻结 Archive 来源、原审批、Verify Input、Bundle 和 Journal MUST 保留原身份，不得以历史来源摘要要求当前实现完全相同，也不得用未经 Runtime 核验的当前摘要、Host 声明或人工重复审批替代兼容性证明。

#### Scenario: 受保护实现兼容更新后继续原归档

- **WHEN** Archive 已冻结输入，新的 Runtime 或 Delivery 实现精确匹配允许的前驱且状态、配置、authority 和当前 checkpoint 契约兼容
- **THEN** Runtime 记录既有组合采纳事实，保留原规划审批、完成工作包、验证证据、Archive 输入和发布身份，经公开入口继续关闭及发布；不重跑无变化的 Verify 或追加相同审批

#### Scenario: 当前关闭 Work 尚未调用发布端口

- **WHEN** 当前 Work 是规格关闭，但同一已冻结 Archive 还依赖后续受保护 Delivery 发布实现
- **THEN** Runtime 在采纳与副作用前检查这组真实 Archive 执行依赖，不因当前 Work 的 capability 名称与插件 authority 名称不同而漏掉发布实现；不兼容时先阻断

#### Scenario: 执行入口使用伪造或过期组合

- **WHEN** 调用方提交自述的兼容结论、另一 Run 的执行上下文，或已观察组合在副作用前再次改变
- **THEN** Runtime 在任何受管 checkout 写入、commit、push 或 MR 创建前拒绝执行，不覆盖原输入或执行未知结果的盲重试

#### Scenario: 真实交付输入发生漂移

- **WHEN** 规划语义、仓库身份、精确 OID、发布集合、策略或证据实际依赖发生变化
- **THEN** Runtime 继续执行现有依赖校验与恢复规则，不能因实现兼容而忽略漂移或扩大交付授权

#### Scenario: 发布部分完成后兼容接续

- **WHEN** 已有规格关闭、提交、push 或 MR 事实，而兼容更新后重新进入 Archive
- **THEN** Runtime 沿同一 Journal 先观察并采用匹配结果，不重新创建已确认项；结果未知仍保持观察或协调，不由兼容采纳赋予重放权限

### Requirement: Archive 发布使用同一份已核验的发布策略

一次 Archive Work 的业务及规格发布 MUST 使用 Runtime 已与冻结摘要核验的 Workspace Delivery Policy。创建、查找、采纳和核对 MR 的请求 MUST 使用该策略选择的平台 API 地址和凭据引用。Runtime MUST 在执行发布副作用前继续拒绝策略漂移，发布适配器不得以收据或 MR URL 替换已批准的 API 目标。

#### Scenario: Workspace 使用自定义 GitHub API

- **WHEN** 同一个已验证的 Archive 同时发布业务分支和规格分支，且 Workspace 配置了自定义 GitHub API
- **THEN** 业务项与规格项都通过该 API 查询及发布，完整的 Publication Receipt 允许原 Run 完成

#### Scenario: 规格发布失败后继续部分完成的 Archive

- **WHEN** 业务 PR 已创建且规格提交已推送，修复后的 Runtime 经精确前驱校验采纳原 Run
- **THEN** 继续使用原发布策略、Verify 证据、Closure 和 Journal，复用已经完成的动作并完成剩余的规格 PR
- **AND** 终态冷恢复保持同一收据且不再次发布

#### Scenario: 发布策略漂移

- **WHEN** 当前发布策略与 Archive 已冻结的策略摘要不一致
- **THEN** Runtime 在执行发布副作用前拒绝当前策略，保留已接受的归档和发布事实

### Requirement: Archive preflight explains publication scope

Archive preflight SHALL identify the affected repository and failed publication check and give the user the Git facts required to correct the intended route.

#### Scenario: Pending merge request in an accepted publication range

- **WHEN** the source change is approved and its Git range excludes unaccepted external history
- **THEN** Archive can complete after the requested publication actions while the merge request remains pending

#### Scenario: Git publication with manual review

- **WHEN** the approved publication policy selects the Git provider and the deliveries request push
- **THEN** Archive completes after confirming the exact business and archived specification branch OIDs
- **AND** the receipts represent the branch handoff with no merge request identity
- **AND** recovery reobserves the recorded refs before completing and never uses a merge request API
