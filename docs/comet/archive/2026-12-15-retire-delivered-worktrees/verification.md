---
generated_from_state_version: 14
---

# 验证

## 当前结果

- 结果: **已归档**
- 验证情况: **已完成检查，验证结果已确认**
- 目标周期: 1
- 迭代: 3
- 验证器尝试次数: 1
- 完成时间: 2026-12-15T20:10:03.084Z
- 摘要: 独立核对候选 701142a5 的四项 Runtime 检查、目标规格、实现及 Windows 四轮原始实包回执。A1–A8 全部通过，手工工作树引用与同名运行冲突均有针对性回归。未重跑已有匹配检查。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 准备新目录时登记实际创建关系。复用目录、已有工作树、旧 Run 和主检出绝不被推断为可删除。 | prepareWorktrees 从主检出用 git worktree add -b 新建目录，全部核对后才在用户目录写入创建记录，包含物理身份、登记、Run 和分支。worktree-regression 验证拒绝重复准备、手工目录和无凭据清理。 |
| A2 | passed | brief.md | 单仓及多仓完成发布后，空闲且已推送的受管工作树自动移除，同一物理目录只处理一次。本地和远端分支、主检出均保持原状。 | WorkflowRuns 只在完成后发出清理信号，publicationFor 校验终态、绑定与回执。按真实路径去重、Workspace 最后处理，普通 git worktree remove 从主检出调用。单仓回归与 Windows 自动移除前端仓均验证主分支和本地开发分支保留。 |
| A3 | passed | brief.md | 有未提交、未跟踪、被忽略的个人文件、未推送提交、路径或分支变动、远端无法核实的目录逐仓保留并解释原因。其他合格仓仍可回收。 | checkLocal 读取暂存、工作区、未跟踪与忽略项并检查隐藏索引标记。checkPublication 比对远端身份、开发分支 HEAD 和发布 OID。回归覆盖私有文件、隐藏修改、未推送及回执漂移，Windows 混合保留不影响前端仓。 |
| A4 | passed | brief.md | 当前目录、在用、锁定和被其他 Run 引用的目录都保留。执行前复查，预览后变脏或被替换的目录不能删除。 | registered 和 inUse 读取主检出、手工登记与受管工作区的活动快照。primaryForRun 将手工工作树启动、恢复和领取纳入同一跨进程锁。回归覆盖手工引用、公共分支锁、租约、预览后变脏及路径替换，执行前重新核对，实包保留当前目录和已锁仓。 |
| A5 | passed | brief.md | 回收 Workspace 后仍可从保留入口定位原 Run、读取完成状态、证据和发布回执。数据保全失败则保留目录。 | 保全前及移除前检查主检出 Git 身份、工作区身份、同名 Run，主检出启动保护同名 Change 和 Run。runtimeDigest 核对检查点、文件清单和内容，异常副本、身份变动及同名冲突测试均保留原目录。实包 retained-locate 返回原 ID 与 done，终态和发布回执与原件一致。 |
| A6 | passed | brief.md | 删除失败或进程中断不改变已完成状态。重试只处理尚未完成的工作，重复调用不再发布、不重复移除。 | removing 在普通 Git 移除之前落盘，路径和登记同时消失才恢复为已移除。重试跳过 removed 并保护复用路径。实包 repeat-cleanup 三仓均 already-removed，verifyWorktrees 断言远端写入记录不变，终态为 completed。 |
| A7 | passed | brief.md | 独立命令默认只读，列出逐仓原因。显式执行仅针对选定范围，拒绝任意路径和无归属目录。 | CLI 预览调用只读 inventory，执行要求 --apply、唯一主工作区 Run 记录及合法仓库范围。回归拒绝路径、无归属及未选 Run，原始 scoped-cleanup 仅移除明确选择的 backend。 |
| A8 | passed | brief.md | 使用同一 Windows 实包在隔离 Git 仓验收自动清理、混合保留、冷恢复与重试，覆盖 current、branch 不受影响，更新用户文档。 | 核对 tree8 压缩包 SHA-256 21b0da9553fb8cb0da1bbf1523ef25f814a590a18cbc50161bce698fea35c4d3。accept、same、build、current 四份原始回执与仓库版本逐项一致，终态哈希和发布回执匹配，每轮 3 个 PR。入口 Skill、生命周期指引和网站均补充保留、查询及重试说明。 |

## 检查

