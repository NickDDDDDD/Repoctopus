---
comet_change: bind-verify-repair-approval-scope
role: technical-design
canonical_spec: openspec
archived-with: 2026-12-15-bind-verify-repair-approval-scope
status: final
---

# 返工审批与实际影响范围一致

## Context

审批前后分别计算影响范围，会让局部返工在创建工作时扩大为全量返工。

## Decisions

同一份失败事实用于审批判断和创建工作。提交前重新核对失败节点、验收项、受影响包和保留证明。多包全部失效时，领域层也检查当前审批与失败身份。

## Risks / Trade-offs

不另建生命周期或存储。领域层校验身份，服务层负责读取与提交，CLI 展示结论。多仓中断时沿用同一运行；事实不足时停止，禁止根据日志推定成功。

## 验证

四包复现范围扩大并检查未获批全量失效。将范围判断和工作创建绑定到同一次观察，提交前复查。验证重复失败、独立审批、局部修复和中断恢复。使用定向回归和安装包场景，沿用现有遥测和发布记录。
