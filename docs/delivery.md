# 验收、分支交付与中断恢复

Run 在本地 OpenSpec 归档成功后进入 `completed`。Git 交付独立进行。默认保留当前工作区，已有授权时由 Agent 完成约定动作。完成归档不表示已提交、已推送或已合入。

## 本地归档后的 Git 交付

运行 `repoctopus run archive --run <id> --json`。核对 `hostStep.archive` 的归档位置与文件，按 `hostStep.gitDelivery.repositories` 逐仓比对基线、工作区改动和当前分支。保留无关改动，包括他人已暂存的文件。按授权显式暂存本次文件，审查实际暂存差异，遵守受保护分支规则。若用户要求推送，核对对应远端分支和提交号。创建 MR 时核对真实链接。结果未知先读实际状态，仅补缺失动作。归档完成后不可因交付失败重复归档。

Shape 和 Build 可以保留未提交文件。归档仅操作本地规格树，不依赖远端或托管平台凭据。

个人偏好保存在 `~/.repoctopus/preferences.json`，通过 `repoctopus preferences --git manual|commit|push` 三选一。首次归档成功后，Agent 根据当前用户指令、仓库角色和个人偏好交付。默认 manual 保留工作区，commit 只提交本次修改和归档产物，push 还会推送至已授权的开发分支。查看状态、重复归档和配置错误均不触发自动交付。

当前任务明确要求优先。遇到无关暂存、混合修改或不明确的推送目标，只有能安全分离时才继续。禁止推送目标或受保护分支，合并和创建 MR 需要单独授权。

## 普通验收与团队检查

新 Change 统一由 Verifier 验收。Host 针对当前候选一次提交逐项依据，按 `hostStep` 调用 `run next`。缺项、重复、依据为空或候选过期时，在当前 Work 按提示更正提交，无需再领取一次审查。已接受的结果可在重启后继续结算。

Verifier 根据批准的验收标准审查当前候选，逐项解释结论。团队可通过 [项目 Skill](skills.md#提供项目-skill) 补充检查方法。Runtime 核对候选、授权、审查身份和逐项结果，合入前必须通过的检查交给 CI。Archive 核对受理的审查记录和规划文件，跳过机器证据重算。

## 历史发布

1.4.0 只执行 tasks-v1。旧协议 Run 和由旧协议交接的 Run 保留状态、轨迹、Dashboard 与遥测查询。请在原工作区按[历史 Run 指引](runtime-state.md#历史-run)核对启动版本和恢复方式。不要修改状态文件或重新创建同名 Change。
