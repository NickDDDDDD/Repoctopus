# 交付治理与失败恢复

Repoctopus 把交付分成两个边界：Build 期间的远端 checkpoint，以及 Archive 中受人工授权保护的完整发布。Delivery 提供受保护的 Git/平台 Adapter；Change Run 是唯一生命周期权威。

## 配置与 checkpoint

共享策略位于 `repoctopus.yaml` 的 `delivery` 段，示例见 [repoctopus.yaml](examples/repoctopus.yaml)。自动 checkpoint 只有在当前分支不受保护、commit message 合规且快速检查通过时执行。它普通 push 当前 HEAD、建立 upstream 并核对远端 OID；从不 force-push 或 rebase。

在启动 Run 前配置团队共享策略。已有 Run 尚未配置交付策略时，可把本次策略保存为独立 YAML，在 Archive 的 prepare 和 publish 都显式传入同一个 `--policy` 文件。发布一旦开始，Run 会继续使用已冻结的策略摘要。

GitHub Credential 使用 `delivery.publication.apiCredential` 引用环境变量。Credential 值不进入 YAML、digest、日志或遥测。

每个 Change 通过 Delivery Intent v3 声明：

- 唯一 Change 分支，位于 Workspace Repository；
- 至少一个 Business Delivery；默认且通常只有 `primary` 一个；
- 每个业务仓的 source/base、commit message 和 MR 动作；
- 多 MR 时不可省略的 `businessSplitReason`。

完整字段见 [Delivery Intent schema](schemas/delivery-intent.schema.json)，默认单 MR 示例见 [delivery-intent.yaml](examples/delivery-intent.yaml)。扫描到但未选择的脏仓库只产生警告，不会被自动提交。

### 通过 Git 交付，团队在托管平台创建 MR

如果团队使用 CodeHub 或其他需要手工创建 MR 的平台，在 `delivery` 中保留团队的 `checkpoint` 策略，按下例填写 `publication`。然后将本次 Intent 的每个业务交付 `actions` 设为 `[push]`。

```yaml
publication:
  remote: origin
  provider: git
  archiveBranchPrefix: TempBranch_repoctopus-archive-
```

按远端规则选择 `archiveBranchPrefix`。省略时使用 `repoctopus/archive/`。Runtime 在核对业务分支和规格归档分支的远端 OID 后关闭 Run。发布回执包含可供创建 MR 的源分支、目标分支和 OID，`mergeRequest` 为 `null`。团队可随后打开托管平台完成审查和合入。

按团队的命名规则预先创建并推送 Change 分支。Workspace 的示例分支名只是示例。Runtime 核对当前分支、批准的 Git 路由与远端 OID。团队的远端命名规则拒绝 push 时，应在启动 Run 前选用符合规则的分支。

## Archive preflight 与批准

`archive-prepare` 只接受已经通过 Design、Build 与 Verify 的 Change Run。验证报告必须被 Intent 选中的业务仓跟踪，相关工作树必须干净。以下命令在 Workspace 根运行，先把带尖括号的值替换为实际标识或路径，保留引号。

```powershell
repoctopus.cmd run archive-prepare --workspace . --run '<run-id>' --evidence-attempt '<attempt-id>' --intent '<intent.yaml>' --json
repoctopus.cmd approval review --workspace . --change '<change-id>'
```

`--evidence-attempt` 明确引用 Verify 的 Evidence Attempt。规格关闭在由 Closure Receipt 绑定的隔离 checkout 中执行；不会把归档 diff 复制回 Business source branch，也不会为业务发布放宽 clean worktree 条件。

准备快照绑定 Change 分支、完整业务交付集合、每仓 HEAD tree 与目标基线、验证报告、策略、动作计划、composition digest 和 Evidence Bundle。任一代码树、报告、策略、分支、仓库选择或目标基线变化都会使批准失效。

在所有远端动作仍是 `pending` 且尚未产生决定时，相同输入重试幂等返回原请求；新输入生成新 request，迟到旧响应被身份检查拒绝。批准、拒绝或开始发布后，重新 prepare 不能覆盖既有事实。

## Archive 发布协议

批准后执行：

```powershell
repoctopus.cmd run archive-publish --workspace . --run '<run-id>' --work-attempt 1 --json
```

协议按固定顺序执行：

1. 重新核对 frozen Delivery plan、Evidence 和远端基线。
2. 通过 Specification Provider 在隔离 checkout 关闭 OpenSpec change，同步主规格并归档四类规划产物。
3. 对每个 Business Delivery 普通 push 精确 source OID，并创建或恢复同 head/base 的 MR。
4. 在隔离 checkout 形成唯一规格归档 commit，发布专用 archive branch，并创建或恢复唯一最终 Change MR。
5. 逐项核对 repository、remote、base branch、head branch、published OID 和 MR identity。
6. 形成包含全部业务项、最终规格项与 Specification Closure 的 `PublicationReceipt`。
7. 同一 Change Run 接受 Receipt 后进入 `completed`。

