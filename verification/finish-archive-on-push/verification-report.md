# 一次验收与 Git 分支交付

Tested implementation commit: `67ec0ccb1a7eb828c049a6f20d2598745189871d`

Package content SHA-256: `4dfb7a2d4bca52e539a81319aae0fe89945bb19cd8ff826c34c6e56d85f52cc9`

Package files: `530`

Package content bytes: `7494666`

候选包为本地构建的 `repoctopus-1.1.0.tgz`，压缩文件 SHA-256 为 `6e7efe82b5455f73e4b633291efe6b8a789dd9bc09e354a263cd552585e2763e`。保持项目当前版本号，使用不同的文件摘要区分已发布的 v1.1.0 包。没有发布新版本。

## 依据与边界

- 对照 [Comet Native](https://github.com/rpamis/comet/blob/0c779fb0c283e74ecc1cf995a0152787f70a42c6/assets/skills-zh/comet-native/reference/commands.md#L51-L61)，Host 一次提交所有验收项，补正沿用原调用。团队必检由 Runtime 依据真实输入和复用策略结算。
- 参考 [Comet 推送后单独处理评审](https://github.com/rpamis/comet/blob/0c779fb0c283e74ecc1cf995a0152787f70a42c6/domains/comet-native/native-workspace-finish.ts#L1310-L1329)和 [#146 现场报告](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7754109827)，不按远端域名推断托管平台。分别记录每个业务仓和归档规格的真实源分支、目标分支与提交号。只有这些分支全部核实后才完成。后续创建 MR 和合入由团队处理。
- 冻结计划仍核对原策略和发布坐标。历史调用未决时不覆盖，不把授权当作已完成证明。已返回的历史 MR 回执保留。新包不连接企业托管服务。

## Windows 实包验收

分别在隔离临时目录运行 Workspace、web-front、backend 三个 Git 仓。各场景有独立的 Store 和远端，使用同一组固定名称，Run ID 可相同。每轮由第一进程完成首个工作包，第二进程在同一 Run 恢复。Git 服务写入规格提交后断开响应，并在短时间内拒绝读取远端。恢复后核对三条分支回执和实际远端提交，检查再次 resume 和 next 不改变已完成状态。新建场景使用两个不同的主机名，服务仅监听本机。

| 验收场景                             | 开始时间 UTC             | 团队命令次数 | Archive 新增推送 | MR API 请求 | 结果      |
| ------------------------------------ | ------------------------ | -----------: | ---------------: | ----------: | --------- |
| v1.0.1 Build 冷恢复                  | 2026-12-16T01:26:11.082Z |            2 |                1 |           0 | completed |
| v0.1.10 经 v1.0.0 对照的 Design 恢复 | 2026-12-16T01:26:10.706Z |            4 |                1 |           0 | completed |
| 免配置验收与缺项补正                 | 2026-12-16T01:27:27.197Z |            0 |                1 |           0 | completed |
| Hotfix                               | 2026-12-16T01:27:29.008Z |            2 |                1 |           0 | completed |
| 完整流程与团队必检                   | 2026-12-16T01:27:28.082Z |            2 |                1 |           0 | completed |
| v1.1.0 冻结发布后确认交接            | 2026-12-16T01:26:11.406Z |            2 |                1 |           0 | completed |

业务分支在开发期间已推送，Archive 再次核对后只需推送归档规格分支。表中推送次数只统计 Archive。每轮回执中的远端提交与 `git ls-remote` 一一核对。运行方式见[独立验收说明](../../docs/install.md)。

## 回归与限制

- 对缺项、重复、空依据、过期输入、真实失败局部重验、重复失败暂停、历史 MR 未知与已完成回执、桌面投影和远端脱敏进行回归。桌面仅核对事件、投影与渲染测试，未进行人工桌面操作。
- 早期测试中对同一 Skill 改正文导致 v1.0.1 在 Build 之后触发摘要漂移。保留原有 Verify 与规格关闭 Skill，交付单独使用 `repoctopus-publish-branches`，不放宽运行时绑定。早期过量并发曾引发测试进程超时，随后限制并行数，未调高超时或取消断言。
- Pages 采用 main 上新增的可复制提示词，已执行站点构建、Markdown 导出与站内链接核对。未部署线上站点。
- 跨版本测试用公开 v0.1.10、v1.0.0、v1.0.1 和 v1.1.0 包，按受信摘要校验。Design 升级原先逐字比较 Contributor 快照，交付 Action 变化造成误判。现在重新计算来源与目标快照，仅承认审过的两端。旧 Build 和 Archive 的默认 Skill 组合只允许精确匹配的交接变化。团队自定义 Skill 发生真实变化时仍需处理漂移。
- v1.0.1 和 v1.1.0 分别在 Build、Archive 切换到候选包。未获明确授权的旧 MR 计划先返回提示并且没有远端写入。旧 MR 在途和已存在记录由业务及规格 Journal 的故障注入测试覆盖。历史 Design 的额外修订导致第二轮检查，这是候选输入的真实变化。
- 早期并发运行多套实包和 Git 测试时还出现过超时。相同限制下错开运行后，17 个文件的 147 项定向回归通过。各场景和逐仓提交号见[脱敏回执](branch-receipts.json)。
- 首轮全量检查发现旧目录身份、Skill 指纹和自举交付断言过期，Electron 首次激活时缺少可执行文件。修正测试基线后，在已安装 Electron 的环境复验。并发启动同一验收时，独占锁文件可能正在写入，读取到不完整内容。现在只在原有重试次数内重新竞争独占创建，持续损坏的锁仍会拦截。错开实包并发高峰后，相关 6 个文件的 29 项回归在原超时限制下全部通过。
