# Proposal

## Why

GitHub Issue 经常只有「卡住了」或最后一次回退，维护者不知道用户运行的版本、看到的阶段以及最早哪条证据失败。桌面已经按 Run 展示运行与诊断详情，用户需要从这里直接取到一份可粘贴的摘要。

## What Changes

- 在选中 Run 的「运行与诊断详情」中增加「复制诊断摘要」。一次操作复制 Markdown，可在同一区域展开查看实际内容，也可在剪贴板失败时手动复制。
- 摘要整理可证实的运行版本、阶段与状态、当前 Work、已批准的执行配置、主要等待或失败原因、相关的首个已知异常和最近的阶段变化。Verify 失败时附可用的 Gate、Attempt 与证据缺失类别。
- 摘要只包含选中 Run 的诊断事实，关联标识用报告内代号。缺失、过期或被保留上限裁剪的记录明确标注。
- 用户可以将文本粘贴到任意支持渠道。按钮只操作本地剪贴板，不打开 GitHub、不创建 Issue、不上传原始日志。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `desktop-observability-dashboard`：为单条 Run 提供本地、可复制的诊断摘要，保留定位异常所需的上下文及数据覆盖信息。

## Impact

影响 Desktop 的 Run 详情、本地诊断投影和桌面指南。沿用 Runtime 观测及标准 OTLP，远端 SigNoz 的默认事件和统计口径保持原样。本次覆盖生成与复制，第三方依赖沿用现有版本。
