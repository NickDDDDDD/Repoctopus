# #165 Windows 多仓归档证据恢复

Tested implementation commit: `c0aa9dd6c0654bbed7a66cdda11ffcc9eec825e0`

Package content SHA-256: `f7674061aa671d80fff8ced19f86b4f9537f2ecee0dd1df2084984b8d57a81a5`

Package files: `536`

Package content bytes: `7617216`

## 复现与恢复

报告未写具体版本。Windows 上分别安装 v1.1.0 和 v1.2.0 的公开 CLI，在隔离的 Workspace、web-front 和 backend 完成两个工作包。Verify 期间另跑 `evidence run --profile verify --attempt manual-165`，得到 `acceptanceTrace: null`。将该编号传给 `archive-prepare` 可以复现绑定报错。两版均能用原 Run 的 `changeLifecycle.evidence.latestAttemptId` 继续至完成，无需编辑文件或内部状态。若原 Run 没有通过记录，本结论不适用。

## 重放与升级

本地修复包沿用源码版本号，压缩包 SHA-256 为 `63b778573df2c68140f0bfac0617a354d7e8d893105b2451389a07fdd70de433`。以下三轮于 2026-12-16 07:01:55 UTC 启动。使用临时副本扩展 Windows 实包驱动，所有工作流操作均走公开 CLI。

1. 将测试环境变量 `ISSUE165_INPUT` 声明为两仓检查输入。第一轮 Verify 通过后将值从 initial 改为 updated，恢复同一 Run 触发一次真实的归档前重验。此后不再改变任何输入。
2. 第二轮 Verify 期间执行独立检查，按正常流程提交审查结果。用独立编号准备归档，确认被拒绝。两条升级路径在此换用修复包，恢复后再传第一轮的旧编号，确认被拒绝且提示第二轮编号。
3. 保持原交付意图，省略编号重试，校验原 Run ID、两包完成记录和第二轮证据。模拟远端已接收推送但响应丢失，检查三仓远端 OID 及终态恢复无重复写入。

| 启动版本 | 第一轮 Attempt 前缀 | 归档采用的第二轮前缀 | 检查命令次数 | 终态      |
| -------- | ------------------- | -------------------- | -----------: | --------- |
| v1.1.0   | `verify-21b98576`   | `verify-b07f4a83`    |            4 | completed |
| v1.2.0   | `verify-aec84b74`   | `verify-772226f5`    |            4 | completed |
| 修复包   | `verify-771513f6`   | `verify-a058f60d`    |            4 | completed |

每轮实验的工作记录均为两次 Build Execute、两次 Verify、一次规格关闭和一次发布。测试只使用隔离的本地 Git 远端。未访问报告者的企业仓库。
