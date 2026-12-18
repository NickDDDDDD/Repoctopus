# Repoctopus

面向多 Git 仓项目的 Agent 开发工作流。团队用一份 OpenSpec Change 审阅需求、方案和验收标准，让 Agent 在各业务仓实施，并由 Runtime 记录验证和交付。也支持单仓项目。

**[产品文档](https://nickdddddd.github.io/Repoctopus/)** · [下载与发布记录](https://github.com/NickDDDDDD/Repoctopus/releases) · [问题反馈](https://github.com/NickDDDDDD/Repoctopus/issues)

1.4.0 开发版只执行 tasks-v1。旧协议 Run 和由旧协议交接的 Run 保留状态、轨迹、Dashboard 与遥测查询。请在原工作区用 1.3.0 完成或结束旧任务。不要修改状态文件或重新创建同名 Change。

新 Run 采用 Shape → Build ⇄ Verify → Archive。[按步骤执行一次 Change](docs/task-flow.md)，查看候选模板、验收与超时恢复方法。

## 项目维护

[架构说明](docs/architecture.md) · [运行时参考](docs/runtime-state.md) · [维护者发布流程](docs/install.md#维护者发布版本)
