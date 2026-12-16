# Repoctopus v1.2.0 引导更新与旧任务兼容性验证

Tested implementation commit: `05abc4cf6c1268dd0d3ff1d3e92521d8ad769d67`

Package content SHA-256: `f4a92b52e2e5e4c6ccec0946f98f3fc7d4f3c35bf2daf912d90139ca15ad9576`

Package files: `529`

Package content bytes: `7492089`

## Windows 候选包验证

在 Node.js 24.21.0 上构建并以 `npm pack --ignore-scripts` 打包。候选 `repoctopus-1.2.0.tgz` 的压缩包 SHA-256 为 `41c4ecd10270d8494c0b5b8baefae3ffe6fb5470e70b24ba43484d284d635ff1`。

- 通过 `REPOCTOPUS_PACKAGE_CANDIDATE` 指定该文件，生产依赖安装与 JSON 协议测试通过。独立 npx 缓存下的版本、帮助及项目探测通过。
- 在独立消费者目录安装同一文件，设置 `REPOCTOPUS_ONBOARDING_PACKAGE_ROOT` 后运行引导刷新端到端场景。未检出业务仓时，预览无写入，拒绝保留原文件，批准保留区块外团队文本和配置，再次检查返回 `current`。该场景与引导归属测试合计 19 项通过。

## 旧任务兼容性

与 `6b6a9846` 的内置插件清单逐项比对，只有 `project-onboarding` 和 `project-onboarding-command` 的代码及描述摘要变化。权限、状态格式和配置摘要保持不变。沿用旧版来源清单和配置检查，更新迁移目标指纹，按原始的接入命令和服务摘要重建历史测试输入。

`historical-run-upgrade`、`scoped-run-upgrade`、`release-upgrade` 三组共 18 项通过。多仓全流程、跨版本 Build 和 Design 恢复与桌面安装验收由正式发布工作流另行执行。
