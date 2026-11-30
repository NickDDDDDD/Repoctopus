# desktop-observability-dashboard Specification

## Purpose
定义 Repoctopus 桌面观测应用如何接收标准 OTLP、实时呈现当前 change 的可信工作状态，并在本地中断、重复投递和窗口生命周期变化时保持可恢复且不影响团队遥测。

## Requirements

### Requirement: Windows 开发 Run 自动激活单实例桌面应用

Repoctopus MUST 在受支持的 Windows 环境创建或恢复开发 Change Run 并取得权威 Workspace、change 与 Run 身份后，由 Runtime 的生产用例启动或激活一个桌面应用实例并交付该上下文；源码自举和已安装产品的正常路径不得要求用户手工配置可执行文件，同一用户会话不得因并发 Run 启动重复 Electron Shell、有效 Desktop Host 或接收器。桌面激活失败不得改变 Change Run 的权威结果，但 MUST 返回明确诊断并形成有界观测事实。

#### Scenario: 首个开发 Run 启动

- **WHEN** 受支持的 Windows 用户会话中没有运行桌面应用且开发 Change Run 开始
- **THEN** Runtime 通过当前安装或源码 Product Root 的受控入口启动桌面应用，显示该 Run 所属 change，并返回 started 诊断

#### Scenario: 第二个 change 开始运行

- **WHEN** 桌面应用已经运行、receiver discovery 通过同用户与进程身份校验，且另一个开发 Change Run 开始
- **THEN** 操作系统接受单实例转交请求并返回 activated 诊断，既有 Shell 把新的 Workspace、change 与 Run 上下文交给当前 Desktop Host 并聚焦该 change，且不创建第二个有效 Host 或接收器

#### Scenario: 启动结果不冒充界面就绪

- **WHEN** Launcher 返回 started 或 activated
- **THEN** 该结果只证明请求前的安全 discovery 分类和操作系统已接受请求，不得被解释为 Renderer 已绘制、窗口已聚焦或 Desktop Host 已 ready

#### Scenario: 源码自举启动

- **WHEN** 维护者已用标准构建命令生成当前 Product Root 的 CLI 与 Desktop artifact 后启动 Repoctopus 自身 Change Run
- **THEN** Launcher 自动解析固定 Electron 与桌面入口，无需 `REPOCTOPUS_DESKTOP_EXECUTABLE` 或本机绝对路径配置

#### Scenario: Windows 桌面入口不可用

- **WHEN** 安装协议、显式覆盖和源码启动目标均不可用或操作系统拒绝启动请求
- **THEN** Change Run 仍成功创建或恢复，调用方收到不含路径和命令正文的 unavailable warning，远端 OTLP 投递继续运行

#### Scenario: 安装产品使用标准应用定位

- **WHEN** Launcher 选择已安装产品目标
- **THEN** 它只通过绝对 `SystemRoot\System32\reg.exe` 读取当前安装 scope 的 `App Paths\Repoctopus.exe`，校验绝对路径、basename、文件可访问性和协议 handler 后，以独立 URI 参数直接启动产品；拒绝裸 executable、当前目录、PATH、Explorer、handler 命令解析和 shell wrapper

#### Scenario: 安装验收覆盖冷启动和第二实例

- **WHEN** Windows 安装 E2E 通过 Launcher 的安装态发现交付两个不同的 `repoctopus://` Change Run 上下文
- **THEN** 安装器真实登记的 `App Paths` executable 先通过冷启动 `argv` 接收首个上下文，再通过 Electron `second-instance` 把第二个上下文交给既有 Shell；协议 handler 与 App Paths 均被检查，且只存在一个有效 Host/Receiver

#### Scenario: 公共 CLI 在无 handler 时继续

- **WHEN** 进程级 public CLI 在没有源码 Desktop artifact、显式覆盖、已安装 `App Paths` 或协议 handler 的隔离环境创建 Change Run
- **THEN** CLI 返回 `desktop.activation.unavailable`，权威 Run 仍被持久化且远端 OTLP 继续接收同一 Run 的观测事实

