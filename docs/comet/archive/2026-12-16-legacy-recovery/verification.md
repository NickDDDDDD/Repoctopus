---
generated_from_state_version: 1
---

# 验证

## 当前结果

- 结果: **已归档**
- 验证情况: **已完成检查，验证结果已确认**
- 目标周期: 1
- 迭代: 1
- 验证器尝试次数: 1
- 完成时间: 2026-12-16T23:56:36+08:00
- 摘要: 6f455f34 通过本地跨存储和原生文件复测。1.2.0 包到候选包的完整换版及双端数据交给 A11 和 A12。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A10 | passed | brief.md | 旧协议与新建路径隔离。升级和跨进程重启保留有效批准及待核实操作，真实范围变化、未解决失败、必检缺失或 Git 结果未知时说明最小补救步骤。验证恢复幂等、无重复外部写入、多仓逐仓授权与远端提交核对。清理新路径不再使用的状态和重复校验，登记保留兼容代码的理由。 | 历史 checkpoint 与逐仓授权校验通过，保留未知漂移拒绝、真实审批与归档目标保护，兼容边界已记入 docs/runtime-state.md。 |
| A13 | passed | brief.md | 旧 Run 可从 Build、Verify 或 Archive 通过 run recover --to end 手动结束。用缺少收据、必检未通过、远端不可用和发布结果未知的场景验证仅依赖可辨认且可写的本地 Run 与明确确认。预览不变更状态，过期确认被拒绝。记录操作者、原因、原阶段和未决事实，不触发验收、归档、发布或清理。重试、重启或迟到结果不会重复结算或重新派工。退出活跃列表，历史仍可查询，原有终态不得改写。 | 本地三阶段终止、读回、过期确认、重试及迟到写入测试通过，终止提交前仅访问本地 Run，保留未决事实，失败或原终态不可覆盖。 |
| A8 | passed | brief.md | 旧版 1.2.0 两包夹具复现 #168。旧计划与派发一致拒绝空路径，错误定位到包和字段。已经 submitted 的合法包按原身份核验且最多结算一次，能在同一 Run 继续或通过恢复捷径收尾，不重复实现或扩大授权。 | 官方 1.2.0 两包复现 submitted 且 0/2。计划和派发共用 invalidPackageScope，回归核对保留首包身份、结算后转重新规划。 |
| A9 | passed | brief.md | 旧 Run 支持 run recover --to verify 和 --to archive。默认预览，显式确认后跳过剩余旧编排，后者直接进入归档准备。保留原 Run、真实提交和失败记录，记录操作者、原因、跳过项及依据。缺少旧 Plan、包回执或普通 Verify 收据本身不阻止已完成实现的交接。旧阶段的跳过不伪造成功，不自动推送。 | task-flow-service 原生硬链接下交接至真实 Verify 和 Archive 通过，记录恢复评审，预览与确认分开，不发布。 |

## 检查

| Agent 报告的检查 | 结果 | 执行与证据 |
| --- | --- | --- |
| Legacy regressions | passed | 147 offline tests passed with original snapshots including invalid next package, replay, terminal guards and upgrades. |
| Supervisor native tests | passed | 69 Windows tests passed including native hard links, projection, tracer and provenance. After work.created change reran 37 including task-flow-service, upgrades, scope checks and terminal recovery. |
| Static checks | passed | TypeScript, lint, architecture, provenance, diff check passed. |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。


## 阻塞项

_无。_

## 风险与跳过的工作

_未报告风险。_

## 之前的迭代

_没有之前的迭代。_



## 结论

6f455f34 通过本地跨存储和原生文件复测。1.2.0 包到候选包的完整换版及双端数据交给 A11 和 A12。
