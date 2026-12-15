---
title: 按问题找操作手册
description: 找到操作的前置条件、要看的结果和需要时才查阅的技术细节。
---

做完一项任务后，用下表复查。左边是你要交给同事看的结果，中间可以重新动手，右边解释工具如何判断。

## 开发者

| 需要确认的结果 | 动手操作 | 深入查阅 |
| --- | --- | --- |
| 本机版本正确，新会话能找到助手入口 | [安装](../../start/install/) · [加入](../../start/join-team/) | [安装目录与受管文件](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/skills.md#在宿主中调用-repoctopus) |
| 承诺的行为和测试逐一对应 | [审阅需求](../../workflow/change/#在关键节点审阅) | [规格与决策记录](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/specification.md#规划产物与决策记录) |
| 做出决定的人看到了当前提案 | [找到待审材料](../../workflow/recover/#等待你确认) | [人工审批](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/human-decision.md) |
| 已知缺陷没有扩大需求 | [选择短流程](../../workflow/hotfix/) | [策略变更](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/skills.md#根据任务选择执行方式) |
| 中断后仍是同一个编号 | [找回任务](../../workflow/recover/) | [运行状态](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/runtime-state.md) |
| 每个仓都有可信的交付记录 | [核对分支与 PR](../../workflow/deliver/) | [发布中断与重试](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/delivery.md#多仓原子性与重试) |

## 团队维护者

| 需要确认的结果 | 动手操作 | 深入查阅 |
| --- | --- | --- |
| 仓库选择正确，个人路径没有提交 | [首次接入](../../start/quickstart/) | [配置与引导刷新](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/project-onboarding.md) |
| 助手使用了团队规则 | [绑定并预览](../../team/skills/) | [允许替换的审查方法](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/skills.md#团队生命周期组合) |
| 每项必检都实际运行 | [设置团队检查](../../team/verify/) | [命令、服务和浏览器验证](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/evidence.md#统一反馈-dag) |
| 看板能解释等待和缺失 | [观察本机进度](../../team/dashboard/) | [桌面数据边界](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/desktop-dashboard.md) |
| 能用同一口径解释返工 | [导入团队面板](../../team/observability/) | [遥测字段表](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/telemetry-reference.md) |

## 给团队接入自己的工具

已经能独立完成上面的操作后，再考虑扩展工具。日常使用无需编写插件。

- 接入编码助手前，先让它读取当前步骤。让它在缺少用户决定时停下，按[宿主回传契约](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/host-outcomes.md)提交结果。验证中断后能继续原任务，旧答复不能批准新请求。
- 团队想换规格工具时，先对照[替换 Provider](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/specification.md#替换-provider)和[插件权限](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/plugins.md)。用隔离项目检查缺失规格会不会阻止推进，再考虑给团队使用。
- 自己维护 Repoctopus 源码时，查看[自举开发](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/self-hosting.md)和[发布流程](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/install.md#维护者发布版本)。
