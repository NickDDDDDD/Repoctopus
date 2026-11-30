# Open 与 Design 审批材料验证

## 验证对象

Tested implementation commit: `ca2ac0238796c0b0fe59a94ef4d46e9e836cfe2e`

Package content SHA-256: `d36c9e0bb0e952d94b43041865e6e49c53aab915d5137b0082cf15045dd3a325`

Package files: `499`

Package content bytes: `7041059`

Windows 上独立构建并执行 `npm.cmd pack --json --ignore-scripts`，用仓库的 package-content-digest 对实际 tar 内容计算摘要。CLI 仍为 0.1.6，联合候选 tar SHA-256 为 `3c39ed37d02b9c8ac80e7218be4693a68ff005a829914303667392af712ff5b0`。用于复算的临时压缩包已删除。B 的规划校验修复基线为 `9f6915c4b323a4243ad4bd91792fc931a690336b`。

## 规格与证据

- 复现版的真实 Codex CSV Open 消息有两个链接，Design 没有链接。来源为 2026-11-30 的《Repoctopus v0.1.6 审批稳定性验收》。Provider 回归测试在原实现报告缺少 reviewDocuments。修复后在真实 Provider 夹具中使用两个能力的 delta，能定位五份文档并拒绝内容漂移。
- Open 结果的两种模式、每个字段、列表上界、缺少澄清和正常引用均通过专项校验。CodeArts 的原始 catalog 案例包含两条描述旧行为的事实，并将本轮生成的 proposal、design、tasks 当作新 enabled 规则的依据。重放该实际结果时，初版单元测试取得 accepted: true；修订后同一 payload 被拒并可纠正。独立用户原话、外部 PRD、现有代码和其他变更引用均可正常表达。
- 确认问答、零提问理由、官方 skip、多个 delta、增加、移除、改变、保留、文件名中的空格和审批菜单分别由规划视图、Provider 和 CLI 测试覆盖。最初冻结实现通过真实 CLI 恢复、Open/Design 分开审批、外部 Host 连续执行三场景。源码发生变化时曾正常触发保护插件兼容性守卫；当时的结果未记为成功。
- 独立审查发现 Open 等待期间单独修改任务注释能改变摘要与比较基线。修订后摘要由任务语义生成，在真正批准时保存文件摘要并纳入 approvalHash。测试依次检查附注变动、原提案哈希、视图恢复和 Design 对批准基线的比较。
- 最终提交通过 TypeScript、变更文件 ESLint 和五个定向测试文件（67 项）。OpenSpec 四类文档均为 done，当前 Change 的严格校验通过。Comet Build Guard 在当前绑定工作树执行真实构建并进入 Verify。
- 全量回归由此 Run 的正式 Verify Guard 执行 `npm.cmd run verify`，实际结论以其收据为准。候选联合包的独立原生宿主和 Windows 安装包输出由集成验收保留，见本目录后续验收证据。

## 边界

应用程序可校验文件内容、请求、审批人、引用和结构，不能从任意自然语言独立判断托管宿主是否真实查过某份资料。业务问题必须由实际问答或足以确定新行为的原始需求、既有来源解决。早期运行若未保存结构化历史依据，读取时明确显示缺失。
