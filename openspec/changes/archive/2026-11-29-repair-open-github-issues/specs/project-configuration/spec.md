## ADDED Requirements

### Requirement: 多仓接入绑定用户选择的 checkout

获批接入 MUST 使用已选择且复核通过的 checkout。已有映射仍有效时 MUST 保留原映射。

#### Scenario: 选中目录发生变化

- **WHEN** 所选 checkout 的 Git 根或远端身份在审批后已发生变化
- **THEN** 接入拒绝写入受影响的候选

### Requirement: Workspace 内的开发请求默认进入工作流

获批 Workspace 的 Agent 入口 MUST 在普通开发请求中引导 Agent 使用 Repoctopus。该引导 MUST 保留用户显式选择、只读咨询和当前 Run 的审批边界。

#### Scenario: 用户直接提出修复需求

- **WHEN** 用户在已接入 Workspace 中提出需要变更项目的任务
- **THEN** Agent 加载 Repoctopus 入口并按已知 Run 身份恢复，或通过正常的 Open 启动新 Change
