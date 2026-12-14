# Comet Design Handoff

- Change: simplify-host-run-continuation
- Phase: design
- Mode: compact
- Context hash: 4a0db948b50ec74a36f4fbcd9f7f70f877959a26e400020166411b26a5ec74b1

Generated-by: comet-handoff.sh
Task hash policy: task-content-v1. Read tasks.md for live completion; excerpts are design-time context.

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/simplify-host-run-continuation/proposal.md

- Source: openspec/changes/simplify-host-run-continuation/proposal.md
- Lines: 1-13
- SHA256: 762c009c1c9a6c7263fa7e9fdff679c67a8cad6c9cc4c951b5e9aa72db7277b4

```md
# 宿主只读定位与续跑指引

## Why

入口中启动顺序不清，已有任务需要人工寻找运行标识，部分操作仍依赖占位命令。

## What Changes

从当前工作区与用户指定变更查找原运行，歧义时只读澄清。沿用 Runtime 当前 Work 和恢复决定，返回已绑定参数的下一步，区分宿主补充信息、人工等待与终态。

## Impact

仅调整本次流程边界。保留跨仓发布协议与现有审批，参考 Comet 的职责划分，不引入上游依赖或复制源码。

```

## openspec/changes/simplify-host-run-continuation/design.md

- Source: openspec/changes/simplify-host-run-continuation/design.md
- Lines: 1-23
- SHA256: c488b2f09b3fa807af22655efc6eb0fa2989712ab3528ff19c93e47029b37e66

```md
---
comet_change: simplify-host-run-continuation
role: technical-design
canonical_spec: openspec
---

# 宿主只读定位与续跑指引

## Context

入口中启动顺序不清，已有任务需要人工寻找运行标识，部分操作仍依赖占位命令。

## Decisions

从当前工作区与用户指定变更查找原运行，歧义时只读澄清。沿用 Runtime 当前 Work 和恢复决定，返回已绑定参数的下一步，区分宿主补充信息、人工等待与终态。

## Risks / Trade-offs

不另建生命周期或存储。领域层校验身份，服务层负责读取与提交，CLI 展示结论。多仓中断时沿用同一运行；事实不足时停止，禁止根据日志推定成功。

## 验证

验证明确变更的只读查找以及歧义和未知任务。统一实际参数和等待提示，修正入口执行顺序。验证冷恢复、人工等待与终态无重复副作用。使用定向回归和安装包场景，沿用现有遥测和发布记录。

```

## openspec/changes/simplify-host-run-continuation/tasks.md

- Source: openspec/changes/simplify-host-run-continuation/tasks.md
- Lines: 1-5
- SHA256: c59ea0c27589df59d2bf91e534a7a924c01cacc9bcfd5f466af5838d58c2224f

```md
## 1. 宿主只读定位与续跑指引

- [ ] 1.1 验证明确变更的只读查找以及歧义和未知任务。 <!-- comet-task:c1616b0a-85a8-4e37-a6dd-a4286b53ef14 -->
- [ ] 1.2 统一实际参数和等待提示，修正入口执行顺序。 <!-- comet-task:46fe123c-747c-4473-83c8-a1230f4820ad -->
- [ ] 1.3 验证冷恢复、人工等待与终态无重复副作用。 <!-- comet-task:d04cf5a6-3e93-4889-b233-01948c3cfed8 -->

```

## openspec/changes/simplify-host-run-continuation/specs/change-lifecycle/spec.md

- Source: openspec/changes/simplify-host-run-continuation/specs/change-lifecycle/spec.md
- Lines: 1-15
- SHA256: 280b0d3da4fb57befeee55f13c27de5088e29139eb798314e0675a7e116672ea

```md
## ADDED Requirements

### Requirement: 宿主只读定位与续跑指引

Runtime MUST 只读定位原运行，在当前审批、纠正、待核实及终态下保留相应的恢复约束。

#### Scenario: 用户已明确指定当前工作区的变更

- **WHEN** 用户已明确指定当前工作区的变更
- **THEN** 不新建运行或领取工作即可查到原标识及下一步

#### Scenario: 运行已结束或仍在等待真实人工答复

- **WHEN** 运行已结束或仍在等待真实人工答复
- **THEN** 终态没有后续命令，等待时仅提供当前决定的读取入口

```
