# #146 · 恢复 CodeHub 规格分支的手动 MR 交接

Tested implementation commit: `e2326a09309ad680ebd05dfac8fa039a7c7eff56`

Package content SHA-256: `8c98ab07a6928739a04221655988001d4673bdfac3afc874f00e6f010401acd1`

Package files: `520`

Package content bytes: `7431677`

## 报告与判断

[最新反馈](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7753627950) 中，.13 已通过业务仓，Workspace 远端识别失败。此前三仓实包用的都是同一种域名，漏测了业务仓与 Workspace 使用不同 CodeHub 域名的情况。两个发布入口都调用同一身份判断，但旧规则仅识别 codehub.huawei.com 和它的子域，不识别 codehub-区域.huawei.com。

旧包已经写入规格发布意图并推送分支，在查询 MR 时拒绝了远端身份。只修改域名判定会使下一次请求改为 branchOnly，与旧意图不符。回归用例先证实了旧代码拒绝这次续跑。

## 恢复边界

- 仅在显式选择手动 CodeHub MR 且身份匹配时，允许已推送、尚未开始创建 MR 的规格发布转为手动交接。重新读取远端 OID，复用原日志 ID、意图、分支和提交，通过原有并发写入校验记录交接方式。已完成交接的请求可重复核验。
- 远端分支不同、OID 漂移、未显式授权、相似域名、MR 正在调用或创建结果未知，均不允许用这条路径代替原有校验。保留 .13 的两个变更插件的精确前驱身份。
- Windows 测试使用三个真实 Git 仓与本地 HTTP 服务，通过 Git 的 curloptResolve 分别将两个域名映射到回环地址。没有访问报告者的内网、仓库或真实 CodeHub API。

## 验收与结果

以 .8 为起点，使用 scripts/windows-multirepo-package-e2e.mjs 和两个包参数 REPOCTOPUS_CODEHUB_HANDOFF_TGZ（.13）、REPOCTOPUS_CODEHUB_REGIONAL_TGZ（.14）。沿用上一轮独立策略、外部归档、后续配置恢复已推送的环境。业务仓使用 fixture.codehub.huawei.com，Workspace 使用 codehub-dg-y.huawei.com。

1. 原 Run 接管归档后，.12 在业务仓报 Unsupported GitHub remote identity。远端写请求数为 17。
2. .13 使用 --codehub-manual-mr 完成业务交接，在规格仓复现相同错误。远端写请求数为 18，增加的一次正是规格分支推送。
3. .14 在同一 Run 使用同一 policy、同一参数和第 1 次发布尝试到达 completed，远端写请求仍为 18。manualMergeRequests 中有两个业务仓和一个规格仓。规格源分支为 repoctopus/archive/verify-package-workflow-df6cb59e1be6，提交 6d861265。没有调用 MR 创建接口。终态 resume 和 next 冷恢复通过。

初轮测试里注入的模拟 Git 端口位置错误，调整测试后重跑。最终 53 个测试文件共 559 项通过，类型、架构和 lint 检查通过。重建与[公开下载](https://github.com/NickDDDDDD/Repoctopus/releases/tag/v1.0.3-issue146.14)核验的压缩包 SHA-256 均为 `edab343bf5bc55af083ca68cabe6de1e60a60eb19f9c45b9a9e5bdd476895ee3`，公开 URL 的 npx 版本及命令帮助验证通过。

[已回复报告者](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7753813586)。尚待用户在企业环境确认，手动 MR 创建与合入由团队处理。
