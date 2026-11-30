# Proposal

## Why

v0.1.6 复现中，CSV 修复的 Design 审批消息没有任何文件链接。运费和库存的审批也漏掉材料。审批者需要在作决定的那条消息中直接检查当前版本。

## What Changes

- Open 与 Design 展开 Provider 的 proposal、每份 delta spec、design 和 tasks，附正文摘要。Design 逐文件说明与已批准 Open 的差异。
- Open 将实际确认的业务问答或支持零提问的已查证事实交给审批者，并继续单独取得审批。
- 宿主无论回复长短都呈现完整材料与决策，保留当前 Run 的独立隔离和重试边界。

## Capabilities

### Modified Capabilities

- `change-lifecycle`：Open 和 Design 的审批展示与澄清证据。

## Impact

涉及托管工作结果、OpenSpec Provider、决策视图、宿主技能和验收。保留四种规划文档及现有共享审批身份。
