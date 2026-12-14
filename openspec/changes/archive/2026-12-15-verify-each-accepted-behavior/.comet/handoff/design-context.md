# Comet Design Handoff

- Change: verify-each-accepted-behavior
- Phase: design
- Mode: compact
- Context hash: 7ffb67aa0acb8477309fc54033470e07d48b64238721840d208a9e8d0f17cd43

Generated-by: comet-handoff.sh
Task hash policy: task-content-v1. Read tasks.md for live completion; excerpts are design-time context.

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/verify-each-accepted-behavior/proposal.md

- Source: openspec/changes/verify-each-accepted-behavior/proposal.md
- Lines: 1-13
- SHA256: 55610017ac1d46e19395e38a81f8f9be209459a0a26c224b4ab6f095756804fd

```md
# 按批准的行为逐项验收

## Why

仅依赖整体检查结论会混淆验收完整性和失败归属。

## What Changes

以 OpenSpec 验收标识为唯一清单。验证候选身份、完整覆盖和证据来源。区分包级标准审查与最终集成审查。无法定位的全局失败阻断交付并保留已完成包。

## Impact

仅调整本次流程边界。保留跨仓发布协议与现有审批，参考 Comet 的职责划分，不引入上游依赖或复制源码。

```

## openspec/changes/verify-each-accepted-behavior/design.md

- Source: openspec/changes/verify-each-accepted-behavior/design.md
- Lines: 1-23
- SHA256: 4a3a531b2b5f350971b28f4b1004549bccc931e516135007316cd8bf39d2d144

```md
---
comet_change: verify-each-accepted-behavior
role: technical-design
canonical_spec: openspec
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

```

## openspec/changes/verify-each-accepted-behavior/tasks.md

- Source: openspec/changes/verify-each-accepted-behavior/tasks.md
- Lines: 1-5
- SHA256: 6af0f4c55d44a68fe807ee438b9bca51cf6bf1abc6366b026a1734efcac068d4

```md
## 1. 按批准的行为逐项验收

- [ ] 1.1 验证条目身份、唯一性和依据及候选绑定。 <!-- comet-task:8c53343d-ba69-4c0d-be65-b4b6397a7ceb -->
- [ ] 1.2 区分包级审查和最终集成审查，保留完整验收轨迹。 <!-- comet-task:96537b3e-51a2-42dc-b890-4ce6b083a96a -->
- [ ] 1.3 回归全局失败、局部返工与过期证据。 <!-- comet-task:201ae145-a0cd-4aaa-9111-26d045314369 -->

```

## openspec/changes/verify-each-accepted-behavior/specs/change-lifecycle/spec.md

- Source: openspec/changes/verify-each-accepted-behavior/specs/change-lifecycle/spec.md
- Lines: 1-15
- SHA256: 2587eccbd223c3f10bafce03f13eda7d807ef356233b6d0a809a27de470689fe

```md
## ADDED Requirements

### Requirement: 按批准的行为逐项验收

Runtime MUST 拒绝缺项、重复、过期或无依据的通过结论，区分全局阻断与可归属包的缺陷。

#### Scenario: 最终结论缺失一个验收标识或对应其他候选

- **WHEN** 最终结论缺失一个验收标识或对应其他候选
- **THEN** 当前候选不能通过，保留可纠正的工作

#### Scenario: 仅一条广域检查失败而无法定位到具体包

- **WHEN** 仅一条广域检查失败而无法定位到具体包
- **THEN** 保留原完成事实，先诊断或重新验证后再决定范围

```
