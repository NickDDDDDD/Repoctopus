---
comet_change: share-run-diagnostics-for-github
role: technical-design
canonical_spec: openspec
archived-with: 2026-11-30-share-run-diagnostics-for-github
status: final
---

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
