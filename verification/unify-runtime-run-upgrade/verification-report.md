# unify-runtime-run-upgrade

Tested implementation commit: `8b73f6c02b341d422dfc6856ce7ff232a85faebe`

Package content SHA-256: `3d5e7e33536c8b313a525765c3106e2220674e6f8dadd3676be533d861cec55f`

Package files: `517`

Package content bytes: `7334081`

## Windows 多仓与历史 Run

在 Windows x64 上安装公开 v0.1.10，并用 v1.0.0 对照直接续跑阻断。分别在 current 和 branch 复现 Verify 后归档前的 Design 返修循环。current 运行早期候选，branch 运行本报告绑定的最终包。两轮沿用原 Run 归档到 completed，各产生 3 条模拟 PR。规格 PR 响应丢失后恢复，终态重复观察没有额外创建。实际使用隔离 Git 远端、脚本宿主及本机模拟 PR 服务。

最终 CLI 归档文件 SHA-256 为 `b734d58be83c388f9382aa909722b3860bdbb1734603ef420ae34f0a2859fee3`。只读预览没有改动状态。错误分支、未核实新提交、无匹配回执的勾选均被拒绝。resume 显式审核后只采纳一次，旧命令重复调用无副作用，原后端包得到保留，修订设计重新审批并仅重做前端。

## 相关检查

13 组回归共 117 项通过，另通过类型、架构、ESLint 和产品站点构建及链接检查。Comet Native 的独立验收和约束见归档的统一升级规格。其他未知协议仍需明确适配，不能用软件版本号推断兼容性。
