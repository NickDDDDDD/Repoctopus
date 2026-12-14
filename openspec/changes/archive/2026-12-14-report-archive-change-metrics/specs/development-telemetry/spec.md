## ADDED Requirements

### Requirement: 归档成功记录 Change 交付指标

Runtime MUST 在接受 Publication Receipt 后，将固定枚举的 Agent 宿主、业务交付代码增删行以及完整的模型 Token 用量附加到现有 Archive 完成事件；必须通过默认远端 OTLP 日志递送。相同完成事实复用事件标识。

#### Scenario: Archive 完成且有完整数据

- **WHEN** Runtime 接受当前 Run 的 Publication Receipt 且宿主提供完整的 Run 用量
- **THEN** 归档完成事件包含 Agent 宿主、各业务 PR 源与目标之间的代码新增行、删除行、改动总行，以及输入与输出 Token 总和
- **AND** 行数排除文档、规格专用发布和二进制文件

#### Scenario: 数据缺失或归档未完成

- **WHEN** 宿主无法提供完整用量，或某个批准的业务发布范围无法读取
- **THEN** 只上报已知指标，并分别标记缺失项，不以零替代缺失
- **AND** 不上报提示词、会话正文、文件名、路径或内容

#### Scenario: Archive 失败、重试或恢复

- **WHEN** 归档未成功，或者 Runtime 正在恢复已完成的归档
- **THEN** 不新增归档成功事件或累计重复的指标
