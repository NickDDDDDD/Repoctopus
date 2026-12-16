# #146 · 部分业务分支已合入的 Design 恢复与 Archive

Tested implementation commit: `18f220cc03703ec525c1f4b8afbca1ede49e72bf`

Package content SHA-256: `3b520381fe8c21b8b4e260fcbb849ac5a94845e073fcca5ac870b944f457f257`

Package files: `515`

Package content bytes: `7360697`

## 问题和决定

[现场反馈](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7741920018)中 backend 的源 HEAD 已进入目标历史，另一个仓仍有待发布变动。旧代码对空路径集合直接报范围越界。新增用例在修复前复现该报错。

- 在获明确复核的目标、源 OID 与原始绑定历史通过校验后，空范围还需 Git 证明源 HEAD 已包含在目标中。单独的空提交、仅树相同、未确认目标或历史不符均不能证明已交付。
- 将该事实记录到本 Run 的交接事件和对应仓库 checkpoint。其他仓推进时保留，本仓 HEAD 变化时失效。该事实不能替代任务回执或 Verify。新 HEAD 必须重新验证受影响的工作包及依赖包。
- Archive 准备、提交前复查、执行受保护操作时重新观察仓库身份、源 HEAD、目标分支和远端历史。只将仍待发布的业务仓写入发布清单，不为此前已合入的 HEAD 重建源分支、创建 MR 或伪造回执。
- 适用范围为原 v0.1.10 Run 尚未成功交接，且仍有待发布业务仓。v3 交付契约要求至少一个业务交付项，全部已合入时显式停止。未放宽 squash 合并或其他缺少祖先关系的情形。

## 验证

类型、架构与 lint 通过。23 个相关测试文件共 333 项通过。公开包提交为 `289569d5a16aadd8458ce3c2aa968a5520b347e6`。修正测试断言后从上述测试提交重建的 CLI 包与公开包逐字节一致。压缩包 SHA-256 为 `c510dbfb6aae0ec050c72e24a70707acd05e56fd96fab6f6715e4fb80edbfa03`。仅针对 [CLI 预发布包](https://github.com/NickDDDDDD/Repoctopus/releases/tag/v1.0.3-issue146.8) 进行专项验收，未运行完整正式发布 CI。

## Windows 实包结果

在隔离的 Workspace、web-front 和 backend 三个 Git 仓运行 `scripts/windows-multirepo-package-e2e.mjs` 的 `--design-upgrade` 场景。使用 v0.1.10 创建 Run，v1.0.2 写入旧失败提交，设置 `REPOCTOPUS_UPGRADE_FAILED_DESIGN` 指向该包，启用 branch 隔离及 `REPOCTOPUS_UPGRADE_REBASE=1`。模拟服务只监听本地实验环境。发布前已验证重新打包，发布后验证公开下载、SHA256SUMS 与 npx 启动。

- 对照场景中两个业务仓都待发布。实包在调整可选字段类型之前构建，两个业务仓与 Workspace 合计创建 3 条 PR，响应丢失、冷恢复和终态复查通过。
- 混合场景额外设置 `REPOCTOPUS_UPGRADE_INTEGRATED=1`。web-front 经过真实 rebase。backend 在原工作包完成后增加审查提交，合入目标，删除本地模拟远端的源分支。源码和测试均未改写 Run 文件。
- 两次使用旧脚本的混合验收均到达终态，最后一处断言仍要求 3 次 API 写入，故测试判为失败。复核模拟服务记录，实际为 web-front 和 Workspace 各一次，backend 零次。提交 `18f220cc` 修正为按待发布仓数量计算，未修改或替换公开 CLI。
- 修正断言后，公开包在 Windows 三仓混合场景中完整复跑通过，耗时 500 秒。交接保留原 Run 和第 1 次失败回执，第 2 次领取后重新经过 Design 审批。两个工作包复核完成，Verify 通过，Archive 至 `completed`。发布窗口仅有 1 次 Workspace Git 写入、2 次创建 PR 的 API 请求。backend 源分支仍不存在，没有产生其发布回执。模拟规格 PR 响应丢失后重新观察到原 PR，终态多次 resume 和 next 未改变运行记录或增加远端写入。

验收使用本地模拟远端、真实 Git 和实际安装包。未接触用户现场，仍需[原九仓项目反馈](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7742413596)。
