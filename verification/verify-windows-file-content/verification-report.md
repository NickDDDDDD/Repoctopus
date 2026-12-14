# Windows 文件内容一致性验证

Tested implementation commit: `0b9d7a77a28743dbb0540ef34c2abcf0e3c4dc54`

Package content SHA-256: `f1773334e11761837b836d4cf927c9e62656b4976ccd2e06606b8f2d53c6ab9e`

Package files: `509`

Package content bytes: `7244251`

## 实现与来源

Windows 运行 Node.js 24。新增的并发回归在旧实现上出现 10 个失败。采用 Comet 0.5.9 的文件后，内容一致性、文件系统安全及两组来源测试合计 46 项通过、1 项跳过。来源脚本的开发测试夹具同步带入共享校验模块。类型、改动文件 lint、架构、严格规格校验和指定 COMET_UPSTREAM_ROOT 的来源核对通过。

## 磁盘实测

- 在 beforeFinalCheck 钩子中将同一文件从 alpha 覆盖为 bravo 并恢复修改时间，实际读写磁盘，不模拟 stat。每种实现分别执行 1,500 次读取与 1,500 次摘要。旧实现接受旧值 3,000 次。当前实现与独立加载的 Comet 0.5.9 对照均返回 changed 3,000 次。另有确定性回归固定观察到的时间，确保覆盖时间戳相同的分支。
- 4 MiB 热缓存文件，每种操作取 25 次中位数。读取约从 4.17 ms 增至 6.09 ms，摘要约从 3.87 ms 增至 7.01 ms。这组数据仅代表本机的单文件开销。内容复核不提供最后一次观察之后的文件锁定。

## 实包

- 同一份本地 tgz 的 npx 版本、帮助、探测及 package-e2e 通过。直接启动 Vitest 缺少 npm_execpath，改用项目 npm 脚本运行通过。
- Windows 三仓使用实包完成初始化到归档、首包后冷恢复、发布响应丢失后去重和终态恢复。共用同一个 Run，终态 completed，耗时约 296 秒。[脱敏回执](windows-receipt.json) 记录的是压缩包摘要，页首为解包内容摘要。
- 测试使用隔离仓和本地发布模拟服务。未公开发布版本，未测试旧组合跨版本续跑。工作流简化的调研与约束见本次 Change 的 design.md。
