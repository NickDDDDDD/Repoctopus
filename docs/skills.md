# Skills 接入与投影

Repoctopus 使用 DSH Skill Registry 解析 Skill，并通过 Cordis Provider 接入具体 Skill 来源。工作流只依赖唯一的 `ctx.skills` Service；团队生命周期组合另由共享配置显式声明，并在创建 Run 时冻结，不能由个人目录或调用参数改变。

如果要给工作流添加团队规则，可以先按网页示例绑定 Verify 并检查加载顺序。 [接入团队 Skill](https://nickdddddd.github.io/Repoctopus/team/skills/)

## 在宿主中调用 Repoctopus

第一次接入时，先安装当前宿主的个人级 `repoctopus-init`。在已接入的 Workspace，使用审批过的 `repoctopus` 启动或续跑 Change，使用 `repoctopus-configure-verify` 指导团队迁移审查方法。

| 宿主              | `--entry-hosts` | Workspace 目录         | 个人 Init 默认目录          |
| ----------------- | --------------- | ---------------------- | --------------------------- |
| Codex             | `codex`         | `.agents/skills`       | `~/.codex/skills`           |
| OpenCode          | `opencode`      | `.opencode/skills`     | `~/.config/opencode/skills` |
| CodeBuddy Code    | `codebuddy`     | `.codebuddy/skills`    | `~/.codebuddy/skills`       |
| CodeArts 码道 IDE | `codearts`      | `.codeartsdoer/skills` | `~/.codeartsdoer/skills`    |
| TRAE 国际版       | `trae`          | `.trae/skills`         | `~/.trae/skills`            |
| TRAE 中国版       | `trae-cn`       | `.trae/skills`         | `~/.trae-cn/skills`         |

个人安装支持预览。CLI 会检查 Codex 的 `CODEX_HOME`、OpenCode 的 `XDG_CONFIG_HOME` 下的 `opencode/` 和 CodeBuddy Code 的 `CODEBUDDY_CONFIG_DIR`，使用用户目录内的对应位置。首次接入默认预览 Codex 和 OpenCode 的 Workspace 入口。用 `--entry-hosts` 选择实际需要的宿主。

获批的 Workspace 初始化与补装还会安装内置验收 `repoctopus-verify-change`、`diagnosing-bugs`，以及使用 OpenSpec 时的只读 `openspec-explore`。每个 Skill 的正文和资源位于所选宿主的 `skills/<name>/`。同时提供手动学习入口。 [Teach 的本地状态](#teach-的本地状态)

把接入或补装产生的 Skill 目录、命令文件与同级的 `.repoctopus-workflow-skills/` 管理记录一起提交并推送，再开始 Change。其他成员拉取后即可使用同一套 Skill，也可通过补装增加团队尚未提交的宿主。升级走同一个补装命令，预览会报告被修改或占用的文件。

```powershell
repoctopus.cmd skill install-init --entry-hosts codebuddy --preview
repoctopus.cmd skill install-init --entry-hosts codebuddy
```

已有 Workspace 可以单独补装入口。下面以 CodeArts 码道为例，在 Workspace 根目录运行：

```powershell
$prepared = repoctopus.cmd project install-entry-skills --entry-hosts codearts --json | ConvertFrom-Json
repoctopus.cmd project review --request $prepared.result.file
```

审批只写入所选宿主的 Workspace Skill、资源和管理记录。按团队流程提交这些文件，并在宿主里打开 Workspace 的新会话。需要更新 README、AGENTS 或本地教程时，请走[刷新引导](project-onboarding.md#补齐或更新-workspace-引导)。

CodeArts 码道使用智能体模式，在「技能与规则」核对目标 Skill 的启用状态。TRAE 可在「技能与命令」检查项目与全局技能。CodeBuddy Code 可用 `/skills` 核对发现情况。遇到同名 Skill 时，在宿主确认实际来源。

[CodeBuddy Code](https://www.codebuddy.cn/docs/cli/skills) · [CodeArts 码道](https://support.huaweicloud.com/usermanual-codeartsagent/codeartsagent_ug_0024.html) · [TRAE 中国版](https://docs.trae.cn/ide_skills?lang=zh)

通过宿主显式调用 `repoctopus`。启动时提供 Change ID 和目标分支，续跑时提供 Run ID。Runtime 为每个 Action 返回当前执行包，Host 领取执行权后读取正文和匹配的资源。人工批准和恢复沿同一 Run 处理。

## 生成问题报告

在工作区手动调用 `repoctopus-dignos`，无需填写 Run ID 或打开桌面。Codex 用 `$repoctopus-dignos`，OpenCode 用 `@repoctopus-dignos`，CodeArts 码道用 `/repoctopus-dignos`。已有工作区可按上文补装。新版本只安装带前缀的入口，不会删除工作区里原有的同名短命令或个人 Skill。

- 当前会话已明确目标，或工作区只有一个可确认的活跃任务时，直接生成报告。
- 有多个活跃任务或任务信息不完整时，宿主用原生单选工具展示任务名、阶段、状态和更新时间。宿主没有问答工具时，回复列表编号即可。取消选择不会生成报告。
- 只有历史任务时，先选中要排查的那一条。要查看之前失败的任务，也可以在调用时说明「排查历史任务」。找不到任务时先核对当前工作区。

也可以在工作区根目录执行命令。

```powershell
repoctopus.cmd run diagnose --workspace .
```

加 `--preview` 只列出候选任务。脚本可用 `--json` 读取 `result.kind`。返回 `choose` 时，从 `result.candidates` 选择并使用原始 `runId` 调用 `run diagnose --run <run-id>`。返回 `none` 时没有可诊断的任务。候选列表包含本地名称和标识，请勿粘贴到 Issue。

返回 `report` 时，`result.reportPath` 指向新建的 `.repoctopus/diagnostics/run-<随机标识>.md`。打开文件，在开头补充复现步骤、预期和实际表现，检查后把正文粘贴到 Issue。请勿附上原始日志或凭据。报告留在本机，可自行删除。

报告从指定 Run 的状态、检查点和轨迹提取阶段、工作包进度、等待、验证和修复记录。每个来源最多读取 16 MiB，超过上限会标注并跳过。首个已知异常单独保留，近期变化最多展示 8 条。缺失或不一致的数据会标明，未观测到异常并不能证明执行成功。命令不会恢复事务、推进工作流、发送遥测或创建 Issue。

正文只使用固定词表、经校验的版本、计数和报告内代号。Git 工作树中的文件必须被忽略且未被跟踪，否则命令拒绝写入。请检查工作区的 `.repoctopus/` 忽略规则，勿强制添加报告。

## 查看有效 Skill

在已接入的 Workspace 根运行，可按需要用 `--audience model` 查看 Agent 可用的 Skill。

```powershell
repoctopus.cmd skill list --workspace . --audience user --json
repoctopus.cmd skill get --workspace . --audience user --name tdd --json
```

`skill list` 返回当前目录下完成优先级裁决后的目录。`skill get` 返回正文和内容摘要；传入 `--run <run-id>` 时，Repoctopus 会把首次使用的 Skill 快照绑定到该 Run。

模型调用使用 `--audience model`。Provider 可以通过 `modelInvocable` 与 `userInvocable` 分别控制模型和用户是否能调用 Skill。内置 `teach` 和 `repoctopus-dignos` 只允许用户主动调用。

## Provider 优先级

同名 Skill 只保留优先级最高的定义。该规则用于目录发现，不等于同名 Skill 自动获得团队生命周期权限。

普通的团队 Skill 接入沿用默认 Provider，按[提供项目 Skill](#提供项目-skill)绑定即可。显式填写 `skillProviders` 会替换整份默认列表，团队自定义来源时需要保留工作流所需的 Provider。

| 优先级 | 来源                            | 用途             |
| -----: | ------------------------------- | ---------------- |
|     10 | Repoctopus 内置工作流和支持工具 | 固定工作流规则   |
|     20 | Repoctopus 内置 Matt Skills     | 显式选用的方法   |
|    100 | `<workspace>/.agents/skills`    | 团队补充的 Skill |
|    500 | `~/.agents/skills`              | 成员的个人 Skill |

同一作用域下数值越小，优先级越高。内置同名 Skill 优先。要补充团队规则，使用独立名称和 guidance 绑定。

内置入口为 `repoctopus-dignos`、`grill-with-docs`、`codebase-design`、`tdd`、`diagnosing-bugs`、`code-review`、`pr` 和 `teach`。`grill-with-docs` 使用的 `grilling` 与 `domain-modeling` 也随固定上游快照提供。`to-spec` 与 `to-tickets` 仅作为方法采用的固定参考保存在 Provider roots 之外，不会出现在 Skill 目录或 IDE 投影中；Repoctopus 只通过版本化 Method Profile 使用其中已审核的规则，OpenSpec 仍是规格和任务的唯一结构权威。

Change lifecycle definition 为每个 Work kind 固定一个 action Skill、有序 augmentation Skills、独立 Method Profile、能力、side-effect class、写入范围、输出契约、Validator 和 checkpoint。Runtime 解析并冻结真实正文，把它们装入不可变执行包而不只记录名称；Method Profile 不经过 Skill Registry，也不能由调用方参数替换或伪装成 Skill。

## 全局、阶段与工作配置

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

执行 `repoctopus skill preview --json` 查看 `result.stages` 及 Verify 的 `works[].layers`。高层步骤用 `result.hostStep.teamContext` 下发当前指导。全局、阶段、工作依次合并，Skill 按名称去重，内置规则优先。同名 MCP 的更具体声明完整覆盖工具列表和指引。字符串简写表示整个服务，若只需检索，请使用上例的工具清单。`notDeclaredByHost` 标识宿主声明中缺少的工具，不代表 Runtime 已探测网络连接。

## 团队生命周期组合

团队通过外挂 Skill 增加指导。内置验收规则与输出契约优先，项目中的同名文件不能覆盖内置 Action。旧替换配置改为 `role: guidance` 并删除 `slot`。旧阶段绑定应先迁移到团队 Skill。删除无效配置前保留原文件，确认仍在处理的旧任务已结束。

## 提供项目 Skill

例如团队希望在 Verify 加入 API 兼容性审查。创建 `.agents/skills/team-api-review/SKILL.md`。

```markdown
---
name: team-api-review
description: Review public API compatibility during Verify.
---

# API compatibility review

Compare changed public endpoints and response fields with the current client contract.
Report any breaking change with the affected endpoint and a file reference.
```

将绑定合并到 Workspace 根的 `repoctopus.yaml`。已有 `bindings` 列表时，在列表中追加此条目。

```yaml
lifecycle:
  skillBindings:
    schemaVersion: 1
    bindings:
      - id: team-api-review
        target: evidence.verify
        role: guidance
        skill: team-api-review
        order: 20
```

运行 `repoctopus.cmd skill preview --workspace .`，核对 `evidence.verify` 下的 `team-api-review`、来源 `project-agents` 以及它在内置 `repoctopus-verify-change` 之后的位置。将共享 YAML、Skill 正文和所需资源一起提交。既有 Workspace 可通过获批的引导刷新取得同样的本地示例。[刷新引导](project-onboarding.md#补齐或更新-workspace-引导)

平铺的 `<name>.md` 只提供正文。若旧版 Run 已冻结平铺 Skill 的共享目录摘要，升级后可能提示组合变化。用该 Run 原绑定的 Runtime 和原 Workspace Skill 目录状态完成待处理工作后，再按 Runtime 提示接入新版本。需要随当前 Action 交付相对资源时，将正文放在 `<name>/SKILL.md`，资源放在同一 Skill 目录内。

运行 `repoctopus.cmd skill get --workspace . --audience model --name team-api-review --json` 可查看这个 Skill 的正文和摘要。已启动的 Run 绑定了当时的 Skill 版本，恢复时会检查组合摘要。

## 投影到 IDE

Repoctopus 可以把相同的有效目录投影成 Codex 或 OpenCode 能发现的文件：

```powershell
repoctopus.cmd skill project --workspace . --target codex --json
repoctopus.cmd skill project --workspace . --target opencode --json
```

Codex 投影到 `.agents/skills`，OpenCode 投影到 `.opencode/skills`。Repoctopus 在 `.repoctopus/skill-projections/` 保存受管文件清单。重新投影前，它会验证原文件摘要；如果你直接修改受管文件，命令会停止并报告冲突，避免覆盖本地修改。

项目原生 `.agents/skills` 文件是团队维护的来源，Codex 直接读取它们，Repoctopus 不复制或接管这些文件。

## Teach 的本地状态

在 Workspace 打开新的宿主会话，从 Skill 菜单选择 `teach`，或明确要求使用 `teach` 学习一个主题。Codex 可用 `$teach`，OpenCode 可用 `@teach`。CodeArts 码道在智能体模式使用项目命令 `/teach`；将生成的 `.codeartsdoer/commands/teach.md` 一起提交。Repoctopus 的阶段 Work 不会加载 Teach。宿主读取到正文时也会先检查用户是否明确调用。

`teach` 产生的课程、笔记、任务和资源索引必须写入：

```text
.repoctopus/learning/<topic>/
```

项目初始化和 Skill 投影都会把 `.repoctopus/` 加入 workspace 的 `.gitignore`。该目录是 Runtime Store 边界，由 Run、Evidence 和 Skill Projection Store 自己管理，不进入产品源码 fingerprint。其他已登记 Host 输入即使被本机 Git ignore 隐藏，仍会进入独立 control-plane fingerprint；ignore 不是 Evidence 豁免机制。Run 只保存 Skill 名称、Provider 和摘要；OpenTelemetry 的允许列表不会导出 Skill 正文或学习文件路径。

如果团队希望把学习结论转为共享知识，请评审结论，再通过项目正常的文档路径提交。不要直接提交个人学习目录。
