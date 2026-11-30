# Comet Design Handoff

- Change: share-run-diagnostics-for-github
- Phase: design
- Mode: compact
- Context hash: 59ed55073e2db57dc9ab38bd12082a0dd083d97fba7c65dae3c7bad03eee96b5

Generated-by: comet-handoff.sh
Task hash policy: task-content-v1. Read tasks.md for live completion; excerpts are design-time context.

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/share-run-diagnostics-for-github/proposal.md

- Source: openspec/changes/share-run-diagnostics-for-github/proposal.md
- Lines: 1-26
- SHA256: db968bbfcaa4032524de79611f61810c59d31b53699e875cedb7e46970fb8bf6

```md
# Proposal

## Why

GitHub Issue 经常只有「卡住了」或最后一次回退，维护者不知道用户运行的版本、看到的阶段以及最早哪条证据失败。桌面已经按 Run 展示运行与诊断详情，用户需要从这里直接取到一份可粘贴的摘要。

## What Changes

- 在选中 Run 的「运行与诊断详情」中增加「复制诊断摘要」。一次操作复制 Markdown，可在同一区域展开查看实际内容，也可在剪贴板失败时手动复制。
- 摘要整理可证实的运行版本、阶段与状态、当前 Work、已批准的执行配置、主要等待或失败原因、相关的首个已知异常和最近的阶段变化。Verify 失败时附可用的 Gate、Attempt 与证据缺失类别。
- 摘要只包含选中 Run 的诊断事实，关联标识用报告内代号。缺失、过期或被保留上限裁剪的记录明确标注。
- 用户可以将文本粘贴到任意支持渠道。按钮只操作本地剪贴板，不打开 GitHub、不创建 Issue、不上传原始日志。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `desktop-observability-dashboard`：为单条 Run 提供本地、可复制的诊断摘要，保留定位异常所需的上下文及数据覆盖信息。

## Impact

影响 Desktop 的 Run 详情、本地诊断投影和桌面指南。沿用 Runtime 观测及标准 OTLP，远端 SigNoz 的默认事件和统计口径保持原样。本次覆盖生成与复制，第三方依赖沿用现有版本。

```

## openspec/changes/share-run-diagnostics-for-github/design.md

- Source: openspec/changes/share-run-diagnostics-for-github/design.md
- Lines: 1-37
- SHA256: 92b95344f7584cc9311ef4d2be7b467ed7f939a47821144ac2422925fff5e129

```md
# Design

## Context

桌面的运行详情会显示阶段、Work、Evidence 和回退，但缺少可随 Issue 提供的摘要。反复执行 `run next` 只能看到最近事件时，首次 Verify Gate 被拒或证据暂时不可用等差异容易丢失。桌面由 OTLP 推送更新，接收器可同时处理多个 Workspace，journal 压缩后按快照恢复。

## Goals / Non-Goals

**目标**

- 在当前 Run 已有详情中一步复制，支持键盘、成功反馈、失败时手动复制。
- 在有依据时保留首个与问题相关的异常、当前等待或受阻状态和近期变化。把摘要不足与实际执行失败区分开。
- 导出字段采用明确允许列表。Markdown 和快照大小有上限。

**范围之外**

- GitHub API、登录、发帖、上传附件及原始日志打包。
- 通过新轮询或通用文件访问读取 Workspace，扩大远端遥测范围，改变 Run 的执行及权限。

## Decisions

1. 按现有 Workspace、Change、Run 三元身份从桌面已接收的权威观测生成摘要。沿用本地 OTLP 和投影恢复；Design 核对现有映射，补齐有证据且能安全输出的事件类别。需要补充事实时，远端默认事件量和现有指标必须保持原样。
2. 从受管阶段、策略、Work、恢复和 Evidence 事实提取固定字段。优先留存相关的首个已知异常与近期变化，用稳定代号关联同一 Work、Attempt 或 Gate。原始正文及任意诊断文字不进入摘要，已知代码输出其规范值。
3. 「复制诊断摘要」放在「运行与诊断详情」开头附近。预览可独立展开，并与该次复制的文本一致。切换 Run 清除原预览和状态；复制失败时允许选择同一文本进行手动复制。
4. 数据不足时显示覆盖范围并保留已有事实。无法从观测确认的 Runtime 版本、事件或错误留空或显示未知。运行中的健康 Run 也可复制。

Desktop Host 持有接收、投影与本地恢复，诊断选择和序列化由可测试的纯逻辑完成，Renderer 只负责选中的 Run、展示和剪贴板。Cordis 继续管理 Host 服务，Engine 不参与复制。若现有观测与规格的归属约束冲突，先核实实际契约再确认设计。

## Risks / Trade-offs

- 只保留最新事件会错过初始原因。通过有界的关键异常记录和近期窗口共同覆盖；历史缺口按实际标注。
- 并行 Run 的局部标识可能相同。选定三元身份贯穿事件归属、快照和复制；用两个同名 Change 的 Run 验证。
- 日志里的任意字符串可能含客户数据。只按实际枚举或数值生成，注入敏感字串、换行与 Markdown 内容验证边界。

## Migration Plan

新字段缺失时继续显示原有界面，输出已知摘要并标注缺口。通过 Windows 安装候选包，用两条真实运行记录核对范围、复制文本和重启恢复。

```

