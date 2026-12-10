# Repoctopus v0.1.9 发布候选验收

Tested implementation commit: `7372bf3011f59f512af1c8ea8bdaed2f6a0bbd6d`

Package content SHA-256: `aece50bcff352f5d3970bbe1bdabd2aa81b80ac5ea83facdbd762cae0f7f6922`

Package files: `503`

Package content bytes: `7170533`

Windows 构建的 v0.1.9 候选 CLI 安装包已通过隔离 npx 的版本、帮助及 `project detect` JSON 验收。合入后，Release Prepare 将对同一源码提交生成的 CLI 与 Windows 安装器重新执行验收，并在公开后复核下载资产的摘要与 npx 入口。

[工作区隔离验收](../select-execution-isolation/verification-report.md) · [Hotfix、完整流程与同一 Run 升级验收](../add-hotfix-workflow/verification-report.md)