#### Scenario: 未正式支持的平台启动 Run

- **WHEN** 用户在未正式支持的平台开始开发 Change Run
- **THEN** Runtime 保持可用并返回明确的 unsupported warning，不尝试启动桌面进程且不把该平台报告为受支持

### Requirement: 桌面接收器接纳标准 OTLP 上报

桌面应用 MUST 通过仅绑定本机回环地址的 OTLP/HTTP 接口接收 Trace、Log 和 Metric，并验证请求协议、体积与本机会话凭据；格式错误或未授权请求不得改变桌面投影。

#### Scenario: 接收合法 OTLP 批次

- **WHEN** Repoctopus 使用有效会话凭据向本机接收器上报合法 OTLP Trace、Log 或 Metric
- **THEN** 接收器确认该批次并把其中允许的观测记录交给状态投影

#### Scenario: 本机其他进程发送未授权请求

- **WHEN** 回环地址上的请求没有有效会话凭据
- **THEN** 接收器拒绝请求且不暴露既有 change、Run 或遥测内容

#### Scenario: 接收器未运行

- **WHEN** Runtime 无法连接桌面接收器
- **THEN** 开发 Run 与其他 OTLP 目的地继续工作且本地目的地保留可重试状态

### Requirement: 桌面状态只由接收到的观测数据投影

桌面应用 MUST 从接收到的 OTLP 观测记录投影 Workspace、change、Run、阶段、执行主体、任务进度、验证、阻塞和下一步动作；不得通过扫描 OpenSpec、Git、领域 Store 或查询 SigNoZ 补造状态，缺失信息必须显示为未知或尚未上报。

#### Scenario: 当前 change 具有完整状态事件

- **WHEN** 接收器收到可关联的 change、Run、阶段、任务、验证和阻塞观测记录
- **THEN** 桌面应用按稳定身份显示当前状态、最近更新时间和下一步动作

#### Scenario: Agent 或下一步动作未上报

- **WHEN** 当前 Run 的 OTLP 记录没有可信的执行主体或下一步动作
- **THEN** 桌面应用标记对应字段尚未上报且不从本地文件或其他字段推断

#### Scenario: 同时运行多个 change

- **WHEN** 接收器收到多个 Workspace 或 change 的活动 Run
- **THEN** 用户可以在保持当前查看上下文的同时选择其他 change，新的上报不得无条件抢占当前视图

### Requirement: 主视图呈现完整五阶段与 Build 子动作

桌面应用 MUST 以 `Open → Design → Build → Verify → Archive` 五阶段作为当前 Change 的主体导航，清楚区分当前阶段和它的已观察状态。阶段详情 MUST 保留进入时间、尝试及可信可用的持续时间。处于 Build 时 MUST 能查看 `Configure → Plan → Plan Evidence → Execute → Check`，以及当前 Work、Task、attempt、Host、Validator、Runtime continuation 和最近活动。其他阶段默认折叠 Build 历史。

#### Scenario: Change 正在 Build Execute

- **WHEN** 投影收到已完成 Open/Design、已完成 Build Configure/Plan/Plan Evidence 和当前 Execute Work 的权威事实
- **THEN** 主视图标识 Build 为当前阶段和 Execute 为当前动作，并能从详情查看当前 Task、Work attempt、Host、Validator 和 Runtime continuation

#### Scenario: Verify 发现问题并返回 Build Plan

- **WHEN** 投影收到 Verify finding、受影响 Plan Evidence 失效和 Runtime 选择返回 Build Plan 的权威事实
- **THEN** 主视图标识当前 Build 返工和回退的来源与去向，保留已观察的 Verify 尝试、有界 finding 类别和仍有效的完成事实

#### Scenario: Build 子动作尚未上报

- **WHEN** 当前 Run 只上报 Build 阶段而没有可信的 Build action
- **THEN** 主视图显示当前处于 Build 且子动作尚无可信观测

### Requirement: 当前 Work 显示 Skill 装填与消费状态

