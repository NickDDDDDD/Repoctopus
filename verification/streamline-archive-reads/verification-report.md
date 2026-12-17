# 多仓归档读取与交付验证

Tested implementation commit: `d313714f2c13fbebda11a20523e211c967831e5e`

Package content SHA-256: `f336e8533a34dac86a74e2041b312be30b49ef5cc2365da934dab7d2e9b6b20d`

Package files: `553`

Package content bytes: `10333432`

## 对比方法

在同一台 Windows 机器上，用 `npm run build` 和 `npm pack --ignore-scripts` 打包。基线为 29211589，候选为 304433b1。两包都保留仓库当前版本号。d313714f 仅修复包外的历史升级测试数据，固定原 Git 插件身份，不改变产品文件或旧版准入策略。基线和候选压缩包 SHA-256 分别为 `68882d2c244a74709282acc5fafbcd500db363e2c509e49ddc512b1356e67dec` 和 `752a532f269f8152ab463c2aa3274c70aac721246e626db9a9e4ee474d2b5b0e`。

使用 `npm run test:windows-multirepo-package-e2e -- <tgz> --tasks-hotfix`，每轮独立安装生产依赖，准备 Workspace 和两个业务仓及本地 Git 远端。通过同一临时 Node 预加载脚本在 run archive 进程中记录 ChildProcess.spawn，按 git 可执行文件和 openspec.js 入口计数，不含外层宿主、安装及启动前的 Git 命令。时间取夹具的 commands.jsonl 和 receipt.json，包含子进程及跟踪开销。并行命令时长不可直接相加。业务总耗时从 run start 开始，到 run archive 返回结束，不含接入、准备仓库及真实审批等待。

## 约束

- 合并单次 Git 读取并按仓库分批探测。独立检查主工作区、linked worktree、未提交状态、空仓、子目录和 detached HEAD。
- 检查点与作用域使用同轮项目快照。进入受保护操作重新读取，保留逐仓发布授权和远端 OID 核对。
- 相同取消信号下只共用尚未结束的 OpenSpec 根路径探测。不同信号、后续请求和异常后重试均独立检查。
- 与业务调用共用同一条 tasks-v1 流程。测试参数中的 hotfix 和 full 标识夹具场景。

## 三轮串行实测

每轮先跑基线，再跑候选。六次运行均无失败、无诊断调用，每次使用 6 条 CLI 业务命令。

| 轮次 | 基线归档 | 候选归档 | 基线全程 | 候选全程 |
| --- | ---: | ---: | ---: | ---: |
| 1 | 27.600 s | 17.553 s | 56.708 s | 40.113 s |
| 2 | 26.952 s | 17.556 s | 55.938 s | 39.910 s |
| 3 | 26.990 s | 17.666 s | 55.973 s | 40.671 s |
| 中位数 | 26.990 s | 17.556 s | 55.973 s | 40.113 s |

归档中位数减少 9.434 秒，约 35.0%。从准备好的分支到交付的中位数减少 15.860 秒，约 28.3%。这是本机三仓库用例的数据，网络和仓库规模不同会影响结果。

| 每次归档的子进程 | 基线 | 候选 |
| --- | ---: | ---: |
| Git | 576 | 336 |
| OpenSpec 全部 | 156 | 82 |
| 其中 context 与 store list 合计 | 100 | 26 |

每轮的命令计数一致。三条分支的远端 OID、两仓业务改动、OpenSpec 四类工件和归档结果通过夹具核对。另用 `--tasks-full` 串行验证两仓实际执行必检，分步归档也到达 archive.completed。两个场景均使用相同的 47 Token 测试输入，未向生产环境发布。

## 回归与桌面端核对

- 完整复跑 `npm run verify` 通过，1735 项通过、4 项跳过，15 项 OpenSpec 规格校验通过。首轮仅历史协调器升级样例失败。该样例从当前目录反推旧插件，Git 实现改变后错误地把新身份带进旧目录。用基线归档中的原始 Git 身份补齐测试数据，保留生产升级校验，历史与范围升级的 6 项测试单独通过。
- 核对 99a23679、e662de79、45a739d9 都是当前提交的祖先，涵盖桌面端 #167、大历史投影恢复、Host 重试、归档指标和关闭接收器时等待刷新完成。
- `desktop-host.e2e`、`desktop-backend-controller`、`desktop-protocol`、`desktop-run-diagnostics-ui` 和 `archive-dashboards` 五组测试单独复跑 28 项通过。Electron 使用独立用户数据和接收器目录运行 scripts/smoke-desktop.mjs，确认“本地接收已连接”和 Renderer 隔离。

本报告验证本地分支和安装后的 CLI，桌面启动验证使用本地构建。未发布版本，也未替代 GitHub Release 对最终版本 CLI、桌面安装包和升级路径的验证。
