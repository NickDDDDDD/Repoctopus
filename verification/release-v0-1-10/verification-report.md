# Repoctopus v0.1.10 发布候选验收

Tested implementation commit: `25b02040013acc9061c379980e614cb02434415f`

Package content SHA-256: `0d999555d27a12f32d8fdaa9d1f33dd741bf59edaf3f2e1f4b0290285671367b`

Package files: `505`

Package content bytes: `7171360`

- Windows 候选 CLI 实包通过隔离 npx 的版本、帮助和项目探测 JSON 验证。
- 同一候选包通过 Teach 初始化、已有 Workspace 审批补装及选定宿主安装验证。CodeArts 项目命令通过 CLI 读取内置 Skill。Codex 安装文件保留禁止隐式调用的声明。
- 文档站构建通过，安装页生成 v0.1.10 下载地址。正式 Release Prepare 将验收同一 main 候选的 CLI 和 Windows 桌面安装包。