桌面应用 MUST 按 Action、内置 augmentation、team guidance 和 augmentation replacement 角色列出当前或所选 Work 的 Skill，并分别显示 resolved、delivered、consumed、验证失败或未上报。界面 MUST 将 consumed 描述为 Host 声明并经 Runtime 校验的内容消费证明，不得描述为 Agent 内部思考或方法执行证据。

#### Scenario: Design Work 装填两个 Skill

- **WHEN** Runtime 为 Design Work 上报 Action、`codebase-design` 和一个团队 guidance 的完整链路
- **THEN** Dashboard 按角色和冻结顺序展示三个 Skill，以及各自 resolved、delivered 和 consumed 状态

#### Scenario: Skill 只完成交付

- **WHEN** Dashboard 已收到 Skill resolved 与 delivered，但尚未收到该 Work 的 consumed
- **THEN** Skill 显示为已交付、消费尚未上报，不得提前显示已使用或方法已验证

#### Scenario: Skill 消费证明被 Runtime 拒绝

- **WHEN** Host 声明的 Skill layer 与当前 Work packet 不匹配且 Runtime 拒绝 Outcome
- **THEN** Dashboard 显示消费校验失败及有界原因类别，不把该 Skill 或 Work 表示为成功完成

#### Scenario: replacement 覆盖内置 slot

- **WHEN** 当前有效组合为显式 slot 选择了团队 replacement
- **THEN** Dashboard 展示 slot、团队来源与 replacement 身份，并把未采用的内置默认项表示为被替换而不是执行失败

### Requirement: Dashboard 区分四类可解释健康状态

桌面应用 MUST 分别呈现流转健康、执行健康、质量健康和遥测健康，并允许用户从异常状态定位到相应阶段、Work、Evidence 或目的地诊断；不得用一个无解释总分替代具体原因。

#### Scenario: Workflow 正常但远端遥测积压

- **WHEN** Change 正常推进、本地目的地健康而远端目的地 backlog 持续增长
- **THEN** 流转、执行与质量保持各自状态，遥测健康显示远端积压数量、最老年龄和最近失败类别

#### Scenario: Verify 反复返回 Build

- **WHEN** 同一 Change 多次因验证 finding 从 Verify 返回 Build
- **THEN** 质量健康显示返工次数和有界验证失败类别，并可进入对应 Evidence 和阶段时间线

#### Scenario: Work 长时间没有 Outcome

- **WHEN** 当前 Work 已交付给 Host 但超过配置阈值仍没有 Outcome 或 Human Decision
- **THEN** 执行健康显示停滞时长、Host 与 Work attempt，流转健康不得错误报告阶段失败

### Requirement: 接收驱动桌面实时更新

桌面应用 MUST 在接受观测记录后主动向可见界面发送有序增量，并在界面重新连接时先提供一致快照再继续增量；界面不得通过周期轮询本地或远端后端维持实时状态。

#### Scenario: 当前阶段发生变化

- **WHEN** 接收器接受到当前 change 的后续阶段事件
- **THEN** 已打开界面无需用户刷新或等待轮询周期即可收到有序更新

#### Scenario: 界面进程重新加载

- **WHEN** Desktop Host 仍在运行但 Renderer 重新加载或窗口重新打开
- **THEN** 界面先得到同一投影版本的一致快照，再从后续序列继续接收增量

### Requirement: 重放和重复投递收敛为一致投影

桌面应用 MUST 使用稳定事件身份和投影序列处理至少一次投递，在启动、恢复或本地目的地追平时收敛重复记录，并明确显示正在追平、数据新鲜或检测到缺口的状态。

#### Scenario: Dashboard 晚于 Run 启动

- **WHEN** 本地目的地已经积压观测 envelope 且桌面接收器随后可用
- **THEN** 投递器重放未确认 envelope，桌面应用显示追平状态并在完成后转为实时状态

#### Scenario: 确认响应丢失导致重复发送

