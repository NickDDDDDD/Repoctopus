# 修复当前开放的 GitHub Issue

## Why

团队在多仓接入、宿主起步与审批交互遇到阻碍，Verify 恢复也可能反复派发工作，且诊断不能稳定解释是哪一类证据失效。

## What Changes

- 采用 #110 已验证的同远端 checkout 选择，合入候选并复验。
- Workspace 中的开发请求默认进入 Repoctopus，用户可明确改用其他方式。向用户展示审批材料、选项含义和后果。
- 将 Build Check 发现与 Plan 漂移区分；Verify 无法取得有效证据时保留原 Work 和检查上下文，实际输入漂移才进入相应的重验。
- 用可复现的多仓条件核对 #105 和 #120 的路径，记录仍待原现场证明的差异。

## Capabilities

### Modified Capabilities

- `multi-repository-probe`：同一 Git 身份的候选 checkout 可见、可选择。
- `project-configuration`：默认 Workspace 路由与显式 checkout 选择接入。
- `change-lifecycle`：审批说明、Build Check 和 Verify 恢复边界。

## Impact

Workspace 初始化、生成的入口和文档、决策视图、Build 与 Verify Runtime、Windows 安装包回归。未公开发布，验证结果供最终交付确认。
