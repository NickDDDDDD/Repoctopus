---
comet_change: verify-each-accepted-behavior
role: technical-design
canonical_spec: openspec
archived-with: 2026-12-15-verify-each-accepted-behavior
status: final
---

# 按批准的行为逐项验收

## Context

仅依赖整体检查结论会混淆验收完整性和失败归属。

## Decisions

以 OpenSpec 验收标识为唯一清单。验证候选身份、完整覆盖和证据来源。区分包级标准审查与最终集成审查。无法定位的全局失败阻断交付并保留已完成包。

## Risks / Trade-offs

不另建生命周期或存储。领域层校验身份，服务层负责读取与提交，CLI 展示结论。多仓中断时沿用同一运行；事实不足时停止，禁止根据日志推定成功。

## 验证

验证条目身份、唯一性和依据及候选绑定。区分包级审查和最终集成审查，保留完整验收轨迹。回归全局失败、局部返工与过期证据。使用定向回归和安装包场景，沿用现有遥测和发布记录。
