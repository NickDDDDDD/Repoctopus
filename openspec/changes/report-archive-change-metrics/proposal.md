## Why

团队需要在 Change 交付完成后按使用的 Agent 宿主、交付代码规模和模型用量分析工作流。

## What Changes

- 扩展 Archive 完成的现有 OTLP 记录，附带宿主、代码增删行和可用的 Token 总量。
- 输出可用性，缺失数据保留为未知。

## Capabilities

### Modified Capabilities

- `development-telemetry`：在 Archive 成功后上报 Change 交付指标。

## Impact

影响 Runtime、CLI 宿主契约、Git 统计和遥测字段参考。现有 Archive 与 PR 发布流程保持兼容。
