# DSH、Comet 与 OpenSpec 上游审计

本轮审计日期为 2026-12-15。下表与 [机器基线](upstream-baselines.json) 一起维护。已审计表示已评估该提交之前与产品相关的变更。产品实际采用的代码仍由来源清单、许可证和 lockfile 确定。[上轮记录](https://github.com/NickDDDDDD/Repoctopus/blob/f408764cb915e26b1467b78be5e958f27fcf37f0/third_party/upstream-alignment-audit.md)保留了初始能力矩阵和历史选择。

| 上游 | 采用版本 | 本次审查的候选发布 | 跟踪分支基线 |
| --- | --- | --- | --- |
| DSH | dsh-v0.2.1-rc.5 | [dsh-v0.3.0-rc.2](https://github.com/deepseek-ai/deepseek-harness/tree/3c8592f5417a5cb74e52832ac656260f3a3b58ee) | `5cbf6b8d614020bb10f4c1343b0f26c61a40767f` |
| Comet | 0.5.1 | [0.5.9](https://github.com/rpamis/comet/tree/bdcf1567967e7dc37f3a20a2c0d3567a0853f2bf) | `0c779fb0c283e74ecc1cf995a0152787f70a42c6` |
| OpenSpec | v2.4.1 | [v2.4.1](https://github.com/Fission-AI/OpenSpec/tree/288182470c89874d098609396b98ce129ff4d4ab) | `3a369962f6b0345c59a553a38c7d1fe4ffe85aa0` |

## OpenSpec

2026-12-16 用 `git ls-remote` 核对 main 的初始观察值和 v2.4.1 解引用后的提交。审查范围为 npm 发布的 MIT 包 `@fission-ai/openspec@2.4.1`，不包含发布后 main 的未发布实现。版本、完整性和传递依赖见锁文件。后续跟踪同时检查 main 漂移及固定标签移动。

2.4.1 优先选取当前目录所属的同名 Store。Repoctopus 对主工作区同时核对注册路径及实际解析路径，避免错误登记在本机被掩盖。保留现有初始化参数和隔离归档，不安装宿主 Skill。OpenSpec 只内置 spec-driven。新建变更统一使用该 Schema，避免激活首个 Preset。spec-driven 的官方跳过标记仍占一项。仅显式使用已链接的本地 Preset，Lifecycle Actions 作为按需读取的指令，不产生团队必检结果。

## DSH 与 Comet 取证范围

- [DSH](https://github.com/deepseek-ai/deepseek-harness/compare/ce7073d51254c26cd63b22a60835b8f948deb447...5cbf6b8d614020bb10f4c1343b0f26c61a40767f) 从上次审计的 ce7073d5 到候选发布有 6,770 个提交，发布到分支头有 40 个。全段 16,950 个差异路径。补齐浅克隆缺少的历史后复算。以登记包、快照、桌面参考面、相邻测试和遥测为筛选条件，未逐行审阅所有产品功能。
- [Comet](https://github.com/rpamis/comet/compare/63d2ba736a24090ee826c012b5963a579ca5fb8c...0c779fb0c283e74ecc1cf995a0152787f70a42c6) 从 63d2ba73 到候选发布有 36 个提交，之后 8 个。核对 44 条提交主题、发布说明、相关源码及测试。对 [登记来源](comet/source-manifest.json) 的 references 和 files 按路径去重，采用发布到候选发布共 36 条，26 条变化、4 条消失、6 条不变。候选发布后这些路径没有进一步变化。
- 两组均用 `git merge-base --is-ancestor` 验证采用发布、上次审计头、候选发布、本轮头依次可达。用 `git rev-list --count A..B` 和 `git diff --no-renames --name-status A B -- <路径>` 复核数量。两组的 MIT LICENSE 文件在四个边界分别相同，DSH 对象为 c1f7a78e，Comet 为 12bcebbd。此次不引入上游源码。

## Comet

### 2026-12-17 对照 Native 的普通 Run 审计

对象为 Repoctopus `7ce0b9e8`。对照 [Native 的 Shape 和 Build](https://github.com/rpamis/comet/blob/0.5.9/assets/skills-zh/comet-native/SKILL.md)、[正式材料](https://github.com/rpamis/comet/blob/0.5.9/assets/skills-zh/comet-native/reference/artifacts.md) 和 [OpenSpec 2.4.1 默认 Schema](https://github.com/Fission-AI/OpenSpec/blob/v2.4.1/schemas/spec-driven/schema.yaml)。Comet Native 让 Agent 从需求中整理验收项，判断哪些检查仍有效，Runtime 记录选择、候选与结果。Repoctopus 保留 OpenSpec 和多仓交付，比较重点是每个参与者还需要做哪些额外操作。

| 路径 | 上一版实际行为和代码位置 | 本次处理与后续判断 |
| --- | --- | --- |
| Shape 入口 | `app/cli/task-templates.ts` 和 OpenSpec Provider 对新修复支持单独模式、两个确认参数与额外模板，审批可能看不到设计 | 已统一为 spec-driven，优先展示设计决策，缺陷修复无需单选模式。1.2.0 旧 Run 按已发布协议核对 |
| 版本边界 | 1.2.0 发布包和源代码保留旧 Hotfix 的四类工件，双工件只出现在未发布的开发分支 | 删除双工件模板、选择参数、审批例外和开发版升级来源。保留已发布版本的恢复和手动结束 |
| 任务解析 | `domains/specification/tasks.ts` 与 `platform/specification/openspec-provider.ts` 在官方格式之外强制自定义验收和需求标签 | 已允许按官方格式写完整的任务和验证方法。声明过的验收和需求仍严格校验。Agent 判断验收是否充分，不能根据勾选推断成功 |
| 规划授权 | `services/specification-planning.ts` 使用工件、配置、批准和分支身份，Shape 还要核对远端规划分支 | 保留对授权与内容漂移的核对。普通本地变更也需要事先发布规划分支，这是独立的减负候选，改动前需设计本地批准如何转为团队交付授权 |
| 候选与检查 | `domains/change-lifecycle/task-acceptance.ts` 要求所有检查 passed、非空观察、逐项引用，复用时校验名称、内容及原因。提交者要列全仓 HEAD。WorkflowRuns 在准备和提交边界重复读取候选 | 仍比 Native 更严格。可由 Runtime 收集 HEAD，在宿主展示时隐藏稳定 ID，把“记录失败检查”和“判定验收通过”分开。不得省掉最终写入范围核对 |
| 普通 Verify | `services/evidence-coordinator.ts` 的单 host-review 路径使用空仓库列表。仍有 Shape、配置、计划和结果摘要，内部继续生成 Input、Attempt、Bundle 与报告 | 没有普通全仓输入指纹，也不要求宿主为普通检查补机器执行证明。保留内部记录以兼容交付。优先收起手工填报的协议字段 |
| 宿主交接 | `app/cli/host-step.ts` 和 `docs/task-flow.md` 仍要求 work-claim、work-outcome、调用身份、packet 摘要和实际消费的 Skill 层。Archive 关闭与发布分别领取 | 后续优先把同一会话的认领与结果关联交给 Runtime。不能伪造读取、代答真实验收或静默发布 |
| 团队必检 | 非单 host-review 的 Verify 会收集实际输入，按 Profile 和节点判定机器证据有效性 | 明确配置的必检、独立复核保留。混合 Profile 不能按普通单节点路径跳过 |
| 历史升级 | `domains/runtime/run-upgrade.ts` 和 `upgrade-targets.ts` 用完整插件目录指纹匹配已审阅的升级组合 | 维护成本真实存在。改动设计摘要就会影响目录摘要。此次保留旧版来源和配置约束，更新已核对的目标。后续宜缩小到与当前未决操作相关的权限与依赖，不能接受任意目录 |
| Git 交付 | 候选仓库、路径、受保护分支、逐仓授权、远端 OID 和未知写入结果均重新检查 | 保留。它们决定是否有权写入，或远端写入是否已经发生。普通测试通过不能替代这些事实 |

改动前在该分支运行 `task-flow-service`、`cli-task-flow`、`archive-dashboards`、`historical-run-upgrade` 和 `scoped-run-upgrade` 共 24 项通过。普通 Verify 用例实际断言 `fingerprint.manifest.repositories` 为空且存在验证报告。上表其余结论来自调用路径核对，未把代码中的哈希出现次数作为运行成本。

### 影响最大的策略变化

[0.5.3 的变更说明](https://github.com/rpamis/comet/blob/0.5.9/CHANGELOG.md)将普通检查交给 Agent 平台。Classic 在 Build、Verify 接受实际检查报告，Agent 判断文件变更后的复验范围。SDK 请求、安装摘要、用户批准、Git 提交和归档恢复仍有独立身份。在 `classic-sdk-application.ts` 中，`classicSdkEvidenceInputHash` 取原 Action 的 inputHash。在 `classic-sdk-revision-readiness.ts` 中，Plan 复查比较 ref。不能把同名字段解释成对当前文件重算的内容证明。

保留 Repoctopus 多仓的机器 Evidence、审批内容绑定、外部提交拦截与命令输入复用。参考 Comet 按当前候选判断、避免无关变动撤销有效工作。旧版 Classic 的 check-policy、check-snapshot 及 Native 的 native-lock、native-snapshot 四个登记源文件已删除。原始归属继续指向 0.5.1，后续移植按文件记录实际来源，不把旧实现全部改署 0.5.9。

| 范围及上游证据 | 对照与决定 |
| --- | --- |
| Windows 文件读取，`platform/fs/race-safe-read.ts`、`test/platform/race-safe-read.test.ts`、[上游研究](https://github.com/rpamis/comet/blob/0.5.9/docs/research/2026-11-16-windows-race-safe-read.zh.md) | **发布前优先修复**。我们的同一文件对象检查可漏掉原地等长覆盖。Windows 对照实验中在 beforeFinalCheck 把 alpha 覆写为 bravo，Repoctopus 两个入口均接受旧值，0.5.9 两个入口均拒绝。影响 OpenSpec、Skill、恢复文件和 Evidence 指纹的读取边界，尚无证据表明它导致过某次用户事故。下一步独立修改，比较内容状态，Windows 同句柄复读或流式复算，测试等长替换、大文件、取消、路径交换与耗时。 |
| Windows 进程，`platform/process/spawn-command.ts` 和 `terminate-process-tree.ts` | **下一优先级**。0.5.2 起识别已知 Node 包管理器启动脚本并直启，最新实现还区分 taskkill 退出与句柄关闭。我们在批处理参数检查后仍经 PowerShell。先测 npm、pnpm、未知包装器、超时与子进程，保留未识别脚本防护和逐字参数。不能据此断言 #146 的耗时来自这一处。 |
| 恢复和重新绑定，`classic-resume-probe.ts`、`classic-sdk-rebind.test.ts` | 参考跳过无受管状态的历史归档、按工作区找当前请求及 claim。0.5.9 可用可携带 checkpoint 在缺本地 Run 时重新绑定。保留多仓逐仓授权和未决动作阻断，待有跨机恢复需求再设计凭据来源。 |
| Open、Design、Plan，`classic-sdk-design.ts`、`classic-sdk-revisions.test.ts` | 保留需求变化后旧答复失效、重提与审批同时切换、保留匹配的包和策略。#146 验证了先提交修订再领取 Design 的恢复路径。任务范围变化要重新批准，避免用已勾选任务推断新范围已获批。 |
| Build 和 Verify，`classic-sdk-build.ts`、`classic-command-checks.ts`、`runtime-service.ts` | 复用原 claim 修正时改结果 ID，区分已提交、未知和可重试。借鉴报告按已接受事实填充。现有 verify-repair 保留有效包，全包作废前确认。没有把 #105、#120 的未取证现场计作已复现。 |
| Archive，`classic-sdk-archive-preflight.test.ts`、`classic-sdk-delivery-inputs.test.ts` | 采纳前置依赖和执行后未知结果分流的原则。保留 Git 远端 OID、业务与规格分支范围、响应丢失后观察原请求的发布日志。Native Supervisor 的交付后选项不取代多仓交付策略。 |
| Hotfix、Skill 和 Hook，`assets/skills-zh/comet-hotfix/SKILL.md` | 同样由用户选择局部缺陷预设，范围扩大时重新决定。保留 Open 四类材料与批准、完整流程独立 Design 批准。OpenSpec 2 的共享 .agents 输出、ZCode 和插件 Guard 不直接移植到目前 1.14.3 和五种宿主。先用隔离矩阵验证再升级。 |
| Dashboard、记忆、插件、发布 | 参考工作区优先加载、按需查询、报告完整展示和单次命令内复用读取。保留本机 OTLP 接收、外部宿主、显式用量及独立 Release 门禁。0.5.9 后为文档和插件 Dashboard 更新器、版本提示等，不接管 Repoctopus 桌面升级。 |

## DSH

[现有产品采用面](dsh-adoption.json) 和 [Cordis 快照](cordis-upstream.json) 保持不变。以下路径数量来自上次审计头到候选发布。已核对八个直接包、Core 和 Loader 的 npm 候选版本元数据，尚未对候选包进行安装兼容验收。

| 模块 | 事实与决定 |
| --- | --- |
| `vendor/cordis`、`vendor/loader` | 分别有 8、6 个 src 文件变化。Core 4.0.5 → 4.2.0，Loader 1.0.6 → 1.2.0。事件分发在监听器抛错后继续执行并聚合同步异常，跳过已卸载监听器。Loader 涉及跨树分组转移、配置标识和解析。升级先验证错误隔离、dispose、重复装配、插件实例唯一性和持久化副作用。 |
| `packages/skill/skill` 与 `skill-filesystem` | 各有两个 src 文件变化。SkillError、资源所属执行宿主、逐根警告与批量发现值得参考。Repoctopus 是显式团队根与固定 Action，不能因部分根失败静默改变同名 Skill 优先级。补齐预览的失败根诊断后再评估发现策略，受管运行继续拒绝缺失的必需层。 |
| 八个直接包 | brand、scope、timeout 没有 src 差异。llm 14 个 src 变化涉及错误、流、媒体和重试，typert/protocol 3 个，util-crypto 1 个，util-values 2 个。Skill 0.3.0-rc.2 的 peer 新增 dsh-error 并要求 Cordis ~4.2.0。Loader 同样要求 ~4.2.0。**不能只升 Skill**。候选仍为预发布，单独验证完整 peer 闭包、锁文件、快照字节和 Windows 安装。 |
| `apps/desktop` | 413 个差异路径，涉及 43 个 src 与 195 个测试路径。核对登记的 main、host-process、settings、main-startup 测试及包元数据。单实例和托盘入口未变。关注 Host 故障隔离、配置迁移与启动失败，保留 Electron 单实例与本地接收器。Linux 安装渠道、远端 Host 和屏幕传输不引入。 |
| `packages/telemetry` | 9 个 src 和 7 个测试路径涉及会话头、账本和 Shell 信息。参考减少重复上报，不引入 Session 内容；当前的归档事件继续按 Run 记录宿主、代码和可用的完整用量。不会从 DSH 模型请求推算 IDE 用量。 |
| 发布尾部 | 40 个提交合计 181 个差异路径。上述八包、Skill 文件发现、Core、Loader 和遥测没有额外差异。桌面两处是 pi-ai 补丁策略和配套测试。Agent、会话、模型适配器和 Webhook 不在采用范围。 |

## 每日维护

1. `npm run check:upstream -- --json` 只读检查，任何漂移仍返回非零。网络检查独立于离线验证。
2. 默认分支定时、手动或审计文件合入时，工作流统一维护一个带受管标记的机器人 Issue。分支头不同就附比较链接、给出警告。固定标签移动或引用缺失会记录异常并失败。网络、权限、旧提交重跑或多个受管议题均不能确认已对齐。
3. 审查本轮两端及中间发布，确认祖先关系和许可证。记录来源影响、采用决定和后续测试，更新本页表格、`lastAuditedOn` 和 `auditedBranchCommit`。需要升级时另行验证并同步包、锁文件和来源摘要。不要通过改采用标签消除漂移。
4. 两个上游都匹配后自动关闭。下次漂移复用同一条 Issue。受管标记内由机器人更新，讨论放在评论或区块下方。
