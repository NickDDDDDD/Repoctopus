---
title: 让助手按团队规则审查
description: 绑定一条 API 兼容性规则，确认何时加载，再按需补装助手入口。
---

团队希望每次改接口都有人检查旧客户端能否继续工作。你可以把这条规则写成一份 **Skill**，让助手在实现后的审查步骤读取它。

如果你要的是「某条测试命令必须成功」，请[配置 Verify](../verify/)。如果只是编辑器里看不到 `repoctopus`，直接[补装入口](#更新已有-workspace-的宿主-skill)。

<span id="1-添加-skill"></span>

## 1. 把团队经验写成能执行的要求

在 Workspace 新建 `.agents/skills/team-api-review/SKILL.md`。写清助手需要比较什么、遇到问题应当告诉你什么。

```markdown
---
name: team-api-review
description: 检查本次接口改动对旧客户端的影响。
---

对照旧版响应和客户端读取逻辑，检查字段删除、改名和类型变化。
如果新增可选字段，检查客户端收到旧响应时的表现。
发现不兼容时，指出端点、受影响的调用位置和可复现的输入。
```

<span id="2-绑定-build-check"></span>

## 2. 指定什么时候使用

在 Workspace 的 `repoctopus.yaml` 里合并下面的设置。已有 `bindings` 时只追加从 `- id` 开始的条目，保留原来的设置。

```yaml
lifecycle:
  skillBindings:
    schemaVersion: 1
    bindings:
      - id: team-api-review
        target: build.check
        role: guidance
        skill: team-api-review
        order: 20
```

`target` 选中实现后的审查步骤。`guidance` 为这一步补充方法，原有审查仍会执行。`skill` 必须能找到刚才创建的同名 Skill。

<span id="3-预览并提交"></span>

## 3. 先预览，再看实际结果

在 Workspace 运行只读预览，无需为测试配置创建任务。

```powershell
repoctopus.cmd skill preview --workspace .
```

找到 `build.check`。默认的 `code-review` 后应出现 `team-api-review`，来源为 `project-agents`。若预览提示不支持可执行插件，先检查项目的插件配置。若找不到 Skill，逐字核对目录名、`name` 和 `skill`。

提交配置、Skill 及它用到的资源。**新 Run 启动时确定所用组合**，已经启动的任务不会中途换规则。

预览只能证明能加载。下一次涉及渠道字段的真实改动，在审查结果中找旧响应的处理依据。例如，助手应能指出旧响应缺少 `channel` 时，哪个页面分支会显示「未知」。[更多绑定规则](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/skills.md#团队生命周期组合)

## 更新已有 Workspace 的宿主 Skill

团队换了编辑器，或升级后缺少入口时，从 Workspace 准备安装请求。以 CodeArts 码道为例，使用其他工具时替换 [`codearts` 参数](../../start/quickstart/#2-安装个人-init-skill)。

```powershell
$prepared = repoctopus.cmd project install-entry-skills --entry-hosts codearts --json | ConvertFrom-Json
if (-not $prepared.ok) { throw '准备失败，请先查看 CLI 诊断' }
repoctopus.cmd project review --request $prepared.result.file
```

看清将更新哪些文件再批准。把入口、资源和管理记录一起提交，在编辑器中打开新会话，确认能选到 `repoctopus`。

## 用 Teach 学习一个主题

反馈运行问题时，选用 `repoctopus-dignos`。无需提供 Run ID，有多个任务时按提示选择。Codex 用 `$repoctopus-dignos`，OpenCode 用 `@repoctopus-dignos`，CodeArts 码道用 `/repoctopus-dignos`。[生成本地脱敏报告](../../workflow/recover/#提取诊断摘要)

需要个人学习时，主动选择 `teach`，例如「教我怎样判断一个接口修改会不会破坏旧客户端」。Codex 用 `$teach`，OpenCode 用 `@teach`，CodeArts 码道重启后可在智能体模式用 `/teach`。

工作流不会自动调用 Teach。课程、笔记和学习记录留在本机的 `.repoctopus/learning/<topic>/`。