Archive 以发布回执为完成条件。回执证明所有已批准交付都已可供平台评审，且远端身份经过核对。团队随后在托管平台处理 Business MR 和 Change MR 的评审与合入。完整流程和 Hotfix 都以 Archive 作为交付阶段。

如果预检报告目标缺少外部基线，先核对远端目标 OID、Build 接受的源 HEAD 及诊断标记的提交。归档保护的是本次交付范围。已接受的变更分支可以发布为待审查 MR。

## 多仓原子性与重试

多仓远端没有跨仓事务。Business Publication Journal 保存每个远端动作；Specification Publication Journal 以 `prepared → committed → pushed → completed` 保存隔离候选、commit OID、远端 branch 和 MR。命令中断或响应丢失时，对同一 Run 和递增的 `--work-attempt` 重试 `archive-publish`：

- 已完成项先查询远端，等价则复用，并稳定返回原 Publication item；
- 未完成项从第一个 pending intent 继续；
- head/base/OID 或 MR identity 漂移时 fail closed；
- 不自动删除分支、关闭 MR、force-push、rebase 或回滚其他仓。

隔离 checkout 是非终态恢复资产：commit、push 或 MR 响应窗口失败时保留，只有 Journal 到达 `completed` 且远端事实复核通过后才清理。终态重放不依赖 checkout，也不建立通用 daemon GC。

### 外部副作用确定性

Repoctopus 采用 Comet 0.5.1 的恢复原则：外部调用与本地 checkpoint 不能组成原子事务；结果未知时绝不自动重放，只有平台证据明确证明操作未执行时才允许下一次显式 pull 重试。GitHub MR 创建按实际副作用边界分类：

| 失败位置                                | 确定性        | Journal 与操作者动作                                                                |
| --------------------------------------- | ------------- | ----------------------------------------------------------------------------------- |
| create 返回明确 HTTP 4xx                | `not-applied` | 当前 pull 结束，item 原子回到 `pushed`；修正凭据、权限或请求后重拉同一 Archive Work |
| create 返回 HTTP 5xx 或传输失败         | `unknown`     | 保留 `mr-unknown`，只观察或采用精确 head/base/OID 的 MR，不盲目再次 create          |
| create 返回 2xx 但响应 JSON 无效        | `unknown`     | 与 lost response 相同，只做观察恢复                                                 |
| create 已返回 identity，status 核验失败 | `unknown`     | 创建可能已经生效；即使 status 失败表现为 4xx，也不能倒推 create 未执行              |

`not-applied` 不建立新 Run、不更换 publication/operation identity，也不在同一次调用内循环重试。`unknown` 只有在观察到唯一精确 MR 后才能以 `recovered` 完成；零匹配、歧义或 OID mismatch 都继续 fail closed。不要手改 Store、创建并列 Run，或用手工 create 猜测结果；若平台无法观察，必须提供权威的“未执行”证明后再走正式 reconciliation。

## 最终一致性检查

MR 合入、代码审查或 CI 修复可能发生在 Publication Receipt 之后。显式命令和下一次正常 `run start` 都可以执行有界检查：

```powershell
repoctopus.cmd change reconcile --workspace . --json
repoctopus.cmd change reconcile --workspace . --change '<change-id>' --json
```

Reconciler 按已完成 Change 的 Receipt 查询业务 MR 当前 head/state，并与发布事实比较。它不监听 Webhook、不轮询、不创建 wait，也不把已完成 Run 回退到 Archive。平台暂时不可用只产生诊断。

发现变化后，受保护影响审查只能得出：

- `no-spec-impact`：实现或流水线修正不改变规格；记录审查回执即可。
- `spec-update-required`：建立普通后续 OpenSpec change，引用原 Change、Receipt 和受影响 MR。
- `uncertain`：等待可信用户判断，不能由 Agent 默认为无影响。

后续 Change 重新走 Open、Design、Build、Verify、Archive；不得编辑原归档目录或重开原 Run。这样以语义补偿实现最终一致，而不是把远端平台变成第二套生命周期权威。

## 旧 Delivery 迁移

v2/旧 v3 状态仍可只读诊断，但写入口返回 `migration_required`。使用 [Delivery v2 迁移指南](delivery-v2-migration.md)生成只读计划并重新取得 Planning、Evidence 与 Delivery approval；旧批准和 Evidence 不能复用。

## 平台能力降级

GitHub Adapter 区分认证失败、权限不足、套餐功能不可用、配置错误、限流和暂时故障。私有仓库因套餐不支持服务端分支保护时只记录非阻断警告；本地检查或 CI 不能被描述成服务端保护。
