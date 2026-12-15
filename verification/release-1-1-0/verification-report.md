# Repoctopus v1.1.0

Tested implementation commit: `9b690aeb8de1df4651b6437e74232b01309a58f8`

Package content SHA-256: `191b7877ba739eaff16ad44912a3a149eca63d8f34ddbaf2c8c2f4538764bd72`

Package files: `515`

Package content bytes: `7350643`

## 版本和兼容性

本版新增全局、阶段和具体工作三个作用域的 Skill 与 MCP 配置。旧的 `skillBindings` 继续生效，既有项目无需迁移。按向后兼容的功能新增，从 v1.0.2 升至 v1.1.0。配置示例和宿主的授权边界见[使用说明](../../docs/skills.md)，设计约束见[正式规格](../../docs/comet/specs/scoped-workflow-capabilities/spec.md)。

## Windows 候选包验证

在独立工作树按锁文件安装依赖并构建 CLI 和桌面端。通过 `npm pack --ignore-scripts` 生成本地候选包，使用仓库的 `packageContentDigest` 计算上面的内容摘要。将 `REPOCTOPUS_SKILL_PREVIEW_PACKAGE` 指向解包目录，使用构建环境的依赖验证预览行为。10 项预览端到端测试及 158 项相关回归测试全部通过。隔离 npx 检查通过版本、帮助和项目探测 JSON 协议。桌面渲染进程类型检查、ESLint 和架构检查通过。

MCP 测试使用受控宿主，未连接第三方服务。正式安装包和 CLI 压缩包由 GitHub Release 工作流从合入提交生成并验证。正式下载文件以同一发布页的 SHA256SUMS 为准。
