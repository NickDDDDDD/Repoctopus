---
title: 配置与排障索引
description: 找到操作的前置条件、要看的结果和需要时才查阅的技术细节。
---

日常开发步骤见[使用者指南](../../#使用者指南)。以下资料供维护者排查接入、配置和团队审查问题。

## 维护工作区

| 你要做什么 | 操作指南 | 深入查阅 |
| --- | --- | --- |
| 一次升级 CLI、Skill 和项目引导 | [复制完整升级提示词](../../team/refresh-guides/#让-agent-完整升级) | [升级后检查清单](../../team/refresh-guides/#升级后检查清单) |
| 升级后更新编码工具的入口和工作流 Skill | [更新内置 Skill](../../team/refresh-guides/#更新内置-skill) | [宿主目录与管理记录](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/skills.md#在宿主中调用-repoctopus) |
| 升级后更新 README、AGENTS 和 Workspace 指南 | [更新项目引导](../../team/refresh-guides/#更新项目引导) | [刷新范围与旧版兼容](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/project-onboarding.md#补齐或更新-workspace-引导) |
| 选择项目仓库并共享配置 | [首次接入](../../start/quickstart/) | [配置与引导刷新](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/project-onboarding.md) |
| 检查 Agent 是否遵守规则 | [绑定并预览](../../team/skills/) | [内置规则与团队指导](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/skills.md#团队生命周期组合) |
| 核对团队审查方法 | [设置团队检查](../../team/verify/) | [提供项目 Skill](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/skills.md#提供项目-skill) |
| 查找等待原因和进度缺口 | [观察本机进度](../../team/dashboard/) | [浏览器数据边界](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/desktop-dashboard.md) |
| 统计团队返工情况 | [导入团队面板](../../team/observability/) | [遥测字段表](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/telemetry-reference.md) |

## 给团队接入自己的工具

需要扩展工作流时，按集成目标查阅维护者手册。

- 接入编码 Agent 前，先让它读取当前步骤。让它在缺少用户决定时停下，按[宿主回传契约](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/host-outcomes.md)提交结果。验证中断后能继续原任务，旧答复不能批准新请求。
- 团队想换规格工具时，先对照[替换 Provider](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/specification.md#替换-provider)和[插件权限](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/plugins.md)。用隔离项目检查缺失规格会不会阻止推进，再考虑给团队使用。
- 自己维护 Repoctopus 源码时，查看[自举开发](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/self-hosting.md)和[发布流程](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/install.md#维护者发布版本)。
