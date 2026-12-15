# Repoctopus 发布耗时调研

2026-12-16，供维护者评估优化顺序。建议先拆分拖慢 PR 和主线 CI 的 8 个端到端场景，再并行验证同一份 Windows 候选包。保留完整回归、精确提交校验和发布前的全部实包验收。文中的预测基于改造前的日志。后续实施范围与验证结果见 [并行验证记录](../../../verification/parallelize-release-verification/verification-report.md)。

## 一小时花在哪里

按 GitHub Actions 的创建和更新时间统计，从发版 PR 最后一次成功 CI 开始，到公开下载和 npx 验证结束。各阶段包含排队和同一次运行内的重试，全程另含合并和手动触发之间的间隔。表中时间为分、秒，点击耗时可查原始运行。

| 版本   |                                                                      PR CI |                                                                    main CI |                                                                    Prepare |                                                                   Publish |  全程 |
| ------ | -------------------------------------------------------------------------: | -------------------------------------------------------------------------: | -------------------------------------------------------------------------: | ------------------------------------------------------------------------: | ----: |
| v1.0.1 | [17:51](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49486767425) | [27:27](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49489488719) | [17:30](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49493746710) | [1:02](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49496639604) | 64:51 |
| v1.0.2 | [26:39](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49552166724) | [25:32](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49557557124) | [17:48](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49562920517) | [2:08](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49566779893) | 73:39 |
| v1.1.0 | [18:03](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49571046863) | [27:21](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49575247340) | [17:15](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49581627985) | [1:12](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49585670404) | 66:54 |

v1.1.0 两轮 CI 共 45 分 24 秒，占全程 68%。如果从主线 CI 通过后开始计时，到公开验证只需 20 分 37 秒，其中 Prepare 和 Publish 两次运行合计 18 分 27 秒。合并和手动触发的间隔共 3 分 03 秒，全自动发布能省下的时间有限。

## 一个文件决定了 CI 何时结束

上述 6 次 CI 和[合入升级验证后的主线 CI](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49605779313) 中，最后结束的都是 [managed-change-execution.e2e.test.ts](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/test/managed-change-execution.e2e.test.ts)。其余测试全部结束后，还需等待 10 分 41 秒至 16 分 29 秒。最新一次主线 CI 用了 27 分 44 秒，Vitest 用了 25 分 33 秒，这个文件独占一个 worker 约 25 分 30 秒。

