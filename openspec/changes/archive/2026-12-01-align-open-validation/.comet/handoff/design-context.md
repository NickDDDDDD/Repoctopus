# Comet Design Handoff

- Change: align-open-validation
- Phase: design
- Mode: compact
- Context hash: e5a51401d91053d677be9fdb1a387bacaf58f85ee8e6689642313899302a160d

Generated-by: comet-handoff.sh
Task hash policy: task-content-v1. Read tasks.md for live completion; excerpts are design-time context.

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/align-open-validation/proposal.md

- Source: openspec/changes/align-open-validation/proposal.md
- Lines: 1-18
- SHA256: ea5310d3efc574e7f41939dc40c6e26f8148725b22bee2311d6418be6319b4f6

```md
## Why

三次真实变更在 Open 批准前均通过严格校验，归档时才发现新能力 Purpose 太短。任务标记和未发布工件也曾导致宿主反复重做已完成工作。

## What Changes

- 提前验证 delta 应用后的正式规格，向 Open 宿主交付具体返工原因和操作。
- 保留 Archive 独立复验、已有审批边界、对临时观测失败的原工作恢复。

## Capabilities

### Modified Capabilities

- `specification-authority`：预检未来的规范正文，并按工件或工作区问题说明修复步骤。

## Impact

影响 OpenSpec Provider、Open 验证及公开工作描述。

```

## openspec/changes/align-open-validation/design.md

- Source: openspec/changes/align-open-validation/design.md
- Lines: 1-21
- SHA256: a47871e90102592688b6149d793e7d3ad2890ff49db13d7d44bb41d00a1dfcd8

```md
---
comet_change: align-open-validation
role: technical-design
canonical_spec: openspec
---

## 方案

在 Provider 适配层调用锁定的 OpenSpec 1.14.3 的只读 delta 合成器及严格内容校验器，校验和归档采用相同的 Purpose 选择与占位替换。运行期观测错误保留原动作。确定性失败记录在新的 Open Work 中，随不可变输入与当前状态一并交付，保留已有 epoch、revision、approval hash 防线。

Design Work 结果已接受时，Git 的确定性状态通过 next、status、resume 的恢复提示交付。Host 修正指定工作区后继续同一 Run。Runtime 保留成果与 Open 决定，直到独立 Design 审批验证当前已发布内容。

Open 的严格修复 Work 保存 Provider 变更摘要、校验证据及可执行的校验参数。成功回传先作为候选保存。相同错误和证据仍存在时，用原提交拒绝机制保留可写 invocation 和 epoch。Provider 不可读时恢复同一候选。证据改变时经原有 Open 门禁重新确认，成功后请求独立人工审批。

## 取舍

复制长度常数无法发现已有能力合成后的其他错误。克隆后执行归档会写入临时仓库，增加每次状态观察的进程、复制与清理成本。在已锁版本的 Provider 边界隔离 OpenSpec 读取器 API；包级回归覆盖其内部模块契约。

## 验证

使用三个原始失败样本、正反任务语法、Git 提交与远端暂时不可达的隔离夹具对照发布版和候选包。检查原始文件与 Run 不变，再走正常审批和归档。

```

## openspec/changes/align-open-validation/tasks.md

- Source: openspec/changes/align-open-validation/tasks.md
- Lines: 1-11
- SHA256: a8b6efe8abc0a7297c904c9debe783f092d32960b1b166957ca22920bcc9c6a8

```md
## 1. Open 精确预检和返工

- [x] 1.1 复现并修复 Open 成品规格校验，覆盖原始短 Purpose、合法边界及其他合并错误。 <!-- comet-task:fbfa4acb-999a-4cbd-bfff-72fd095673ba -->
  **Acceptance:** 真实 Provider 能在读操作中拒绝坏规格，并允许满足严格规则的规格。
  **Requirements:** specification-authority#open-预检成品规格并交付可操作的返工信息
- [x] 1.2 贯通任务和工作区的返工诊断，保留临时错误、恢复及审批边界。 <!-- comet-task:cdd6ed35-6a15-4f95-bd22-a0109bf25840 -->
  **Acceptance:** 宿主可从公开工作状态定位文件、条件与下一步动作。
  **Requirements:** specification-authority#open-预检成品规格并交付可操作的返工信息
- [x] 1.3 安装候选包并运行验收，记录上游实现来源与回归证据。 <!-- comet-task:2de8da72-3313-49e4-b5c4-362eb56e1360 -->
  **Acceptance:** 三组真实失败输入得到正确反馈，修复后能够继续。
  **Requirements:** specification-authority#open-预检成品规格并交付可操作的返工信息

```

## openspec/changes/align-open-validation/.openspec.yaml

- Source: openspec/changes/align-open-validation/.openspec.yaml
- Lines: 1-2
- SHA256: 4fc0a5c3b9228bd9c5b1f2e271155536a96ee14296299e2371dea615497a02e2

```md
schema: spec-driven
created: 2026-11-30

```

## openspec/changes/align-open-validation/specs/specification-authority/spec.md

- Source: openspec/changes/align-open-validation/specs/specification-authority/spec.md
- Lines: 1-30
- SHA256: 0200a64b1311d7225453e5c0d1ba66cb6795717fa136d885e8090459a9860e9d

```md
## ADDED Requirements

### Requirement: Open 预检成品规格并交付可操作的返工信息

Runtime MUST 在请求 Open 人工审批前以只读方式应用当前 delta 及新能力 Purpose 选择规则，使用 Provider 的严格成品规格校验，向宿主提供失败位置和动作，并在 Archive 再次校验真实结果。

#### Scenario: 新能力 Purpose 不合格

- **WHEN** 新能力 Purpose 缺失或被严格成品规格校验拒绝
- **THEN** Open 保持未批准，宿主能定位到 delta 或 proposal 并修订内容

#### Scenario: 任务或工作区需要修复

- **WHEN** 任务不可解析、缺少 Acceptance 或 Requirements、映射错误，或工作区未提交或发布
- **THEN** next 与 status 给出当前返工的原因、位置和动作，旧工作与批准不能被重放

#### Scenario: Open 修复未改变已证实的严格校验证据

- **WHEN** Host 已领取针对严格校验失败的 Open 修复 Work，提交成功候选时相同工件与 Provider 校验证据仍不合格
- **THEN** Runtime 保留同一个 Run、Work、epoch 和可写 invocation，用现有 correction 状态返回具名问题及严格校验命令。Host 能在原授权下修文件并用新 submission ID 重交。证据变化后重新评估，校验通过后才请求 Open 审批。临时不可读时保留待验候选并重新观测。

#### Scenario: Design 成果已接受但规划工作区尚未准备审批

- **WHEN** Design Work 成果已接受，工作区有未提交的规划文件、尚未推送的提交或检出了错误分支
- **THEN** Runtime 在同一 Run 的 next、status 与 resume 提供具体 Git 状态及操作，保留已接受的 Design 成果和 Open 决定；恢复后 next 可请求独立 Design 审批

#### Scenario: 临时观测错误

- **WHEN** Provider 或远端临时不可读
- **THEN** Runtime 要求重新观测同一份已提交工作，不生成新的宿主任务

```
