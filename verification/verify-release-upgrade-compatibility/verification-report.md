# 发布前升级验证

Tested implementation commit: `7182d920c3c721b8e266e018dffcc7c910bda29c`

Package content SHA-256: `275004efdc8b1a34b9acea66e42e8baf0c225e822cc87a55a35f0608319ed8b5`

Package files: `518`

Package content bytes: `7366804`

## 行为与验证

发布流程保留同版本三仓验收，增加两条升级验证。候选包首先接续公开 v1.0.1 完成第一个包之后的 Run，随后在 v0.1.10 的归档前返修中，使用公开 v1.0.0 对照阻断，再由同一候选包预览、恢复并归档。任一来源、候选摘要、检查项或终态不匹配都阻止封装。封装、草稿和正式发布读取候选时均核对升级证据。

Windows 使用隔离 Git 仓和本机模拟发布服务，三轮均到达 completed，没有调用生产发布。候选文件 SHA-256 为 `4bcc17bdbf09505ccaf95c95d0c9ba9511ef12683283fddef936682b486e010b`。同目录保留了[同版回执](same-version.json)及[升级回执](upgrades.json)。日常 CI 只读脱敏样本，复验步骤见[安装文档](../../docs/install.md)。

9 个测试文件共 83 项通过。Native 独立验收通过 5/5，另用实际回执核实 14 个反例均被拒绝。补充纠正独立验收附注对限时的理解，脚本 `scripts/windows-multirepo-package-e2e.mjs` 从同一个 `started` 计算剩余时间，启动每个进程时取其超时与剩余时间的较小者。每轮首包和恢复进程共用 15 分钟预算。

本次没有触发正式版本发布。
