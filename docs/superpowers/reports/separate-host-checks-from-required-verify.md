# 区分宿主普通验收和团队必检验证

同一 Windows 候选包分别以默认宿主验收和团队必检通过三仓 Init 到 Archive、首包后冷恢复、PR 响应丢失及终态续跑。独立审查后补验了禁止降级、配置 Schema 和宿主回执身份。

构建时修改了插件代码，两个集成用例因组合身份变化被拦截，固定代码后分别复跑通过。类型检查、Lint、架构检查和打包内容校验通过。验收使用本地 Git 和模拟托管服务。

查看[实包摘要、检查命令与验证边界](../../../verification/separate-host-checks-from-required-verify/verification-report.md)。