[Vitest 默认并行执行不同文件，同一文件内的用例依次运行](https://vitest.dev/guide/parallelism.html)。这里有 7 个参数化场景和 1 个跨进程恢复场景。单仓场景还覆盖无效计划、无效检查、恢复等多条分支，最新一次耗时 539 秒，已经接近单例 600 秒超时。仅增加 worker 或按文件分片，最长的文件仍要串行跑完。直接使用 `it.concurrent` 也有风险，测试会修改 `process.env`，并共享清理队列。

### 先分离场景，再决定要用多少台机器

把重复的执行逻辑提到共享辅助模块，每组用独立的测试文件和进程环境。每个场景保留自己的临时 Git 仓、环境恢复和清理逻辑。按历史耗时分组，最新一次主线的回算如下。

| 并行任务 | 场景                                         | 用时 |
| -------- | -------------------------------------------- | ---: |
| A        | 单仓自主执行，含异常恢复                     | 8:59 |
| B        | 双仓自主执行、子代理执行、两个受保护分支场景 | 8:45 |
| C        | 延迟配置 Verify、派生产物漂移、跨进程恢复    | 7:46 |
| D        | 其余测试，按原日志最后完成时间估算           | 9:04 |

先在现有单台 runner 上试拆文件，保留 [4 个 worker 上限](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/vitest.config.ts) 和 `npm run verify`。这一步改动最小，但 Git 和 Node 子进程会竞争 CPU 与磁盘，不能按四台机器的模型承诺收益。若仍有明显等待，再试 A、B、C、D 各用一台 Linux runner。

**四台 runner 的历史回算。** 每次保留原 CI 在测试文件运行之外的耗时，把原最长文件的时间替换为 A、B、C、D 中的最大值。D 用原最长文件耗时减去其单独运行的尾段近似。保持各阶段间隔和旧版发布流程不变，得到以下估算。

| 版本   | 原全程 | 回算全程 | 估计节省 |
| ------ | -----: | -------: | -------: |
| v1.0.1 |  64:51 |    38:10 |    26:41 |
| v1.0.2 |  73:39 |    43:06 |    30:33 |
| v1.1.0 |  66:54 |    40:07 |    26:47 |

该模型假设各任务同时获得 runner，初始化可重叠，单例耗时不变。它未计入额外排队、汇总开销和新增升级测试。多机可能增加总计费分钟。按同一提交至少重复三次，记录最慢任务、端到端中位数、总 runner 分钟及超时率，再决定是否采用。

### 保留发布所依赖的完整检查

[产品分发规格](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/openspec/specs/product-distribution/spec.md) 要求 PR、主线 push 和人工触发都运行同一套完整验证。[CI 契约测试](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/test/repository-ci.test.ts) 还明确检查 `verify` 中的命令。[发布脚本](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/scripts/github-release.mjs) 按主线提交、CI 运行及尝试次数查找名为 `verify` 的成功任务。

如果采用多机方案，先调整命令契约和测试。用仓库内同一份任务定义驱动本地完整验证和 CI 分组，避免 YAML 再维护一份检查清单。让 `verify` 始终汇总所有必需任务，任一失败、取消、跳过、缺失或测试清单不完整都阻止通过。验证分组并集与原清单一致、交集为空，保留原有平台跳过规则。D 默认接收未分组的新文件。

## 下一次 Prepare 增加了两轮升级验收

[v1.1.0 的 Windows 日志](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49581627985/job/152674458401) 显示，按相邻命令开始时间计，安装包测试约 1 分 32 秒，隔离 npx 约 1 分 34 秒，同版三仓验收约 9 分 41 秒，桌面打包至开始上传约 2 分 02 秒。重复构建只占几秒。

[主线工作流](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/.github/workflows/release.yml) 在 v1.1.0 后增加了 [Build 和 Design 两轮串行升级](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/scripts/release-upgrade.mjs)。[本机升级回执](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/verification/verify-release-upgrade-compatibility/upgrades.json) 分别记录 4 分 44 秒和 7 分 15 秒，[同机同版测试](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/verification/verify-release-upgrade-compatibility/same-version.json) 用了 4 分 54 秒。三轮串行合计约 16 分 54 秒，若资源独立，最长一轮约 7 分 15 秒。历史下载、安装环境和硬件会影响结果。目前没有含这两轮升级的正式发布记录，不能把本机时间直接加到云端预测里。

建议将 CLI 只打包一次，固定 SHA-256。并行执行同版三仓、Build 升级、Design 升级和包安装与 npx 测试。桌面安装器可从同一提交独立构建并完成验收。先评估单机受限并发，重点关注每轮 15 分钟的预算。如果改为多机，明确区分内部临时传输和正式候选上传，禁止发布任务使用未封存的中间包。

汇总时按 [upgradeCases 的固定顺序](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/scripts/upgrade-policy.mjs) 读取回执，核对历史包摘要、候选摘要和场景终态。缺项、重复、错包或任一任务失败时停止。保留 [seal 对实际 CLI、EXE 和回执的校验](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/scripts/github-release.mjs)，只有通过验收的字节可以进入草稿。更新[工作流契约测试](https://github.com/NickDDDDDD/Repoctopus/blob/0feec1d1e9e5a15a9a9b2da9c00ff3cac1dd4365/test/release-workflow-contract.test.ts)覆盖失败和重新运行，防止混用不同候选的结果。

## Comet 值得借鉴的做法

Comet 0.5.9 的 [PR CI](https://github.com/rpamis/comet/actions/runs/48247162456) 用了 51 分钟，其中 macOS 回归约 48 分钟。[Stage](https://github.com/rpamis/comet/actions/runs/48255065606) 用了 3 分 54 秒，[Finalize](https://github.com/rpamis/comet/actions/runs/48260471577) 用了 1 分 40 秒。两者之间另有约 32 分钟的间隔。只看发布任务会漏掉前置验证和等待时间。

| Comet 的选择                                                                                                                                                              | Repoctopus 的适用范围                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [按测试类型拆任务，Windows 回归分 4 片，最后由 CI required 汇总](https://github.com/rpamis/comet/blob/0c779fb0c283e74ecc1cf995a0152787f70a42c6/.github/workflows/ci.yml)  | 借鉴分组和汇总机制。先拆最慢文件，再按场景实际耗时平衡任务。                                  |
| [主线复用已合并 PR 的覆盖率报告](https://github.com/rpamis/comet/blob/0c779fb0c283e74ecc1cf995a0152787f70a42c6/.github/workflows/master-coverage.yml)                     | 可以复用展示数据。现有规格要求主线精确提交重新验证，不能用 PR 覆盖率代替发布授权。            |
| [发布时使用 artifact-only 检查，Finalize 跳过部分已完成检查](https://github.com/rpamis/comet/blob/0c779fb0c283e74ecc1cf995a0152787f70a42c6/.github/workflows/release.yml) | Repoctopus 已经分离 Prepare 和 Publish。继续复用封存候选，保留 Windows 安装器和历史升级验收。 |

### 复用 PR 结果的收益和边界

Comet 在主线验证 PR 编号和 Git tree ID，再发布覆盖率。对照 Repoctopus 的 PR checkout 日志和发布标签，三个版本实际测试的临时合并提交与最终提交都拥有相同的文件树。表中只显示各对象 ID 的前 8 位。

| 版本   | PR 实际检出 | 主线提交   | 共同的 tree ID |
| ------ | ----------- | ---------- | -------------- |
| v1.0.1 | `0a5ff301`  | `de221450` | `6e4c5461`     |
| v1.0.2 | `e6c45c39`  | `9b1cc2a1` | `a9f32330`     |
| v1.1.0 | `dcd69c58`  | `7a0a4aa1` | `81c895bd`     |

相同文件树说明受 Git 跟踪的文件内容一致，提交身份、历史以及运行环境仍可能不同。以 v1.1.0 为例，完整主线 CI 用时 27 分 21 秒，其中 Vitest 用时 25 分 12 秒。后者是复用全部测试最多能省下的时间，不能和分组并行的收益相加。

如果将来调整分发规格，可先试验复用只依赖源码的测试。主线独立验证可信工作流、PR 关联、实际检出的 tree、工具链、测试清单和成功结果，再运行依赖提交历史和产物的检查，尤其是 `check:managed-execution-report`。缺少可信证据、直接推送或输入不符时回退完整 CI。继续要求主线当前提交的 `verify` 成功。现阶段优先采用无需改变验证范围的分组方案。

## 减少草稿重试

[v1.0.1](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49493746710/job/152375259207) 和 [v1.0.2](https://github.com/NickDDDDDD/Repoctopus/actions/runs/49562920517/job/152619707047) 首次创建草稿后立即查询，均报 `Expected the newly created release draft`，重跑草稿任务后成功。日志只能确认首次读取未得到预期草稿，无法证明 GitHub 的具体原因。

建议对创建后暂时查不到草稿的情况做有限次数的退避重读，避免重复创建。遇到提交、标签、发布标识或摘要冲突应立即失败。此项主要减少人工干预，优先级低于拆分端到端测试。
