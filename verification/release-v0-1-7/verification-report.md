# v0.1.7 发布候选验收

Tested implementation commit: `86f1858b428f56d9f9bdd848efda400894f83a3b`

Package content SHA-256: `67213141bb8f66eacb17f0ff0b960fd034731a55fd546da247811a68cb0a744a`

Package files: `502`

Package content bytes: `7128250`

在 Windows 上使用此提交构建 CLI，运行 `npm pack --ignore-scripts`。对产生的 .tgz 运行 `test:release-npx`，隔离安装中的版本、帮助以及项目探测的 JSON 协议均通过。

发布源包含 [#127](https://github.com/NickDDDDDD/Repoctopus/pull/127) 和 [#128](https://github.com/NickDDDDDD/Repoctopus/pull/128)。审批与规格纠正的现场记录保存在这两个 Change 的验证报告中。Release Prepare 会对实际待分发包重新执行 Windows 多仓验收，并将该包的摘要写入发布候选收据。

## Windows 临时目录短名

[首次 Release Prepare](https://github.com/NickDDDDDD/Repoctopus/actions/runs/46507041072) 中，验收脚本以 `RUNNER~1` 拼出预期文件路径，与 CLI 返回的 `runneradmin` 完整路径做文本比较，导致 Open 阶段的四个正确文档都被判错。使用 Windows 本地长目录及真实 8.3 别名复现了相同的四条断言差异。

验收现在用文件系统解析出的审批目录构造预期路径。四个文件逐一核对，相邻目录不会匹配。修订后重新打包，逐文件内容摘要、数量及字节数与先前版本候选一致。