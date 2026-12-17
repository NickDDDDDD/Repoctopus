---
generated_from_state_version: 8
---

# 验证

## 当前结果

- 结果: **已归档**
- 验证情况: **已在实现会话中完成验收**
- 目标周期: 1
- 迭代: 1
- 验证器尝试次数: 1
- 完成时间: 2026-12-17T08:11:29.364Z
- 摘要: 六项通过。默认流程复用已审事实并重新核对实际写入条件。已验证旧协议恢复、团队必检、范围与发布安全。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | 默认授权归档不再加载 OpenSpec 编写指导，仍由官方工具校验和关闭实际规格。 | 三次默认安装归档均为 8 次官方 OpenSpec、0 次 instructions。隔离归档四份文档，逐个核对归档和全库。 |
| A2 | passed | brief.md | 复用已批准规划和当前验收结果，去除多轮全量重审。对实际输入漂移明确停止，不以缓存越过新授权。 | 实际更改 design.md 被拒绝，审批 revision 失效、验收后 HEAD 变化均未关闭或写远端。 |
| A3 | passed | brief.md | 统一读取仓库快照与执行工作区身份，避免全仓扫描随阶段和仓库数量重复放大。 | 工作区与执行目录同轮观察，保留索引和 linked worktree 所有权检查。默认归档 Git 336 次降到 79 次。 |
| A4 | passed | brief.md | 合并同一仓库同一远端的分支查询，保持真实发布前后及未知结果的远端核对。 | ls-remote 25 次降到 11 次。两个未发布业务分支和规格分支都实际推送并复核 OID，未知结果不盲重试。 |
| A5 | passed | brief.md | 内置归档直接完成受保护的规格关闭和交付，不再模拟两次 Host 领取与回报。保留低层入口、定制动作和团队策略。 | 三轮 6 次高层命令均完成且无归档 Host 领取，团队必检高层领取 0 次，分步入口仍有 2 次。 |
| A6 | passed | brief.md | 保留受保护分支、路径、候选、审批、失败和中断恢复边界。以相同 Windows 三仓安装场景对比前后实际 Git、OpenSpec 调用量和耗时，验证六次高层调用和遥测。 | 验证报告覆盖三仓基线和最终包、边界与遥测。npm run verify 通过 1739 项，跳过 4 项，15 项规格全部通过。 |

## 检查

| Agent 报告的检查 | 结果 | 执行与证据 |
| --- | --- | --- |
| npm run verify | passed | 项目根目录执行，1739 项通过、4 项跳过、0 失败，15 项规格通过，安装包和回归报告一致。见 verification/direct-authorized-archive/verification-report.md。 |
| npm run test:windows-multirepo-package-e2e | passed | 根目录对基线与 9f3d2699 各三次安装，另测未发布分支、团队直接与分步、过期授权和 HEAD 漂移。高层 6 次，归档 Git 336→79，OpenSpec 82→8，instructions 20→0，Host 领取 2→0，中位数 17.521→5.648 秒，详见 verification/direct-authorized-archive/verification-report.md。 |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。

- npm run verify: passed — 项目根目录执行，1739 项通过、4 项跳过、0 失败，15 项规格通过，安装包和回归报告一致。见 verification/direct-authorized-archive/verification-report.md。
- npm run test:windows-multirepo-package-e2e: passed — 根目录对基线与 9f3d2699 各三次安装，另测未发布分支、团队直接与分步、过期授权和 HEAD 漂移。高层 6 次，归档 Git 336→79，OpenSpec 82→8，instructions 20→0，Host 领取 2→0，中位数 17.521→5.648 秒，详见 verification/direct-authorized-archive/verification-report.md。
- 已知限制: 归档中位数比 5 秒高 0.648 秒。配置机器检查时仍按团队策略核验官方模板和产物。

## 阻塞项

_无。_

## 风险与跳过的工作

- 基准归档中位数 5.648 秒。需要实际推送、机器检查或有多个能力的归档成本会增加。

## 之前的迭代

| 目标周期 | 迭代 | 尝试 | 结果 | 未解决项 | 摘要 | 完成时间 |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 1 | pass | — | 六项通过。默认流程复用已审事实并重新核对实际写入条件。已验证旧协议恢复、团队必检、范围与发布安全。 | 2026-12-17T08:11:29.364Z |



## 结论

六项通过。默认流程复用已审事实并重新核对实际写入条件。已验证旧协议恢复、团队必检、范围与发布安全。
