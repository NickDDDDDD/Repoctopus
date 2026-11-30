## ADDED Requirements

### Requirement: 当前规划审批呈现完整材料与澄清依据

Runtime SHALL 为每个 Open 和 Design 审批提供当前快照的全部 Provider 文档。宿主 SHALL 在请求审批的同一条消息逐一展示可打开的文件链接或完整正文、简明摘要和选择，包含每个 delta spec。Design SHALL 对照该 Run 已批准 Open 的内容标出变动及未变文档。

#### Scenario: Design 修改单个 delta 并保留其他材料
- **WHEN** Design 修改一个能力的 delta 并保留另一个
- **THEN** 宿主呈现两份 delta 及另外三类文档，分别指明变化，恢复与精简措辞具有相同要求

#### Scenario: Open 记录已确认问题或零提问依据
- **WHEN** 新的 Open Work 报告成功
- **THEN** Runtime 要求实际确认的问题和答案，或有来源的已查证事实，并在同一审批卡展示；缺失或空结果可在原请求纠正

#### Scenario: 当前文档偏离正在审阅的快照
- **WHEN** Provider 的实际规划内容与请求绑定的摘要不一致
- **THEN** 当前决策不会将该文件当作已审版本，旧请求不能批准变化后的材料
