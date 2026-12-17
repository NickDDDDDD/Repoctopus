# 默认复核和高层调用验收

Tested implementation commit: `84a83f0536f4cc32e9ba8528f45eff1a826f1f2e`

Package content SHA-256: `59abe1b1058e8443180cf0da3872d74d8e5c23a4763afb3dd43a5780c5b542a5`

Package files: `553`

Package content bytes: `10330452`

安装包由 bf135e85 构建，84a83f05 仅为包外四工作包返工测试补全机器输入版本。Windows 本地工作树使用 npm run build 和 npm pack --ignore-scripts。压缩文件 SHA-256 为 `68882d2c244a74709282acc5fafbcd500db363e2c509e49ddc512b1356e67dec`。使用本地隔离 Git 远端，不发布项目包。

## 安装后的端到端验收

使用同一候选包，在 Windows 上串行运行 `npm run test:windows-multirepo-package-e2e -- <tgz> --tasks-hotfix` 和 `--tasks-full`。两个用例都走 tasks-v1。每组包含一个 Workspace、两个业务仓，独立临时安装生产依赖。计时从准备好授权分支后开始，到最后一次发布返回为止，不含安装、接入、创建仓库、真实人工等待或终态复查。

### 默认路径

复核者直接读取两仓提交和文件内容，按两个验收条件填写 reason。候选 checks 为空，未生成团队命令记录。第一次进程完成 Shape 和实现，另一个进程从绑定的模板继续。核对了四类 OpenSpec 工件、业务提交范围、归档文件、三条分支的实际远端 OID 和 completed 终态。

| 操作 | 命令 | 进程用时 |
| --- | --- | ---: |
| 选择隔离并初始化四份材料 | run start --auto | 4.359 s |
| 提交范围和方案 | run next --shape-file | 5.049 s |
| 记录真实决定 | run decide --response-file | 5.211 s |
| 交付候选并领取复核 | run next --candidate-file --runner --host-capabilities | 7.542 s |
| 交回复核并取得交付预览 | run next --task-result | 2.985 s |
| 明确授权后关闭规格并发布 | run archive --intent --confirm-publish | 26.616 s |

6 次 CLI 共 51.762 秒，0 次失败、0 次诊断。测试夹具单独调用 Git 用时 3.779 秒，Node 检查 0.562 秒，全程墙钟 56.198 秒。进程用时包含启动、读仓、持久化与内部 Git 操作，未分别采样各环节。归档仍占接近一半的 CLI 时间。单次本地计时不能推断普遍提速比例。

运行记录依次为 shape-proposed、shape-approved、tasks-submitted、tasks-reviewed、archive.preflight-ready、archive.specification-closed、archive.completed。无机器验收 Attempt 或 Bundle。归档带上 codex 与 35 输入、12 输出的测试 Token。指标采集沿用同一发布服务。

### 团队策略和分步路径

两个业务仓的必检实际执行，验收记录为 verify.satisfied。保留独立领取、逐步审查和分两次发布。启动到交付共 18 次调用，其中 13 次业务操作、1 次冷恢复、2 次状态读取、1 次只读详情和 1 次故意提交的无效结果。确认纠错不写入状态，修正后使用同一领取记录完成。额外的终态 resume 未计入两组。

[前一版报告](../simplify-agent-responses/verification-report.md)的 8 至 9 次只计到首次 archive-prepare，含一次冷恢复。按当时的测试脚本，还要两轮领取、提交和发布，合计 13 至 14 次正常业务调用。旧数据并非同一配置的性能基准。

## 恢复边界

- 新 Run 从已批准 Build 的当前干净提交进入 Verify。Archive 恢复只结算当前成功复核，并执行适用的团队门禁。旧交接沿用原证据要求。
- 预览和确认本地结束涵盖 Shape 至 Archive，过期确认、终态晚到写入和不一致重放均被拒绝。未知发布结果保持待核对，不自动重试。
- 复核记录保留候选、策略、批准任务、执行者和结果关联。默认不计算机器环境指纹。定制归档动作、MCP 能力或未知副作用暂停自动交付。

## 回归结果

- `npm run verify` 完整复跑通过，1732 项通过、4 项跳过。类型、桌面类型、lint、构建、生成文件一致性、品牌、架构、来源、仪表板检查、15 项 OpenSpec 严格校验和安装包内容摘要校验均通过。首次运行发现旧返工测试夹具遗漏 schemaVersion，修正后单独验证了原来的四包定向返工行为。
- `npm --prefix website run build` 生成 17 个页面并通过链接、锚点和侧栏校验。
- SigNoz 使用原有指标和仪表板回归验证。未对线上 Collector、真实托管平台或生产仓库发起发布。
