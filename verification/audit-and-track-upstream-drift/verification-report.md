# 上游审计与跟踪验证

Tested implementation commit: `1fff4ac3efe71a14ca72eb40d46984d94c6d2329`

Package content SHA-256: `97a68add98474a45c3284cc29ff83414ba1aac1b21dbc4cf739302ee6a6855a3`

Package files: `509`

Package content bytes: `7237009`

## 上游和门禁

- 2026-12-15 复核远端，DSH 和 Comet 均为 current，采用标签指向未变。审计范围、决策和已知差距见 [审计报告](../../third_party/upstream-alignment-audit.md)。
- 先观察到跟踪模块缺失。后续负例发现部分清单会误报 current，增加完整性校验。两个测试文件共 12 项通过，包括同名人工议题、跨页 PR、受管区外批注、重开、重复项、过期 main 和写入错误。读取 GitHub 两页 148 项和 main 提交时禁用了写入，返回 current。创建、更新和关闭仅用隔离 API 验证，实际工作流在合入后执行。
- CLI 与桌面类型、ESLint、构建与生成内容、架构、来源及 OpenSpec 严格校验通过。离线来源检查会拒绝无法在审计表中匹配的基线。

## Windows 对照实验

用相同的 Node 24 和独立临时文件分别运行本仓 `platform/filesystem/race-safe-read.ts` 和 Comet 0.5.9 的 `platform/fs/race-safe-read.ts`。两边均使用自己的 file-identity。每次先写入 alpha，用 bigint 读取，在两个入口的 hooks.beforeFinalCheck 中向原路径写入 bravo。读取上限 100 字节，摘要使用默认 SHA-256。

- 本仓返回 alpha 和以 8ed3f6ad 开头的旧摘要，最终磁盘内容为 bravo，摘要以 f144a690 开头。
- Comet 两个入口均返回 file changed while reading。只验证了函数级别的并发窗口，未声称已复现历史业务事故。本次未修改产品读取逻辑。

## 本地安装包

Windows 从 8bdea697 的本地包完成隔离 npx 和 [三仓验收](windows-receipt.json)，随后仅修正测试中的请求头断言。在上述实现提交重新打包，内容摘要、文件数和总字节与验收包一致。未触发 GitHub Release。
