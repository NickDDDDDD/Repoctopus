---
title: 接入团队 Skill
description: 把团队的审查规则、开发指南和方法接入工作流，并预览实际加载顺序。
---

团队可以为指定步骤配置 Skill。这个例子把 API 兼容性规则加到 Build Check，适用于已接入的单仓和多仓 Workspace。

## 1. 添加 Skill

在 Workspace 保存 `.agents/skills/team-api-review/SKILL.md`。

```markdown
---
name: team-api-review
description: Review public API compatibility during Build Check.
---

对照客户端契约检查改动的公开 API、请求参数和响应字段。
发现不兼容的变更时，报告受影响的端点和文件位置。
```

## 2. 绑定 Build Check

将以下配置合并到 Workspace 的 `repoctopus.yaml`。如果已经有 `bindings`，追加这条记录，保留现有条目。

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

## 3. 预览并提交

```powershell
repoctopus.cmd skill preview --workspace .
```

在 `build.check` 找到默认 `code-review` 和其后的 `team-api-review`。确认来源是 `project-agents`，再将共享配置、Skill 和资源提交到 Workspace 仓。新 Run 会冻结当时解析出的组合。

[绑定目标、角色与规则](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/skills.md#团队生命周期组合)

## 更新已有 Workspace 的宿主 Skill

在 Workspace 根目录准备补装或更新请求。下面用 CodeArts 码道举例，其他宿主使用[对应的参数](../../start/quickstart/#2-安装个人-init-skill)。

```powershell
$prepared = repoctopus.cmd project install-entry-skills --entry-hosts codearts --json | ConvertFrom-Json
if (-not $prepared.ok) { throw '准备失败，请先查看 CLI 诊断' }
repoctopus.cmd project review --request $prepared.result.file
```

检查预览后批准。把更新后的 Skill、资源和同级管理记录提交到 Workspace，然后在宿主里打开新会话。

## 用 Teach 学习一个主题

首次接入或获批补装后，在宿主里选择 `teach` 并提供要学习的主题。Codex 可用 `$teach`，OpenCode 可用 `@teach`。CodeArts 码道重启后，在智能体模式使用项目命令 `/teach`。只有你主动调用时才开始学习，阶段 Work 不会加载它。

课程、笔记和学习记录写入 Workspace 的 `.repoctopus/learning/<topic>/`。学习文件留在本机。