| 检查 | 命令 | 工作目录 | 状态 | 退出码 | 耗时 |
| --- | --- | --- | --- | ---: | ---: |
| worktree-regression | node_modules/vitest/vitest.mjs run test/worktree-cleanup.test.ts test/historical-run-upgrade.test.ts test/scoped-run-upgrade.test.ts test/locate-change.test.ts test/cli-envelope.test.ts test/cli-continuation.test.ts test/change-run-projection-cli.test.ts test/archive-publication-lifecycle.test.ts test/release-upgrade.test.ts test/release-seal-workflow.test.ts test/design-upgrade.test.ts test/run-upgrade.test.ts test/release-policy.test.ts test/release-workflow-contract.test.ts test/pre-release-runtime-schema-rejection.test.ts | . | passed | 0 | 44229 ms |
| windows-evidence | -e const fs=require('fs'),assert=require('assert/strict'),read=f=>JSON.parse(fs.readFileSync('verification/retire-delivered-worktrees/'+f+'.json'));const a=read('same-version'),b=read('upgrades'),c=read('worktree'),d=read('outcomes');Promise.all([import('./scripts/release-policy.mjs'),import('./scripts/upgrade-policy.mjs')]).then(([normal,up])=>{normal.assertWorkflowAcceptance(a,a.candidate);up.assertUpgradeAcceptance(b,a.candidate);assert.deepEqual(d.candidate,a.candidate);assert.deepEqual(c.candidate,a.candidate);assert.deepEqual(c.checks.pop(),{id:'worktree-recovery',status:'passed'});normal.assertWorkflowAcceptance(c,a.candidate);assert.deepEqual(d.modes.map(x=>x.isolation),['worktree','branch','branch','current']);assert(d.modes.every(x=>x.prCount===3&&x.runId===c.runId));assert.deepEqual(d.automatic.map(x=>[x.id,x.reason]),[['backend','locked-or-unregistered'],['web-front','removed'],['workspace','current-directory']]);assert.deepEqual(d.scoped.map(x=>[x.id,x.reason]),[['backend','removed']]);assert.deepEqual(d.retry.map(x=>x.reason),['already-removed','already-removed','removed']);assert.equal(d.status,'completed');console.log('Verified four Windows receipts and scoped retry',a.candidate.digest)}) | . | passed | 0 | 299 ms |
| typescript | node_modules/typescript/bin/tsc --noEmit | . | passed | 0 | 6265 ms |
| architecture | scripts/check-architecture.mjs | . | passed | 0 | 1162 ms |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- 真实 Git、诊断与升级回归: passed — 28 个文件 289 项通过，含 14 项真实 Git 保护用例
- Windows 三仓实包: passed — 同一包 worktree、branch、v1.0.1 Build 和 current Design 返修四轮完成，回执交叉核对通过，按仓重试没有增加远端写入
- 仓库质量与实包复核: passed — 类型、lint、生成物、架构、品牌、来源、Dashboard、15 项 OpenSpec 和包内容 529 文件校验通过
- 已知限制: 自动回收仅覆盖本机新建、可复核来源的受管工作树。单仓或相对路径同级仓库可用，本机路径覆盖和既有工作树继续手动管理。
- 已知限制: 使用当前用户的本地登记与运行备份。宿主应避免在清理时并发进行独立文件操作。锁、未推送、本地改动或远端不明时保留，离开所在目录后可手动重试。
- 已知限制: 隔离的 Windows 验收使用本地 Git 和模拟托管 API，未发布产品版本，也未清理用户既有目录。

## 阻塞项

_无。_

## 风险与跳过的工作

- 互斥覆盖同一主工作区管理的 CLI 和共享 Git 公共目录的手工工作树。外部编辑器、第三方 Git 进程不受该锁约束，应在清理时暂停写入。
- 创建凭据和保留副本按本机用户保存。缺少记录或无法核对身份时只能保留目录。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | fail | A4 | 独立核对 8 项，7 项通过。A4 对其他手工工作树的活动 Run、启动互斥和公共分支锁保护不足。 | 2026-12-15T19:36:38.081Z |
| 1 | 2 | 1 | fail | A5 | 独立复核匹配候选的四条通过检查、Windows 原始回执和源码。上次 A4 缺口已修复，七项通过。A5 仍需在删除之前确认主检出可唯一定位原 Run，并覆盖同名冲突和 Workspace 身份漂移。 | 2026-12-15T19:55:48.388Z |
| 1 | 3 | 1 | pass | — | 独立核对候选 701142a5 的四项 Runtime 检查、目标规格、实现及 Windows 四轮原始实包回执。A1–A8 全部通过，手工工作树引用与同名运行冲突均有针对性回归。未重跑已有匹配检查。 | 2026-12-15T20:10:03.084Z |



## 结论

独立核对候选 701142a5 的四项 Runtime 检查、目标规格、实现及 Windows 四轮原始实包回执。A1–A8 全部通过，手工工作树引用与同名运行冲突均有针对性回归。未重跑已有匹配检查。
