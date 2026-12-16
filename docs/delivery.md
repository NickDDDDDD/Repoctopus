# 验收、分支交付与中断恢复

完整流程和 Hotfix 使用同一个交付终点。Runtime 核实获批的业务分支和归档规格分支都已推送到指定远端后，Run 进入 `completed`。团队按回执自行创建或核对 MR、审查和合入。完成状态不代表 CI 或合入结果。

## 普通验收与团队检查

普通项目使用默认 `host-review`。Host 针对当前候选一次提交逐项依据，按 `hostStep` 调用 `run next`。缺项、重复、依据为空或候选过期时，在当前 Work 按提示更正提交，无需再领取一次审查。已接受的结果可在重启后继续结算。

团队配置了必检命令时，Runtime 自动执行并按策略复用输入完全一致的有效证据。Host 的结论不能代替机器回执。先恢复在途检查，设施或配置故障先修复原条件。真实实现变化按依赖重验，重复相同失败会暂停。详见 [Evidence](evidence.md)。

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

## Archive preflight 与批准

`archive-prepare` 只接受已经通过 Design、Build 与 Verify 的 Change Run。验证报告必须被 Intent 选中的业务仓跟踪，相关工作树必须干净。以下命令在 Workspace 根运行，先把带尖括号的值替换为实际标识或路径，保留引号。

```powershell
repoctopus.cmd run archive-prepare --workspace . --run '<run-id>' --intent '<intent.yaml>' --json
repoctopus.cmd approval review --workspace . --change '<change-id>'
```

Runtime 自动选用本轮 Verify 已通过的证据。显式传入 `--evidence-attempt` 时，编号必须与这份证据一致。单独执行 `evidence run` 得到的报告不能代替它。

**旧版提示缺少验收绑定时**，先在 Workspace 运行 `repoctopus.cmd run status --run '<run-id>' --json`。如果 `result.changeLifecycle.phase` 为 `archive`、`result.changeLifecycle.evidence.gateStatus` 为 `satisfied`，且当前动作是 `archive-prepare`，将 `result.changeLifecycle.evidence.latestAttemptId` 的非空值作为 `--evidence-attempt` 传给原准备命令。使用原来的交付意图和策略，无需修改 README 或重跑检查。若还在 Verify，按原 Run 的当前动作继续。查不到通过记录时保留现场，先检查诊断报告。

规格关闭在由 Closure Receipt 绑定的隔离 checkout 中执行。归档 diff 不会复制回业务分支，业务发布仍要求工作树干净。

准备快照绑定 Change 分支、完整业务交付集合、每仓 HEAD tree 与目标基线、验证报告、策略、动作计划、composition digest 和 Evidence Bundle。任一代码树、报告、策略、分支、仓库选择或目标基线变化都会使批准失效。

在所有远端动作仍是 `pending` 且尚未产生决定时，相同输入重试幂等返回原请求；新输入生成新 request，迟到旧响应被身份检查拒绝。批准、拒绝或开始发布后，重新 prepare 不能覆盖既有事实。

## Archive 发布协议

按当前 Work 处理 `specification.close` 与 `delivery.publish`。使用 Runtime 给出的命令和实际 Work attempt，若 prepare 指定了独立策略文件，publish 必须沿用同一份 `--policy`。

```powershell
repoctopus.cmd run archive-publish --workspace . --run '<run-id>' --work-attempt 1 --json
```

关闭规格后仍需完成交付。最终查看 `result.value.branchHandoff` 或通过 `run status` 查看 `changeLifecycle.publicationReceipt.items`。按角色、仓库、源分支、目标分支和远端 OID 核对，特别注意规格的实际源分支可能不同于开发时的 Change 分支。同一仓的业务分支和规格分支仍分开列出。

## 多仓原子性与重试

不同 Git 远端无法一起提交。回到同一 Workspace 和同一个 Run，执行 `run resume`，按 `hostStep` 继续。已成功的仓只核对，缺少的动作才补做。推送响应丢失时先读远端。提交匹配即可恢复，结果未知时保留现场。若目标、权限、分支或提交范围不符，先查明变化。不要强推、改写运行记录或创建并列 Run。

### 升级已有交付

- 已完成的 Run 保留原回执。人工操作前先核对已有 MR。
- 发布意图已冻结且包含 MR 动作时，沿用原配置和 Run。先核对仓库、源分支、目标分支、已推送提交和已有 MR。确认同意将剩余 MR 交给团队后，在当前 `delivery.publish` 的 `run archive-publish` 命令上增加 `--confirm-git-handoff`。重试时仍使用该参数。不要为旧 Run 改写策略或凭据配置。
- 若历史记录显示 MR 调用仍在执行或结果未知，确认参数也不能跳过。先在原平台核实并按原流程对账，保留原记录。缺少可靠结果时停下，不能靠创建另一个 MR 恢复。
- 更早的 v2 格式见[迁移指南](delivery-v2-migration.md)。

## 最终一致性检查

交付后由团队处理评审、CI 和合入。检查实现变更是否影响规格。公开行为有变化时，新建关联 Change 更新约定。历史 MR 回执的 `change reconcile` 诊断独立于新 Run 的完成条件。

## 设计依据

参考 Comet 的[一次验收与证据补正](https://github.com/rpamis/comet/blob/0c779fb0c283e74ecc1cf995a0152787f70a42c6/assets/skills-zh/comet-native/reference/commands.md#L51-L61)和[推送与后续评审分开记账](https://github.com/rpamis/comet/blob/0c779fb0c283e74ecc1cf995a0152787f70a42c6/domains/comet-native/native-workspace-finish.ts#L1310-L1329)。Repoctopus 保留团队必检和逐仓交付授权，将每个已确认的 Git 提交作为恢复依据。[#146 的现场报告](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7754109827)说明，同一 Run 的多个仓可能使用不同域名或已经分别进入评审。统一按 Git 事实交接可避免靠域名推断平台，也能保留已完成的结果。
