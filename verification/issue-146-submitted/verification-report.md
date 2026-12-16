# #146 · Design 待校验提交的 CLI 预发布验证

Tested implementation commit: `c3c11f04d7f0241fb2ea7e7611db8d6b465b7685`

Package content SHA-256: `6b278a77bf32443a49936723e5e34c92039558cf5e3febca339a36ef5fe88e9a`

Package files: `514`

Package content bytes: `7342694`

## 试用边界

仅供 [#146 最新现场](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7739163486) 验证。内部试包暴露了插件实现身份变化、Cordis 未声明 Run Store 依赖，均在本包修正。仅此版对当前 Design 的 `submitted`、`validator-pending` 提供交接。正式版 v1.0.2 仍会阻止交接。不要在同一个已交接的 Run 中切换版本。

- 普通领取会进入调用中。此次错误对应当前 Work 有等待校验的提交。交接核对原始执行包、调用、提交摘要和完成事件，保留原记录。旧认领清理不能处理当前待校验结果。已被替换但结果未决的执行、身份冲突或历史缺失仍会停止。
- 下一次拉取复用正常 Host 校验和接受回执逻辑。只有该次交接事件绑定的执行、提交和目标组合可以完成原 Action。保留原审批、Git 审阅和任务回执的检查。
- 仅针对独立 CLI 做专项验证。无全量 CI、桌面安装器或正式版发布。现场数据未取得，需用户确认后再决定正式发布。

## Windows 验证

通过 18 个测试文件的 229 项测试、类型、架构和 lint 检查。CLI 由提交重建后逐字节一致，压缩包 SHA-256 为 `7a06f01dc9a34f8fbed28e0cdc7dc9499d58525b74110301f59f8ff88d6c40d7`。

在三个隔离 Git 仓的工作流中使用真实 v0.1.10 运行到归档前返修。在原进程写入提交后、接受回执产生前中断，未修改 Run 文件。公开 v1.0.2 在此现场重现 `validator-pending, status=submitted` 拒绝。

本试用包在两组独立实验中完成交接。第一组变更任务编号，可用 `REPOCTOPUS_UPGRADE_PENDING_DESIGN=1` 运行现有 Windows 实包 `--design-upgrade` 场景。第二组在独立实验副本中保持任务编号不变，检查项绑定的验收条目随描述变化失效。两组均确认原提交摘要与最终接受摘要相同、仅一份接受回执、有效后端工作包保留、Design 重新请求审批、冷恢复后完成原 Run。每组在本地发布模拟服务上仅创建 3 条 PR，响应丢失与终态重试未重复发布。
