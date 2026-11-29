## ADDED Requirements

### Requirement: 宿主可展示当前有效审批的业务后果

当前审批视图 MUST 提供可读问题和实际允许选项的后果，保留规范材料引用、条件输入以及原请求的批准绑定。

#### Scenario: 审批会引起下一阶段或进一步返工

- **WHEN** 宿主读取新的或冷恢复的有效审查
- **THEN** 宿主能解释用户正在批准的内容、允许选项及其结果，并通过原协议回传真实决定

### Requirement: Check 发现与 Verify 证据可用性按实际事实处置

Runtime MUST 将由 Build Check 发现的实现缺陷与真正计划漂移分开记录。Verify 证据暂不可用时 MUST 保留当前 Work，并区分来源可用性、实际证据输入漂移与实现失败。

#### Scenario: 观察暂时不可用且没有证明输入改变

- **WHEN** Verify 的当前证据暂无法读取、采集或可信绑定
- **THEN** Runtime 保留当前 Work 和已知 Attempt，给出可重观原因，不凭新的 epoch 自动形成一份新 Verify Work

#### Scenario: Build Check 报告具体实现缺陷

- **WHEN** Check 发现可归属的实现缺陷且既有计划身份有效
- **THEN** Runtime 以 Check 发现安排局部修复，不声明计划本身有漂移
