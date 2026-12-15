# #146 · Design 失败提交跨版本交接

Tested implementation commit: `31bb7d2814f58c9cea170bda09bff876c0857310`

Package content SHA-256: `132950031abdaaa538d4a0740e4d093bf7ddf1e7ba63f5c1894aa3007b7f7f2c`

Package files: `514`

Package content bytes: `7343976`

## 复现与处理原则

依据[用户反馈](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7740593597)在 Windows 的三个隔离 Git 仓重建现场。v0.1.10 在归档前返修，领取当前 Design Work。v1.0.2 对该调用提交失败结果，命令因组合不兼容被拒，但已经写入 `submitted` 记录。临时包 .5 要求待校验结果成功，交接在这里被拒。全程使用 CLI 和 Git 操作实验仓，未改写运行记录。

- 新 Host 提交在写入前先校验组合。用 .6 对尚未交接的旧调用发起相同提交，确认拒绝后执行记录保持不变。
- 只接受同一 Work、调用、执行包、摘要和历史事件共同证明的已知结果。失败和成功分别处理，保留原提交。缺少证据、状态未知或结果冲突时停止。
- 交接后 `run next` 按原摘要确认失败。新进程 `resume` 读到同一回执，第二次尝试保留第一次失败记录。不得覆盖提交、跳过设计审批或绕过业务 Git 审查。

## Windows 专项验收

[CLI 预发布包](https://github.com/NickDDDDDD/Repoctopus/releases/tag/v1.0.3-issue146.6) 由测试提交重建，两个压缩包逐字节一致。公开下载核对 SHA-256 `894631dc79f0e184d573ef634626710932ff91436a807be8f341aade025f1142` 和 SHA256SUMS，空 npm 缓存经 npx 验证版本及恢复命令入口。

18 个相关测试文件共 232 项通过。类型、架构与 lint 检查通过。

两条 Windows 实包 `--design-upgrade` 场景分别运行。第一条将 `REPOCTOPUS_UPGRADE_FAILED_DESIGN` 指向公开 v1.0.2 CLI 包，复现失败提交并重试，耗时 500 秒。第二条设置 `REPOCTOPUS_UPGRADE_PENDING_DESIGN=1`，恢复被中断的成功提交，耗时 483 秒。两条均验证以下事实。

- 新进程保留同一 Run 和仍然有效的后端完成记录。错误分支、未审阅提交和缺少回执的任务均阻断交接，重复交接只记录一次。
- 原设计重新触发人工审批，实验 Host 按脚本处理测试审批。恢复后完成构建、验证和归档，终态为 `completed`。
- 本地模拟发布服务每组只创建 3 条 PR，响应丢失、发布恢复和终态重试均未重复创建。

以上仅覆盖 CLI 专项测试。没有运行完整发布 CI 或构建桌面安装器，未接触用户实际仓库。[试用步骤](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7740973133) 已回复，仍待用户验证。
