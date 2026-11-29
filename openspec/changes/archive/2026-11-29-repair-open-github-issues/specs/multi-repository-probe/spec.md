## ADDED Requirements

### Requirement: 重复 Git 身份的 checkout 候选可见

多仓探测 MUST 保留同一 Git 身份的不同可用 checkout 供用户选择，SHALL NOT 因身份重复静默剔除所有候选。

#### Scenario: 同一个远端有多个 checkout

- **WHEN** 扫描发现不同本地目录指向同一远端
- **THEN** 探测显示该身份的目录选项，并要求选择有效 checkout 或排除这一组
