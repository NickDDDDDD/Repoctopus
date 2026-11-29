# Comet Design Handoff

- Change: repair-open-github-issues
- Phase: design
- Mode: compact
- Context hash: fe9d23c1d9bcc654954ed72af72a35690785b90fa7ef73ef82fdd50fe6c62fd9

Generated-by: comet-handoff.sh
Task hash policy: task-content-v1. Read tasks.md for live completion; excerpts are design-time context.

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/repair-open-github-issues/proposal.md

- Source: openspec/changes/repair-open-github-issues/proposal.md
- Lines: 1-24
- SHA256: a427ec88d205f51d381f70c6904a358319044e83d68f4d6e60f90a420913eb88

```md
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

```

## openspec/changes/repair-open-github-issues/design.md

- Source: openspec/changes/repair-open-github-issues/design.md
- Lines: 1-9
- SHA256: 9b20ed89d60e24445d7a62430a098a75525b475e715770549d7d676af689181f

```md
# Design

## Context

#110 有未合入的独立候选。#112 的入口说明要求显式调用 Skill。#118 的审批接口提供机器标识和原始资料，宿主必须临时解释。#105 的旧轨迹描述 Plan 漂移。#120 的原始机器拒绝尚不公开，主干已有真正实现失败的重复返工保护。

## Decisions

复用 #110 checkout 候选和 Git 身份校验。在 Workspace 入口引导中为实现意图提供默认路由，仍先确认 Run 身份并使用真实的 Runtime 审批。提供审批展示字段，选择和值仍由现有决定权威校验。沿用 Comet 的同一动作续接思路区分已接受的 Check 发现和真正计划漂移，证据未取得时保留正在验证的 Work 和已知 Attempt。

```

## openspec/changes/repair-open-github-issues/tasks.md

- Source: openspec/changes/repair-open-github-issues/tasks.md
- Lines: 1-17
- SHA256: 6ffedcbb968f5951715f2ef911c82a1f6aba6af6a60faac4fb261de2085ea920

```md
# Tasks

## 1. 多仓和宿主

- [ ] 1.1 整合 #110 的既有候选，并验证两个 checkout 候选、显式排除、保留已登记目录及重新校验选中路径。 <!-- comet-task:5807e785-b8dc-4773-8347-2f634c4c15d5 -->
- [ ] 1.2 更新 Workspace 默认路由，验证普通开发请求优先走原 Run 或正常 Open，保留问答和显式跳过行为。 <!-- comet-task:fe5c7938-c4cd-4465-a03e-90cebfa4f05f -->
- [ ] 1.3 为生命周期审批提供材料、问题、选项后果与条件输入提示，并验证原生宿主消费的结构和终端输出。 <!-- comet-task:600f4b14-ecd0-49b8-968a-d06ce533a0f4 -->

## 2. Runtime 恢复

- [ ] 2.1 用失败回归区分真实 Build Check 发现和计划漂移，保护已接受计划和无关包。 <!-- comet-task:114daab3-5216-457e-85c6-90275ec1fdf3 -->
- [ ] 2.2 用失败回归证明证据暂不可用时不重派 Verify；证明实际输入变化仍能刷新 Verify，真正实现失败仍走现有受控返工。 <!-- comet-task:6a68b878-c28f-4bfa-a4be-3fa9058e952d -->
- [ ] 2.3 对照 #105/#120 重跑安装包多仓 Verify，核对冷恢复、全绿证据、两轮 Build 检查及 Build/Verify 的实际转换分类。 <!-- comet-task:0015420a-e253-4cc7-95c8-e6fe3d8eed48 -->

## 3. 交付候选

- [ ] 3.1 运行完整校验和独立审查，汇总五个 Issue 的证明、现场限制和待批准的交付范围。 <!-- comet-task:0d4aeb3c-f3da-408f-b965-7af022564045 -->

```

## openspec/changes/repair-open-github-issues/.openspec.yaml

