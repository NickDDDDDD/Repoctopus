# Skills 接入与投影

Repoctopus 使用 DSH Skill Registry 解析 Skill，并通过 Cordis Provider 接入具体 Skill 来源。工作流只依赖唯一的 `ctx.skills` Service；团队生命周期组合另由共享配置显式声明，并在创建 Run 时冻结，不能由个人目录或调用参数改变。

如果要给工作流添加团队规则，可以先按网页示例绑定 Verify 并检查加载顺序。 [接入团队 Skill](https://nickdddddd.github.io/Repoctopus/team/skills/)

## 在宿主中调用 Repoctopus

第一次接入时，先安装当前宿主的个人级 `repoctopus-init`。在已接入的 Workspace，使用审批过的 `repoctopus` 启动或续跑 Change，使用 `repoctopus-configure-verify` 单独配置验证。

| 宿主              | `--entry-hosts` | Workspace 目录         | 个人 Init 默认目录          |
| ----------------- | --------------- | ---------------------- | --------------------------- |
| Codex             | `codex`         | `.agents/skills`       | `~/.codex/skills`           |
| OpenCode          | `opencode`      | `.opencode/skills`     | `~/.config/opencode/skills` |
| CodeBuddy Code    | `codebuddy`     | `.codebuddy/skills`    | `~/.codebuddy/skills`       |
| CodeArts 码道 IDE | `codearts`      | `.codeartsdoer/skills` | `~/.codeartsdoer/skills`    |
| TRAE 国际版       | `trae`          | `.trae/skills`         | `~/.trae/skills`            |
| TRAE 中国版       | `trae-cn`       | `.trae/skills`         | `~/.trae-cn/skills`         |

个人安装支持预览。CLI 会检查 Codex 的 `CODEX_HOME`、OpenCode 的 `XDG_CONFIG_HOME` 下的 `opencode/` 和 CodeBuddy Code 的 `CODEBUDDY_CONFIG_DIR`，使用用户目录内的对应位置。首次接入默认预览 Codex 和 OpenCode 的 Workspace 入口。用 `--entry-hosts` 选择实际需要的宿主。

获批的 Workspace 初始化与补装还会安装八个阶段 Action、Matt 的 `grilling`、`codebase-design`、`tdd`、`code-review`、`diagnosing-bugs`、`pr`，以及使用 OpenSpec 时的只读 `openspec-explore`。每个 Skill 的正文和资源位于所选宿主的 `skills/<name>/`。同时提供手动学习入口。 [Teach 的本地状态](#teach-的本地状态)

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

| 优先级 | 来源                            | 用途                           |
| -----: | ------------------------------- | ------------------------------ |
|    100 | `<workspace>/.agents/skills`    | 项目为团队替换或新增 Skill     |
|    500 | `~/.agents/skills`              | 成员在本机替换 Skill           |
|    600 | Repoctopus 内置 Matt Skills     | 项目没有覆盖时使用的默认实现   |
|    900 | Repoctopus 内置工作流和支持工具 | 含手动入口 `repoctopus-dignos` |

数值越小，优先级越高。项目定义因此会覆盖个人定义和内置定义。Provider 负责发现与加载，Skill 消费方不识别 Provider 名称。

内置入口为 `repoctopus-dignos`、`grill-with-docs`、`codebase-design`、`tdd`、`diagnosing-bugs`、`code-review`、`pr` 和 `teach`。`grill-with-docs` 使用的 `grilling` 与 `domain-modeling` 也随固定上游快照提供。`to-spec` 与 `to-tickets` 仅作为方法采用的固定参考保存在 Provider roots 之外，不会出现在 Skill 目录或 IDE 投影中；Repoctopus 只通过版本化 Method Profile 使用其中已审核的规则，OpenSpec 仍是规格和任务的唯一结构权威。

Change lifecycle definition 为每个 Work kind 固定一个 action Skill、有序 augmentation Skills、独立 Method Profile、能力、side-effect class、写入范围、输出契约、Validator 和 checkpoint。Runtime 解析并冻结真实正文，把它们装入不可变执行包而不只记录名称；Method Profile 不经过 Skill Registry，也不能由调用方参数替换或伪装成 Skill。

## 全局、阶段与工作配置

[新 Run](task-flow.md) 使用入口 Skill 指导 Shape 和 Build。下表中的 Open、Design 和 Build Work 仅由旧 Run 派发。新流程的团队审查指导请绑定 `evidence.verify`，强制执行的检查写入 Verify Profile。

在工作区根目录的 `repoctopus.yaml` 下配置 `lifecycle`。下面的例子让所有工作加载团队规范，让 Build 额外加载编码规范，让执行编码的工作再加载前端规范。每个示例 Skill 都需要有对应的项目文件，例如 `.agents/skills/team-guide/SKILL.md`。

```yaml
lifecycle:
  global:
    skills: [team-guide]
    mcp:
      - server: docs
        tools: [search, read]
  phases:
    build:
      skills: [clean-code]
    design:
      mcp:
        - server: figma
          tools: [get_design_context]
  works:
    build.execute:
      skills: [frontend-design]
      mcp:
        - server: docs
          tools: [read]
```

| 阶段      | 可用的工作名                                                    |
| --------- | --------------------------------------------------------------- |
| `open`    | `change.intake`                                                 |
| `design`  | `specification.plan`                                            |
| `build`   | `build.configure`、`build.plan`、`build.execute`、`build.check` |
| `verify`  | `evidence.verify`                                               |
| `archive` | `specification.close`、`delivery.publish`                       |

`plan-evidence` 由运行时自动处理，没有独立的执行包。每一层可单独写 `skills` 或 `mcp`。名称区分大小写，作用域和列表不能为空。个人配置不能覆盖团队声明。

**Skill 合并顺序**为内置方法、全局、阶段、具体工作、显式 guidance。同一 Skill 出现在多个简写列表时保留第一次的位置。与原有显式绑定重叠时保留显式绑定的 ID 和排序。简写仅添加只读指导，替换插槽仍用下文的 `skillBindings`。创建 Run 时冻结组合，变更后请用新 Run 验证。

运行 `repoctopus.cmd skill preview --workspace .` 可以在启动前核对每个工作的 Skill 顺序与 MCP 能力。加上 `--json` 后，已声明工具的工作会返回 `mcpCapabilities`。预览不连接宿主或服务器。

### 宿主 MCP 契约

MCP 连接、凭据、调用前授权和工具执行由宿主负责。共享文件只接受逻辑名称。优先用 `server` 和非空 `tools` 列表精确授权。简写 `mcp: [docs]` 允许整个服务，包括其未来新增工具。同一层不能重复声明同名服务。不同层声明同名服务时，最具体层的列表完整替换上层列表，其他服务继续继承。声明工具不会扩大工作写入路径或改变副作用限制。

1. 宿主先检查实际可用的服务与工具。外部 Runner 在 `run work-claim --host-capabilities` 的逗号分隔列表中加入相应能力，同时保留原有工作能力。服务简写要求 `mcp:docs`，明确列出的工具各要求一个精确标识，如 `mcp:docs:read`。上例的 `build.execute` 只要求 `mcp:docs:read`，并不要求 `mcp:docs:search`。缺少能力时领取失败。
2. 宿主按 `packet.hostRequirement.capabilities` 限制本次可调用工具。内嵌宿主可在调用前用当前会话执行 `runtimeWorkGuard.authorize`，传入 `kind: 'mcp'` 和 `call: 'mcp:docs:read'`，结束后调用 `complete` 记录结果。
3. 启用了 MCP 的 Work 成功提交时，外部 Runner 在 `run work-outcome` 附上 `--mcp-calls mcp:docs:read`，多次调用按顺序用逗号分隔。未调用时写 `--mcp-calls none`。内嵌宿主对应返回 `mcpCalls: ['mcp:docs:read']` 或 `mcpCalls: []`。上限为 256 次，禁止附带参数、凭据或工具输出。缺少必填清单或越界会拒绝提交。

运行时核验的是宿主声明和回执，无法发现外部宿主隐瞒的调用。宿主需要自行隔离未授权工具。仅在 YAML 填写名称不会启动服务器、安装工具或强制模型调用工具。

## 团队生命周期组合

团队在受版本控制的 `repoctopus.yaml` 中声明 guidance 或显式 slot replacement：

```yaml
lifecycle:
  skillBindings:
    schemaVersion: 1
    bindings:
      - id: team-design-guidance
        target: specification.plan
        role: guidance
        skill: team-code-guidance
        order: 20
      - id: team-design-method
        target: specification.plan
        role: augmentation-replacement
        skill: team-codebase-design
        slot: design-method
        order: 10
```

`guidance` 在内置方法层之后追加只读团队方法；`augmentation-replacement` 只能替换 lifecycle definition 已公开的 slot。当前 slot 为 `open-method`、`design-method` 和 `verify-review`。Action 没有 slot，因此不能替换。未知 Work/slot、重复 binding、非模型可调用 Skill、个人来源、产物协议所有者或请求写入能力的团队 Skill 会在首个 claim 前 fail closed。

配置只保存逻辑 Skill 名，不保存 Provider 路径或模块。Skill 必须由团队批准的项目 Provider 解析；`.repoctopus/local.yaml` 与用户级 Skill 目录不能新增、删除或重排 binding。Runtime 将规范化层、Provider 内容/资源摘要和角色编译为 `EffectiveSkillComposition`，其摘要进入 Cordis composition、Run 和 Work input。恢复时内容漂移会阻止新 claim，不会静默切换方法。

| Work                         | 固定 Skill 组合                                             |
| ---------------------------- | ----------------------------------------------------------- |
| Open                         | `repoctopus-open-change + grilling`                         |
| Design                       | `repoctopus-design-change + codebase-design`                |
| Build Configure              | `repoctopus-build-configure`                                |
| Build Plan                   | `repoctopus-build-plan`                                     |
| Build Execute，`tddMode=tdd` | `repoctopus-build-execute + tdd`                            |
| Build Execute，`direct`      | `repoctopus-build-execute`                                  |
| Build Check                  | `repoctopus-build-check + code-review`                      |
| Verify                       | `repoctopus-verify-change + code-review`                    |
| Archive close/publish        | `repoctopus-archive-change` / `repoctopus-publish-branches` |

Execution mode 是 Repoctopus action input，不是另一个 Skill。`subagent-driven-development` 要求 Host 具有 `subagent.dispatch.attested`，并为当前 package 返回结构化 delegation receipts；`autonomous` 禁止未声明的子调用。两种模式使用相同的 Runtime、Validator 和 Verify 边界，不依赖 Superpowers。

Runtime 在 change 开始时冻结并绑定有效组合身份，但只把当前 Work 的层装入上下文。资源随对应 Skill 层交付，在领取提交前完成校验并冻结。固定顺序为 Runtime contract → action Skill → Provider protocol → 内置 augmentation / replacement → team guidance → Method Profile → change inputs。Host 必须明确回报当前 packet 中真正读取的 Skill layer digest；Runtime 拒绝缺失、未知或旧层，只据此记录 `skill.consumed`。`consumed` 是有界回执，不证明 Agent 遵循了方法内容。

能核对实际文件的宿主可以在 `run work-claim` 显式传 `--runner` 和 `--skill-reference-host <host>`。成功领取时，符合条件的内置层返回项目路径、原 packet 层摘要，以及读取时对应的已安装文件字节摘要 `installedDigest`。如果宿主能同时回报实际路径和这些字节摘要，可直接使用原生装填。文本的 LF 与 CRLF 视为同一内容。用同一 Run、Runner、invocation、Host 和 packet 摘要调用 `run work-content --layer-index <index> --skill-reference-host <host>`，按顺序装填它返回的正文和资源。缺失、替换或修改的本地文件自动回退到冻结内容。没有使用该选项的宿主仍收到完整包。动态 OpenSpec Provider 指令和团队绑定按原组合交付。

内置 Method Profile Registry 以 `id + version + digest` 固定已审核规则；每条规则同时绑定上游 source digest、适用 phase、官方 artifact kind，以及 `context`、`deterministic-validator`、`review-rubric` 或 `human-decision` enforcement。上下文装配只输出这些 Repoctopus-owned 规则，不读取或注入原始 `to-spec`/`to-tickets` 正文。即使项目或用户目录定义同名 Skill，lifecycle definition validation 也会在 Work 创建前拒绝它。

## 旧 Run 的执行策略

启动 Change 时，可以不指定执行模式和 TDD。入口不会把缺项解释为用户已选择的默认值。Design Agent 检查实际任务、依赖、宿主能力和测试入口后，分别提出建议；你在原有 Design 审批中查看最终组合与理由。

| 配置                          | 适用依据                                   | 执行要求                                 |
| ----------------------------- | ------------------------------------------ | ---------------------------------------- |
| `autonomous`                  | 任务范围小或责任紧密耦合                   | 当前 Agent 实施，保留 Runtime 和独立审查 |
| `subagent-driven-development` | 有清晰分工边界和可用委派能力               | 实际受管子 Agent 与当前包的委派回执      |
| `tdd`                         | 可观察行为变更、缺陷回归                   | 真实 RED、GREEN 与回归证据               |
| `direct`                      | 无适用行为测试的文档等任务，或用户明确选择 | 保留适用检查、Build Check 和 Verify      |

这两个配置轴独立，多仓 Workspace 也可以只用一个 Agent。缺少测试基础设施需要说明并处理，不能直接等同于不用测试。已经明确的偏好会一并展示；建议不是批准，缺少所选执行能力时 Runtime 会阻断，不静默改选。

需要主动改选时，在原 Workspace 执行，把 `'<run-id>'` 换成实际 Run ID。

```powershell
repoctopus.cmd run revise-strategy --run '<run-id>' --tdd-mode direct --json
```

未给的轴沿用已批准策略；首次 Design 尚未批准时，取当前完整待审候选。审批材料同时展示初始偏好、本次明确改选的轴及最终建议，不能把 Host 未批准的建议当作你的明确选择。Runtime 在可安全停止的 Design、Build 或 Verify 边界创建 Design 修订，当前提案批准后才采用新策略。在途调用或未知结果需要先核对；Archive 和终态不接受改选。

## 预览工作流中的 Skill

在已接入的 Workspace 根运行预览。终端按 Work 列出 Skill、Provider、来源、角色、位置和绑定。Build Execute 分别展示 `tdd` 和 `direct`。Build 重试的诊断 Skill 会标出装填条件。

```powershell
repoctopus.cmd skill preview --workspace .
repoctopus.cmd skill preview --workspace . --json
```

`--json` 中的 `position` 从 0 开始，表示该 Work 的 Skill 装填位置。配置无效时命令返回非零退出码，错误输出会指出字段、绑定或 Skill。预览只读取配置和 Skill，实际 Work 领取时 Runtime 还会核对资源及包的大小。配置了可执行团队插件的 Workspace 会收到只读预览不可用的诊断。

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

运行 `repoctopus.cmd skill preview --workspace .`，核对 `evidence.verify` 下的 `team-api-review`、来源 `project-agents` 以及它在默认 `code-review` 之后的位置。将共享 YAML、Skill 正文和所需资源一起提交。既有 Workspace 可通过获批的引导刷新取得同样的本地示例。[刷新引导](project-onboarding.md#补齐或更新-workspace-引导)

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
