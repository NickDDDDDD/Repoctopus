# #146 · 已推送的 CodeHub 分支转手动 MR 交付

Tested implementation commit: `ab803b542d77a9c4e60048f4c6611855fc512351`

Package content SHA-256: `0daad95448c023459e04fd3f8944f0fb82c8dbecbe3816a5da0ff4a1d4b2255e`

Package files: `520`

Package content bytes: `7428138`

## 反馈与边界

[用户反馈](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7753192564)确认 .12 的归档接管成功，delivery.publish 的 Outcome 已被接受，业务分支远端已和本地一致。阻塞发生在 GitHub 适配器识别华为 CodeHub 的远端时。现有 git provider 支持分支交付，但该 Run 的策略已冻结为 GitHub，且业务发布日志已经记录了原始操作，直接替换 policy 会与原始授权不符。

## 处理

- 沿用原 Run、原策略、Work、原始业务操作 ID 和已接受结果。命令行显式提供 --codehub-manual-mr 时，只对匹配 CodeHub 域名的发布路由交接。保留 .12 的两个变更插件的精确前驱身份，通过现有组合兼容流程采用。没有修改 .12 的任何 Run 文件来模拟接管。
- 业务仓在 pushed 状态重新读取远端 OID，校验通过后把手动交接写入发布日志。未知 MR 创建结果不允许转为手动交接，已有其他平台的路由仍按原策略执行。规格仓复用 branchOnly 和既有的归档分支幂等发布路径。
- 分支交付回执中 mergeRequest 为 null。命令结果中的 manualMergeRequests 提供各仓的源分支、目标分支与已发布提交。人工到 CodeHub 建立或核对 MR，Runtime 不宣称 MR 已经创建、审批或合入。

## 验收方法

使用 Windows 三个真实 Git 仓、本地 Git HTTP 服务和本地 HTTPS API 模拟端。以 curloptResolve 将 CodeHub 形态的仓库地址绑定到回环地址，没有请求用户的企业平台。运行 scripts/windows-multirepo-package-e2e.mjs，外部归档、配置恢复已推送，起始 CLI 为 .8，依次使用公开 .11 和 .12 复现任务勾选差异及恢复。提交发布 Outcome 后，.12 在归档发布中报 Unsupported GitHub remote identity。保持同一 Run、已推送分支及独立策略文件，换 .13 包重试原第 1 次发布。

初次实包验证暴露出新 CLI 参数尚未注册，已补充命令行注册与端到端前置校验测试，并用新建的三仓环境重跑。

## 结果

在上一轮勾选差异验收基础上将 REPOCTOPUS_CODEHUB_HANDOFF_TGZ 设为 .13 候选包路径。验证 CLI .12 的失败点后，同一 Run 使用 .13 执行 run archive-publish --work-attempt 1，沿用原独立 policy，并显式添加 --codehub-manual-mr。结果为 completed。两条业务分支和一条规格分支分别核实了远端提交，manualMergeRequests 共三项，mergeRequest 均为空。没有调用模拟 GitHub API。交接前后实验写请求数为 17 和 18，只增加一次规格分支推送。规格分支使用 f1acdc9e，未使用后继配置恢复提交 2c2fc1e9。终态 resume 与 next 交替执行后记录和远端写请求数不变。

53 个测试文件共 554 项通过，类型、架构、lint 通过。覆盖推送后重试、远端 OID 漂移、MR 创建结果未知、相似域名和非 CodeHub 路由。公开下载 SHA-256 与候选压缩包一致，均为 `a5dca08db6f669d22e13147b0e4a43b471d14b1ec014c44e6579e72a25a11854`，npx 核对了版本和命令帮助。

[临时包及使用方法](https://github.com/NickDDDDDD/Repoctopus/releases/tag/v1.0.3-issue146.13)已[回复到 Issue](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7753501586)。未验证企业 CodeHub 权限或真实人工建单，仍需报告者确认现场结果。
