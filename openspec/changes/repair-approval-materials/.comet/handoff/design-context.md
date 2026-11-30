# Comet Design Handoff

- Change: repair-approval-materials
- Phase: design
- Mode: compact
- Context hash: ad1bf72c771215b6865214d2a12c799fbaca60975c0179cdb7f57de38448438f

Generated-by: comet-handoff.sh
Task hash policy: task-content-v1. Read tasks.md for live completion; excerpts are design-time context.

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/repair-approval-materials/proposal.md

- Source: openspec/changes/repair-approval-materials/proposal.md
- Lines: 1-21
- SHA256: 36e2b7fadae9d6cf637bd8f507c69b2586db877a6a46081cc27de5ac121cfe71

```md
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

```

## openspec/changes/repair-approval-materials/design.md

- Source: openspec/changes/repair-approval-materials/design.md
- Lines: 1-21
- SHA256: f1006271b158f25e5397a0596410733cdfc29a0607dee1bd244675ae66a23778

```md
---
comet_change: repair-approval-materials
role: technical-design
canonical_spec: openspec
---

# 审批材料与 Open 澄清

## Context

对照 Comet 上游 35c9860b77b42bafa0c2d80d8d695889f888a924 的 assets/skills-zh/comet-open/SKILL.md、comet-design/SKILL.md 及 domains/comet-classic/classic-sdk-guard.ts。上游复用已有事实，按依赖闭包列出实际产物，Open 预检哈希与 Design 提案各自确认。它没有 Repoctopus 的共享审批 Store、Open Work Outcome 或逐文件 Design 对比接口。

## Decisions

Provider 已从 OpenSpec status 获得每个实际文件。复用其安全文件读取与任务语义摘要校验，与请求快照逐类比对；由同次读取提取具体内容、路径和摘要。绝对路径仅用于本机展示。将 Open 确认时的相对路径和文件摘要与 Run 的 Open 快照关联；Design 逐文件对比，显示新增、已变、未变及已移除条目。避免为 UI 改动审批哈希或以猜测路径代替 Provider。

成功的 change.intake 结果携带有界的结构化澄清，区分已确认问答和有来源的已查证事实。请求读取和恢复沿用该 Run 的证据，旧记录明确缺少历史依据。决策仍须使用原有请求、可信 actor 及 Run 隔离。

## Risks / Trade-offs

宿主能提交结构化文本，Runtime 能验证形状、大小、来源引用和内容摘要，业务问答真实性由实际宿主交互验收。材料读失败或漂移须显示不可用，可通过原 Run 重观测。历史缺失信息必须显式标记。已跳过的 Provider 产物应明确其状态。

```

## openspec/changes/repair-approval-materials/tasks.md

- Source: openspec/changes/repair-approval-materials/tasks.md
- Lines: 1-6
- SHA256: 681d7a335d08dadf77b278f75cb70b7bc93bf35685991aa09d839b693f473b77

```md
# Tasks

## 1. Provider、审批展示与宿主

- [ ] 1.1 对照 Provider 当前文件与请求快照，基于同一读取生成摘要、链接和 Design 差异。覆盖多 delta、漂移、恢复和相同材料。 <!-- comet-task:71d155ca-8f62-4bd5-bb2e-372eb4141cdd -->
- [ ] 1.2 校验 Open 结果并将实际问答或零提问依据带入同一审批消息；保持独立授权、Run 隔离和现有交互回放。验证宿主技能、CLI 和正常调用方。 <!-- comet-task:c7d942ca-c32f-4cbc-b839-d0ed0976f5b3 -->

```

## openspec/changes/repair-approval-materials/.openspec.yaml

- Source: openspec/changes/repair-approval-materials/.openspec.yaml
- Lines: 1-2
- SHA256: 4fc0a5c3b9228bd9c5b1f2e271155536a96ee14296299e2371dea615497a02e2

```md
schema: spec-driven
created: 2026-11-30

```

## openspec/changes/repair-approval-materials/specs/change-lifecycle/spec.md

- Source: openspec/changes/repair-approval-materials/specs/change-lifecycle/spec.md
- Lines: 1-17
- SHA256: efb70c4e3989e20c2a71384104720af0c88a095e6c9daa66dd2a0fb8b00e4857

```md
## ADDED Requirements

### Requirement: 当前规划审批呈现完整材料与澄清依据

Runtime SHALL 为每个 Open 和 Design 审批提供当前快照的全部 Provider 文档。宿主 SHALL 在请求审批的同一条消息逐一展示可打开的文件链接或完整正文、简明摘要和选择，包含每个 delta spec。Design SHALL 对照该 Run 已批准 Open 的内容标出变动及未变文档。

#### Scenario: Design 修改单个 delta 并保留其他材料
- **WHEN** Design 修改一个能力的 delta 并保留另一个
- **THEN** 宿主呈现两份 delta 及另外三类文档，分别指明变化，恢复与精简措辞具有相同要求

#### Scenario: Open 记录已确认问题或零提问依据
- **WHEN** 新的 Open Work 报告成功
- **THEN** Runtime 要求实际确认的问题和答案，或有来源的已查证事实，并在同一审批卡展示；缺失或空结果可在原请求纠正

#### Scenario: 当前文档偏离正在审阅的快照
- **WHEN** Provider 的实际规划内容与请求绑定的摘要不一致
- **THEN** 当前决策不会将该文件当作已审版本，旧请求不能批准变化后的材料

```
