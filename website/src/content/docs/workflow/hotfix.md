---
title: 什么时候用 Hotfix
description: 判断能否按已有约定修复缺陷，审阅修复范围，并在范围扩大时切回完整流程。
---

已有明确的预期行为、能复现问题、修复范围局部且无需改变接口约定或架构时，可以选择 **Hotfix**。需要新增行为或重新确定需求时，走[完整流程](../change/)。

<span id="开始一个-hotfix"></span>

## 确认修复范围

在 Workspace 选择 `repoctopus`。可以附上问题单、复现步骤或经过脱敏的错误信息。

```text
请用 repoctopus 帮我判断这个缺陷是否适合 Hotfix。先向我了解复现步骤、实际结果和预期结果，对照已有规格和代码，说明修复范围及回归检查。等我确认流程后再启动。
```

<details>
<summary>命令行 · 启动已确认的 Hotfix</summary>

仅在已选定 Hotfix、准备好对应目录和交付分支后执行。已有 Run 时直接恢复它。

```powershell
$changeId = Read-Host '本次 Change ID'
$target = Read-Host '目标分支'
$isolation = Read-Host '隔离方式（current、branch 或 worktree）'
repoctopus.cmd run start --change $changeId --target $target --isolation $isolation --mode hotfix --json
```

</details>

选择 Hotfix 且确认没有规格级行为变化后，使用 `quick-fix`，在 Shape 审阅 `proposal.md` 和 `tasks.md`，同时核对隔离方式、验收条件与写入范围。批准后直接进入 Build。

## 核对回归结果

确认原问题已解决，相关行为仍符合约定。Hotfix 仍需完成 Verify 验收和 [Archive 交付](../deliver/)。

<span id="在同一-run-升级"></span>

## 修复范围扩大时

```text
请在安全的位置暂停当前 Hotfix，说明新增范围和风险。先重新确认范围和契约，再按完整流程准备材料。保留本次 Run 和已有记录。
```

如果只是会话中断，直接[恢复原 Run](../recover/)。
