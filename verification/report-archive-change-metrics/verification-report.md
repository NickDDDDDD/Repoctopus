# Archive 指标和 v1.0.0 候选验收

Tested implementation commit: `c80cc930ef0265c9c3f307f32c9b2e2cc319cb14`

Package content SHA-256: `ad387db3acacae7be7ffcf99871c66fb45d15e087a07a05311b3b1ce7718c6e6`

Package files: `507`

Package content bytes: `7193142`

- 定向验证 29 项通过，覆盖实际多仓 Git 范围、文档和二进制排除、用量回执校验、终态观察及默认 OTLP HTTP 日志递送。
- Windows 安装候选包三仓验收通过。从 Init 跑至 Archive，覆盖首包完成后冷恢复、发布响应丢失和终态恢复。实际 Archive 成功只形成一份记录，包含试验宿主 codex、纯文档零行与回执注入的 47 Token。
- 47 Token 仅用于验证回执传输。真实 Token 总数来自宿主能够提供的完整 Run 用量。部分数据明确标记为 unavailable。
- 隔离 npx 的版本、帮助和项目探测通过。网站构建校验通过，OpenSpec 主规格严格校验 15/15。
- 首轮 Windows 实包发现新选项未登记到 CLI 允许列表。补齐选项并增加 CLI 预检回归后，用新包完整重跑通过；归档后干净 checkout 的重打包与实际验收包 SHA-256 相同。
