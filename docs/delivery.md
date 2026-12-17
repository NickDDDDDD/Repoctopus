# 验收、分支交付与中断恢复

1.3.0 新 Run 在本地 OpenSpec 归档成功后进入 `completed`。Git 交付独立进行。默认保留当前工作区，已有授权时由 Agent 完成约定动作。完成归档不表示已提交、已推送或已合入。

## 本地归档后的 Git 交付

运行 `repoctopus run archive --run <id> --json`。核对 `hostStep.archive` 的归档位置与文件，按 `hostStep.gitDelivery.repositories` 逐仓比对基线、候选提交和当前分支。保留无关改动，包括他人已暂存的文件。按授权显式暂存本次文件，审查实际暂存差异，遵守受保护分支规则。若用户要求推送，核对对应远端分支和提交号。创建 MR 时核对真实链接。结果未知先读实际状态，仅补缺失动作。归档完成后不可因交付失败重复归档。

Shape 仍基于已公开的规划分支，Build 仍提供已提交的候选。归档仅操作本地规格树，不依赖业务分支公开、远端可用或托管平台凭据。

## 普通验收与团队检查

新 Change 统一由 Verifier 验收。Host 针对当前候选一次提交逐项依据，按 `hostStep` 调用 `run next`。缺项、重复、依据为空或候选过期时，在当前 Work 按提示更正提交，无需再领取一次审查。已接受的结果可在重启后继续结算。

Verifier 根据批准的验收标准审查当前候选，逐项解释结论。团队可通过 [项目 Skill](skills.md#提供项目-skill) 补充检查方法。Runtime 核对候选、授权、审查身份和逐项结果，合入前必须通过的检查交给 CI。Archive 核对受理的审查记录和提交，跳过机器证据重算。

## 配置与 checkpoint

参照 [repoctopus.yaml](examples/repoctopus.yaml) 配置团队的 `delivery.checkpoint`。开发期间的 checkpoint 仅在分支和快速检查符合策略时推送当前 HEAD。Archive 另行核对获批范围。两者都使用 Git 凭据，不需要平台 Token、MR 模板或 API 地址。保留原有 checkpoint 配置，发布段最少只需远端名。

```yaml
delivery:
  publication:
    remote: origin
    # 可选。按团队规则设置归档分支前缀
    # archiveBranchPrefix: TempBranch_repoctopus-archive-
```

[单仓交付意图](examples/delivery-intent.yaml)和[多仓交付意图](examples/delivery-intent-multiple.yaml)指定 Workspace 的 Change 分支、实际远端 OID 和每个业务仓的源分支、目标分支与提交说明。多项交付需填写拆分理由。省略 `actions` 时默认只推送。新计划遇到旧的 GitHub 配置或 MR 动作会提示改用人工交接。新项目可直接省略这些字段。

## 历史 Run 的 Archive preflight 与批准

仅当旧 Run 仍派发发布步骤时，在明确批准交付预览后，可按 hostStep.authorizedArgv 调用 `run archive --run <id> --intent <file> --confirm-publish <revision>`。两项内置动作沿用受保护的归档和发布服务。遇到自定义 Skill、外部结果未知或过期版本时停止，按原 Run 的当前提示处理。

`archive-prepare` 接受已通过 Verify 并进入 Archive 的 Change Run。旧流程从 `result.hostStep.resultTemplate` 获取意图模板，检查每仓授权与当前候选，保持工作树干净。以下命令在 Workspace 根运行，先把带尖括号的值替换为实际标识或路径，保留引号。

```powershell
repoctopus.cmd run archive-prepare --workspace . --run '<run-id>' --evidence-attempt '<attempt-id>' --intent '<intent.yaml>' --json
```

`--evidence-attempt` 明确引用 Verify 的 Evidence Attempt。规格关闭在由 Closure Receipt 绑定的隔离 checkout 中执行；不会把归档 diff 复制回 Business source branch，也不会为业务发布放宽 clean worktree 条件。

准备快照绑定 Change 分支、完整业务交付集合、每仓 HEAD tree 与目标基线、验证报告、策略、动作计划、composition digest 和 Evidence Bundle。任一代码树、报告、策略、分支、仓库选择或目标基线变化都会使批准失效。

在所有远端动作仍是 `pending` 且尚未产生决定时，相同输入重试幂等返回原请求；新输入生成新 request，迟到旧响应被身份检查拒绝。批准、拒绝或开始发布后，重新 prepare 不能覆盖既有事实。

## 历史 Archive 发布协议

依次领取 `specification.close` 与 `delivery.publish`，按 [CLI 步骤](task-flow.md) 提交各自的审查结果。每次都需核对授权，再单独执行返回的发布命令。使用 Runtime 给出的命令和实际 Work attempt，若 prepare 指定了独立策略文件，publish 必须沿用同一份 `--policy`。

```powershell
repoctopus.cmd run archive-publish --workspace . --run '<run-id>' --work-attempt 1 --json
```

关闭规格后仍需完成交付。最终查看 `result.value.branchHandoff` 或通过 `run status` 查看 `changeLifecycle.publicationReceipt.items`。按角色、仓库、源分支、目标分支和远端 OID 核对，特别注意规格的实际源分支可能不同于开发时的 Change 分支。同一仓的业务分支和规格分支仍分开列出。

## 历史发布的多仓原子性与重试

不同 Git 远端无法一起提交。回到同一 Workspace 和同一个 Run，执行 `run resume`，按 `hostStep` 继续。已成功的仓只核对，缺少的动作才补做。推送响应丢失时先读远端。提交匹配即可恢复，结果未知时保留现场。若目标、权限、分支或提交范围不符，先查明变化。不要强推、改写运行记录或创建并列 Run。

### 升级已有交付

- 已完成的 Run 保留原回执。人工操作前先核对已有 MR。
- 发布意图已冻结且包含 MR 动作时，沿用原配置和 Run。先核对仓库、源分支、目标分支、已推送提交和已有 MR。确认同意将剩余 MR 交给团队后，在当前 `delivery.publish` 的 `run archive-publish` 命令上增加 `--confirm-git-handoff`。重试时仍使用该参数。不要为旧 Run 改写策略或凭据配置。
- 若历史记录显示 MR 调用仍在执行或结果未知，确认参数也不能跳过。先在原平台核实并按原流程对账，保留原记录。缺少可靠结果时停下，不能靠创建另一个 MR 恢复。
- 更早的 v2 格式见[迁移指南](delivery-v2-migration.md)。

## 最终一致性检查

交付后由团队处理评审、CI 和合入。检查实现变更是否影响规格。公开行为有变化时，新建关联 Change 更新约定。历史 MR 回执的 `change reconcile` 诊断独立于新 Run 的完成条件。

## 设计依据

参考 Comet 的[一次验收与证据补正](https://github.com/rpamis/comet/blob/0c779fb0c283e74ecc1cf995a0152787f70a42c6/assets/skills-zh/comet-native/reference/commands.md#L51-L61)和[推送与后续评审分开记账](https://github.com/rpamis/comet/blob/0c779fb0c283e74ecc1cf995a0152787f70a42c6/domains/comet-native/native-workspace-finish.ts#L1310-L1329)。Repoctopus 保留独立复核要求和逐仓交付授权，将每个已确认的 Git 提交作为恢复依据。[#146 的现场报告](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7754109827)说明，同一 Run 的多个仓可能使用不同域名或已经分别进入评审。统一按 Git 事实交接可避免靠域名推断平台，也能保留已完成的结果。
