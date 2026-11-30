# Open 与 Design 审批材料验证

## 验证对象

Tested implementation commit: `52d7b48258e5c9392c7f8996447671eba56b0f7e`

Package content SHA-256: `11c7a3b22d374df3a354739ec9ea0ce7d70b6d7aa9e2a1d91d0564f2061be3a0`

Package files: `502`

Package content bytes: `7128250`

Windows 上独立构建并执行 `npm.cmd pack --json --ignore-scripts`，用仓库的 package-content-digest 对实际 tar 内容计算摘要。CLI 仍为 0.1.6，联合候选 tar SHA-256 为 `154267536b3517bc41ad813da32521e8436721d28e482b688ae0f401596d2741`。用于复算的临时压缩包已删除。B 的规划校验修复基线为 `e8c08eae`。

## 规格与证据

- Windows CodeArts 原生验收使用下方校验值对应的联合包。Open、Design 均先在目标 Workspace 打开四份当前文档，再等待各自的真实点击。宿主通过公开命令回传两个选择，同一 Run 到达 Build。对原样重交的独立验收中，宿主在原 invocation 修正了 Purpose 和需求引用。Linux 完整 CLI 场景扩展后曾达到 300 秒的用例限时；此提交共享临时的 CLI 编译缓存并将整条场景的限时调到 480 秒，保留每条命令独立启动及全部断言。

