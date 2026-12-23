# Repoctopus

面向多 Git 仓项目的 Agent 开发工作流。团队用一份 OpenSpec Change 审阅需求、方案和验收标准，让 Agent 在各业务仓实施，并由 Runtime 记录验证和交付。也支持单仓项目。

**[产品文档](https://nickdddddd.github.io/Repoctopus/)** · [下载与发布记录](https://github.com/NickDDDDDD/Repoctopus/releases) · [问题反馈](https://github.com/NickDDDDDD/Repoctopus/issues)

## 使用者指南

[安装与升级](https://nickdddddd.github.io/Repoctopus/start/install/) · [加入团队](https://nickdddddd.github.io/Repoctopus/start/join-team/) · [完成一次需求](https://nickdddddd.github.io/Repoctopus/workflow/change/) · [浏览器看板](https://nickdddddd.github.io/Repoctopus/team/dashboard/)

在含有 `repoctopus.yaml` 的工作区打开 Agent，选择 `repoctopus`。通过 Shape 审阅方案，Build 实施，Verify 验收，Archive 完成本地归档。推送和合并按授权单独执行。

## 团队维护者指南

[首次接入](https://nickdddddd.github.io/Repoctopus/start/quickstart/) · [升级工作区](https://nickdddddd.github.io/Repoctopus/team/refresh-guides/) · [配置团队验收](https://nickdddddd.github.io/Repoctopus/team/verify/) · [工作流架构](https://nickdddddd.github.io/Repoctopus/reference/architecture/)

1.4 系列只执行 `tasks-v1`。旧协议及其交接任务在新版只读。请在原工作区按[历史 Run 指引](docs/runtime-state.md#历史-run)核对启动版本。团队升级后刷新入口 Skill 与项目引导，再通知成员同步分支。

[架构说明](docs/architecture.md) · [运行时参考](docs/runtime-state.md) · [维护者发布流程](docs/install.md#维护者发布版本)
