# #146 · 在同一个 Run 交接已推送的 OpenSpec 归档

Tested implementation commit: `e8cd5fb64f8075111422c221b9de5cbc1b1c0d09`

Package content SHA-256: `bd72c50d49039b610cf316f23b15acf89a62536be2bb97c8c9e107ec824a7f7e`

Package files: `518`

Package content bytes: `7401111`

## 现场与复现

[用户反馈](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7746887831)标注的阶段是 Archive。用户说明了规格已归档、7 个 requirement 已合入主规格、Workspace 提交已推送、close Outcome 已接受。反馈没有附带 Run 的 phase 字段快照、Runtime 归档日志或证据说明具体由哪个命令移动了目录。不能把实验中的命令或状态直接当成用户操作。

使用公开 .8 CLI 在独立 Windows 三仓构造相同可观察条件。实验在领取 specification.close 后，用包内 OpenSpec 将活动 Change 移至归档，在 Workspace 提交并推送，再交付 close Outcome。实验里有 work.outcome-accepted，没有 Runtime 的 archive.specification-closed。随后第一次 next 返回 change.planning-revision-required (planning-incomplete)，轨迹明确记录 archive.planning-drift 从 archive 到 design。重新提交原策略后，三个独立进程连续得到 runtime.planning-observation-unavailable，continuation 为 reobserve / evidence-observation-unavailable。因此要分别核对文件归档、Host Outcome 和 Runtime 的归档回执。

## 修复边界

- 新包在 close Outcome 成功后发现活动目录缺失，保留原 Archive Work、发布预检与 Verify 证据，提示核对已推送归档。领取 close 时明确由 Runtime 执行归档。已有回执、正常隔离归档和普通规划漂移仍走原来的路径。
- run recover-archive 只接收完整提交号，核对 Run、审批、原有 Verify、预检、已接受的 Work、配置和仓库身份。兼容本包和经固定实现指纹确认的 .8。已经发生的误返工只允许恢复紧接预检的这一次转换。拒绝不明或在途执行，不把恢复当成新审批。
- 仅允许在原 Workspace 源分支上，归档提交为冻结提交的唯一直接后继，已原样推送，业务仓仍满足原 checkpoint。Provider 在隔离的 Git 工作树从冻结提交重放 OpenSpec，允许归档日期不同，比较完整 Git 树。原 Workspace 文件及已有提交不改写。失败不接管 Run。
- 采纳通过受保护的 Run Store 提交。保留有效包、Evidence Bundle 及历史执行记录，发布仍按原策略进行。仅 delivery.publish 的上下文使用归档协议与已有交付输入，无须再读取活动 Change。保留独立发布 Work，复用原归档提交，不再生成第二笔归档提交。

## 实包验证

- [临时 CLI](https://github.com/NickDDDDDD/Repoctopus/releases/tag/v1.0.3-issue146.9) 压缩包 SHA-256 为 `424ebff6cb8597f6289f21dbacab3dd7cde6b5fcf1a74e019579aa522ffcc65f`。重复打包、公开下载及 SHA256SUMS 一致。使用公开 URL 经 npx 验证版本和 recover-archive 帮助。36 个相关测试文件共 398 项通过，类型、架构、lint 检查通过。包含跨日期复验和拒绝业务代码、错误主规格、未推送或基线错误。
- 使用 scripts/windows-multirepo-package-e2e.mjs，启用 REPOCTOPUS_EXTERNAL_ARCHIVE=1。将 .8 作为起始包，REPOCTOPUS_RECOVER_TGZ 指向 .9。三仓均为临时真实 Git 仓和隔离远端，PR 使用本地 HTTPS 服务模拟。在 .8 卡点同一 Run 切换到 .9，错误 OID 被拒，正确 OID 仅首次采纳。验证两个工作包、原 Verify Bundle 均保留。领取并执行 delivery.publish 后，两个业务 PR 和一个规格 PR 各一次，规格 PR 复用原提交。模拟创建成功但响应丢失，恢复前后写入计数均为 20。最终 completed，重启执行 resume、next、next、resume 未改写终态文件或追加发布。
- 从初始化起全程使用同一个 .9 压缩包复验。原 Archive Work 的 nextActions 明确了 Runtime 的责任。推送归档后首次 next 保持 archive / specification.close 并报告 change.archive-reconciliation-required。两次交接返回 adopted true、false，领取 delivery.publish 成功。三个 PR 经响应丢失恢复后仍各一个，终态 completed，写入计数仍为 20。实验环境只启用 REPOCTOPUS_EXTERNAL_ARCHIVE=1，不设置 REPOCTOPUS_RECOVER_TGZ。
- 首轮候选恢复了 Work，但领取 delivery.publish 时上下文仍读取活动目录，导致失败。修复后由上述最终包实测到终态。更早的 v0.1.10、已合入后端、rebase 组合实验也曾到达该领取错误，未把该中间候选计作完整成功。

本次只验证紧急 CLI 预发布包。未执行正式发布全量 CI，未使用反馈者的私有仓库或其真实 Run。已将操作步骤发至 [#146 恢复指引](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7747785858)。