- **WHEN** 同一稳定事件身份的观测记录被再次投递
- **THEN** 桌面投影不重复增加任务、进度或失败次数

#### Scenario: 投影检测到序列缺口

- **WHEN** 桌面应用无法证明已连续接收当前投影所需的记录
- **THEN** 界面标记数据不完整或过期且不把当前状态表示为精确实时状态

### Requirement: 用户可以选择窗口关闭行为

桌面应用 MUST 提供直接退出、最小化到系统托盘和每次询问三种关闭偏好，并把选择保存为用户级设置；托盘菜单中的完全退出动作必须终止 Electron Shell 与 Desktop Host，本地接收停止不得影响远端遥测。

#### Scenario: 用户选择最小化到托盘

- **WHEN** 关闭偏好为最小化到系统托盘且用户关闭最后一个窗口
- **THEN** 窗口隐藏而桌面接收器继续运行，用户可以从托盘重新打开窗口

#### Scenario: 用户选择直接退出

- **WHEN** 关闭偏好为直接退出且用户关闭最后一个窗口
- **THEN** Electron Shell、Desktop Host 与本地接收器退出，其他遥测目的地和开发 Run 不受影响

#### Scenario: 用户尚未保存偏好

- **WHEN** 关闭偏好为每次询问或尚未选择且用户关闭最后一个窗口
- **THEN** 应用提供本次关闭选择并允许用户保存后续默认值

#### Scenario: 用户从托盘完全退出

- **WHEN** 用户选择托盘中的完全退出动作
- **THEN** 应用终止窗口、接收器与托盘进程而不受窗口关闭偏好影响

### Requirement: 桌面界面保持最小权限边界

桌面应用 MUST 隔离具有本机能力的 Electron Main、承载产品服务的 Desktop Host 与展示界面，只通过经校验的私有 IPC 和 Preload 向界面公开版本化只读投影与有界用户动作；普通遥测属性的脱敏规则同样适用于本地投影、诊断和系统通知。

#### Scenario: 界面请求未声明的本机能力

- **WHEN** 展示界面尝试访问未在桌面契约中声明的文件、进程或系统接口
- **THEN** 请求被拒绝且不扩大界面权限

#### Scenario: 遥测事件包含受限内容

- **WHEN** 接收批次包含不在允许列表中的命令输出、凭据、绝对路径或 Artifact 正文
- **THEN** 桌面投影和系统通知不显示或持久化该内容

### Requirement: 首个发布只承诺 Windows x64 支持

桌面应用首个正式发布 MUST 验证 Windows 10/11 x64 的安装、启动、单实例、系统托盘、完全退出和本地 OTLP 接收；平台中立代码不得被描述为其他平台已经获得正式支持。

#### Scenario: Windows x64 发布验收

- **WHEN** 项目生成首个桌面发布候选
- **THEN** 候选在 Windows x64 完成安装与桌面生命周期端到端验证后才标记为受支持

#### Scenario: 其他平台构建实验

- **WHEN** macOS、Linux 或 Windows ARM64 能够编译或启动平台中立代码
- **THEN** 项目仍把该结果标记为实验性且不纳入本 change 的发布承诺

### Requirement: 人工等待只展示当前有效语义决定

桌面应用 MUST 从标准 OTLP 投影当前有效 Human Decision，并展示 phase、decision kind、有界 reason、创建时间和其绑定的 Strategy/Plan revision；实际 composition compatibility 作为独立状态展示，不得伪装成人工决定输入。相同 semantic digest 的重试、恢复或返工不得产生重复待处理卡片。界面 MUST 区分真正需要用户选择、Runtime 正在自动重验 ExecutionBinding/composition，以及历史已复用/失效决定。

#### Scenario: Build Configure 重验 checkout

- **WHEN** 当前 Strategy 已批准而 Runtime 正在验证新的 ExecutionBinding
- **THEN** Dashboard 显示自动验证状态和受影响 Work，不显示“请再次批准 Build Configuration”

#### Scenario: 相同摘要重复投递

