# 项目接入

首次接入从安装 CLI、选定 Workspace Git 根和调用 Init Skill 开始。Repoctopus 预览接入范围，在用户批准后写入团队共享配置。 [首次接入指南](https://nickdddddd.github.io/Repoctopus/start/quickstart/) · [CLI 安装](install.md) · [新成员接入](#新成员接入)

## 选择 Workspace

**多仓项目**使用独立的 Git 仓库作为 Workspace。可以复用已有仓库，也可以新建一个有初始提交的仓库。把 Workspace 和要接入的业务仓检出到同一个专用父目录，例如 `team-platform/` 下的 `workspace/`、`web/` 和 `backend/`。在 `workspace/` 根目录执行接入命令。团队配置和 OpenSpec 保存在 Workspace，Change MR 也在这里发起。业务代码和业务 MR 留在各自的业务仓。

**单仓项目**以业务仓根目录作为 Workspace。该仓保存实现、团队配置和 OpenSpec。业务 MR 和 Change MR 可以在同一个仓库，使用各自的分支和 MR。 [多仓与单仓接入步骤](https://nickdddddd.github.io/Repoctopus/start/quickstart/)

OpenSpec Store 是 Workspace 内规格树的逻辑身份。团队共用同一个 ID，例如 `team-platform`。每台机器把该 ID 登记到自己的 Workspace 路径。[Workspace、Store 与实现仓](specification.md#workspacestore-与实现仓)

## 配置放在哪里

| 位置                                    | 谁维护                 | 放什么                                                                                 |
| --------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------- |
| Workspace 根目录的 `repoctopus.yaml`    | 团队维护者，提交到 Git | 仓库 ID、相对路径、验证 Profile、交付策略、OpenSpec Store、团队 Skill 和 Collector URL |
| Workspace 内的 `.repoctopus/local.yaml` | 本机用户               | 绝对仓库路径、端口、浏览器、视觉交换目录及资源上限                                     |
| 启动 Agent 或 CLI 的进程环境            | 开发者或 CI 的凭据管理 | GitHub API Token、Collector 认证 Header 等凭据                                         |
| Workspace 内的 `.repoctopus/`           | Runtime                | 探测草稿、审批请求、Run 状态与 Evidence                                                |

批准接入时，Repoctopus 将 `.repoctopus/` 加入 Workspace 的 `.gitignore`。本机覆盖、状态和草稿随该目录留在本机。[示例忽略规则](examples/repoctopus.gitignore)

[共享配置示例](examples/repoctopus.yaml)展示多仓字段的组织方式。按团队实际仓库、验证命令、Skill 和目标环境补全候选，再走下面的审核流程。

| 共享配置项                                                         | 如何填写                                                                                                                                                 |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apiVersion`、`kind`                                               | 使用示例中的版本和类型。                                                                                                                                 |
| `workspace`、`repositories`                                        | 为 Workspace 和各仓设置稳定 ID。`workspace.repositoryId` 指向路径为 `.` 的登记仓库，其他仓填写相对路径。                                                 |
| `profiles`、`evidence.retention`                                   | 用 `verify` Profile 指定各仓的构建、测试和验收命令。按真实验证范围填写 `covers`，按团队要求设置本地 Evidence 的保留规则。详见 [Evidence](evidence.md)。  |
| `specificationProvider.store`                                      | 使用探测和审批确认的 Store ID，`repositoryId` 指向规格所在的 Workspace。                                                                                 |
| `delivery.checkpoint`、`delivery.publication`                      | 配置受保护分支、检查命令、远端和 GitHub API。凭据位置填环境变量名，例如 `REPOCTOPUS_GITHUB_TOKEN`，由开发环境或 CI 注入值。详见[交付治理](delivery.md)。 |
| `skillProviders`、`lifecycle.skillBindings`、`composition.plugins` | 按需添加团队 Skill 来源、阶段绑定或经过审核的扩展。详见 [Skills](skills.md)和[插件](plugins.md)。                                                        |
| `telemetry.endpoint`                                               | 可选。填写团队的 OTLP/HTTP Collector 基础 URL，详见 [SigNoz 接入](telemetry.md)。                                                                        |

字段形状见[共享配置 Schema](schemas/project-config.schema.json)和[本机覆盖 Schema](schemas/local-project-config.schema.json)。

## 使用宿主一次完成接入

在已安装 CLI 的终端，为自己使用的宿主安装个人级 `repoctopus-init`。下面以 Codex 为例。其他宿主和已有 Workspace 补装见 [Skills 接入](skills.md#在宿主中调用-repoctopus)。

```powershell
repoctopus.cmd skill install-init --entry-hosts codex
```

从 Workspace Git 根调用 Init Skill，告诉 Agent 是单仓还是多仓。预览列出 Workspace、所选仓、Store、业务仓指向和入口路径。批准后，Runtime 初始化或复用 OpenSpec Store，写入最小配置、所选宿主的 Skill 和三份本地引导。单仓只处理当前仓。多仓可选择扫描目录内的部分仓库。

终端可完成同一流程。在 Workspace 根，按项目布局选一条命令准备接入请求。

**单仓**

```powershell
$prepared = repoctopus.cmd project init --layout single --entry-hosts codex --json | ConvertFrom-Json
```

**多仓**

准备命令前确认要接入的仓库 ID。需要查询时，可先运行 `repoctopus.cmd project detect --layout multi --scan-root .. --json`。多个 ID 用逗号分隔。

```powershell
$repositories = Read-Host '要接入的仓库 ID，多个 ID 用逗号分隔'
$prepared = repoctopus.cmd project init --layout multi --scan-root .. --repositories $repositories --entry-hosts codex --json | ConvertFrom-Json
```

如果探测结果的 `checkoutConflicts` 列出了同一远端的多个目录，从中选定一个 Git 根。以下示例从 Workspace 选择平级的 `backend service`。路径中的空格需要引号。多个冲突组分别传一个 `--checkout`。如需排除某组，用 `--repositories` 仅列出要接入的仓库。

```powershell
$prepared = repoctopus.cmd project init --layout multi --scan-root .. --checkout '../backend service' --entry-hosts codex --json | ConvertFrom-Json
```

已有 Workspace 会优先使用仍有效的登记路径。准备成功后审查返回的请求。

```powershell
if (-not $prepared.ok) { throw '接入请求准备失败，请先查看诊断' }
repoctopus.cmd project review --request $prepared.result.file
```

检查目录时运行 `git rev-parse --show-toplevel`。如果显示父级业务仓，当前目录是普通子目录。单仓从业务仓根接入，多仓使用独立 Workspace Git 根。重跑 Init 会为新的配置或选仓形成当前请求。

## 检查接入结果

打开 Workspace 根目录的 `README.md` 和 `docs/repoctopus/workspace-guide.md`，核对仓库 ID、路径和团队 Store ID。若需确认本机 OpenSpec Store 对应的 checkout，按[只读检查](specification.md#workspacestore-与实现仓)核对路径。

```powershell
repoctopus.cmd skill preview --workspace .
```

预览会检查工作流的 Skill 绑定并显示各步骤的加载顺序。可以在宿主的 Workspace 新会话查看入口 Skill 是否可用。若团队配置了可执行插件，只读预览会提示不可用，继续核对仓库、Store 和宿主入口即可。[预览与宿主安装](skills.md)

检查后，将获批的共享配置、规格、引导文件及宿主 Skill 一起提交、推送并合入团队目标分支。多仓接入生成的业务仓指向文件，在各自业务仓提交。需要实际开发时再[启动 Change](#启动和恢复-change)。

## 按需配置 Verify

在已接入的 Workspace 中调用 `repoctopus-configure-verify`。Agent 读取选定仓实际构建和测试命令，并为 required 节点声明适用的 Acceptance coverage。只在批准后把 Profile 更新写入 `repoctopus.yaml`。

新 Workspace 默认使用 `host-review`。宿主在 Verify 对每条验收标准提供当前候选的检查结果和依据。Runtime 核对完整性与来源，不会替宿主运行项目命令。团队通过 `repoctopus-configure-verify` 换成必检命令后，仍需逐项审查，且每条必检都要有真实的机器证据。原配置缺失或损坏时不会自动降级。

已有 Workspace 缺少 Profile 时，Build Check 后会等待配置。将批准的配置提交后恢复原 Run。

用终端准备候选时，将示例 `profiles` 中的一个 Profile 对象另存为本机文件，顶层包含 `id` 和 `nodes`。执行 `repoctopus.cmd project configure-verify --candidate <file> --run <run-id> --json`，再对返回的请求运行 `project review`。与已有 Run 绑定时，候选须沿用当前请求指定的 Profile ID。

## 终端排查与底层命令

下面的 `detect`、`prepare`、`review` 命令适用于排查和需要查看中间产物的终端操作。

### 1. 生成探测草稿

以下例子演示省略 `--layout` 的旧式扩展探测。它扫描 `--scan-root` 的直接子 Git 仓库，也探测验证命令。Workspace 必须位于扫描目录下一级。首次接入使用上面的轻量 Init。刷新引导时显式指定布局，见[补齐或更新 Workspace 引导](#补齐或更新-workspace-引导)。

```powershell
$storeId = Read-Host '本次探测使用的团队 Store ID'
$detected = repoctopus.cmd project detect --scan-root .. --workspace . --store $storeId --json | ConvertFrom-Json
if (-not $detected.ok) { throw '项目探测失败，请先查看诊断' }
$draft = $detected.result.file
$draft
```

草稿为每条结论保存 `sources` 和 `confidence`。`unresolved` 列出探测无法确认的命令、端口、健康端点或未知构建系统。命令不会创建或覆盖 `repoctopus.yaml`，也不会写入业务仓。

`--store` 是可编辑的 lowercase kebab-case OpenSpec Store ID；省略时优先沿用已有共享配置，否则从 Workspace 名称派生。草稿的 `storeBinding.root` 会把 Workspace Root 分类为：已精确登记、健康但本机未登记、缺失、部分/不健康或登记冲突，并绑定固定 OpenSpec 版本、根 manifest 与本机 registry Evidence。只有前三类可进入审批；部分根和冲突必须先按诊断处理，Repoctopus 不会覆盖或自动修复。

同一草稿还明确记录逐业务仓分类：未配置、已指向同一 Store、指向其他 Store、本地规格权威、配置损坏或只读。只有安全的未配置仓会得到 `openspec/config.yaml` 的精确 `before/after` pointer diff；冲突不会生成覆盖操作。对于允许安装 pointer 的业务仓，可传 `--skip-pointer repo-a,repo-b` 重新探测，明确跳过该仓的 pointer 安装。这个参数只控制 pointer 安装，指定的仓仍会出现在探测结果中。Runtime 仍通过显式 `--store` 使用权威 Store，不依赖业务仓 pointer。

Store ID 是团队配置，registration 是每机状态：新成员、CI 节点和另一台开发机 clone Workspace 后都必须各自登记相同 ID 到各自的绝对路径。pointer 可选且可按仓跳过，它不负责登记，也不改变 Workspace 的 Specification 权威。

### 2. 由 Agent 补全候选

让 Agent 读取 `$draft`，核对各仓 README、构建文件和团队约定，将完整候选写到本机文件，例如 `.repoctopus/drafts/project-candidate.yaml`。Agent 应处理全部 `unresolved`，并保留探测无法重建的人工字段，例如 Evidence 保留规则与 `delivery` 策略。

候选必须通过 [项目配置 Schema](schemas/project-config.schema.json)。共享仓库路径使用相对于 workspace 的路径；成员机器上的绝对路径写入 `.repoctopus/local.yaml`。

探测到的 required 命令节点会以 `covers: ['*']` 作为安全候选，并产生
`acceptance-coverage` unresolved finding。这里的 `*` 表示“当前节点必须覆盖该 change
的全部 Acceptance”，目的是避免新项目以空 coverage 进入 Build；它不是所有团队的
推荐终态。批准前应按命令的真实证明范围收窄为 `task:<taskId>`、
`requirement:<ref>` 或精确 `acceptance-<sha256>` selector。准备审批时，默认 `verify`
Profile 必须至少有一个声明 coverage 的 required 节点；optional 节点或无 coverage 的
前置节点不能单独满足这个条件。

### 团队插件可信边界

团队插件只能在 `repoctopus.yaml` 的 `composition.plugins` 中声明。每项同时指定静态 Descriptor、模块入口和可选领域配置；两个路径都相对于 workspace。Repoctopus 在执行模块前核对插件 ID、契约版本、来源、能力、权限、状态 Schema 和代码摘要，任一项不符都会拒绝启动，模块求值副作用不会发生。

静态 Descriptor 中的 `configSchema` 使用受限且可审计的 JSON Schema 子集：`type`、`properties`、`required`、`additionalProperties`、`items`、`enum` 和 `const`。不支持的关键字会在准入阶段直接拒绝，不能退化为导入插件后再校验。

`.repoctopus/local.yaml` 不能新增插件、替换 Provider 或扩大权限。团队不直接维护 `cordis.yml`，也不在配置中表达 Loader 或 Fiber；App Boot 只把已经准入的领域插件翻译为 Loader Entry。

### 3. 准备人工决定

```powershell
$prepared = repoctopus.cmd project prepare `
  --workspace . `
  --draft $draft `
  --candidate .repoctopus/drafts/project-candidate.yaml `
  --json | ConvertFrom-Json
if (-not $prepared.ok) { throw '配置候选准备失败，请先查看诊断' }
$request = $prepared.result.file
```

Repoctopus 会再次解析完整候选，计算候选摘要，并把当前正式配置摘要、reconcile diff 和未决项绑定到 `HumanDecisionRequest`。等待期间若 `repoctopus.yaml` 改变，原请求失效。

### 4. 由用户确认

```powershell
repoctopus.cmd project review --workspace . --request $request
```

手工运行 `project review` 时，在真实交互终端审阅。宿主从真实用户取得决定后，可用 `project review --response-file` 提交绑定当前请求和 `snapshotDigest` 的响应。批准后，Runtime 才原子写入 `repoctopus.yaml`。

审批摘要同时绑定完整 Store binding proposal，不能在等待期间替换 Store ID、Workspace 根、固定 Provider、Root disposition、仓库选择或 pointer diff。批准后的 apply 严格按以下顺序执行：

1. 先持久化 `prepare-root` Intent。根缺失时调用仓库固定的 OpenSpec 官方 `init`，根健康时保持内容不变；随后重新观察精确 Workspace Root。
2. 健康证明成立后才执行 `store register`，并通过显式 `context --store <id>` 核对 Store metadata、registry 和 checkout。
3. 为每个选择安装的业务仓分别保存 Intent，重新比较 `openspec/config.yaml` 的 `before` 内容，原子写入并保存 Receipt。
4. 在 Workspace 安装 `README.md`、`AGENTS.md` 的 Repoctopus 受管区块与 `docs/repoctopus/workspace-guide.md` 本地教程；保留团队原有文本。引导目标在 Store 副作用前统一预检，冲突或不安全路径会阻断。
5. 引导和 `.gitignore` 成功后才发布 `repoctopus.yaml` 与完成状态。

进程若在官方初始化、登记或 pointer 写入与 Receipt 之间退出，重试原请求会核对现有文件和登记。只有确认属于原请求的写入才会标记为 `recovered`。发现用户文件、部分初始化的根目录或登记冲突时，按诊断排查并保留现有数据。接入获批后，按团队 Git 流程提交 Workspace 和业务仓各自产生的文件，将接入结果合入开发的目标分支。

如果看到 `store_register_root_unhealthy`，说明使用的是尚未具备 Root bootstrap 的旧接入路径，或当前 `openspec/` 已是部分根。不要手工修改 `.repoctopus/` journal，也不要删除已有 `openspec/`。升级后重新运行 `project detect`；缺失根会得到可审批的初始化计划，已存在的不健康根则会给出阻断诊断。

需要移除本机登记时，先停止引用该 Workspace 的 CLI 和 Desktop，再按[注销本机 Store 登记](specification.md#注销本机-store-登记)操作。

## 验证已配置的 Profile

已经配置团队机器检查 Profile 时，可以先预览，再按需手动运行一次。以下命令实际执行项目检查并生成 Evidence。等待工作流正式 Verify 时，使用该 Run 的当前步骤。

```powershell
repoctopus.cmd evidence plan --workspace . --profile verify --json
$run = repoctopus.cmd evidence run --workspace . --profile verify --json | ConvertFrom-Json
if ($run.runId) {
    repoctopus.cmd evidence status --workspace . --attempt $run.runId --json
    repoctopus.cmd evidence inspect --workspace . --attempt $run.runId --json
}
```

`plan` 在副作用前完成配置解析、DAG 校验和输入指纹采集。`run` 将 Attempt、Receipt、Artifact 和 Bundle 保存到 `.repoctopus/evidence/`。若进程在运行中中断，使用 `evidence resume --attempt <id>`；恢复不会静默重跑已开始但没有 Receipt 的命令。

## 更新已有项目

再次执行 `project detect` 会生成新草稿，并在 `reconcile` 中列出新增、删除和冲突。现有正式配置保持不变。完成 Agent 补全和用户确认后，才会写入新版本。

## 新成员接入

1. 检出团队 Workspace 和需要使用的业务仓，尽量沿用团队相对目录布局。
2. 如果本机布局不同，按仓库 ID 在 `.repoctopus/local.yaml` 覆盖实际路径。例如，团队登记的 `backend` 在另一块盘时可以写成：

   ```yaml
   apiVersion: repoctopus/v1alpha1
   kind: RepoctopusLocal
   repositoryPaths:
     backend: 'D:/team-platform/backend'
   ```

3. 在 Workspace 根登记团队的 OpenSpec Store。以下适用于已提交完整规格与 Store metadata、且本机尚未登记的 Workspace。使用 CLI 固定的 OpenSpec 版本和共享配置中的 Store ID。若已登记，先用 context 核对路径。

   ```powershell
   $storeId = Read-Host 'repoctopus.yaml 中的团队 Store ID'
   npx.cmd --yes --package=@fission-ai/openspec@1.14.3 openspec store register . --id $storeId --json
   npx.cmd --yes --package=@fission-ai/openspec@1.14.3 openspec context --store $storeId --json
   ```

   确认 context 返回当前 Workspace 路径和团队 Store ID。登记只写本机 registry。出现冲突时请团队核对 ID 和 checkout。[OpenSpec Store](specification.md#workspacestore-与实现仓)

4. 用宿主打开 Workspace，确认团队已提交的 `repoctopus` Skill 可用。缺少所用的宿主入口时可[单独补装](skills.md#在宿主中调用-repoctopus)。需要凭据时，在启动 Agent 或 CLI 的进程环境中设置。团队已配置 Verify Profile 时，可用 `repoctopus.cmd evidence plan --workspace . --profile verify --json` 预览。实际开发时再[启动或恢复 Change](#启动和恢复-change)。

## 补齐或更新 Workspace 引导

团队维护者升级后，在每个 Workspace 根目录选择 Agent 或命令行完成一次检查。维护者合入更新后，其他成员同步团队分支即可。使用 Agent 时可直接发送下面的提示词。

```text
请使用当前版本的 Repoctopus 检查并更新 Workspace 引导文件。先预览需要更新的内容，没有变化就结束。有变化时等我批准后再更新，保留团队自定义内容，不修改项目配置、Skill 和已有任务。
```

### 命令行独立刷新

安装新版 CLI 不会自动改动已有 Workspace。团队维护者在 Workspace Git 根目录用 `repoctopus project refresh-guides --preview --json` 检查当前版本的引导计划。只读预览不创建审批。`plan.files` 逐项给出 `create`、`update` 或 `unchanged`。结果为 `current` 时无需操作。

有变化时，去掉 `--preview` 准备审批。确认文件清单和版本后通过原有的 `project review` 提交决定。

```powershell
$pending = repoctopus.cmd project refresh-guides --json | ConvertFrom-Json
if (-not $pending.ok) { throw '引导刷新准备失败，请先查看诊断' }
if ($pending.result.status -eq 'awaiting_confirmation') {
  repoctopus.cmd project review --request $pending.result.file
}
```

审批仅覆盖 `README.md`、`AGENTS.md` 和 `docs/repoctopus/workspace-guide.md` 的 Repoctopus 受管区块。刷新从共享配置生成引导，无需检出业务仓。不会改写 `repoctopus.yaml`、Store、业务仓指向、Skill 或 Run。团队正文写在区块外，区块内的手工编辑会被生成内容替换。复查为 `current` 后，按团队流程提交变化的文件。需要更新宿主 Skill 时[单独申请](skills.md#在宿主中调用-repoctopus)。

审批后中断可重试同一请求，已完成的文件不会重复写入。若目标文件、共享配置或模板与审批内容不符，核对差异后重新准备请求。已完成请求只返回原回执。

### 旧版兼容路径

若 `repoctopus project --help` 中没有 `refresh-guides`，旧版可通过完整接入流程重新生成引导。这条路径还会核对 Store、业务仓指向和所选宿主的 Skill。仅在接受这些额外操作时使用。多仓刷新要求 Workspace 和各登记仓都是扫描根的直接子目录。

```powershell
$storeId = Read-Host 'repoctopus.yaml 中的团队 Store ID'
$entryHosts = Read-Host '本次使用的 Host ID，多个值用逗号分隔'
$layout = Read-Host '项目布局（single 或 multi）'
if ($layout -notin @('single', 'multi')) { throw '请输入 single 或 multi' }
$scanRoot = if ($layout -eq 'single') { '.' } else { '..' }
$detected = repoctopus.cmd project detect --layout $layout --scan-root $scanRoot --entry-hosts $entryHosts --store $storeId --json | ConvertFrom-Json
if (-not $detected.ok) { throw '项目探测失败，请先查看诊断' }
$prepared = repoctopus.cmd project prepare --workspace . --draft $detected.result.file --candidate repoctopus.yaml --json | ConvertFrom-Json
if (-not $prepared.ok) { throw '引导刷新准备失败，请先查看诊断' }
repoctopus.cmd project review --workspace . --request $prepared.result.file
```

核对共享配置、本机登记、业务仓指向、所选宿主和受管引导文件后批准。引导只更新 Workspace 的三个受管区块，保留团队原文和换行。按预览将获批产物提交到所属 Git 仓。

团队自己的说明和 Agent 规则写在受管区块外。残缺或重复标记、目录占位、符号链接以及文件并发变化会返回明确冲突，不会直接覆盖。接入中断时重试原未完成请求，可以补齐剩余文件；已完成请求只返回原结果，升级后要更新引导则重新准备并批准一个请求。

## 启动和恢复 Change

找不到原 Run ID 时，在原 Workspace 执行 `repoctopus.cmd run locate --json`。已知变更名可加 `--change 变更名`。先确认目标，再按返回的 `argv` 继续；多个候选需要选定变更。查找不会领取任务或提交审批。

手头有要实施的需求时，在 Workspace 根同步已包含接入文件的团队目标分支，再为这项需求创建并推送 Change 分支。Change ID 使用英文短横线分隔，例如由实际需求命名的 `add-invoice-export`。

```powershell
$target = Read-Host '本次 Change 的目标分支'
$changeId = Read-Host '本次真实需求的 Change ID'
$branch = Read-Host '团队允许的 Change 分支名（例如 change/your-change 或 TempBranch_your-change）'
git fetch origin
if ($LASTEXITCODE) { throw '目标远端同步失败' }
git check-ref-format --branch $branch
if ($LASTEXITCODE) { throw 'Change 分支名无效' }
git switch -c $branch "origin/$target"
if ($LASTEXITCODE) { throw 'Change 分支创建失败' }
git push -u origin HEAD
if ($LASTEXITCODE) { throw 'Change 分支推送失败' }
```

推送成功后，在新的 Workspace 会话直接描述开发需求。加载根目录 `AGENTS.md` 的宿主会按该规则进入 `repoctopus` Skill。提供已知的 Change ID 和目标分支，或提供原 Run ID 续跑。用户可以明确指定其他工作方式。需要从终端启动时，在同一终端使用刚才的变量。

已有 Workspace 可沿用当前布局和仓库选择重新发起 `project init`，审查并应用接入请求，以更新已有受管指南。CodeBuddy 项目若使用优先加载的 `CODEBUDDY.md`，让该文件引用根目录工作流规则；TRAE 需要启用读取项目 `AGENTS.md`。

```powershell
$started = repoctopus.cmd run start --workspace . --change $changeId --target $target --json | ConvertFrom-Json
if (-not $started.ok) { throw 'Run 启动失败，请先查看诊断' }
$runId = $started.runId
repoctopus.cmd run status --workspace . --run $runId --json
```

如果由终端启动，把需求、`changeId` 和 `runId` 交给 Agent，调用 `repoctopus` 续跑。Agent 用 `run next` 请求 Runtime 派发下一步，按返回的 continuation 领取 Work、装填当前 Action 对应的 Skill 并提交 Outcome。Open 和 Design 各有一次独立审批。宿主可展示原生选项并回传你的选择，也可以通过交互式终端完成。[审批方式](human-decision.md#可信通道)

多仓任务在 Build 为需要写入的业务仓准备并推送各自的工作分支。运行中断后，用同一个 Run ID 恢复。[恢复指南](self-hosting.md#3-运行与恢复)
