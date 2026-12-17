# 统一 Verify 审查的安装包实测

Tested implementation commit: `d62220cd4dbaef99a07fa6557c6d92ab27b3380a`

Package content SHA-256: `5f0bf16d34e1cb9bccae8c0d8d8f691a9a61f8fecfd1c2b2bffd04b92792721f`

Package files: `553`

Package content bytes: `10361321`

## 设计与迁移

新 Change 的候选直接进入 Verifier 审查。团队通过 `lifecycle.skillBindings` 在 `evidence.verify` 追加 guidance，或在 `verify-review` 插槽替换审查方法。Runtime 核对候选、批准范围、独立审查身份和逐项理由，保存可恢复的审查报告。Archive 校验审查与候选的绑定，不执行机器计划、节点重放、缓存复用、输入指纹比对或派生证明计算。内容摘要仍用于防止替换已批准的输入、候选和报告。

首次接入省略 `profiles`。旧命令配置与显式 `--profile` 会阻止新 Change 启动并给出迁移提示。旧 Run 继续按原协议收尾，独立 Evidence 工具保留。先用原配置收尾已有 Run，再迁移团队命令、预览项目 Skill、移除旧配置。必须阻止合入的条件由 CI 执行。

## 测量方法

本轮代码面向 1.3.0，沿用发布前的 1.2.0 包版本。通过 `npm run build` 和 `npm pack --ignore-scripts` 构建，压缩包 SHA-256 为 `d324680968b9f6a81b24cab89cd7aa7764e30254a1c92a4d803d5355e6656fb3`。在 Windows 上运行 `npm run test:windows-multirepo-package-e2e -- <tgz> <scenario>`，每轮重新安装生产依赖，初始化一个 Workspace 和两个业务仓及本地 HTTP Git 远端。全程从 run start 到交付完成，不计安装、初始化与真人等待。使用临时 Node 预加载脚本统计 run archive 进程启动的 Git 和 OpenSpec 子进程，分步路径单独列出。每个场景各跑一轮，耗时受本机负载影响。

[上轮基线](../direct-authorized-archive/verification-report.md) 使用 `9f3d2699`。团队高层路径原先包含一次额外恢复和一次单独领取 Verify。本轮通过候选提交同时传入 runner 与宿主能力，省去这两次 CLI 调用。团队方法验证两个业务仓标记的内容和末尾换行。宿主读取真实项目 Skill，分别运行检查并记录子进程，断言每仓一次。夹具模拟宿主，不能证明任意模型一定执行项目指令。

## 对比结果

| 三仓场景 | CLI 次数 | 全程秒 | 归档秒 | 归档 Git | 归档 OpenSpec | 其中 instructions | 归档宿主领取 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 上轮默认路径，中位数 | 6 | 28.040 | 5.648 | 79 | 8 | 0 | 0 |
| 本轮默认路径 | 6 | 28.014 | 5.619 | 79 | 8 | 0 | 0 |
| 上轮团队命令，高层归档 | 8 | 44.217 | 9.265 | 79 | 22 | 8 | 0 |
| 本轮团队 Skill，高层归档 | 6 | 28.593 | 5.674 | 79 | 8 | 0 | 0 |
| 本轮业务分支尚未推送 | 6 | 30.051 | 7.829 | 109 | 8 | 0 | 0 |

高层路径依次执行 start、提交 Shape、decide、提交候选并领取 Verify、提交逐项结果、授权 archive。三轮均无失败、额外 status 或诊断调用。默认路径用 `--tasks-hotfix`，团队路径用 `--tasks-full` 和环境变量 `REPOCTOPUS_WORKFLOW_E2E_ARCHIVE=direct`。两者使用同一套四类 OpenSpec 工件。未推送场景在默认夹具上设为 `unpublished`，归档实际执行三次 push。正常路径预先推送两个业务仓，最终只推送规格分支。Git 安全检查保持原样。

另测团队 Skill 的分步交付。使用 `--tasks-full` 并清空上述变量，计量窗口到 archive-prepare 为止，共 8 次 CLI 调用，随后宿主分两次领取关闭与发布工作，最终完成交付。此路径未统计归档子进程。

四轮均完成冷恢复并核对远端提交。检查点只包含候选的审查绑定，未持有已接受的机器 Bundle。每轮恰好一次 tasks-reviewed，零次 verify.satisfied。归档事件记录 codex、47 个测试 token 和 0 行代码变动。标记文件不计代码行，这一组测试没有访问线上 SigNoz。

## 回归与限制

- 项目接入、候选、独立复核、恢复与 Workspace 引导共 57 项通过。另有 6 项历史 Run 兼容性检查通过，重新锁定已审查的插件目录身份。
- 本仓已将验证说明迁移到 `.agents/skills/repoctopus-team-verify/SKILL.md`。实际执行 skill preview 确认项目方法可见。文档站导出 16 篇 Markdown，链接、锚点与侧栏检查通过。
- 首轮全量测试暴露项目探测、桌面启动和本仓自举夹具依赖默认 Profile，以及独立 evidence.plan 在配置缺失时产生未处理的异步拒绝。先解析 Profile，再读取旧指纹，避免错误分支启动无归属的异步操作。回归同时验证旧入口拒绝、团队 Skill 装配、Desktop 启动和远端 OTLP，相关 15 项通过。表中各场景在修正后的最终安装包上重新执行。
- 最终 `npm run verify` 通过，1739 项测试通过，4 项跳过。15 份 OpenSpec 规格全部校验通过，类型、Lint、构建、架构边界、来源审计、Dashboard 检查和安装包内容校验通过。