- 复现版的真实 Codex CSV Open 消息有两个链接，Design 没有链接。来源为 2026-11-30 的《Repoctopus v0.1.6 审批稳定性验收》。Provider 回归测试在原实现报告缺少 reviewDocuments。修复后在真实 Provider 夹具中使用两个能力的 delta，能定位五份文档并拒绝内容漂移。
- Open 结果的两种模式、每个字段、列表上界、缺少澄清和正常引用均通过专项校验。CodeArts 的原始 catalog 案例包含两条描述旧行为的事实，并将本轮生成的 proposal、design、tasks 当作新 enabled 规则的依据。重放该实际结果时，初版单元测试取得 accepted: true；修订后同一 payload 被拒并可纠正。独立用户原话、外部 PRD、现有代码和其他变更引用均可正常表达。
- 确认问答、零提问理由、官方 skip、多个 delta、增加、移除、改变、保留、文件名中的空格和审批菜单分别由规划视图、Provider 和 CLI 测试覆盖。最初冻结实现通过真实 CLI 恢复、Open/Design 分开审批、外部 Host 连续执行三场景。源码发生变化时曾正常触发保护插件兼容性守卫；当时的结果未记为成功。
- 独立审查发现 Open 等待期间单独修改任务注释能改变摘要与比较基线。修订后摘要由任务语义生成，在真正批准时保存文件摘要并纳入 approvalHash。测试依次检查附注变动、原提案哈希、视图恢复和 Design 对批准基线的比较。
- 首轮联合候选通过 TypeScript、变更文件 ESLint 和五个定向测试文件（67 项）。OpenSpec 四类文档均为 done，当前 Change 的严格校验通过。Comet Build Guard 在当前绑定工作树执行真实构建并进入 Verify。
- CodeArts 尝试把同一 Open packet 的 10 层 digest 全交，只有 action-skill、augmentation-skill 两层能作为消费证明。重放旧实现缺少可操作诊断；修订后逐项标示多交的 8 层和缺少的层，`work-outcome`、`next`、`status` 给同 invocation 的公开纠正命令。40 个 Host 执行测试通过，覆盖 256 项输入的有界诊断；冻结的真实 CLI 场景在 165 秒内通过并独立批准 Open/Design。
- 对首轮候选 `ca2ac023` 的正式 Verify 在 1384 passed、3 failed、4 skipped 后回到 Build。一个 Windows Desktop 场景的 Electron 可执行文件在测试时未安装完成，另一个 Archive API 场景超过单例 60 秒时限。隔离重跑两套测试得到 7/7，通过真实 Electron 和本机 OTLP。
- 第三个失败发生在同一个 Run 的两次 `next` 并发进入 Open 审批时。用两次真实锁定事务的合法替换稳定重现 `RaceSafeReadError: file changed while opening`。将无锁步骤收窄为 `lstat` 探测后，锁内从最新 journal 验证、恢复且只应用一次，缺失返回无工作，非普通文件仍拒绝。两个聚焦测试在 1 秒内通过。
- 独立复核发现 CLI 文字示例丢失带空格的 runner 参数边界。修订后对普通空格加双引号，遇到特殊字符显示完整 JSON argv。CodeArts 的 `  - **Acceptance:**` 导致三次无效纠正；测试重放该样例后确认只有 Acceptance 缺失，Requirements 的旧语法仍有效。Open Skill 与 Provider 缺项诊断给出同一三行格式，修复后真实 Provider 校验通过。两项均先 RED，再在 43 个相关测试中通过。Host、日志和恢复的另四个文件共 99 个测试通过。
- 新增 CodeArts 原生导出证实该宿主曾把四份材料压缩为四个无链接的粗体名。普通聊天的相对路径与 `file:///` 均经实际点击打开正确文件；在两个独立工作区窗口中，带明确工作区和四份 Provider 绝对文件名的官方 CLI 只在目标窗口打开四个真实标签。产品把成功的实际呈现记录绑定 Run、请求和当前文件摘要；有界测试包括未呈现时拒绝回传、呈现本身不会批准、共享批准的隔离、不重复打开及原哈希下实文变更。三个相关文件 62 项通过。独审在 9cae7b36 发现 IDE 已打开后用户主动执行终端回退只看到摘要。Open/Design 两项确定性 RED 后，终端每次都显示当前完整原文；已有呈现记录时没有追加事件或重新打开 IDE。独立复核在 `e87fd091` 重跑两项回归通过。正式 Windows ConPTY 实验在同版安装包先显示四份全文并通过 Ctrl+C 中断；同一请求第二次打印同样全文，真实终端选择修改后返回 Open Work，两次总共只有一条呈现记录。原始收据 `rp-native-review-delivery-1130/formal/tty-receipt.json` 与该目录两次转录由集成验收保留。最终变动只更新来源摘要与能力归属登记，架构、来源和产物检查均通过。
- 真实 CodeArts 连续取得批准和隔离选择后，错误生成 `selectedIsolation`、`codearts-native` 和 `user-click`。原始回复在同一安装包被正式入口拒为未知字段，IDE 的点文件保护又阻断了二次编辑。以原请求身份、摘要与原字段重放最小红例后，增加 Runtime 对每种可选组合生成的无文件 argv，固定用户答复授权。空白包裹的未填引用同样有先红后绿的回归。39 项域与服务测试通过，真实外部 CLI 集成用例完成 Open 选择、冷读取、原文件接口幂等重放、独立 Design 选择并推进 Build，耗时 181 秒。独审另复现单独传请求身份会误入终端、混传身份与文件会读文件；修正后这两项及其他 CLI preflight 共 14 项通过。集成模拟 Host 的答复，原生真实点击与窗口证据由宿主验收单独保留。
- candidate7 原生导出显示 CodeArts 调用了公开 `run next` 和 `run decision`，但自行按错误的嵌套层次取值后提前弹出了空摘要卡，没有呈现事件。最终实现先提交原等待事实，在锁外打开四类当前原文，确认成功才返回提问。独立 Windows 进程回归对工作区及四个文件逐项核实，在 Open 首卡、相同提案实文变化、独立 Design 各产生一次打开记录；随后无文件提交并推进 Build。夹具在启动前核对 Windows 新子进程从 ProgramW6432 继承的实际安装目录，使用隔离模拟编辑器记录精确 argv。该全流程耗时 165 秒。两阶段并发推进、启动失败、确认结果丢失、不重复启动、继承批准并选择隔离、旧 gate 的实际 Provider 瞬时故障和只读恢复均有专门测试。旧请求恢复时保留从轨迹推导的宿主身份，启动结果未知时引导人到交互终端核验全文。
- 早先 c507 候选正式验证为 1395 通过、4 跳过，唯一失败是 project-detection 在并行负载下超过其 30 秒限制。在同一未修改候选的原工作区单独运行该测试，实际执行 1.99 秒通过。最终完整验证另行运行。
- 全量回归由此 Run 的正式 Verify Guard 执行 `npm.cmd run verify`，实际结论以其收据为准。候选联合包的独立原生宿主和 Windows 安装包输出由集成验收保留，见本目录后续验收证据。

## 边界

应用程序可校验文件内容、请求、审批人、引用和结构，不能从任意自然语言独立判断托管宿主是否真实查过某份资料。业务问题必须由实际问答或足以确定新行为的原始需求、既有来源解决。早期运行若未保存结构化历史依据，读取时明确显示缺失。
