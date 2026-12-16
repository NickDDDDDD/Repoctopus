---
generated_from_state_version: 12
---

# 验证

## 当前结果

- 结果: **已归档**
- 验证情况: **已在实现会话中完成验收**
- 目标周期: 1
- 迭代: 1
- 验证器尝试次数: 1
- 完成时间: 2026-12-16T18:02:36.860Z
- 摘要: 核对全部七项子结果与集成版本，A1 至 A13 均通过。npm run verify 成功，1725 项测试通过、4 项跳过，15 份主规格通过。多仓正常、恢复和手动结束的两端终态一致。最终包单独运行 Hotfix 为 9 次 CLI 往返，较保守基线减少 77.5%。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 在 Windows 安装包中用 OpenSpec 2.4.1 初始化和登记 Store，严格校验现有 15 份主规格并归档标准示例。两个 checkout 不串写，Node 不兼容时有明确提示。把 OpenSpec 纳入现有上游跟踪。 | Windows 安装包实际运行 OpenSpec 2.4.1，验证 Store 登记与 checkout 隔离、标准示例归档、Node 版本提示及 15 份主规格严格校验。锁文件和上游记录已更新。 |
| A2 | passed | brief.md | Full 使用 spec-driven 四类工件。用户选择且不改变行为契约的 Hotfix 使用 quick-fix 两工件。Schema 决定材料和完成条件，保留原有 OpenSpec 项目、任务及归档。验证本地 Preset 和 Lifecycle Actions 的按需接入，普通指令不能替代团队必检。 | 核对默认 spec-driven 四类工件及显式无契约变化的 quick-fix 双工件，安装包分别跑通 Full 和 Hotfix。覆盖旧项目、Preset、Lifecycle Actions 和团队检查边界。 |
| A3 | passed | brief.md | 新 Run 使用 Shape、Build、Verify、Archive。一次确认需求、验收、隔离和约束后直接执行 Tasks，超出批准范围才重新决定。普通执行不创建占位 Plan 或 Package，不经过强制 Configure、Plan Evidence、独立 Build Check。纯验证任务无需写权限，保留仓库、分支及隔离保护。 | 新 Run 的真实事件依次包含 Shape 确认、tasks-submitted、Verify 和 Archive，无旧包派发。验证读权限任务、受保护分支、超范围重新决定和重启。 |
| A4 | passed | brief.md | Agent 提交候选和实际检查，逐项核对原始需求。普通验收允许同会话和复用有效结果，取消普通检查的全仓指纹复验。缺漏、重复、失败和未知不能通过，显式独立审查与团队必检不能降级。正常返工直接回 Build，保留有效结果。 | 验收回归覆盖缺失、重复、未知、失败与返工，按接受条件引用实际检查。Windows 验证同会话复用及原有独立审查、团队必检和归档约束。 |
| A5 | passed | brief.md | 新 CLI 和 Skill 提供当前任务、可填结果模板和可执行的下一步，连续处理已授权的内部步骤。验证 UTF-8 文件、中文及空格参数、一次列全缺项、超时恢复和重复提交。更新入口、阶段引导和用户文档。 | 安装包使用含中文及空格的 UTF-8 文件和 --auto 执行。CLI、Skill 与 Workspace 引导测试覆盖结果模板、缺参汇总、超时恢复及重试。 |
| A6 | passed | brief.md | 现有 repoctopus.yaml、OTLP 地址和环境覆盖、认证头、原信号和字段继续有效。验证同一组事件可同时送达本机 Desktop 和模拟团队 Collector，未设新字段的历史事件仍可读。保留现有健康看板、诊断查询和脱敏规则。 | 保留原配置和环境覆盖。逐条比对有认证的 Collector 和 Desktop 中的转换 envelopeId，含正常、升级、交接和结束路径，认证头核对无失败。另有历史、脱敏及多信号测试。 |
| A7 | passed | brief.md | SigNoz 导入看板按时间范围展示归档 Run 的 Token 总量和数据覆盖率、Agent 宿主分布、业务代码新增行、删除行和总变动行，支持按宿主对照。Desktop 详情显示对应单次数据、阶段、阻塞及已有子 Agent 活动。验证新旧阶段、重复投递、多仓、真实零值和不可用数据，恢复跳过不计为正常验收通过。手动结束在两端单列，排除在成功归档、正常失败和活跃阻塞之外，不虚构交付指标。 | 离线 SQL 覆盖四次归档、两次完整 Token、总计 47、覆盖 50%、新增 8 删除 2。Desktop 渲染和严格 IPC 校验覆盖真实零、缺失、重复、跳过、手动结束与子 Agent 活动。 |
| A8 | passed | brief.md | 旧版 1.2.0 两包夹具复现 #168。旧计划与派发一致拒绝空路径，错误定位到包和字段。已经 submitted 的合法包按原身份核验且最多结算一次，能在同一 Run 继续或通过恢复捷径收尾，不重复实现或扩大授权。 | 官方 1.2.0 两包夹具重现 #168 后在原 Run 使用新包。首包从 submitted 结算到 1/2，再次请求保持 1/2。计划与派发均校验空 paths。 |
| A9 | passed | brief.md | 旧 Run 支持 run recover --to verify 和 --to archive。默认预览，显式确认后跳过剩余旧编排，后者直接进入归档准备。保留原 Run、真实提交和失败记录，记录操作者、原因、跳过项及依据。缺少旧 Plan、包回执或普通 Verify 收据本身不阻止已完成实现的交接。旧阶段的跳过不伪造成功，不自动推送。 | 旧 Run 经确认交接至 Verify 后通过团队检查再归档。直达 Archive 保留原批准并复核评审，另行授权发布。双端未收到伪造的 verify.satisfied。 |
| A10 | passed | brief.md | 旧协议与新建路径隔离。升级和跨进程重启保留有效批准及待核实操作，真实范围变化、未解决失败、必检缺失或 Git 结果未知时说明最小补救步骤。验证恢复幂等、无重复外部写入、多仓逐仓授权与远端提交核对。清理新路径不再使用的状态和重复校验，登记保留兼容代码的理由。 | 升级夹具检查旧批准、原始调用身份与未决 Git 操作。逐仓远端 OID 校验通过。响应丢失的演练确认重试不产生额外 Git 写入。兼容边界写入 docs/runtime-state.md。 |
| A11 | passed | brief.md | 用可安装包回归新 Full、两工件 Hotfix、团队必检、旧 Run 直达验收、归档准备与手动结束、跨进程恢复、SigNoz 与 Desktop。以相同修复和相同起止点对照 1.2.0，分列 CLI 往返、Runtime 耗时、工程耗时和可测的人为等待。正常路径无临时胶水脚本、无缺参重试，争取减少至少 60% 的 CLI 往返，如实说明差距。 | 同一修复和起止点，CLI 58→9，保守对照 40→9，减少 77.5%。CLI 进程时间 141.414→59.362 秒，外部工程命令 7.304→4.463 秒。人工等待不可测。六个安装包场景通过。 |
| A12 | passed | brief.md | 父级核对同一次多仓修复从需求、提交、验收或人工恢复、授权归档到两个看板的结果，确认正常与恢复路径的实际状态和统计一致。另用 Archive 被阻塞的 Run 验证手动结束后两端单列且不重复计数。核对升级、旧工作区和安装说明，按当前 1.x 节奏安排版本，不强制改为 2.0。 | 父级对照多仓原始验收、授权发布、远端 OID、OTLP 及 Desktop 快照。复现并修复与 #167 的严格 IPC 兼容问题，校验合成和真实数据。已核对安装、老工作区与升级资料，建议沿用 1.x 节奏。 绑定 80503078 的 551 个文件摘要复验通过，最终包在 Windows 上复跑 Hotfix，Desktop 正常清除注册。 |
| A13 | passed | brief.md | 旧 Run 可从 Build、Verify 或 Archive 通过 run recover --to end 手动结束。用缺少收据、必检未通过、远端不可用和发布结果未知的场景验证仅依赖可辨认且可写的本地 Run 与明确确认。预览不变更状态，过期确认被拒绝。记录操作者、原因、原阶段和未决事实，不触发验收、归档、发布或清理。重试、重启或迟到结果不会重复结算或重新派工。退出活跃列表，历史仍可查询，原有终态不得改写。 | 验证无收据、未过必检、远端不可用、发布结果未知时的本地结束，过期确认拒绝、相同确认重试、重启、迟到结果及原终态保护。Archive 受阻与 Build 两种阶段单列 manually_ended，无归档指标。 |

