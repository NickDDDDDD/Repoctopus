---
change: share-run-diagnostics-for-github
design-doc: openspec/changes/share-run-diagnostics-for-github/design.md
base-ref: 3a73adf5d576358b01cb683c935cdea24ba09d06
archived-with: 2026-11-30-share-run-diagnostics-for-github
---

# 诊断复制实施计划

<!-- comet-task-authority: openspec/changes/share-run-diagnostics-for-github/tasks.md -->

<!-- comet-task-ref:75da41e7-e6d4-4d7d-94ed-9b185ea9c7a3 -->

1.1 从选中 Run 的现有投影生成允许列表内的基本 Markdown。在「运行与诊断详情」接入一键复制。验收时直接从剪贴板取得当前阶段、状态和已知版本，确认全程只有本地复制。

<!-- comet-task-ref:2e8f36d9-f6ea-41e7-bf23-4d36d7ab8ab0 -->

1.2 补齐当前 Work、等待、恢复与 Evidence 事实，加入报告内关联代号和有界历史。验收覆盖连续回退、观测重放、重启后保留首个相关异常，以及覆盖缺口和大小限制。

<!-- comet-task-ref:8c0be186-12d9-4458-ad8d-7201694e2116 -->

2.1 补齐可展开的同份文本、键盘操作、成功反馈和剪贴板失败恢复。验证并行 Run 切换及敏感字符注入，核对默认 SigNoz 输出，更新桌面指南。

<!-- comet-task-ref:dea87fc9-e94d-40cf-ac91-30dfc9aa6bf8 -->

2.2 用 Windows 实际候选包和 Electron 跑两条模拟多仓 Run。验证已知 Verify 受阻和重复恢复，逐项核对最终剪贴板文本的范围和字段。执行完整 Verify 与独立审查。
