## Context

核对 Comet 0.5.1 和 0.5.9 的平台实现及同一文件原地覆盖研究。旧实现的文件身份只证明句柄仍指向同一对象。Node 可能在 Windows 返回相同的修改时间和状态变化时间。

## Decisions

- 直接采用上游 0.5.9 的 `platform/fs/race-safe-read.ts`。两版 file-identity 源码相同，接口没有变化。保留 MIT 许可证，用文件级固定来源覆盖全局默认。来源摘要冲突时停止。
- 在打开后和返回前对照最初的对象身份、路径、大小、模式和时间。Windows 从同一句柄的位置零分块复读并比较 EOF，流式摘要用相同算法复算。保留原有错误类型、上限与验证钩子。此策略只针对实际观察窗口，不承诺最后一次检查之后文件不再改变。
- 不改 Engine、Cordis 服务、业务仓和 OTLP。工作上下文组装插件的实现摘要随文件变化，沿用已有组合校验，不豁免旧 Run。验证新包同版本中断恢复与归档。
- 复用真实磁盘写入，确定性用例固定元数据观察值以覆盖同一时钟刻度。另做不干预元数据的重复实验，比较稳定输入、并发覆盖和读取耗时。

## Comet 工作流简化调研

本节仅记录 0.5.9 与本仓实现的对照和后续验证建议。本次只移植文件读取实现，不变更阶段、审批、锁或 Evidence 政策。

### 上游简化了哪些工作

1. 将普通检查交给宿主。自 [0.5.3](https://github.com/rpamis/comet/blob/0.5.9/CHANGELOG.md) 起，Classic 和 Native 允许 Agent 平台执行普通检查。[Classic 的报告校验](https://github.com/rpamis/comet/blob/0.5.9/domains/comet-classic/classic-sdk-application.ts#L2231-L2263)要求具名检查通过，未运行要有说明，空清单要给出理由，失败不能当作通过。这里的 inputHash 绑定发起 Action 的输入，不能把它当成每个受测文件的校验和。[归档前](https://github.com/rpamis/comet/blob/0.5.9/domains/comet-classic/classic-sdk-archive-preflight.ts#L165-L199)仍核验最新 Verify、报告引用与检查结果。
2. 让一次读取支撑一次决定。[读取回归](https://github.com/rpamis/comet/blob/0.5.9/test/domains/comet-classic/classic-sdk-read-performance.test.ts)约束恢复时的检查次数与无变化时的写入次数。[Design 回归](https://github.com/rpamis/comet/blob/0.5.9/test/domains/comet-classic/classic-sdk-design-performance.test.ts)复用同一份已检查的 Run，最终提交仍拒绝过期证据。普通状态展示可以少做 Git 探测，真正执行时仍需查漂移。
3. 只处理当前候选。[返工判定](https://github.com/rpamis/comet/blob/0.5.9/domains/comet-classic/classic-sdk-revision-readiness.ts#L63-L190)比对当前 Design、Plan 和报告引用。[Build](https://github.com/rpamis/comet/blob/0.5.9/domains/comet-classic/classic-sdk-build.ts#L420-L508)保留会话、领取、版本校验与未知结果恢复。用户只需面对当前有效决定，恢复不能隐式重放外部操作。
4. 降低单写者开销。[Runtime Store](https://github.com/rpamis/comet/blob/0.5.9/domains/engine/runtime-store.ts#L288-L295)在调用方负责串行化时允许 singleWriter。该前提不能直接套用到多个宿主进程同时恢复同一 Run 的场景。

### Repoctopus 的采用顺序

- **先量化重复读取。** `services/workflow-runs.ts` 的 `recoverEvidenceWorkspace` 先调用 `plan`，在部分 Archive 或暂停的 Verify 路径又会进入 `assessInputs`。`services/evidence-coordinator.ts` 两条路径都可能计算 fingerprint，但仓库覆盖参数、输出和回执校验并不总是相同。这是待测的重复点，尚未证明它是耗时主因。
- 在 1、3、9 仓分别测量稳定、等待批准、归档恢复时适用的 status、resume、next 和 decide。记录 Git 次数、文件读取字节、指纹计算次数、Store 写入次数及 p50、p95。参照现有 `observeEnding`，仅在同一只读阶段、同一 Run 版本、Profile、checkout 和覆盖参数下复用同一计算。有人答复、状态写入或外部执行后重新观察。最终提交之前保留独立校验，回归必须覆盖并发修改、换分支与发布响应丢失。
- **再简化交互。** 恢复时一次展示当前决定和对应材料，已接受的答复不再重复询问。完整流程保留 Open 与 Design 的独立批准，Hotfix 保留明确选择。对团队要求的 Verify Profile、跨仓依赖和发布事实继续执行机器校验。仅对明确可选的检查另行评估宿主报告。
- **保留并发和交付边界。** `platform/runtime/file-runtime-store.ts` 仍须处理多个进程竞争，保留锁与版本校验。保留 `domains/change-lifecycle/verify-repair.ts` 的局部返工、重复失败暂停与发布去重。没有可验证的单写者保障前，不移除并发控制。
