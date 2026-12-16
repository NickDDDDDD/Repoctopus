# 归档材料来源

- Parent Run: simplify-openspec-lifecycle
- Archive Action: simplify-openspec-lifecycle:17
- Contract: simplify-openspec-lifecycle:5
- Candidate: 4c6e9440a439392551488e43b249fb7382f62828
- Verifier: 01a27e43-bdd2-7462-af3b-e8c664d26e66
- Integration Action: simplify-openspec-lifecycle:16

- brief.md

## Parent 原始简报

# 保留 OpenSpec 的轻量开发流程

## 目标

解决 [#168](https://github.com/NickDDDDDD/Repoctopus/issues/168) 和 [#169](https://github.com/NickDDDDDD/Repoctopus/issues/169) 暴露的两个问题。原 Run 在 Build 派发第二个包时卡住。第一个包仍是 submitted，不能假定它已接受。小修复的准备、审批展示和命令重试占用了主要时间。产品沿用 1.x 版本节奏，按兼容性安排后续发布。

## 范围

新 Run 采用 Shape → Build ⇄ Verify → Archive。OpenSpec 保存需求、设计、任务与验收标准。Agent 自主安排实现、测试、影响分析与普通检查复用。Runtime 保留用户决定、仓库授权、验收覆盖、恢复和交付。保留 1.2.0 已有的宿主普通验收、团队必检和推送后人工评审。

### 目录结构

- `platform/specification/`、`domains/specification/`、`domains/project-configuration/` 和模板目录负责 Schema、Store、任务提取和旧审批兼容。
- `domains/change-lifecycle/`、`domains/runtime/`、`services/`、`workflows/` 负责新旧协议、验证和交付。
- `app/cli/`、`skills/`、`docs/` 和 `website/` 负责命令、引导和迁移说明。
- `domains/telemetry/`、`domains/trajectory/`、`platform/telemetry/`、`deploy/signoz/workflow-health.json` 与 `app/desktop/` 负责事件、查询、统计和展示。
- `package.json`、锁文件、`third_party/`、`scripts/`、`test/` 与 `verification/` 负责依赖、跟踪、回归与安装包验收。

## 关键决定

- 新流程默认 Full。仅在用户选择且确认没有规格级行为变化时，Hotfix 使用 proposal.md 和 tasks.md。范围、公共契约或架构发生实质改变时重新确认。OpenSpec 2.4.1 要求支持 Node 22.20 及以上的 22.x 或 Node 24 及以上，旧环境给出升级提示。
- 按真实业务事实驱动流程。新路径不生成影子计划，不要求普通检查提供机器执行证明。团队明示的强制检查、独立审查、分支保护和 Git 发布权限仍然有效。
- SigNoz 继续使用现有 OTLP 配置。以 archive.completed 的真实结果为准，按事件标识去重。Agent 指 archive_agent_host，统计发起发布的宿主，子 Agent 活动另列。只累计宿主提供的完整 archive_tokens_total，不推算、不读取聊天记录。代码统计沿用业务仓相对目标 merge base 的新增和删除行，变动行为两者之和，去重相同仓库与提交范围。缺数标示不可用，零行保留零。保留按旧阶段查询历史数据的能力。
- 旧 Run 的实现实际完成后，可从 Build 或 Verify 直接交接。拟用 `repoctopus run recover --run <id> --to verify|archive`，不带确认时仅预览待跳过阶段、当前提交、缺项和可复用事实。确认绑定当前预览并填写原因。可一次补充实际实现与验收依据，无需补造旧包、重跑普通流程或升级 Full。若已有缺陷未解决、团队必检缺失、提交不明或外部副作用未决，先列出具体补救动作。已提交的合法结果复核一次，不能核实的历史结果保留原状。直达 Archive 只准备归档，发布仍按现有授权执行。重试先读取已有结果。
- 对卡在 Build、Verify 或 Archive 的历史 Run，增加 `repoctopus run recover --run <id> --to end`。此路径仅终止本地工作流，不要求证明已实现、补交普通验收、补跑团队必检、连接远端或通过 Archive 预检。默认只读预览最后阶段、已知交付事实、未决操作和未归档内容；在有权操作者明确确认当前 Run 和原因后，将状态单独记为“手动结束”。保留源代码、分支、工作树、OpenSpec 材料和全部历史。不得借此把失败改成通过、伪造归档、推送、回滚或自动清理。已在外部启动的操作可能继续执行，保持未知结果并明确提示待核实事项。停止新派发，迟到结果不得重启或覆盖终态。后续无参数续跑不再选中它，按 ID 仍可查阅。
- 采用 Supervisor Change。七个子任务的名称、依赖和验收分配见 `children.yaml`。规格接入后建立新生命周期；验收与看板可以并行，CLI 跟随验收协议。恢复收尾统一接入 CLI 和遥测，最后做安装包对比。父级负责 A12 并复核全部条目。按用户选择单会话或多会话实施。

## 非目标

不移植 Comet 文档体系或另建任务清单。不批量改写旧 Run、项目或归档规格，不自动启用远程 Preset、切换 Store 模式或安装全局 Skill。不直接修改事故现场或线上 SigNoz，不代为发布、推送或合并开发分支。

# Acceptance examples

- 在 Windows 安装包中用 OpenSpec 2.4.1 初始化和登记 Store，严格校验现有 15 份主规格并归档标准示例。两个 checkout 不串写，Node 不兼容时有明确提示。把 OpenSpec 纳入现有上游跟踪。
- Full 使用 spec-driven 四类工件。用户选择且不改变行为契约的 Hotfix 使用 quick-fix 两工件。Schema 决定材料和完成条件，保留原有 OpenSpec 项目、任务及归档。验证本地 Preset 和 Lifecycle Actions 的按需接入，普通指令不能替代团队必检。
- 新 Run 使用 Shape、Build、Verify、Archive。一次确认需求、验收、隔离和约束后直接执行 Tasks，超出批准范围才重新决定。普通执行不创建占位 Plan 或 Package，不经过强制 Configure、Plan Evidence、独立 Build Check。纯验证任务无需写权限，保留仓库、分支及隔离保护。
- Agent 提交候选和实际检查，逐项核对原始需求。普通验收允许同会话和复用有效结果，取消普通检查的全仓指纹复验。缺漏、重复、失败和未知不能通过，显式独立审查与团队必检不能降级。正常返工直接回 Build，保留有效结果。
- 新 CLI 和 Skill 提供当前任务、可填结果模板和可执行的下一步，连续处理已授权的内部步骤。验证 UTF-8 文件、中文及空格参数、一次列全缺项、超时恢复和重复提交。更新入口、阶段引导和用户文档。
- 现有 repoctopus.yaml、OTLP 地址和环境覆盖、认证头、原信号和字段继续有效。验证同一组事件可同时送达本机 Desktop 和模拟团队 Collector，未设新字段的历史事件仍可读。保留现有健康看板、诊断查询和脱敏规则。
- SigNoz 导入看板按时间范围展示归档 Run 的 Token 总量和数据覆盖率、Agent 宿主分布、业务代码新增行、删除行和总变动行，支持按宿主对照。Desktop 详情显示对应单次数据、阶段、阻塞及已有子 Agent 活动。验证新旧阶段、重复投递、多仓、真实零值和不可用数据，恢复跳过不计为正常验收通过。手动结束在两端单列，排除在成功归档、正常失败和活跃阻塞之外，不虚构交付指标。
- 旧版 1.2.0 两包夹具复现 #168。旧计划与派发一致拒绝空路径，错误定位到包和字段。已经 submitted 的合法包按原身份核验且最多结算一次，能在同一 Run 继续或通过恢复捷径收尾，不重复实现或扩大授权。
- 旧 Run 支持 run recover --to verify 和 --to archive。默认预览，显式确认后跳过剩余旧编排，后者直接进入归档准备。保留原 Run、真实提交和失败记录，记录操作者、原因、跳过项及依据。缺少旧 Plan、包回执或普通 Verify 收据本身不阻止已完成实现的交接。旧阶段的跳过不伪造成功，不自动推送。
- 旧协议与新建路径隔离。升级和跨进程重启保留有效批准及待核实操作，真实范围变化、未解决失败、必检缺失或 Git 结果未知时说明最小补救步骤。验证恢复幂等、无重复外部写入、多仓逐仓授权与远端提交核对。清理新路径不再使用的状态和重复校验，登记保留兼容代码的理由。
- 用可安装包回归新 Full、两工件 Hotfix、团队必检、旧 Run 直达验收、归档准备与手动结束、跨进程恢复、SigNoz 与 Desktop。以相同修复和相同起止点对照 1.2.0，分列 CLI 往返、Runtime 耗时、工程耗时和可测的人为等待。正常路径无临时胶水脚本、无缺参重试，争取减少至少 60% 的 CLI 往返，如实说明差距。
- 父级核对同一次多仓修复从需求、提交、验收或人工恢复、授权归档到两个看板的结果，确认正常与恢复路径的实际状态和统计一致。另用 Archive 被阻塞的 Run 验证手动结束后两端单列且不重复计数。核对升级、旧工作区和安装说明，按当前 1.x 节奏安排版本，不强制改为 2.0。
- 旧 Run 可从 Build、Verify 或 Archive 通过 run recover --to end 手动结束。用缺少收据、必检未通过、远端不可用和发布结果未知的场景验证仅依赖可辨认且可写的本地 Run 与明确确认。预览不变更状态，过期确认被拒绝。记录操作者、原因、原阶段和未决事实，不触发验收、归档、发布或清理。重试、重启或迟到结果不会重复结算或重新派工。退出活跃列表，历史仍可查询，原有终态不得改写。
