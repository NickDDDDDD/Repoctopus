# Issue 146 Windows 实包验收

Tested implementation commit: `d2651da2fca89b522f2f2ea3ee9a786b6c42b083`

Package content SHA-256: `d7a9648825228d912fc0780694a74e2ec2c8a71e1992fe303082154c7dbe1152`

Package files: `509`

Package content bytes: `7238160`

- 同一个 Windows 候选实包通过三组独立三仓验收。实际 Init、Open 和 Design 审批通过，首个 Build 包完成后换进程恢复。
- 先在业务仓提交实现，再提交并推送修订后的规划文件，同一个 Run 重新产生 Design 审批。新进程仍读取同一审批请求，并保留两个完成包。
- Git 交付支持团队归档分支前缀。目标分支经独立 checkout 前进后，原 source HEAD 保持不变。Git 交付推送并核对三个分支 OID，未访问 MR 写接口。GitHub 测试丢失规格 PR 响应后继续同一 Run，远端动作未重复。
- 20 个定向测试文件中 158 项通过，1 项按 Windows 权限跳过。覆盖限定失效、全包返工审批、命令执行超时分类、带括号文件名、计划字段、Git 目标识别和归档回执。
- 隔离 npx、网站链接检查和 OpenSpec 主规格严格校验通过。旧 #105/#120 现场缺少原始 Attempt 资料，验证覆盖可复现的同症状路径。
- 首轮 Linux CI 的其余 1408 项测试通过。远端目标测试的临时 peer clone 依赖全局 Git 作者身份。现已为该 fixture 的 commit 指定本地身份，并在禁用全局和系统 Git 配置时复验通过。测试文件不进入 CLI 包，已验收的包字节不变。
