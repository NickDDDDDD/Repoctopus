# v0.1.7 发布候选验收

Tested implementation commit: `fdced473fa92f2d8a075e93bee3b61a9c1e77a9c`

Package content SHA-256: `67213141bb8f66eacb17f0ff0b960fd034731a55fd546da247811a68cb0a744a`

Package files: `502`

Package content bytes: `7128250`

在 Windows 上使用此提交构建 CLI，运行 `npm pack --ignore-scripts`。对产生的 .tgz 运行 `test:release-npx`，隔离安装中的版本、帮助以及项目探测的 JSON 协议均通过。

发布源包含 [#127](https://github.com/NickDDDDDD/Repoctopus/pull/127) 和 [#128](https://github.com/NickDDDDDD/Repoctopus/pull/128)。审批与规格纠正的现场记录保存在这两个 Change 的验证报告中。Release Prepare 会对实际待分发包重新执行 Windows 多仓验收，并将该包的摘要写入发布候选收据。