- **WHEN** receiver 因 OTLP 重试收到同一 decision created/reused 事实
- **THEN** 投影收敛为一张当前卡片并保留历史事件，不增加待处理数量

### Requirement: 首屏说明当前工作和开发者的下一步

桌面应用 MUST 使用收到的同一 Run 的阶段、生命周期、等待、恢复和观测新鲜度解释当前状态与下一步。审批、执行、外部等待、阻塞、返工、终态和不完整数据 MUST 有可区分的文案及适用的操作指引。缺少证据的进度、审批主体、发布结果和详情保持未知。

#### Scenario: 通过现有宿主审核设计

- **WHEN** 当前 Run 在 Design 有权威的待处理审批请求
- **THEN** 首屏说明需要审核的内容及批准后的步骤，提供复制给 Agent 的定位信息，保留现有宿主的审批入口与 Runtime 校验

#### Scenario: 同一 Run 批准后进入 Build

- **WHEN** Runtime 接受原请求中的用户决定并上报新的 Build 事实
- **THEN** 界面即时更新当前阶段和工作提示，已结束的审批入口从首屏移除

#### Scenario: 当前 Run 执行中

- **WHEN** 投影收到当前 Work 或已批准的策略和进度事实
- **THEN** 首屏展示已经证实的工作与策略。工作包总数与完成数都有依据时展示数量进度，当前 Skill 摘要可展开查看来源与消费证明

#### Scenario: 归档或恢复仍在等待外部结果

- **WHEN** Work 已完成但 Runtime 正在等待外部确认、核对发布结果、或仍未接受 Run 终态
- **THEN** 界面说明当前等待与后续路径，仅在 Runtime 上报终态后显示 Run 完成

#### Scenario: 观测存在缺口或过期

- **WHEN** 当前 Run 的本地观测无法确认完整性或时效
- **THEN** 界面说明最后确认的阶段和时间，待处理决定引导宿主核对当前请求，历史状态不能冒充当前已确认状态

#### Scenario: 同一 Change 有多条 Run

- **WHEN** 多条活动或历史 Run 使用相同的 Change ID
- **THEN** 用户可区分和切换这些 Run，新观测到达时保留用户的有效选择

### Requirement: 工作台同时展示多条 Run

桌面应用 MUST 用自适应宫格同时展示收到的活动 Run，并以 Workspace、Change、Run 三者区分身份。每张卡 MUST 展示当前阶段、当前工作、已知的执行配置和可信的工作包进度。界面 MUST 保留历史 Run 的入口和现有五阶段及诊断详情。

#### Scenario: 多个 Workspace 的 Run 同时可见

- **WHEN** Receiver 收到多个 Workspace 或同一 Change 的多个 Run
- **THEN** 工作台为每个活动 Run 提供独立的卡片，按窗口宽度减少列数，并能区分同名 Change 的不同 Run

#### Scenario: 放大和返回

- **WHEN** 用户激活卡片名称或展开按钮
- **THEN** 同一窗口展示该 Run 的五阶段、整行当前工作、子 Agent 列表和可展开的运行与诊断详情
- **AND** 用户通过返回入口或 Escape 回到原宫格位置与有效的键盘焦点

#### Scenario: 状态更新时保留查看上下文

- **WHEN** IPC 推送同一 Run 的新状态或另一条 Run 的活动
- **THEN** 用户正在查看的 Run 随观测更新且身份保持不变，其他卡片的更新不会抢走查看和键盘焦点

### Requirement: 卡片通过视觉层级提示人机交接

桌面应用 MUST 结合颜色、文字与形状区分当前需要人工决定、Agent 执行、等待外部结果、受阻和状态未确认。只在 Runtime 投影存在当前有效决定时提供对应宿主交接指引。

#### Scenario: 并行 Run 各自等待

- **WHEN** 一条 Run 等待有效的人工决定，而另一条 Run 正在执行或等待外部结果
- **THEN** 工作台突出前者并显示其对应审阅内容和宿主交接方式，后者仍展示自己的状态
- **AND** 决定解决、失效或无法确认时撤下原决定提示，按当前观测解释状态

