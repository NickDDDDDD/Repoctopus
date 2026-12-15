# 统一续跑与 v1.1.0 集成验证

Tested implementation commit: `9edaeb66942958d96171b86ccd228596ffa1f9da`

Package content SHA-256: `2d9dd7f8a5ddfc6c0498d9e2669a4a3514684223626bc08cc11fba82f4b6923a`

Package files: `518`

Package content bytes: `7364448`

## 合并决定

同步 main 的 v1.1.0 后，旧 Design 认领的核验和撤销仍使用同一次受保护提交。新旧恢复命令复用这条路径。保留内置插件的单一直接前驱规则，针对 v1.1.0 的完整实现指纹与已审查目标做精确匹配，只有 workflow-runs 变化且各插件配置保持一致时允许续跑。未知组合或配置漂移仍阻断。参见[运行时状态](../../docs/runtime-state.md)和[原始验收](../unify-runtime-run-upgrade/verification-report.md)。

## Windows 实包复验

使用 npm pack 生成候选包，重新打包核对 SHA-256 均为 `fe1f808afdbad7c2ad036a9787d792cf185d5771c0c8f9a3f5c8d6a6819c0c09`。版本标签沿用当前 main，此包仅用于验证。通过公开 v0.1.10、v1.0.0 与候选包执行三仓 branch 隔离的 `test:windows-multirepo-package-e2e -- <candidate> --design-upgrade <old> <control>`，5 项检查通过，终态 completed。旧版阻断、新包预览和续跑、保留有效工作包、冷恢复、模拟发布响应丢失及终态回读均符合预期。

14 个测试文件的 213 项回归通过，涵盖旧认领、组合与权限、Skill、项目配置和升级。另通过类型检查、ESLint、架构和来源检查。

在 `f82229f5` 的实包验证后，仅修正文档工作流解析正式版本的方式。GitHub 上更新的预发布标签不会覆盖稳定版安装链接。文档构建通过并核对安装页指向 v1.1.0。再次验证打包内容与实测版本相同。
