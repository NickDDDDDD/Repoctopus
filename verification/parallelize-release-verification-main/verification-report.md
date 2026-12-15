# 发布并行化合入 main 后的实包验证

Tested implementation commit: `2a0319e77dec0b9c5dfb18b0c916ecf12588b368`

Package content SHA-256: `9f7cb304e130f547e9d27b47a619958a20b8bf4013bb05fd0f51483d734450ea`

Package files: `529`

Package content bytes: `7472635`

## 合并范围

本地主线 `cc96caca` 与 [Native 候选分支](../parallelize-release-verification/verification-report.md) 的 `ac1cded0` 合并。原分支的实包回执对应不同字节，保留原记录，在合并提交上重新构建、打包并验收。

## Windows 实包验证

Windows 上以 Node.js 24.21.0 构建并运行 `npm pack --ignore-scripts`。四路检查共用同一份 `repoctopus-1.1.0.tgz`，大小 1,621,321 字节，压缩包 SHA-256 为 `7efa17e949435ebe22b9c87505a79fddc3584cf0ac8e8fa88d43da8352155bce`。

指定该候选包后，安装测试及隔离 npx 的版本、帮助和项目探测通过。其余三路使用独立临时仓库，均到达 completed。按固定场景顺序调用发布脚本的 `assertWorkflowAcceptance` 和 `assertUpgradeAcceptance` 复核候选、历史包和终态，全部通过。

| 场景 | 起始版本 | 回执耗时 |
| --- | --- | ---: |
| [同版三仓](same-version.json) | 合并后候选 | 316.338 秒 |
| [Build 升级](build-upgrade.json) | v1.0.1 | 323.217 秒 |
| [Design 升级](design-upgrade.json) | v0.1.10 经 v1.0.0 | 518.450 秒 |

三份回执的起止时间合计覆盖 541.584 秒，单项耗时之和为 1158.005 秒。数据来自同一台 Windows 机器并发执行，未测量独立串行基准或托管 Actions 发布总耗时。

## 合并检查与边界

- 通过 npm 运行 5 个 CI 和发布契约文件及安装测试，合计 41 项通过。首次直接调用 Vitest 时安装用例缺少 npm_execpath，改由仓库 npm 脚本运行后通过。
- Vitest 文件清单共 239 个，四组分别为 236、1、1、1。排序后与完整清单相等，且每个文件只出现一次。
- CLI 与桌面构建、两组类型检查、Lint、生成物、架构、品牌、来源、Dashboard 和 15 项 OpenSpec 规格校验通过。
- 合并后未重跑全量测试或安装桌面应用。分支验收时记录的 Windows 资源锁竞争仍待单独处理。此次未推送或发布。
