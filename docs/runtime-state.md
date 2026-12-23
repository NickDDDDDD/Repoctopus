# 状态、轨迹与恢复

Run 记录当前状态，Checkpoint 保存恢复点，Trajectory 按序记录转换。写入时核对状态版本和当前工作，防止并发覆盖。查询历史任务不会触发协议升级。遇到结果未知的外部操作，先核实原结果，避免重复执行。

## 中断后继续

先在原工作区查看状态。确认是同一任务后，按当前步骤的提示恢复。

```powershell
$run = Read-Host 'Run ID'
repoctopus.cmd run status --run $run --json
repoctopus.cmd run resume --run $run --json
```

如果实现已经提交，可以从 Build 恢复到 Verify。启用独立复核时追加 `--runner` 并填写真实实施者。已有匹配的成功复核时，可以从 Verify 恢复到 Archive。选择 end 会结束当前任务，保留文件、分支与未决事项，规格仍未归档。

```powershell
$to = Read-Host '选择 verify、archive 或 end'
$preview = repoctopus.cmd run recover --run $run --to $to --json | ConvertFrom-Json
$preview.result | ConvertTo-Json -Depth 12
```

核对预览、风险和目标后再执行确认。工作区或状态已变化时重新预览。

```powershell
$reason = Read-Host '本次恢复原因'
repoctopus.cmd run recover --run $run --to $to --confirm $preview.result.confirmation --reason $reason --json
```

## 历史 Run

从 1.4.0 起只执行 tasks-v1。遇到历史协议、旧授权格式或迁移提示，在原工作区执行 `repoctopus run status --run <id> --json`。查看 nextActions 中的启动版本和当前版本。启动版本来自 run.started，不能用工作流版本替代。若缺少记录，先查原安装或诊断报告。同协议也可能因配置、Skill 或仓库绑定变化而暂停，应先核对实际原因。保留原文件和审批历史。

只有确认原任务适用 1.3.0 时，才使用以下临时命令。确认状态和工作区匹配后，获得授权再使用相同的包执行 run resume。

```powershell
$run = Read-Host 'Run ID'
npx.cmd --yes --ignore-scripts --legacy-peer-deps --package=https://github.com/NickDDDDDD/Repoctopus/releases/download/v1.3.0/repoctopus-1.3.0.tgz repoctopus run status --run $run --json
```

`doctor` 只读检查 Run、Checkpoint、Trajectory、来源清单和遥测 Cursor 的一致性。发现未完成 Journal 时只报告并提示使用 `run resume`，不会完成转换、删除损坏轨迹或猜测正确状态。

安装包的来源诊断依据随包发布的来源清单、受保护文件摘要和实际安装的 DSH 生产依赖身份；不要求工具开发仓的 `package-lock.json`。在 Workspace 中执行 `repoctopus doctor --workspace . --run <run-id> --json`，可从结构化错误中的依赖或资源位置定位问题；必需资源缺失、内容被修改或生产依赖版本不符仍会返回失败，不会自动修改 Run 或修复安装。

维护者在源码 checkout 中使用 `npm run check:provenance` 检查开发锁文件、依赖 integrity、禁止依赖和开发准备资源；该审计保留在标准 `npm run verify` 中。源码审计通过与安装包诊断通过是两份独立证据，包 E2E 还会在生产依赖隔离安装后验证 `doctor` 的健康、损坏与恢复场景。
