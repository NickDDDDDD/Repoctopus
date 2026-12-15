# Repoctopus v1.0.2

Tested implementation commit: `604fbc8a82d30001fa8205bb0208f6f59ba21686`

Package content SHA-256: `b9df6cdd232e8b79cdbf8cab62a3641412c77d7288cc9903f3c30c2e017c1d7b`

Package files: `514`

Package content bytes: `7327188`

## Windows 实包验证

v1.0.2 包含 [#158](https://github.com/NickDDDDDD/Repoctopus/pull/158) 的 Design 跨版本恢复修复。版本、锁文件、运行状态约束和面向用户的恢复指南一并更新。与 #158 验收包相比，CLI 和桌面 Host 的可执行文件仅更新了版本号。39 项 Design 升级回归通过，隔离 npx 通过版本、帮助和项目探测协议检查。

从本报告指定的提交构建并打包，使用两个隔离的 Windows 三仓实验进行验证。每组包含 Workspace、前端和后端 Git 仓，使用独立进程和本地模拟发布服务。

- 普通交接使用仓库的 `--design-upgrade` 场景，公开 v0.1.10 在归档前重新派发 Design。用候选包交接，核实公开 v1.0.0 在交接后也能识别原 Run。修正覆盖引用后，重新审批并完成归档。
- [#146 残留认领](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7733618574) 场景保持任务编号不变，修改验收描述并让后端检查继续引用旧条目。旧版连续两次重新派发后，仅在临时实验副本中用上一轮 CLI 认领包重建旧记录。公开 v1.0.1 拒绝交接，v1.0.2 核实第 16 轮的工作已被第 17 轮替换，一次提交同时完成交接和撤销旧认领。再次执行无副作用。使用 v1.0.2 在原 Run 上核对审批、继续执行并完成归档。
- 三种未决状态 `invoking`、`submitted`、`unknown` 仍被拒绝。分支不符、未审阅的业务提交和没有完成凭据的勾选也保持原状态。
- 两组均保留一个有效的后端工作包，最终两包完成。模拟发布响应丢失后，每组只创建三条 PR。终态冷恢复没有重复发布。

本地压缩包 SHA-256 为 `a351185decec0ef300384d25b32de39a23e1b58c0cc396f46e319125ac00181c`。正式发布由 Release Prepare 从合入提交生成，以上内容摘要用于核对打包内容。实验未访问报告者的 Run，无法确认其现场的执行状态或条目绑定。
