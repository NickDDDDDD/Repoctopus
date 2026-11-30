## ADDED Requirements

### Requirement: Open 预检成品规格并交付可操作的返工信息

Runtime MUST 在请求 Open 人工审批前以只读方式应用当前 delta 及新能力 Purpose 选择规则，使用 Provider 的严格成品规格校验，向宿主提供失败位置和动作，并在 Archive 再次校验真实结果。

#### Scenario: 新能力 Purpose 不合格

- **WHEN** 新能力 Purpose 缺失或被严格成品规格校验拒绝
- **THEN** Open 保持未批准，宿主能定位到 delta 或 proposal 并修订内容

#### Scenario: 任务或工作区需要修复

- **WHEN** 任务不可解析、缺少 Acceptance 或 Requirements、映射错误，或工作区未提交或发布
- **THEN** next 与 status 给出当前返工的原因、位置和动作，旧工作与批准不能被重放

#### Scenario: 临时观测错误

- **WHEN** Provider 或远端临时不可读
- **THEN** Runtime 要求重新观测同一份已提交工作，不生成新的宿主任务
