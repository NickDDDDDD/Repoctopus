## ADDED Requirements

### Requirement: Open 预检成品规格并交付可操作的返工信息

Runtime MUST 在请求 Open 人工审批前以只读方式应用当前 delta 及新能力 Purpose 选择规则，使用 Provider 的严格成品规格校验，向宿主提供失败位置和动作，并在 Archive 再次校验真实结果。

#### Scenario: 新能力 Purpose 不合格

- **WHEN** 新能力 Purpose 缺失或被严格成品规格校验拒绝
- **THEN** Open 保持未批准，宿主能定位到 delta 或 proposal 并修订内容

#### Scenario: 任务或工作区需要修复

- **WHEN** 任务不可解析、缺少 Acceptance 或 Requirements、映射错误，或工作区未提交或发布
- **THEN** next 与 status 给出当前返工的原因、位置和动作，旧工作与批准不能被重放

#### Scenario: Open 修复未改变已证实的严格校验证据

- **WHEN** Host 已领取针对严格校验失败的 Open 修复 Work，提交成功候选时相同工件与 Provider 校验证据仍不合格
- **THEN** Runtime 保留同一个 Run、Work、epoch 和可写 invocation，用现有 correction 状态返回具名问题及严格校验命令。Host 能在原授权下修文件并用新 submission ID 重交。证据变化后重新评估，校验通过后才请求 Open 审批。临时不可读时保留待验候选并重新观测。

#### Scenario: Design 成果已接受但规划工作区尚未准备审批

- **WHEN** Design Work 成果已接受，工作区有未提交的规划文件、尚未推送的提交或检出了错误分支
- **THEN** Runtime 在同一 Run 的 next、status 与 resume 提供具体 Git 状态及操作，保留已接受的 Design 成果和 Open 决定；恢复后 next 可请求独立 Design 审批

#### Scenario: 临时观测错误

- **WHEN** Provider 或远端临时不可读
- **THEN** Runtime 要求重新观测同一份已提交工作，不生成新的宿主任务
