# Comet Design Handoff

- Change: separate-host-checks-from-required-verify
- Phase: design
- Mode: compact
- Context hash: 39b9e567d186418ef2d6afe8fc48a99ad286b7e7cc9c218b7f0bcb1a09d374dd

Generated-by: comet-handoff.sh
Task hash policy: task-content-v1. Read tasks.md for live completion; excerpts are design-time context.

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/separate-host-checks-from-required-verify/proposal.md

- Source: openspec/changes/separate-host-checks-from-required-verify/proposal.md
- Lines: 1-13
- SHA256: b64819f0aa9a10599f0cefa30404e318bbcb3cb03586f66cdfaaf9d90c31d1e6

```md
# 区分宿主普通验收和团队必检

## Why

新接入项目需要先完成有依据的工作流，同时团队已经启用的检查不可降级。

## What Changes

新接入的普通验收由宿主按行为回报。配置显式表达普通验收政策，复用原验证输入、受保护提交与归档门禁。团队命令仍需真实机器回执，缺失、损坏、被移除时暂停。

## Impact

仅调整本次流程边界。保留跨仓发布协议与现有审批，参考 Comet 的职责划分，不引入上游依赖或复制源码。

```

## openspec/changes/separate-host-checks-from-required-verify/design.md

- Source: openspec/changes/separate-host-checks-from-required-verify/design.md
- Lines: 1-23
- SHA256: 397b09664c5dab0eeefc7b934169ba50dbc5750d15aea951f1ef422d862e899c

```md
---
comet_change: separate-host-checks-from-required-verify
role: technical-design
canonical_spec: openspec
---

# 区分宿主普通验收和团队必检

## Context

新接入项目需要先完成有依据的工作流，同时团队已经启用的检查不可降级。

## Decisions

新接入的普通验收由宿主按行为回报。配置显式表达普通验收政策，复用原验证输入、受保护提交与归档门禁。团队命令仍需真实机器回执，缺失、损坏、被移除时暂停。

## Risks / Trade-offs

不另建生命周期或存储。领域层校验身份，服务层负责读取与提交，CLI 展示结论。多仓中断时沿用同一运行；事实不足时停止，禁止根据日志推定成功。

## 验证

先验证新接入默认值与显式团队策略的区别。接入逐项结果，保留提交前指纹核验与归档恢复。验证强制检查缺失与配置漂移，更新教程。使用定向回归和安装包场景，沿用现有遥测和发布记录。

```

## openspec/changes/separate-host-checks-from-required-verify/tasks.md

- Source: openspec/changes/separate-host-checks-from-required-verify/tasks.md
- Lines: 1-5
- SHA256: e093e8a3cf48a712f45cffd849eee3f09fe3229675e12dbca98b0fe68571ecd3

```md
## 1. 区分宿主普通验收和团队必检

- [ ] 1.1 先验证新接入默认值与显式团队策略的区别。 <!-- comet-task:7e3b2fab-8c23-4f6c-9498-b308b8c4dd2b -->
- [ ] 1.2 接入逐项结果，保留提交前指纹核验与归档恢复。 <!-- comet-task:8604555b-7ed4-468b-8a5c-843da890a0c4 -->
- [ ] 1.3 验证强制检查缺失与配置漂移，更新教程。 <!-- comet-task:5223ff3f-211c-4c4e-891d-a6bb424cc84c -->

```

## openspec/changes/separate-host-checks-from-required-verify/specs/change-lifecycle/spec.md

- Source: openspec/changes/separate-host-checks-from-required-verify/specs/change-lifecycle/spec.md
- Lines: 1-15
- SHA256: e22c1eb124a8da3505547dde26798a5cdb187e460c4dda75ca71cad93f4e0069

```md
## ADDED Requirements

### Requirement: 区分宿主普通验收和团队必检

Runtime MUST 仅在明确允许普通验收且逐项结果有效时接受宿主依据；团队必检的机器证据不能由宿主说明替代。

#### Scenario: 新接入项目选择普通验收且每项有当前候选的依据

- **WHEN** 新接入项目选择普通验收且每项有当前候选的依据
- **THEN** 无需额外配置命令即可完成验证

#### Scenario: 团队必检不存在、被移除或未执行

- **WHEN** 团队必检不存在、被移除或未执行
- **THEN** 暂停并提示修复，不使用普通验收替代

```
