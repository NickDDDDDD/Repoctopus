# 工作流 Skill 与 MCP 作用域合入验证

Tested implementation commit: `25ef31fa680c9560b936f59ef5e6da0895a4a1d8`

Package content SHA-256: `bf4e44761463626ae244f003a28c818330ac40bb8fcac8c3bcfd3ad9f8fe0b13`

Package files: `515`

Package content bytes: `7350643`

## 合入检查

在独立的临时工作树从本地 main 的 `9b1cc2a1` 快进到候选实现。合并树和候选树相同。使用锁文件安装依赖，执行 `npm run build` 与 `npm run typecheck` 均通过。CLI 和桌面端来自同次构建。

## 包内容和执行契约

用 `npm pack --ignore-scripts` 打包，通过仓库的 `packageContentDigest` 计算上方内容摘要。在临时目录解包，把 `REPOCTOPUS_SKILL_PREVIEW_PACKAGE` 指向解包目录。执行 `test/e2e/skill-preview.e2e.test.ts` 中的三级继承、已有绑定和未知工作三项测试，均通过。该实验使用构建环境的依赖，检查打包产物对九类工作的实际预览。

工作流回归覆盖一次全局指导贯穿 Open 至 Archive 的单仓运行、单仓和多仓外部宿主的工具能力缺失与成功提交。归档和发布分别从冻结组合读取指导。验证使用受控宿主，未接入真实第三方服务器。外部宿主仍负责连接、工具隔离和如实报告。

## 归档后复核

产品实现提交为 `fc04fd00`，独立验收以 `fac7feea` 为候选。Comet Native 的五项验收均通过，包含 259 项回归和 3 项端到端测试。[独立验收报告](../../docs/comet/archive/2026-12-15-add-scoped-skills-and-mcp/verification.md)记录了各项依据和测试范围。

归档提交 `25ef31fa` 仅新增 Native 归档和正式规格。该目录由 npm 打包规则排除。归档后重新执行类型检查、158 项相关测试和包内容检查，核对产品代码及包摘要与原候选一致。
