# Repoctopus v0.1.8 发布候选验收

Tested implementation commit: `e3cd0f2d5301f5578421085dbe878c3d9c0571a4`

Package content SHA-256: `8d0e29afc5f23fc708a3129f229c2213eae3f20e665d2e951ec44492c16ab583`

Package files: `502`

Package content bytes: `7129626`

在 Windows 构建组合候选，隔离生产安装和 npx 的版本、帮助及项目探测均通过。Windows 三仓默认安装包场景从初始化走到归档，覆盖首包后的同 Run 冷恢复、创建 PR 响应丢失后的去重及终态恢复。Release Prepare 会对待公开的 CLI 和 Windows 安装器重新执行产品验收。

[Verify 输入修复](https://github.com/NickDDDDDD/Repoctopus/pull/135) · [CLI 帮助修复](https://github.com/NickDDDDDD/Repoctopus/pull/136)
