## 上游行为与适配

Comet `35c9860b77b42bafa0c2d80d8d695889f888a924` 的 `domains/comet-classic/classic-open-content.ts` 在 Guard 和直接 SDK 证据提交前共用内容检查，检查 tasks.md 是否有可解析的任务。`classic-sdk-guard.ts` 先检查工作区分支，读取工件收据，以当前内容哈希决定能否消费 Open 批准。这里沿用前置检查、用当前证据批准和分开处理观测失败的行为。Comet 没有 Repoctopus 的 Acceptance、Requirement、发布分支和归档后 Purpose 契约。

Repoctopus 适配层使用随包锁定的 OpenSpec 1.14.3。`dist/core/specs-apply.js` 的 `findSpecUpdates` 和 `buildUpdatedSpec` 与官方 Archive 读取相同的 delta 与基线，在内存合成规范。`dist/core/validation/validator.js` 的 `Validator(true).validateSpecContent` 对合成正文运行与 CLI 文件校验相同的解析、schema、规则。两条路径共用 Repoctopus 的 Purpose 占位替换，已声明的完整退役使用上游 `isRetirableSpec` 判断。正式 Archive 仍在隔离检出内实际执行写入，再逐规范和全 Store 严格复验。

宿主从 `run next` 和 `run status` 的 `changeLifecycle.currentWork.openRepair` 读取来源、原因码和逐项诊断。领取返工会在 packet 的 change inputs 收到相同数据；只读观测中断则返回原 Work 的 `reobserve`。
