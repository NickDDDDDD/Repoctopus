# Repoctopus v1.3.0 发布候选

Tested implementation commit: `d8972ce867f57b39b805b11591f5bc8203fa7a6c`

Package content SHA-256: `8bd86398bacc12d0d956d43b1fe360f53a62032a052ad205ad7d1888573e3120`

Package files: `554`

Package content bytes: `10398876`

相较于[本地归档回归](../decouple-archive-delivery/verification-report.md)的已验收实现，仅更新项目与锁文件的版本至 1.3.0，依赖未变。

本机 Windows 重新构建并打包，在一个 Workspace 和两个业务仓安装本次 CLI。使用 `test:windows-multirepo-package-e2e` 的 `--tasks-hotfix` 场景，设置 `REPOCTOPUS_WORKFLOW_E2E_ARCHIVE=offline`。工作区含个人文件，归档期间禁用 Git 传输。六次 CLI 调用全部成功，零次额外状态或诊断查询，归档 2.014 秒。确认正式规格和本地归档写入，三仓提交及个人暂存文件保持原样。

本报告绑定包内容。正式发布使用 main 的 CI 和 release.yml 封存的候选，分发文件的 SHA-256 以 Release 中的 SHA256SUMS 为准。
