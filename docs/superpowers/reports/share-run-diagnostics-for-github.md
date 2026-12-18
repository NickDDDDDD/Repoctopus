# 桌面 Run 诊断复制验证

在 Windows 桌面详情中点击「复制诊断摘要」，以系统剪贴板实际读到的 Markdown 对照独立 CLI 进程持久化的 Run 状态。旧版安装包复现缺失入口。候选包、执行命令、验证场景和结果见[实包验证报告](../../../verification/share-run-diagnostics-for-github/verification-report.md)。

独立审查覆盖 Electron 剪贴板权限、不同 Run 的隔离、Gate 与后续等待原因、历史裁剪及远端遥测字段边界。诊断信息由本机生成，用户可先展开查看，再自行粘贴。只有观测到的事实进入摘要，缺失的历史或版本显示为未知。

Comet Build 和 Verify 的收据分别以当前提交的构建命令和全量校验命令为准。
