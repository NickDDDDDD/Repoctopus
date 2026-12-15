# CI 分组和 Windows 发布验收并行化

Tested implementation commit: `aee829a322b4d22deeb9d76f3a0de1ce3e9e739b`

Package content SHA-256: `35f0478814e2f5bb2649f0c091c47848d62db9dccde4b451dd3dca1a9d47fced`

Package files: `518`

Package content bytes: `7367148`

## 验证范围

依据[发布耗时调研](../../docs/superpowers/reports/release-performance-research.md)拆分最慢的 8 个场景。完整 CI 依旧覆盖 PR、主线 push 和人工触发。仓库验证组执行标准验证命令，三个托管执行组各自构建和测试，`verify` 只在所有任务成功时通过。未设置 `REPOCTOPUS_CI_GROUP` 的本地验证包括全部测试。

Windows Prepare 针对每个 CLI 工件分别保存同版、Build 升级和 Design 升级回执。重跑失败任务时，工件 ID 继续区分原包和重新构建的包。封存按场景读取回执，复核候选和历史包摘要，发布仍只接受已封存的候选。详见[分发规格](../../openspec/specs/product-distribution/spec.md)。

## 最终验收与提交对应关系

[Comet Native 独立验收](../../docs/comet/archive/2026-12-15-parallelize-release-verification/verification.md)的 5 项标准全部通过，用户已接受并选择本地归档。代码实现为 `b083c903`，完整验证运行于 `1f0422ca`。在 WSL Ubuntu 22.04 预取并核对 Electron 后，完整 `npm run verify` 通过。Vitest 用时 540.21 秒，1548 项通过、14 项按现有规则跳过。三个慢场景文件分别用时约 193、382、337 秒。Windows 两轮全量测试遇到的基线锁竞争仍在，详见下文。

归档提交 `aee829a3` 相比该候选仅增加 Native 规格和归档文件。仓库的验证报告检查会将 `docs/comet/` 计入提交差异，因此上方记录归档后的提交。归档后重新构建，复跑 40 项 CI 和发布契约测试、15 项规格校验并核对包内容。完整 Ubuntu 测试的结果仍对应原候选。未触发 GitHub Actions。

## Native Build 复核

从 main 的 `0feec1d1` 创建工作树。复核并复用原型 `7fc60c12`，将回执下载改为逐份指定 CLI 工件 ID 和场景名。三份回执均为原型在本机生成的真实记录。当前实现重新构建的 CLI 压缩包与这三份回执中的 SHA-256 和大小完全一致。使用当前封存策略按固定场景顺序重新核对了同版及两条升级路径，三轮终态均为 completed。

再次核实四组文件清单的并集及互斥性、40 项 CI 与发布相关测试、两份工作流的 actionlint 检查、PowerShell 语法、TypeScript、ESLint 和 15 项 OpenSpec 规格。全部通过。完整验证和独立验收以 Comet Native 实际检查记录为准。

### Windows 完整验证与对照

Native 首轮分组、契约和候选回执检查通过。完整验证有 1557 项通过、4 项跳过，唯一失败在 `test/evidence-runtime-binding.test.ts` 的跨配置并发测试。两个调用在同一执行标识上竞争，失败方有时收到 `RaceSafeReadError: resource lease changed while opening`，测试预期为 `Evidence attempt already exists`。

在 Windows 上单独复测，当前工作树 3 次中复现 1 次，原始提交 `0feec1d1` 的独立干净工作树 5 次中复现 4 次。这两组样本确认原始提交也存在该现象，不用于估算失败概率。本次保留原运行时、测试、断言及时间限制。第二轮 Windows 完整验证沿用相同命令，仍只有上述用例失败。两次 Windows 失败都保留在 Native 检查记录中。

GitHub 仓库验证使用 Ubuntu。为验证该环境，用 WSL Ubuntu 22.04 从当前提交和完整历史新建干净检出，校验 Node.js 24.21.0 发行包摘要后按锁文件安装依赖。单独运行上述用例、构建及包内容摘要检查通过。Linux 结果只说明该环境的验证情况，Windows 争用问题仍待单独处理。

首次执行 Ubuntu 完整验证时，233 个文件通过、2 个文件按平台跳过。8 个托管场景全部通过，三个文件分别用时约 160 秒、323 秒和 284 秒。它们与其余测试共享一台机器，时间不可直接用于预测 GitHub 多台 runner 的表现。唯一加载失败的文件为 `test/desktop-host.e2e.test.ts`，原因是 Electron 按需下载失败。复验方案为在临时目录按锁定版本预取官方压缩包，对照依赖内置的 SHA-256 校验，用 `npm run desktop:prepare` 准备依赖，再运行完整的 `npm run verify`。未改动测试范围或超时。

## 原型阶段的本地验证

本地使用 Windows 和 Node.js 24。两份工作流通过 actionlint v1.7.12，四段 PowerShell 脚本通过语法解析。Vitest 列出 236 个文件，四组分别为 233、1、1、1，排序合并与完整清单相同。CI、发布策略、升级、封存和工作流契约的 40 个测试通过，覆盖缺少或错用分组回执、候选摘要冲突及旧汇总文件无法替代新回执。15 项 OpenSpec 规格校验通过。

本机 CLI 压缩包 SHA-256 为 `e756783104dcdb168203abf1347fede42c65d91d0973c4a0625345f4a1aecf2a`。压缩包的文件内容摘要与上方记录对应。

实际包安装和隔离 npx 检查通过。第一次并发试验中，同版与 Build 升级在单条归档命令上超时。更新维护文档并重打包后，三组同时使用上面的最终包通过，均到达 completed。封存所用的校验函数接受三份回执。以下耗时来自同一台 Windows 机器，不能直接推算云端提速。

| 场景                               |    回执耗时 |
| ---------------------------------- | ----------: |
| [同版三仓](same-version.json)      | 10 分 02 秒 |
| [Build 升级](build-upgrade.json)   | 10 分 04 秒 |
| [Design 升级](design-upgrade.json) | 12 分 24 秒 |

拆分的 8 个托管执行场景全部通过。仓库验证组首次运行中，1546 项通过，4 项跳过，3 项超时，1 项缺少 Electron 可执行文件。通过仓库命令准备 Electron，降低本机并发后，单独复测这 4 项均通过。原型阶段没有得到一整轮成功的完整验证。以上结果属于手工执行，不能替代 Comet Native 的独立验收。

本次验证没有调用正式发布服务，也没有向用户系统安装桌面应用。GitHub 托管环境的排队时间、工件传输和端到端耗时需要在实际运行后测量。
