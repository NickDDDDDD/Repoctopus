# 1.3.0 历史升级与安装验证

Tested implementation commit: `a7fe2905482791c2fae97414e3b677d91a9a9d59`

Package content SHA-256: `c2f388864ebc833ee193f5a2e7f0211d7869cb61e718e8932654d58e57656f8a`

Package files: `554`

Package content bytes: `10406780`

## 首次 Prepare 发现的问题

在 [首次 Windows 验收](https://github.com/NickDDDDDD/Repoctopus/actions/runs/50036867137) 中，旧 Build 和重开 Design 的 Run 都绑定过先前的内置 Verify 和 Archive 指令。只更新插件目录无法让这些 Run 继续。旧的单元测试比较了两个写死的值，未读取实际随包安装的 Skill。

- 在兼容组合变更中，仅对已审查的旧来源和确切的新默认组合采用新指令。来源内容、提供者、资源或调用权限不匹配时拒绝替换。原快照保存在组合变更事件中。回归测试启动实际默认组合并检查正反例。
- 重开 Design 时保留先前提交和旧验证历史。仅当原规划批准已失效、Change 和提供者一致、OpenSpec 从 1.14.3 过渡到 2.4.1 时，才让新提供者接手。下次审批需要新验证，旧验证不能充当新提供者的证据。
- Windows 的安装包测试包含安装生产依赖和多次 CLI 冷启动。首次 CI 在 120 秒超时，同一份下载文件在本机通过。仅将这项测试在 Windows 上的时限调为 300 秒，保持原有断言。

本机通过 64 项升级测试、类型检查和相关文件 Lint。重新打包以上提交后，Windows 生产安装和 JSON 协议测试通过，隔离 npx 的版本、帮助与项目探测通过。正式分发文件以重新执行的 Prepare 和 Publish 所核实的 SHA256SUMS 为准。