### Requirement: 多 Agent Run 展示可信的子 Agent 活动

桌面应用 MUST 使用同一 Run 的受管委派观测展示子 Agent 与当前 Work 的关系。已知人数、任务、仓库、状态和进展 MUST 对应真实事实。数据缺失或过期时 MUST 表示未知或最后观测状态。

#### Scenario: 多位子 Agent 同时执行

- **WHEN** 当前 Work 的受管委派观测确认有多位活跃子 Agent
- **THEN** Run 卡片显示人数与可交互的子 Agent 摘要，鼠标、触摸和键盘均可查看每位的任务、仓库和已知进展
- **AND** 放大后直接展示各位子 Agent，按窗口宽度自动换行

#### Scenario: 委派已结束或父工作被替换

- **WHEN** 子 Agent 的结果已确认、父工作结束或替换，或者观测连续性无法确认
- **THEN** 桌面更新状态和即时人数，保留可证实的历史，且不把历史委派显示为当前执行

#### Scenario: 未报告活动或使用自主执行

- **WHEN** Runtime 只确认了多 Agent 策略，尚无当前委派事实，或者当前策略为自主执行
- **THEN** 界面按实际情况显示未知状态或主 Agent 工作，不推算子 Agent 数量、任务、仓库或进度

### Requirement: 运行详情支持一键复制当前 Run 的诊断摘要

桌面应用 MUST 在选中 Run 的「运行与诊断详情」中提供可通过鼠标和键盘激活的复制操作。操作 MUST 将该 Run 的有界 Markdown 写入本地剪贴板，并反馈结果。应用 MUST 提供与该次复制一致的可预览文本；写入失败时 MUST 允许手动选取该文本。操作 SHALL NOT 上传数据、打开 GitHub、创建 Issue 或推进 Run。

#### Scenario: 从多个并行 Run 中复制一条 Run

- **WHEN** 用户放大一条 Run，打开「运行与诊断详情」并激活「复制诊断摘要」
- **THEN** 剪贴板包含可直接粘贴的 Markdown，只包含当前 Workspace、Change、Run 三元身份下的安全事实
- **AND** 界面显示成功反馈；用户切换 Run 后原摘要和反馈不串入新详情

#### Scenario: 本地剪贴板不可用

- **WHEN** 生成摘要成功但写入剪贴板失败
- **THEN** 界面显示所生成的可选文本和手动复制提示

### Requirement: 诊断摘要使用有界且可追溯的观测事实

桌面应用 MUST 根据与当前 Run 关联的 Runtime 观测生成诊断摘要，包括可确认的执行版本、阶段与状态、当前工作、已批准策略、最新阻塞或等待、相关的首个已知异常和有界的近期变化。已有 Verify 观测时 MUST 区分 Attempt、Gate 与证据可用状态。关联身份 MUST 以报告内代号表达。摘要 SHALL NOT 包含凭据、路径、远端与仓库名称、环境变量值、输入正文、任意诊断正文、命令行及其输出。

#### Scenario: 一次异常后又发生多轮回退

- **WHEN** 当前 Run 有已接收的 Verify 异常，随后多轮返工及重新验证，其中近期窗口不再包含初始异常
- **THEN** 摘要包含已保留的相关首条异常和有界的近期回退，并提供可判断关联的阶段、原因代码和证据代号

#### Scenario: 当前或历史观测不完整

- **WHEN** 运行版本、早期事件或证据由于旧包、日志缺口或压缩前未接收而无法确认
- **THEN** 摘要保留可证实的事实并点明缺失或过期的范围，不从其他 Run 或产品自身版本推断

#### Scenario: 观测或本地环境带有敏感字段

- **WHEN** Runtime 事实关联本地绝对路径、凭据、私有地址、文件内容或任意诊断文字
- **THEN** Markdown 仍只含允许字段和报告内代号，生成及复制不扩大团队遥测的事件或内容
