# 开放 Issue 批次验证

本次实现、复现方法、候选包身份和现场限制见[实包验证报告](../../../verification/repair-open-github-issues/verification-report.md)。

- 同远端多 checkout 能显式选择、排除和写入，已登记选项继续有效。Windows 完整接入回归通过。
- 原生 Codex 普通开发需求进入 Open Work，只读新会话未新建 Run。决策接口与终端展示了实际审批选项的含义和后果。
- 官方 v0.1.4 已复现证据读取失败引起的 Verify 重派。固定候选在相同五仓场景保留原 Work、Attempt 和计划，恢复原证据后通过 Gate 并进入 Archive。
- 独立审查未发现剩余代码阻断项。#105/#120 所报告的原现场仍待原始轨迹确认。
- Comet Build 已通过。完整集成验证使用本次 Verify Guard 绑定的 npm.cmd run verify 收据。