## openspec/changes/share-run-diagnostics-for-github/tasks.md

- Source: openspec/changes/share-run-diagnostics-for-github/tasks.md
- Lines: 1-11
- SHA256: f368bf5a8681fc7aa57202608e4b02c879db0c685a03b86957d219f1126c723e

```md
# Tasks

## 1. 当前 Run 诊断复制

- [ ] 1.1 从选中 Run 的现有投影生成允许列表内的基本 Markdown。在「运行与诊断详情」接入一键复制。验收时直接从剪贴板取得当前阶段、状态和已知版本，确认全程只有本地复制。 <!-- comet-task:75da41e7-e6d4-4d7d-94ed-9b185ea9c7a3 -->
- [ ] 1.2 补齐当前 Work、等待、恢复与 Evidence 事实，加入报告内关联代号和有界历史。验收覆盖连续回退、观测重放、重启后保留首个相关异常，以及覆盖缺口和大小限制。 <!-- comet-task:2e8f36d9-f6ea-41e7-bf23-4d36d7ab8ab0 -->

## 2. 交互及安装包验收

- [ ] 2.1 补齐可展开的同份文本、键盘操作、成功反馈和剪贴板失败恢复。验证并行 Run 切换及敏感字符注入，核对默认 SigNoz 输出，更新桌面指南。 <!-- comet-task:8c0be186-12d9-4458-ad8d-7201694e2116 -->
- [ ] 2.2 用 Windows 实际候选包和 Electron 跑两条模拟多仓 Run。验证已知 Verify 受阻和重复恢复，逐项核对最终剪贴板文本的范围和字段。执行完整 Verify 与独立审查。 <!-- comet-task:dea87fc9-e94d-40cf-ac91-30dfc9aa6bf8 -->

```

## openspec/changes/share-run-diagnostics-for-github/.openspec.yaml

- Source: openspec/changes/share-run-diagnostics-for-github/.openspec.yaml
- Lines: 1-2
- SHA256: 8b9ca21166cdd3c46632a2940df3f168401ed9ca6c4739046c69727cb80aad68

```md
schema: spec-driven
created: 2026-11-29

```

## openspec/changes/share-run-diagnostics-for-github/specs/desktop-observability-dashboard/spec.md

- Source: openspec/changes/share-run-diagnostics-for-github/specs/desktop-observability-dashboard/spec.md
- Lines: 1-37
- SHA256: d9f4f6e9e0b1c78d1d278752bd5801083668058967172c7209de4d52e3f6f55b

```md
# Spec Delta

## ADDED Requirements

### Requirement: 运行详情支持一键复制当前 Run 的诊断摘要

桌面应用 MUST 在选中 Run 的「运行与诊断详情」中提供可通过鼠标和键盘激活的复制操作。操作 MUST 将该 Run 的有界 Markdown 写入本地剪贴板，并反馈结果。应用 MUST 提供与该次复制一致的可预览文本；写入失败时 MUST 允许手动选取该文本。操作 SHALL NOT 上传数据、打开 GitHub、创建 Issue 或推进 Run。

#### Scenario: 从多个并行 Run 中复制一条 Run

- **WHEN** 用户放大一条 Run，打开「运行与诊断详情」并激活「复制诊断摘要」
- **THEN** 剪贴板包含可直接粘贴的 Markdown，只包含当前 Workspace、Change、Run 三元身份下的安全事实
- **AND** 界面显示成功反馈；用户切换 Run 后原摘要和反馈不串入新详情

#### Scenario: 本地剪贴板不可用

- **WHEN** 生成摘要成功但写入剪贴板失败
- **THEN** 界面显示所生成的可选文本和手动复制提示

### Requirement: 诊断摘要使用有界且可追溯的观测事实

桌面应用 MUST 根据与当前 Run 关联的 Runtime 观测生成诊断摘要，包括可确认的执行版本、阶段与状态、当前工作、已批准策略、最新阻塞或等待、相关的首个已知异常和有界的近期变化。已有 Verify 观测时 MUST 区分 Attempt、Gate 与证据可用状态。关联身份 MUST 以报告内代号表达。摘要 SHALL NOT 包含凭据、路径、远端与仓库名称、环境变量值、输入正文、任意诊断正文、命令行及其输出。

#### Scenario: 一次异常后又发生多轮回退

- **WHEN** 当前 Run 有已接收的 Verify 异常，随后多轮返工及重新验证，其中近期窗口不再包含初始异常
- **THEN** 摘要包含已保留的相关首条异常和有界的近期回退，并提供可判断关联的阶段、原因代码和证据代号

#### Scenario: 当前或历史观测不完整

- **WHEN** 运行版本、早期事件或证据由于旧包、日志缺口或压缩前未接收而无法确认
- **THEN** 摘要保留可证实的事实并点明缺失或过期的范围，不从其他 Run 或产品自身版本推断

#### Scenario: 观测或本地环境带有敏感字段

- **WHEN** Runtime 事实关联本地绝对路径、凭据、私有地址、文件内容或任意诊断文字
- **THEN** Markdown 仍只含允许字段和报告内代号，生成及复制不扩大团队遥测的事件或内容

```
