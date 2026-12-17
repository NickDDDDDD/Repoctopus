# 普通任务回报与运行依赖验收

Tested implementation commit: `ce231040ed0255ef99131926a3e7bd88800ef15b`

Package content SHA-256: `e27f049cc8e04e3204580c476d153d65dc5cf7cfe3a274a26268f4a15ab4c342`

Package files: `550`

Package content bytes: `10253129`

## 复现环境

Windows，Node 24.21.0，本地源码基线 8702a530。使用 npm run build 和 npm pack --ignore-scripts 构建，压缩包 SHA-256 为 `92c71d452297557eb66466cc694f6b5a8184a41881d21d805f434bb46c8984fc`。在临时目录安装生产依赖。运行 npm run test:windows-multirepo-package-e2e -- <候选包>，分别追加以下参数。参数供测试夹具选择案例，新建业务 Run 仍使用统一的 Shape。

| 案例 | 结果 |
| --- | --- |
| --tasks-hotfix | 同一执行者提交候选并领取 Verify。含起止命令共 8 次调用，0 失败，0 次额外状态查询。 |
| --tasks-full | 候选与领取分开，共 9 次调用，0 失败，0 次额外状态查询。 |
| --recover-submitted <1.2.0 正式包> | 已提交的结果只结算一次，旧路径为空与手动结束通过。终态 manually_ended。 |

两个新建案例均使用两个业务仓、临时本地 Git 远端。确认冷启动后使用模板交回检查，未填写 HEAD、任务 ID、验收 ID 或摘要。逐条检查真实标记文件及回归结果。Verify、关闭、发布的执行者均先检查 packet，再用原 action 报告。团队检查、显式发布、最终分支 OID 均通过。调用统计从 run start 到首次 archive-prepare，不含发布、Agent 编写代码或用户等待，不据此推断总工时。1.2.0 正式包 SHA-256 为 `0ee89b0a6759fac891c829c49932db29e2490fae0d22ddadeeb60618bc7db292`。

## 判定边界

- 仅一个验收项可以省略 covers。多个验收项按获批版本的顺序编号，允许一项检查覆盖多项。验收结果仍需显式判断，自动映射不代表通过。
- 复用原领取和存储中的 packet。手工报告不替代独立复核、MCP 调用事实、独立授权或团队检查。已有的显式接口仍可使用。
- 运行时保留原组合与证据身份，在操作边界重新判断。只接受依赖外的实现变化，配置、契约、权限和无法解释的变化继续拦截。旧版本升级仍核对审阅过的目录，不能用任务协议的优化放行。
- 26 项定向测试通过，网站构建 17 页，导出 16 个 Markdown 页面，链接、锚点及侧边栏检查通过。

## 跨进程恢复

在候选安装包再次运行 --tasks-full，在领取 Verify 与提交结果之间短暂更改隔离安装目录中的 consistency-command 实现。新进程重新读取目录，检查团队必检与逐仓发布通过，轨迹没有 composition.changed，未重发工作。夹具在 finally 中恢复原始字节。同一个复核场景中的相关依赖、配置、权限及未决结果反例由 test/historical-run-upgrade.test.ts 覆盖。

定向命令为 `node node_modules/vitest/vitest.mjs run test/cli-task-flow.test.ts test/task-flow-service.test.ts test/historical-run-upgrade.test.ts test/composition-compatibility.test.ts`。网站检查使用 `npm --prefix website run build`。
## 对照 [#169](https://github.com/NickDDDDDD/Repoctopus/issues/169) 的 CLI 摩擦

[官方 1.2.0 对照](../simplify-openspec-lifecycle/verification-report.md) 记录 58 次原始调用，扣除 17 次主动查询和 1 次故意传错规格后为 40 次。上版任务协议为 9 次，当前合并领取为 8 次。前一轮已经完成大部分往返压缩。本轮重点是减少手填协议字段。

以下为最终候选包在相同起止点的测量。

| 边界 | 合并领取的修复场景 | 分开领取的功能场景 |
| --- | ---: | ---: |
| run next 准备 Shape | 5.759 秒 | 5.758 秒 |
| run decide 读取答复文件 | 5.949 秒 | 6.024 秒 |
| run next 交回候选及领取 | 16.274 秒 | 12.792 秒 + 4.199 秒 |
| run next 交回 Verify | 16.533 秒 | 16.355 秒 |
| archive-prepare | 17.371 秒 | 17.291 秒 |
| start 到 archive-prepare 的 CLI 合计 | 68.308 秒 | 68.953 秒 |
| 上述区间墙钟耗时 | 73.329 秒 | 73.950 秒 |

两个场景的两次 archive-publish 均在统计窗口之外，较慢的一次分别为 22.395 秒和 22.131 秒。均为本机同时运行回归时的单次观测。原报告中现场两分钟超时的环境未复刻，仍需关注慢仓库、网络和检查耗时。

使用带 BOM 的 UTF-8 文件 `中文 参数校验.json` 传入含空格的中文参数，故意省掉 work-outcome 其余选项，预检一次列出六个缺项，没有进入调度。正常任务可直接填写模板，复杂 argv 可使用 --args-file。测试覆盖 Windows 直接传文件，未验证每种 Git Bash 到 cmd 的转发方式。宿主审批和拦截策略仍由各宿主管理。未统计真实 Agent 编写临时脚本的次数。
## Agent 可见的输入契约

检查两套已安装 CLI 的实际 JSON 响应。Shape、审批、候选、Verify、归档意图和归档工作结果均包含当前 inputSchema。Shape、候选和回报复用 Zod 定义，审批与发布意图复用仓库的 JSON Schema。每次仅传当前输入，保留原授权和跨项校验。等待用户审批时不提供自动执行的 argv。

按 commands.jsonl 核查从 run start 至最终恢复的全部 Repoctopus 进程参数。修复场景没有非 ASCII 参数，中文业务内容随 UTF-8 JSON 文件传递。功能场景故意使用两个含空格的中文文件名，两种写法均通过。平台 shell 的审批不在产品权限内。

## 回归记录

初次全量套件发现来源清单内 Runtime 目标文件的摘要未更新，且旧版本测试快照带有新版额外的契约摘要字段。核实变更后更新目标摘要并按发布时的数据结构还原夹具。随后全量通过。补充 Agent 输入 Schema 后，首轮 Lint 发现一个测试匹配器的类型问题，已修正。

在 ce231040 固定提交重跑 `npm run verify` 返回 0。246 个测试文件通过，1 个跳过，1727 项通过、4 项跳过、0 项失败。15 份 OpenSpec 规格全部通过严格校验。生成文件、品牌、架构、来源、Dashboard 台账和管理报告的安装包摘要检查通过。

## 与 Comet Native 0.5.9 的区别

参考 [Native 任务结果回报](https://github.com/rpamis/comet/blob/0.5.9/assets/skills-zh/comet-native/reference/commands.md) 及 npm 包的 native-sdk-task-command.js 和 native-sdk-continuation.js。实际领取的 Shape 和 Build 都按当前任务给出 instruction、resultTemplate 及绑定 action 与 session 的 next.commandArgs。模板通过占位值提示候选枚举并预先填入验收 ID。观察到的 schema 为协议版本标识。Repoctopus 复用任务模板思路，额外附带当前输入的 JSON Schema。保留独立的 run decide 和发布命令，避免普通任务回报被当作用户授权。
