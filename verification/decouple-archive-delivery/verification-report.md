# 本地 Archive 与 Git 交付分离的三仓实测

Tested implementation commit: `56cabb4bd14b787f587a1ed5111c1e9ac380ce5a`

Package content SHA-256: `81065283ba04e9e9e08890f61587df4f767fae10a7a515e06dd376ee801a95f6`

Package files: `554`

Package content bytes: `10398876`

## 设计决定

遵循 [Comet Native 0.5.9 的工作区与 Archive 指引](https://github.com/rpamis/comet/blob/bdcf1567967e7dc37f3a20a2c0d3567a0853f2bf/assets/skills-zh/comet-native/reference/workspace.md#L23-L37)。新 Change 在开始时记录本地归档语义。Verify 逐项验收后，Runtime 按批准的 Shape、候选提交和当前结论归档 OpenSpec，完成即返回归档路径、文件和逐仓 Git 指引。Agent 依据已有授权决定是否继续交付，逐仓核对实际结果。未获得交付授权时保留现场。新 Run 无需发布意图、交付 Work、远端复核或发布回执。已经按旧协议启动的 Run 继续用原来的恢复路径。

当前目录允许保留无关修改。候选涉及的文件、明确声明的文件或子目录、项目配置、当前 Change 和正式规格受保护。宽泛的全仓授权以候选实际改动判定重叠。冲突、隐藏索引、候选漂移和受保护分支约束继续生效。切换新分支仍要求干净工作区。Shape 仍需要已发布的 Workspace 规划分支，Build 仍以本地提交为候选。离线承诺限于 Archive。

本地 Archive 在临时目录调用官方 OpenSpec，排除无关 Change 和历史归档。校验通过后保存写回所需的文件差异，先复制归档和正式规格，最后移除当前 Change 原文件。中断后只补未完成的写入，遇到第三方修改先停止。Run 完成后清除临时恢复记录。该记录仅用于本地文件恢复，不参与机器验收或 Git 交付。

## Windows 安装包对比

在同一工作树构建 npm 包，安装后用一个 Workspace 加两个业务仓和本机 HTTP Git 服务运行。基线取自[前次实测](../retire-machine-verification/verification-report.md)的 `d62220cd`。两版均使用待发版分支的 1.2.0 包名。计时从 run start 到首次 run archive 返回，包含冷启动、工程命令与进程间隔。前版终点包括远端发布，本版终点是本地归档。时间为单次观察，不能当作完整 Git 交付提速比例。

| 场景 | CLI | 全程秒 | Archive 秒 | 归档 Git | ls-remote | push | 归档 OpenSpec |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 前版默认 | 6 | 28.014 | 5.619 | 79 | 11 | 1 | 8 |
| 本版默认 | 6 | 24.408 | 1.978 | 16 | 0 | 0 | 8 |
| 前版团队 Skill | 6 | 28.593 | 5.674 | 79 | 11 | 1 | 8 |
| 本版团队 Skill | 6 | 24.799 | 1.965 | 16 | 0 | 0 | 8 |
| 前版业务分支未推送 | 6 | 30.051 | 7.829 | 109 | 17 | 3 | 8 |
| 本版业务分支未推送 | 6 | 23.998 | 1.950 | 16 | 0 | 0 | 8 |
| 本版当前目录有无关修改且归档禁用传输 | 6 | 24.506 | 2.002 | 23 | 0 | 0 | 8 |

六次依次为 start、next 提交 Shape、decide、next 提交候选并领取 Verify、next 提交验收、archive。四组均无失败、额外 status、诊断或归档领取。测试宿主在计时窗口后重复调用一次 archive，确认结果相同。子进程统计只跟踪 run archive 进程派生的命令，包含幂等重试，排除宿主的断言命令。

- 默认 16 次 Git 包含每仓各一次 status、rev-parse、remote get-url、ls-files，另有两个业务仓各一次 merge-base 与 diff 用于代码行统计。remote get-url 只读取本地配置。无关改动场景为识别重叠文件额外执行三次 status、两次 log 和两次 diff。
- OpenSpec 八次为 context、store list、status、show、validate 当前 Change、archive、validate 受影响的规格和 validate --all。没有 instructions 调用。
- 复现使用 `npm run test:windows-multirepo-package-e2e -- <tgz> --tasks-hotfix`。另三组分别用 `--tasks-full` 配合 `REPOCTOPUS_WORKFLOW_E2E_ARCHIVE=direct`，以及默认夹具配合 `unpublished`、`offline`。两类夹具共用四份 OpenSpec 工件。Git 和 OpenSpec 次数用临时 Node 子进程追踪器统计。
- offline 在启动前给三个仓库添加无关文件，明确沿用当前分支，提交候选前将 Workspace 个人文件暂存。归档时以 Git 配置 `protocol.allow=never` 禁用传输。最终逐仓核实 HEAD 不变、个人文件内容不变、暂存列表保留原文件，正式规格及归档已写入。没有验证整条工作流断网运行。
- 四组均记录宿主 codex、47 个夹具 token 和 0 行代码。标记文件不计入代码。新流程按 Shape 基准到本地候选计算行数。本次没有访问线上 SigNoz。

## 回归

- 覆盖当前候选与规划输入冲突、历史 Run 升级、旧交付入口隔离、归档中断恢复、外部内容冲突、越界路径、官方校验失败、幂等重试。文档站构建成功，导出 16 篇 Markdown，链接、锚点和侧栏校验通过。

- `npm run verify` 通过。247 个测试文件通过，1 个文件跳过，1741 项测试通过，4 项跳过。全量选择包含安装包和 Runtime tracer 套件。15 项 OpenSpec 校验全部通过。类型、桌面构建、Lint、架构、来源审计、Dashboard 和安装包内容校验通过。生产依赖没有变化。
