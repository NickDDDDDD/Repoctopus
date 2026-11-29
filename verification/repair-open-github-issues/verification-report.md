# GitHub 开放 Issue 修复验证

Tested implementation commit: `0806ceffaeeabbd40c0167daf8d58447f23ad22e`

Package content SHA-256: `a3fe49e6714c8e2b0734ada1fc29c87aa40472d57fa48a9f332b3dc3bb6deab6`

Package files: `493`

Package content bytes: `6927361`

## 可重跑的对照

Windows 五仓实验实现共享运费规则、真实 HTTP 报价、结账预览和客服导出。两个 Build Check 轮次各发现一个可复现的缺陷，业务仓用本地 bare 远端，五个 Verify 检查覆盖八条 Acceptance。所有运行状态只通过公开 CLI 推进。短暂移走一个已持久的 receipt 或 Bundle 用于观察存储不可用，退出故障边界立即恢复文件原状。

| Issue | 代码缺口及验证范围 |
| --- | --- |
| #110 | 从已验证分支整合 checkout 选择。真实 Git 回归核对候选展示、显式选择/排除、既有配置与审批后 checkout 及远端身份复核。 |
| #112 | 生成的 Workspace AGENTS.md 将普通开发请求默认路由到入口 Skill。原生 Codex 新会话只给任务文字和身份，加载 Workspace Skill 并从实际 CLI 取得 Open Work。测试使用已准备的 Change 分支。只读或明确改用其他流程仍按用户意图。|
| #118 | 当前审批包含可读问题、材料摘要与提交后果。复核 Open 共享批准后的隔离选择、Verify 暂缓无提交，以及已过期决定无可执行按钮。机器响应字段不变。 |
| #105 | 对照包两次局部 Build Check 产生虚假的 `plan-constraint-changed`，虽然重新接受的 Build Plan 稳定。候选使用正常 `build.check-rejected`，两处缺陷各修一次，合同与 HTTP 后端包各执行一次，最后五项全绿。原报告只有标题，原始轨迹未提供。 |
| #120 | 对照包对全绿 Attempt 隔离一份 receipt 后，下一次 `run next` 把 epoch 从 23 提到 24，并为同一输入派发另一 Work。候选在同一 Work、epoch 23 保留原验证，恢复文件后使用原 Attempt 进入 Archive。已确认的是此受控触发路径；报告者的首次 Gate 拒绝仍未取得。 |

## 恢复规则

暂时观测失败保留原 Work 和已经绑定的 Attempt。新进程要完成一次有效观察才能再继续。已确认终结的缺失采集可用原有安全重试，未知副作用保留原 reconciliation。实际声明输入或物化输出漂移继续走真实证据失效路径；真实实现失败继续沿已合入的受控返工规则。

Build Check 保留当前批准的 Plan，用实际 findings、当前 Check 身份和包范围决定修复。保护 Check 的 Work fence、批准绑定和原子接受路径。范围不足时遵循保守失效。

完整执行结果以同一 Comet Classic Run 的 Build 和 Verify 正式检查收据为准。最终交付由用户确认。

## 同版本与最终候选复核

官方 v0.1.4 SHA-256 为 22d91ff0a35f7328e858022e06b7ddd1bf3913aec92258499ddfc3673e4609b9。独立实验 checkEpoch 45 的实际 Verify Gate 与 8/8 验收均满足。暂时移走一份已持久 receipt 后，下一次公开 CLI pull 产生新的 Verify Work 和 epoch 46。文件随后恢复。此对照证明该触发路径也存在于报告指定版本。

最终候选 tgz SHA-256 为 318cea106285017fa882833dabf24681e50cc5c24d670081e0f2ec01e96d6350。对 receipt 和 Bundle 分别测试各两次 cold next/resume，原 Work、epoch 23 和四个完成记录均保留。证据恢复后使用原 Attempt 通过正式 Gate，到达 Archive epoch 24。真实 Codex 另有只读新会话，未调用 run start 或 claim。独立最终复核未发现代码阻断项。仓库已验证包内容摘要和 16/16 个 OpenSpec 项。
## 全量复跑前的环境复核

首轮全量测试完成 1337 项通过、4 项跳过。Desktop 失败因新工作区未安装固定 Electron 可执行文件。多仓接入用例在核对批准时检测到测试期间入口 Skill 文件发生变化，按设计拒绝了旧审批。安装 Electron 后，在固定文件树上重新执行这两个端到端测试文件，8/8 项通过。随后以同一交付候选执行 Comet 的完整 Verify 门禁。
