# Comet Design Handoff

- Change: repair-approval-materials
- Phase: design
- Mode: compact
- Context hash: eb512aae34358eeb0130f67eb0000e11ffc9d9dc720e0a6478c989d3ae6db5ce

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
- Lines: 1-31
- SHA256: 39f9b0755f1148a774798dab3f1e45a7cc056bb1efb4d19aed15ddffea58a0d7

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

Provider 已从 OpenSpec status 获得每个实际文件。复用其安全文件读取与任务语义摘要校验，与请求快照逐类比对；由同次读取提取具体内容、路径和摘要。绝对路径仅用于本机展示。将 Open 确认时的相对路径和文件摘要与 Run 的 Open 快照关联；Design 逐文件对比，显示新增、已变、未变及已移除条目。实际批准时保存文件基线并纳入 Open approvalHash，以 Provider 提供的路径生成链接。

成功的 change.intake 结果携带有界的结构化澄清，区分已确认问答和有来源的已查证事实。请求读取和恢复沿用该 Run 的证据，旧记录明确缺少历史依据。当轮生成的材料不能证明它们所定义的新行为；宿主须从原始需求或既有权威确认，仍有业务疑问时先向人澄清。决策使用原有请求、可信 actor 及 Run 隔离。

外部宿主收到 CLI 成功响应后依据 Runtime 收据推进。Runtime 从当前 Work、attempt、checkEpoch、权威 invocation 与 packet 重建拒绝的原因及公开纠正 argv。Skill 消费校验报告缺少和多交的层；正常规划上下文不会作为 action 或 augmentation 的消费证明。受限诊断在异常大集合下保留总数与样例，宿主可读取完整冻结 packet 对照。

Verify 在同一 Run 两次并发进入 Open 等待时发现事务日志探测的竞态。锁外仅用 lstat 检查路径是否存在，正式取得事务锁后再用同一文件描述符核验内容和身份。已消失的日志表示没有遗留恢复工作。

CodeArts 原生导出证实模型将审批压缩为粗体标签。它在普通聊天中支持 `file:///` 和相对链接。Runtime 为当前请求生成可直接转发的 Markdown，按创建该 gate 的已接收 Host 绑定呈现。同一工作区和全部 Provider 文件用参数数组交给已安装的 CodeArts 可执行文件。重复呈现复用成功结果；请求或实文摘要改变则重新校验。回退至真实交互终端时，先逐份核验并输出全文。两种呈现都不代表用户读过、都不能产生批准。已有 Run 的关联只追溯当前请求前相同阶段、Work 与 attempt 的已接受调用。

待审事实已写入并释放锁后，`run next` 按已接受 Work 确认的宿主身份启动原有呈现动作。并发调用共享持久化启动意图。只有文件成功打开才向该宿主返回可提问的动作，失败或未知时保留同一请求和具体恢复命令。纯读查询不执行打开动作。

真实原生选择通过本次待决请求给出的 `presentation.choiceArgv` 转交。每组许可选择和适用隔离的命令预填请求、阶段、摘要和渠道，宿主填写实际回复引用。CLI 固定此路径的授权为真实用户答复，再交同一响应解析器和原审批权威，沿用呈现、身份、共享与重放约束。现有响应文件和交互终端继续可用。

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

- [x] 1.1 对照 Provider 当前文件与请求快照，基于同一读取生成摘要、链接和 Design 差异。覆盖多 delta、漂移、恢复和相同材料。 <!-- comet-task:71d155ca-8f62-4bd5-bb2e-372eb4141cdd -->
- [x] 1.2 校验 Open 结果并将实际问答或零提问依据带入同一审批消息；保持独立授权、Run 隔离和现有交互回放。验证宿主技能、CLI 和正常调用方。 <!-- comet-task:c7d942ca-c32f-4cbc-b839-d0ed0976f5b3 -->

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
- Lines: 1-39
- SHA256: d53bd49c59c9050f754cfaae5239f6e8c64464bd38b19df8172992cc7e6f1998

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

#### Scenario: CodeArts 的第一次规划审批即可审阅
- **WHEN** 由 CodeArts 实际执行的 Open 或 Design Work 进入本次待审门
- **THEN** Run 在写入待审状态后、返回审批动作前打开所有当前原文，同一请求的并发推进和恢复不会重复启动，无法确认已打开时保留请求并提供手动呈现或终端全文

#### Scenario: 原生宿主无文件回传真实批准与隔离
- **WHEN** 当前请求的审批选择和必要的工作区隔离均已由用户明确选定
- **THEN** 宿主可以执行 Runtime 针对该组合提供的命令并填入真实回复引用，通过同一审批权威继续原 Run，未填写回复引用或身份过期时保持原审批约束

#### Scenario: 当前文档偏离正在审阅的快照
- **WHEN** Provider 的实际规划内容与请求绑定的摘要不一致
- **THEN** 当前决策不会将该文件当作已审版本，旧请求不能批准变化后的材料

#### Scenario: 外部宿主提交错误的 Skill 消费证明
- **WHEN** 当前宿主在成功结果中误交全部上下文层的摘要
- **THEN** Runtime 在公共收据和同一 Run 的后续操作中列出缺少及多交的层，指向当前 invocation 的内容读取与纠正提交，宿主仅在实际验收后报告成功
- **AND** 纠正使用同一份 packet 和新 submission ID，保留实际澄清结果与已消费的 Skill，旧 attempt 不能据此继续操作

#### Scenario: 同一 Run 并发进入 Open 审批
- **WHEN** 两个 next 同时恢复已验证 Open，另一写者在恢复探测期间完成或替换事务日志
- **THEN** Runtime 在事务锁内读取最新日志并核验其内容，两次调用均能观察到同一待审请求

#### Scenario: CodeArts 原生提问省略文件链接
- **WHEN** 已确认由 CodeArts 执行的 Open 或 Design 进入人审
- **THEN** 普通查询返回同一条可直接转发的审批消息与原文链接；独立呈现命令在正确工作区打开每份真实 Provider 文件并记录该请求和文件摘要
- **AND** 新的批准或本地隔离选择须有本 Run 当前材料的实际呈现和真实答复，重复查询及已成功的呈现不会再次打开文件；真实交互终端可以在选择前显示校验过的全文

```
