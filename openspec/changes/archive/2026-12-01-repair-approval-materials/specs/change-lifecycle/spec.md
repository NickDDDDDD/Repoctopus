## ADDED Requirements

### Requirement: 当前规划审批呈现完整材料与澄清依据

Runtime SHALL 为每个 Open 和 Design 审批提供当前快照的全部 Provider 文档。宿主 SHALL 在请求审批的同一条消息逐一展示可打开的文件链接或完整正文、简明摘要和选择，包含每个 delta spec。Design SHALL 对照该 Run 已批准 Open 的内容标出变动及未变文档。

#### Scenario: Design 修改单个 delta 并保留其他材料
- **WHEN** Design 修改一个能力的 delta 并保留另一个
- **THEN** 宿主呈现两份 delta 及另外三类文档，分别指明变化，恢复与精简措辞具有相同要求

#### Scenario: Open 记录已确认问题或零提问依据
- **WHEN** 新的 Open Work 报告成功
- **THEN** Runtime 要求实际确认的问题和答案，或有来源的已查证事实，并在同一审批卡展示；缺失或空结果可在原请求纠正

#### Scenario: CodeArts 的第一次规划审批即可审阅
- **WHEN** 由 CodeArts 实际执行的 Open 或 Design Work 进入本次待审门
- **THEN** Run 在写入待审状态后、返回审批动作前打开所有当前原文，同一请求的并发推进和恢复不会重复启动，无法确认已打开时保留请求并提供手动呈现或终端全文

#### Scenario: 原生宿主无文件回传真实批准与隔离
- **WHEN** 当前请求的审批选择和必要的工作区隔离均已由用户明确选定
- **THEN** 宿主可以执行 Runtime 针对该组合提供的命令并填入真实回复引用，通过同一审批权威继续原 Run，未填写回复引用或身份过期时保持原审批约束

#### Scenario: 当前文档偏离正在审阅的快照
- **WHEN** Provider 的实际规划内容与请求绑定的摘要不一致
- **THEN** 当前决策不会将该文件当作已审版本，旧请求不能批准变化后的材料

#### Scenario: 外部宿主提交错误的 Skill 消费证明
- **WHEN** 当前宿主在成功结果中误交全部上下文层的摘要
- **THEN** Runtime 在公共收据和同一 Run 的后续操作中列出缺少及多交的层，指向当前 invocation 的内容读取与纠正提交，宿主仅在实际验收后报告成功
- **AND** 纠正使用同一份 packet 和新 submission ID，保留实际澄清结果与已消费的 Skill，旧 attempt 不能据此继续操作

#### Scenario: 同一 Run 并发进入 Open 审批
- **WHEN** 两个 next 同时恢复已验证 Open，另一写者在恢复探测期间完成或替换事务日志
- **THEN** Runtime 在事务锁内读取最新日志并核验其内容，两次调用均能观察到同一待审请求

#### Scenario: CodeArts 原生提问省略文件链接
- **WHEN** 已确认由 CodeArts 执行的 Open 或 Design 进入人审
- **THEN** 普通查询返回同一条可直接转发的审批消息与原文链接；独立呈现命令在正确工作区打开每份真实 Provider 文件并记录该请求和文件摘要
- **AND** 新的批准或本地隔离选择须有本 Run 当前材料的实际呈现和真实答复，重复查询及已成功的呈现不会再次打开文件；真实交互终端可以在选择前显示校验过的全文