- Source: openspec/changes/repair-open-github-issues/.openspec.yaml
- Lines: 1-2
- SHA256: 8b9ca21166cdd3c46632a2940df3f168401ed9ca6c4739046c69727cb80aad68

```md
schema: spec-driven
created: 2026-11-29

```

## openspec/changes/repair-open-github-issues/specs/change-lifecycle/spec.md

- Source: openspec/changes/repair-open-github-issues/specs/change-lifecycle/spec.md
- Lines: 1-24
- SHA256: 1a1f1b8e696851dffe68a953cb1f04fedea1d5f52d9733f00c4ce6f988ce10ed

```md
## ADDED Requirements

### Requirement: 宿主可展示当前有效审批的业务后果

当前审批视图 MUST 提供可读问题和实际允许选项的后果，保留规范材料引用、条件输入以及原请求的批准绑定。

#### Scenario: 审批会引起下一阶段或进一步返工

- **WHEN** 宿主读取新的或冷恢复的有效审查
- **THEN** 宿主能解释用户正在批准的内容、允许选项及其结果，并通过原协议回传真实决定

### Requirement: Check 发现与 Verify 证据可用性按实际事实处置

Runtime MUST 将由 Build Check 发现的实现缺陷与真正计划漂移分开记录。Verify 证据暂不可用时 MUST 保留当前 Work，并区分来源可用性、实际证据输入漂移与实现失败。

#### Scenario: 观察暂时不可用且没有证明输入改变

- **WHEN** Verify 的当前证据暂无法读取、采集或可信绑定
- **THEN** Runtime 保留当前 Work 和已知 Attempt，给出可重观原因，不凭新的 epoch 自动形成一份新 Verify Work

#### Scenario: Build Check 报告具体实现缺陷

- **WHEN** Check 发现可归属的实现缺陷且既有计划身份有效
- **THEN** Runtime 以 Check 发现安排局部修复，不声明计划本身有漂移

```

## openspec/changes/repair-open-github-issues/specs/multi-repository-probe/spec.md

- Source: openspec/changes/repair-open-github-issues/specs/multi-repository-probe/spec.md
- Lines: 1-10
- SHA256: 1f53c6285699e0b7eaf9c16ab9317866b01c5263f40f1f23b4c03e1cc6082425

```md
## ADDED Requirements

### Requirement: 重复 Git 身份的 checkout 候选可见

多仓探测 MUST 保留同一 Git 身份的不同可用 checkout 供用户选择，SHALL NOT 因身份重复静默剔除所有候选。

#### Scenario: 同一个远端有多个 checkout

- **WHEN** 扫描发现不同本地目录指向同一远端
- **THEN** 探测显示该身份的目录选项，并要求选择有效 checkout 或排除这一组

```

## openspec/changes/repair-open-github-issues/specs/project-configuration/spec.md

- Source: openspec/changes/repair-open-github-issues/specs/project-configuration/spec.md
- Lines: 1-19
- SHA256: 65ad4c7d1fa43fd2a95549b7ce11300b89eaaeffac82b6bb84c2f7dfd92a9293

```md
## ADDED Requirements

### Requirement: 多仓接入绑定用户选择的 checkout

获批接入 MUST 使用已选择且复核通过的 checkout。已有映射仍有效时 MUST 保留原映射。

#### Scenario: 选中目录发生变化

- **WHEN** 所选 checkout 的 Git 根或远端身份在审批后已发生变化
- **THEN** 接入拒绝写入受影响的候选

### Requirement: Workspace 内的开发请求默认进入工作流

获批 Workspace 的 Agent 入口 MUST 在普通开发请求中引导 Agent 使用 Repoctopus。该引导 MUST 保留用户显式选择、只读咨询和当前 Run 的审批边界。

#### Scenario: 用户直接提出修复需求

- **WHEN** 用户在已接入 Workspace 中提出需要变更项目的任务
- **THEN** Agent 加载 Repoctopus 入口并按已知 Run 身份恢复，或通过正常的 Open 启动新 Change

```
