# Comet Design Handoff

- Change: bind-verify-repair-approval-scope
- Phase: design
- Mode: compact
- Context hash: 3de2aeb648d1ccb496f626ff0d6271395540aadd0a01002e4c71863dd4e4384f

Generated-by: comet-handoff.sh
Task hash policy: task-content-v1. Read tasks.md for live completion; excerpts are design-time context.

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/bind-verify-repair-approval-scope/proposal.md

- Source: openspec/changes/bind-verify-repair-approval-scope/proposal.md
- Lines: 1-13
- SHA256: 67a533c733c17fd8931d92f404be755ce8cac48a886d047516eec23f199a4793

```md
# 返工审批与实际影响范围一致

## Why

审批前后分别计算影响范围，会让局部返工在创建工作时扩大为全量返工。

## What Changes

同一份失败事实用于审批判断和创建工作。提交前重新核对失败节点、验收项、受影响包和保留证明。多包全部失效时，领域层也检查当前审批与失败身份。

## Impact

仅调整本次流程边界。保留跨仓发布协议与现有审批，参考 Comet 的职责划分，不引入上游依赖或复制源码。

```

## openspec/changes/bind-verify-repair-approval-scope/design.md

- Source: openspec/changes/bind-verify-repair-approval-scope/design.md
- Lines: 1-23
- SHA256: 1b516702bc79c8a00df034eee6869bc09bb5fdff57129b496815ad7ea4e4cae0

```md
---
comet_change: bind-verify-repair-approval-scope
role: technical-design
canonical_spec: openspec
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

```

## openspec/changes/bind-verify-repair-approval-scope/tasks.md

- Source: openspec/changes/bind-verify-repair-approval-scope/tasks.md
- Lines: 1-5
- SHA256: f8b58d7c7b6867f936b3e0e79bf662bdc94e92b0d987d7169cd2a74afb1c65ca

```md
## 1. 返工审批与实际影响范围一致

- [ ] 1.1 四包复现范围扩大并检查未获批全量失效。 <!-- comet-task:d60c5785-afaf-4044-9563-1eec5d7ea7e8 -->
- [ ] 1.2 将范围判断和工作创建绑定到同一次观察，提交前复查。 <!-- comet-task:445e9a7d-28a5-4520-a403-37d08371554f -->
- [ ] 1.3 验证重复失败、独立审批、局部修复和中断恢复。 <!-- comet-task:06fa14e0-cec6-4be6-8ddb-9a2b083f2628 -->

```

## openspec/changes/bind-verify-repair-approval-scope/specs/change-lifecycle/spec.md

- Source: openspec/changes/bind-verify-repair-approval-scope/specs/change-lifecycle/spec.md
- Lines: 1-15
- SHA256: d3eb10b15d326641915411242d44d501e81e350c8c8cc983bd13414af4d61319

```md
## ADDED Requirements

### Requirement: 返工审批与实际影响范围一致

当审批后、提交前输入发生变化时，Runtime MUST 保留当前验证及有效完成事实，拒绝扩大或替换获准范围。

#### Scenario: 观察到一个包需要修复，创建工作前新增三个受影响包

- **WHEN** 观察到一个包需要修复，创建工作前新增三个受影响包
- **THEN** 停止自动返工，重新观察后按完整范围请求批准

#### Scenario: 首次观察仅一个独立包失败且提交前事实不变

- **WHEN** 首次观察仅一个独立包失败且提交前事实不变
- **THEN** 仅使失败包及其依赖失效，不增加人工决定

```