## 检查

| Agent 报告的检查 | 结果 | 执行与证据 | 验收项 | 执行原因 |
| --- | --- | --- | --- | --- |
| OpenSpec 2.4.1 / Windows Store | passed | 01 安装、严格规格校验、标准示例归档、Preset 与 checkout 隔离通过。核对 Full 和 quick-fix 实际工件。 | A1, A2 | — |
| Workflow / Acceptance / Host | passed | 02 至 05 已验收。新协议的范围与受保护分支、检查复用与返工、必检、CLI 参数和重试均有回归。 | A3, A4, A5 | — |
| Windows packages and Git | passed | 在 a57c9834 运行六个 test:windows-multirepo-package-e2e 场景及独立推送响应丢失演练。四次授权归档，三次手动结束。旧提交仅结算一次，交接与逐仓 OID 核对通过。 | A2, A3, A4, A8, A9, A10, A11, A12, A13 | — |
| Desktop Host + OTLP | passed | 7 个场景共 1221 条 Host IPC 消息经严格校验，34 条转换两端逐条匹配。Desktop 渲染和 SigNoz SQL 夹具验证缺数、零、去重、宿主与单列手动结束。 | A6, A7, A12, A13 | — |
| Final packaged Hotfix | passed | 最终 45a739d9 在 Windows 另跑 Hotfix。1.2.0 的 58 次往返降至 9 次，调整后 40→9，工程耗时 7.304→4.463 秒。两端 5 条转换相符，82 条 IPC 有效。三个续期时刻的实机关闭检查通过。 | A5, A6, A7, A11, A12 | — |
| npm run verify | passed | 80503078 全量校验通过，Vitest 1725 通过、4 跳过，15 份规格通过。类型、构建、ESLint、生成物、架构、来源和安装包一致性通过。fee40b88 再次核对 551 个文件和摘要。详见 verification/simplify-openspec-lifecycle/verification-report.md。 | A1, A2, A3, A4, A5, A6, A7, A8, A9, A10, A11, A12, A13 | — |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- OpenSpec 2.4.1 / Windows Store: passed — 01 安装、严格规格校验、标准示例归档、Preset 与 checkout 隔离通过。核对 Full 和 quick-fix 实际工件。
- Workflow / Acceptance / Host: passed — 02 至 05 已验收。新协议的范围与受保护分支、检查复用与返工、必检、CLI 参数和重试均有回归。
- Windows packages and Git: passed — 在 a57c9834 运行六个 test:windows-multirepo-package-e2e 场景及独立推送响应丢失演练。四次授权归档，三次手动结束。旧提交仅结算一次，交接与逐仓 OID 核对通过。
- Desktop Host + OTLP: passed — 7 个场景共 1221 条 Host IPC 消息经严格校验，34 条转换两端逐条匹配。Desktop 渲染和 SigNoz SQL 夹具验证缺数、零、去重、宿主与单列手动结束。
- Final packaged Hotfix: passed — 最终 45a739d9 在 Windows 另跑 Hotfix。1.2.0 的 58 次往返降至 9 次，调整后 40→9，工程耗时 7.304→4.463 秒。两端 5 条转换相符，82 条 IPC 有效。三个续期时刻的实机关闭检查通过。
- npm run verify: passed — 80503078 全量校验通过，Vitest 1725 通过、4 跳过，15 份规格通过。类型、构建、ESLint、生成物、架构、来源和安装包一致性通过。fee40b88 再次核对 551 个文件和摘要。详见 verification/simplify-openspec-lifecycle/verification-report.md。
- 已知限制: 只使用本地隔离远端、认证 Collector、Desktop Host 和离线 SQL。未在生产 SigNoz 或 ClickHouse 上导入。
- 已知限制: Windows 单次夹具无法测量人为等待。沿用 1.x 发布节奏，本次不发布。

## 阻塞项

_无。_

## 风险与跳过的工作

- Windows 用例使用本地隔离的 Git HTTP 和团队 Collector。SigNoz SQL 离线验证，未在生产 ClickHouse 执行。
- 耗时为固定双仓夹具样本，人工等待不可测。原事故 Run 未改动。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | 核对全部七项子结果与集成版本，A1 至 A13 均通过。npm run verify 成功，1725 项测试通过、4 项跳过，15 份主规格通过。多仓正常、恢复和手动结束的两端终态一致。最终包单独运行 Hotfix 为 9 次 CLI 往返，较保守基线减少 77.5%。 | 2026-12-16T18:02:36.860Z |



## 结论

核对全部七项子结果与集成版本，A1 至 A13 均通过。npm run verify 成功，1725 项测试通过、4 项跳过，15 份主规格通过。多仓正常、恢复和手动结束的两端终态一致。最终包单独运行 Hotfix 为 9 次 CLI 往返，较保守基线减少 77.5%。
