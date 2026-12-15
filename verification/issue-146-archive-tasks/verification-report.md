# #146 · 核验归档任务的已完成状态

Tested implementation commit: `c37449ed35538052a8c4fcf9ee1114ebca3732c1`

Package content SHA-256: `4f2b90be1537ca205d1fd143e260c9c5e65ef2e23d12b98aafc292171f3f54f6`

Package files: `520`

Package content bytes: `7422093`

## 现场与复现

[用户给出的差异](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7752719434)仅在归档目录的 tasks.md。第 26 行起，任务 3.1、3.2、3.3、3.4、4.1、5.2 在归档提交中已完成，在重放结果中仍待办。现场没有说明具体是哪个进程在何时写入勾选，不能从文件差异推断。

Windows 下以 OpenSpec 1.14.3 建立独立 Store。合成六个待办任务、七条需求和六份文件。用 --yes --store r3-workspace --json 执行外部归档，隔离 checkout 用 --yes --json。两边均保留六项待办，write-tree 同为 `5649f819156b1c7202b9a6ee4bd537c054f65eb3`。--yes 允许在存在未完成任务时继续，未观察到自动勾选。

将六项已完成状态随归档提交写入 Git，修复前的核验在 tasks.md 第 26 行拒绝。旧逻辑把归档前 Git 版本重放出的复选框当成唯一正确版本，没有引用同一 Run 已通过的 Verify 记录。

## 约束

- 沿用 acceptedClosureWork 对原 Build Check、Verify 输入及其摘要、通过的证据包、归档预检和关闭结果的核验。只将原 Verify 输入中的任务 ID 及修订摘要传给 Provider。不会依据已发布文件补造完成记录。
- 只有本次重放实际生成的归档根 tasks.md 进入这项额外核验，模式必须为普通 100644。复用任务解析规则，要求完整集合、唯一 ID 和任务版本一致，逐行只允许任务行从未勾选变成小写 x。保留 .11 对 CRLF 与 LF 的处理。
- 证据缺失或重复、版本不符、撤销勾选、正文或验收关系变化、普通示例勾选、混入主规格变更均拒绝。Git 提交链、配置证明及目标发布 OID 仍单独验证。

## 实包验收

使用 scripts/windows-multirepo-package-e2e.mjs 和三个独立 Git 仓，发布端为本地 HTTPS 模拟服务。入口安装公开 .8，设置 REPOCTOPUS_EXTERNAL_ARCHIVE=1、REPOCTOPUS_RESTORE_CONFIG=pushed、REPOCTOPUS_BEFORE_RECOVERY_TGZ 指向公开 .11、REPOCTOPUS_RECOVER_TGZ 指向 .12。Build Check 后补配 Verify，保留 Runtime 实际生成的两项任务勾选，延后到外部归档提交一起写入。模拟同样的树差异，未修改 Run 文件。

首轮实验曾在预检前将待办版本放回工作目录。证据检查以 evidence.inputs-unavailable 正确阻断，因为此时工作目录与 Runtime 已接受的完成记录不符。恢复实验期间保存的 Runtime 产物后，同一 Run 继续。修正验收脚本后，第二轮从初始化开始保留工作目录中的已完成勾选，直到外部归档时才和其他文件一并提交，Git 基线始终未勾选。

首轮公开 .11 在归档 tasks.md 报 content 差异，.12 接管后恢复同一 Run。重复调用没有二次接管。错误父提交仍被拒绝。发布的规格 OID 为 c568c8e，后继的配置恢复提交 3ae6dde 未被当成归档。模拟响应丢失前后写入数均为 21，三个 PR，终态 completed。

第二轮从干净环境开始，不在预检和归档之间改写任务文件。Git 对比确认 ad7cbed 到 4c4a6fa 中的任务文件仅有两项从待办到完成。公开 .11 在任务文件拒绝，.12 在同一 Run 恢复到 delivery.publish，再次恢复没有重放接管。规格发布使用 4c4a6fa，未包含配置恢复提交 10a303e。模拟响应丢失前后均为 21 次写入，三个 PR，终态 completed。两轮用两项真实工作包任务复验，六个指定编号和第 26 行由单独 Git 回归覆盖。

## 其他验证与边界

相关 38 个测试文件共 455 项通过。类型、架构、lint 通过，验收脚本修订后单独复核了语法、格式和 lint。重复打包及[公开下载](https://github.com/NickDDDDDD/Repoctopus/releases/tag/v1.0.3-issue146.12) SHA-256 为 `50dac4b48663b11ceea9164a22dd87986a4b83aad055d054168b03fc7febd398`，npx --version 与 run recover-archive --help 通过。已[回帖给出原 Run 的复测步骤](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7752921333)。未接触报告者的私有 Git 对象，现场结果待确认。
