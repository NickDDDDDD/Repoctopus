# Comet Design Handoff

- Change: align-open-validation
- Phase: design
- Mode: compact
- Context hash: 6b6997869f2b3f3553ff266ed619e5a168a65c7012bd82f5c02d1b5bf17e3273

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
- Lines: 1-17
- SHA256: f180e1d6458ce424af378a747d881aaef204eb384d9524bde8dab84be9b29219

```md
---
comet_change: align-open-validation
role: technical-design
canonical_spec: openspec
---

## 方案

在 Provider 适配层调用锁定的 OpenSpec 1.14.3 的只读 delta 合成器及严格内容校验器，校验和归档采用相同的 Purpose 选择与占位替换。运行期观测错误保留原动作。确定性失败记录在新的 Open Work 中，随不可变输入与当前状态一并交付，保留已有 epoch、revision、approval hash 防线。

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
- Lines: 1-25
- SHA256: 0353b461cf2c8895d01e6e85befa78573a5626d2085bdc0ce2733626ca61570d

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

#### Scenario: Design 成果已接受但规划工作区尚未准备审批

- **WHEN** Design Work 成果已接受，工作区有未提交的规划文件、尚未推送的提交或检出了错误分支
- **THEN** Runtime 在同一 Run 的 next、status 与 resume 提供具体 Git 状态及操作，保留已接受的 Design 成果和 Open 决定；恢复后 next 可请求独立 Design 审批

#### Scenario: 临时观测错误

- **WHEN** Provider 或远端临时不可读
- **THEN** Runtime 要求重新观测同一份已提交工作，不生成新的宿主任务

```
