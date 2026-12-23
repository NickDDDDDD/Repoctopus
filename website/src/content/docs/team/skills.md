---
title: 让 Agent 使用团队规则和知识库
description: 把团队约定写成 Skill，指定使用时机，核对加载顺序和审查结果。
---

希望 Agent 在审查时遵循团队约定，可以把检查步骤写成项目 Skill。[绑定到 Verify](../verify/) 后由 Verifier 按项核对结果。如果工具里找不到 `repoctopus`，直接[补装或更新内置 Skill](../refresh-guides/#更新内置-skill)。

## 设计前自动查阅团队规则

团队希望 Agent 在设计前查业务规则时，可以把下面的配置合并到 `repoctopus.yaml`。示例假设已在宿主连接名为 `team-knowledge` 的 MCP，并在 Workspace 建好 `.agents/skills/team-guide/SKILL.md`。请替换成团队实际的服务、工具和 Skill 名称。

```yaml
lifecycle:
  global:
    skills: [team-guide]
  phases:
    shape:
      mcp:
        - server: team-knowledge
          tools: [search]
          guidance: 设计前检索相关业务规范和历史决策，注明依据和不确定之处。
```

例如提出“按团队标准调整列表分页”时，Shape 会提示 Agent 先读团队规范并按需查询。Build 和 Verify 复用已确认的结论。希望后续阶段也能补查时，把 `mcp` 放到 `global` 或相应阶段。Archive 沿用已审结果。

`guidance` 可省略。指引只描述用途，不写凭据。工作区配置不会自动安装或连接 MCP，也不授权写操作。工具未连接时，Agent 应说明缺少的工具和受影响的判断。若 Verify 需要此工具，请连接后在原 Run 重试，不要虚报宿主能力。

在 Workspace 运行 `repoctopus.cmd skill preview --json`，核对 `result.stages` 中各阶段的配置。同名工具服务按工作、阶段、全局的顺序优先匹配，具体声明覆盖整组工具和指引。Skill 按名称去重，内置规则优先。

<span id="1-添加-skill"></span>

## 1. 写清审查要求

打开 Workspace，把团队规范发给 Agent，或告诉它规范存放在哪里。

```text
请根据团队现有规范整理一份代码审查 Skill。先确认规则来源、适用范围、检查步骤和发现问题时要提供的依据。没有明确约定的地方请问我。检查项目已有 Skill，优先复用，先让我审阅草稿。
```

<span id="2-绑定-build-check"></span>

## 2. 指定什么时候使用

确认草稿后，让 Agent 把规则添加到实现后的审查步骤。

```text
请把我确认的审查规则保存为 Workspace 内的项目 Skill，在 repoctopus.yaml 中以 guidance 绑定到 evidence.verify，保留内置审查和已有规则。预览加载顺序，展示文件差异、Skill 名称和来源，不要启动新任务。
```

<details>
<summary>命令行 · 预览团队规则</summary>

```powershell
repoctopus.cmd skill preview --workspace .
```

</details>

<span id="3-预览并提交"></span>

## 3. 核对规则是否生效

确认 `evidence.verify` 在内置 `repoctopus-verify-change` 后加载团队 Skill。预览找不到规则时，核对目录、名称和绑定。遇到插件限制时，先检查项目插件配置。

按团队流程提交配置、Skill 及其资源。**新 Run 启动时确定规则组合**，已有任务沿用原组合。下次审查时，核对 Agent 是否按规则给出结论和依据。[更多绑定规则](https://github.com/NickDDDDDD/Repoctopus/blob/main/docs/skills.md#团队生命周期组合)

## 更新已有 Workspace 的宿主 Skill

升级版本或更换编码工具后，前往[更新内置 Skill](../refresh-guides/#更新内置-skill) 复制提示词或命令。更新入口和工作流 Skill 无需重新配置团队审查规则。

## 用 Teach 学习一个主题

主动选择 `teach`，发送下面的提示词。

```text
请用 teach 帮我学习一个主题。先问我想掌握什么、目前会什么，再根据回答安排练习并检查我的理解。
```

课程、笔记和学习记录保存在本机的 `.repoctopus/learning/`。排查运行问题时，使用 `repoctopus-dignos` [生成本地脱敏报告](../../workflow/recover/#提取诊断摘要)。
