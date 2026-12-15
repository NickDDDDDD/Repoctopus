# 归档前 Design 返修的跨版本恢复验证

Tested implementation commit: `fc2e00b7b85b4058be836b7088077708359d5cf9`

Package content SHA-256: `f3ac2db83349745c63feb58ff1a5350b1c47117f59962c643e904b126173ba3c`

Package files: `514`

Package content bytes: `7321913`

Windows 三仓隔离实验使用公开 v0.1.10 创建旧 Run。归档前提交前端实现和修订后的任务，验收覆盖仍引用旧编号，连续两次重派 Design。公开 v1.0.0 拒绝直接接管。专用命令完成一次受保护的交接后，公开 v1.0.0 保留后端完成凭据，重新审批并验证受影响的实现，沿原 Run 完成归档。模拟规格 PR 响应丢失后，三仓各一个 PR，重启没有额外发布。实验覆盖 current 和 branch，另有普通同版基线及由 GitHub 固定提交构建的 current 复验。详见 [独立验收记录](../../docs/comet/archive/2026-12-15-resume-legacy-design/verification.md)。

CI 首轮安装检查发现内部归档记录含本机绝对路径。随后仅调整 npm 文件清单并补充打包断言，排除 docs/comet，保留用户教程、示例、配置与交付 schema。该提交的 Windows 生产依赖安装及 JSON 协议测试通过，核对打包清单只移除了五个 Comet 内部文件。未修改公开 v1.0.0 的发布资产，未操作报告者的实际项目。

公开命名检查也按 npm 清单识别内部文档目录。独立夹具确认排除内部目录时检查通过，向公开文档加入相同命名或重新把内部目录纳入安装包时均会报错。该检查脚本不参与分发，已重新核对上述内容摘要。
