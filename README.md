# Repoctopus

Repoctopus 是面向软件团队的 Agent 开发工作流。一次需求涉及前端、后端等多个 Git 仓时，可以用一份 OpenSpec Change 确定范围、方案和验收标准，再在各仓实现和交付。

**[打开产品文档](https://nickdddddd.github.io/Repoctopus/)** · [下载与发布记录](https://github.com/NickDDDDDD/Repoctopus/releases) · [反馈问题](https://github.com/NickDDDDDD/Repoctopus/issues)

## 快速开始

### 获取 CLI

准备 Git 和 Node.js 22.16 或更新的 22.x 版本，或 Node.js 24 及以上。在 PowerShell 安装 v0.1.9，并核对版本。

```powershell
npm.cmd install --global --ignore-scripts --legacy-peer-deps https://github.com/NickDDDDDD/Repoctopus/releases/download/v0.1.9/repoctopus-0.1.9.tgz
repoctopus.cmd --version
```

可以手动下载 `.tgz` 安装、用 npx 临时运行，或更新已有安装。 [安装与升级](https://nickdddddd.github.io/Repoctopus/start/install/)

首次接入先安装 Agent 的个人 Init Skill。Codex 用户可运行 `repoctopus.cmd skill install-init --entry-hosts codex`。 [查看其他宿主的参数](https://nickdddddd.github.io/Repoctopus/start/quickstart/#2-安装个人-init-skill)

### 接入多仓项目

把独立的 Workspace Git 仓和业务仓检出到同一个父目录。在 Agent 中打开 Workspace 根目录，调用 `repoctopus-init`。Workspace 保存团队配置和规格，业务仓保存代码。 [首次接入](https://nickdddddd.github.io/Repoctopus/start/quickstart/)

### 接入单仓项目

用业务仓根目录作为 Workspace。在 Agent 中打开它，调用 `repoctopus-init` 并选择单仓。 [宿主安装和接入步骤](https://nickdddddd.github.io/Repoctopus/start/quickstart/)

### 接入已有团队项目

使用团队指定的 CLI 和 OpenSpec Store，打开团队 Workspace 中的 `repoctopus` Skill。 [新成员接入](https://nickdddddd.github.io/Repoctopus/start/join-team/)

## 开发与交付

完整流程按 **Open → Design → Build → Verify → Archive** 推进。开发者在 Open 和 Design 审阅变更，Agent 按工作包实现，Runtime 运行验证并记录交付。范围明确的已有缺陷可以显式选择 Hotfix。中断后用原 Run ID 继续。

- [完成一次 Change 和选择隔离](https://nickdddddd.github.io/Repoctopus/workflow/change/)
- [使用 Hotfix](https://nickdddddd.github.io/Repoctopus/workflow/hotfix/)
- [恢复 Run 与复制诊断](https://nickdddddd.github.io/Repoctopus/workflow/recover/)

## 管理团队 Workspace

- [配置 Verify](https://nickdddddd.github.io/Repoctopus/team/verify/)
- [接入团队自定义 Skill 和预览加载顺序](https://nickdddddd.github.io/Repoctopus/team/skills/)
- [安装 Windows Dashboard 和接入 SigNoz](https://nickdddddd.github.io/Repoctopus/team/observability/)

维护者可查阅[架构说明](docs/architecture.md)、[运行时参考](docs/runtime-state.md)和[维护者发布流程](docs/install.md#维护者发布版本)。
