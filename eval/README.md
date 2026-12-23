# 工作流评估

这是维护者的独立工具。用户的 Runtime、Verify 和 Archive 不读取评估文件。执行测试时使用受信任的正式包，在 Windows 上准备 Node 24、npm、Git for Windows（含 OpenSSL）和已安装依赖的源码树。所有 Git 远端指向本机。模型实验会调用账号和消耗额度，只在明确选中时运行。

## Comet 复用边界

实测 @rpamis/comet 0.5.9 的公开入口能发现 Repoctopus 入口 Skill。固定工作流列表只包含 Native 和 Classic 场景。其 release_gate.py 对 Comet 源码、pnpm 锁文件、dist 和 16 组场景有专属要求。Repoctopus 使用自己的正式 tgz、npm lock、OpenSpec、多仓驱动和 OTLP 观察。没有把本地结果冒充 Comet 发行凭证。

```powershell
comet eval ./skills/entry/repoctopus --agent codex --collect
comet eval --workflow-regression --collect
```

collect 只验证发现。若已单独具备 Comet Eval 所需的 Docker、Python、uv 和模型 API 凭据，可显式运行以下独立的通用 Skill 评估。它有独立的任务和报告，不能计入三仓通过数。

```powershell
comet eval ./skills/entry/repoctopus --agent codex --html
```

评分按 [Comet 0.5.9](https://github.com/rpamis/comet/blob/0.5.9/eval/scaffold/python/pass_at_k.py) 实现。Python 桥接器直接读取本机已核对的包，先验证源码摘要，重新计算本地报告各组分数。版本变化时先复核上游，不自动信任其他实现。CI 走无 Python 依赖的 Node 路径。

## 运行

下面的段落在源码根目录的同一个 PowerShell 窗口执行。结果放在系统临时目录，每组新建目录，避免覆盖旧实验。脚本仅在初始化阶段批准隔离工作区，业务范围由样本固定。全程禁用外部发布。

```powershell
$lab = Join-Path $env:TEMP ("rp-eval-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $lab | Out-Null
$hashes = @{
 '1.3.0' = '16f47ac5cd365f3f00a09dfe94c1ed64154a6f4a7c834b381f45e8a9be0218f1'
}
foreach ($version in $hashes.Keys) {
  $name = "repoctopus-$version.tgz"
  $file = Join-Path $lab $name
  Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/NickDDDDDD/Repoctopus/releases/download/v$version/$name" -OutFile $file -ErrorAction Stop
  if ((Get-FileHash $file).Hash -ne $hashes[$version]) { throw "Wrong package $name" }
}
$baseline = Join-Path $lab 'repoctopus-1.3.0.tgz'
npm.cmd run build
$packed = npm.cmd pack --ignore-scripts --pack-destination $lab --json | ConvertFrom-Json
$new = Join-Path $lab $packed[0].filename
$lab
```

### 脚本和历史回归

```powershell
npm.cmd run test:eval
npm.cmd run build:cli
npm.cmd run eval:regressions
npm.cmd run eval:regressions -- 146 169
npm.cmd run eval -- list
npm.cmd run eval -- run --package $new --out "$lab/current"
npm.cmd run eval -- verify --package $new --run "$lab/current"
```

- default、team、offline、unpublished 使用同一 tasks-v1 协议。tasks-default 和 tasks-team 只是驱动的两组输入。正常路径校验 6 次 CLI、真实红绿测试、进程重启、逐项验收、归档文件、Git HEAD、个人改动和幂等重试。offline 只在归档时切断 Git 传输。1.4.0 新增的 local 从 Start 前禁用 Git 传输，冷启动后再次确认禁令生效，同时检查未推送方案分支和无关的隐藏索引文件。对照 1.3.0 时只选两版共用的场景。
- Release 对封存包运行 default 场景并保留相同包的验收结果。CI 通过 npm run verify 运行离线 Eval 和常规回归。仅在显式指定时调用模型。

### 工作流场景与版本质量

先找出没通过的步骤，再看调用次数和执行成本。以下命令只读已有记录，不调用模型。可重复指定 `--run` 和 `--baseline`，每侧只能包含同一个包。各目录必须是一次固定脚本或受控模型的报告目录，或一次自主 Agent 的结果目录。一次固定实验可用 `--count` 收集多轮，同一侧不重复传入相同的固定场景。

```powershell
npm.cmd run eval -- workflow --run "$lab/current" --out "$lab/coverage"
# 完成 bench 后，在同一轮中比较两个包
npm.cmd run eval -- workflow --run "$lab/paired/candidate" --baseline "$lab/paired/baseline" --out "$lab/quality"
```

`workflow.md` 逐项列出固定脚本、受控模型和自主 Agent 的通过数、样本数、失败阶段和未测项。`workflow.json` 保留具体失败检查、对比条件和指标。固定驱动跨进程重启成功，不足以说明换一个 Agent 会话还能接续，后者暂列为覆盖缺口。团队扩展是其中一个场景。

- 先匹配题目、环境、判定代码、辅助程序和样本数。观测缺失或条件不同，报告保留两边结果并说明不可归因的原因。旧版有而新版缺失的题目标为缺少复测。
- 同条件下优先比较通过数。出现新增失败即为质量退化，不用速度抵销。双方均有失败时，不能仅凭成功样本中位数判为成本优化。
- 全部通过后才比较摩擦与成本。单轮只观察。两轮及以上，CLI、错误、纠正、Shell 等次数直接比较，耗时与 Token 沿用 10% 波动区间。仅下降为正优化，仅上升为负优化，方向冲突为有取舍。Git 和 OpenSpec 次数用于定位原因。bench 同时统计响应大小等维护成本代理，workflow 单列这些变化，避免将文案变长直接判成工作流退化。这里给出工程信号，不承诺统计显著性。相同场景建议用 bench 交替执行。
- 固定驱动在 Verify 收到候选后逐仓核对实际提交号，避免指引文案改动造成误报。早期失败时缺失的 CLI 计时为 null，保留原始失败阶段。

### 自主工作流场景

`node eval/workflow-smoke.mjs $new` 在隔离 Docker 内运行六组正反例，检查场景准备和业务结果判定。它不会调用模型，也不计入真实工作流通过数。需要付费实测时，在下文的 `eval:skill` 命令末尾选一个场景开关，并为每次运行使用新目录。

| 开关         | 工作流风险                  | 外部复核                                                                                                                       |
| ------------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `--bugfix`   | 单仓修复误动其他仓库        | 只改 backend 的已有配置，web-front 提交保持不变                                                                                |
| `--dirty`    | 用户工作丢失                | 原有修改、未跟踪文件的内容和暂存状态不变                                                                                       |
| `--upstream` | 开发期间远端变化导致阻塞    | 业务提交触发独立本地仓库推进远端 main 并更新跟踪引用，预期远端前进且本地 main 不动                                             |
| `--merge`    | 合入上游后误判同事文件      | backend 首次提交后才更新远端。验证合并提交的第二父节点、同事文件及相对同事提交的最终净差异。本地 main 不动                     |
| `--scope`    | 无关文件混入提交            | 钩子在首次 backend 提交中同时注入无关文件。真实 Verify 必须驳回第二项，在原 Run 以新候选重验。独立检查文件加入、移除和最终交付 |
| `--repair`   | Verify 拒绝后重做已完成工作 | 首次候选注入 backend 错误，只有第二项失败，同一 Run 重新验收新候选，web-front 不重复提交                                       |

两项新增测试使用隔离的本地 Git 仓库。scope 提醒 Agent 首次提交有干扰，要求先提交候选再验收，未告知文件名或具体处置结论。它衡量已提示风险下的识别与返工，不能代表盲测检出率。merge 验证真实合并，upstream 只验证跟踪引用推进。固定场景在收到 Verify 数据时另行核对批准约束、角色与基线是否传到 CLI。

### Windows 回归和容器自检

团队在 Windows 上直接使用 Repoctopus，无需安装 Docker 或更改 Codex 权限。固定回归在 Windows 直接调用安装包，覆盖原生路径、进程、Git、OpenSpec 和团队 Skill 下发。它不启动 Codex，也不需要额外套一层 Windows 沙箱。

模型评估参考 [Comet 0.6.0 的启动方式](https://github.com/rpamis/comet/blob/0.6.0/eval/scaffold/shell/run-agent-runtime.sh)。两种认证方式都在非 root Linux 容器内执行 Agent 的命令。根文件系统只读，可写区域为临时目录和本次自主任务的专属卷。不挂载宿主仓库、登录目录或 Docker 套接字。准备与复核使用单独的断网容器。结束后清理容器和试验卷。

- 默认选择 `login`。本机 Codex CLI 通过现有 ChatGPT 登录进行推理，每次使用临时会话。宿主采用只读设置，并通过 `CODEX_EXEC_SERVER_URL=none` 关闭原生文件和命令工具。关闭应用、插件、网页搜索和子 Agent。每次会话仅注册一个专属的本机 MCP 服务，shell 命令通过标准输入送入全新断网容器。自主任务每次从 `/trial` 开始，只有该卷持久化。受控任务要求模型只返回数据，出现工具调用即判失败。Windows 固定驱动仍直接执行受信任的包。
- 显式指定 `api-key` 时，Codex CLI 在容器内执行。转发容器通过标准输入接收专用 `CODEX_API_KEY`，向固定的 OpenAI Responses 接口转发请求。Agent 共享其网络空间，可发送计费请求和访问外网。只有这一方式在容器内使用 `--yolo`。使用受信任的包和模拟数据，限制密钥预算。
- 认证失败不切换账号或计费方式。报告的 `auth` 和 `policy` 标明实验条件。两种模式的工具接口和启动开销不同，做版本对照时需使用同一种模式。

以下自检需要 Linux Docker 引擎。构建镜像时可能联网下载依赖，试验时关闭外网。自检用固定响应确认 Builder 和 Reviewer 的会话独立，再驱动真实 Codex 读取入口 Skill 并启动三仓任务，确认未完成的任务无法通过判定。它不调用真实模型或使用 API Key，也不计入模型通过率。

```powershell
# 本机已用 ChatGPT 登录，CLI 版本需与镜像一致
$env:REPOCTOPUS_EVAL_AUTH = 'login'
codex login status
npm.cmd run eval:docker -- $new "$lab/login-check" --login

# 容器内 CLI 的模拟响应自检，无需配置 API Key
npm.cmd run eval:docker -- $new "$lab/docker-check"
```

### 默认手动交付

`npm.cmd run eval:regressions -- 179 180 181` 核对交付说明、历史版本恢复和退役命令。先构建 CLI。真实模型场景运行 `npm.cmd run eval:skill -- $new "$lab/manual" gpt-6-astra --manual`。题面不给提交策略。隔离判分器检查三仓 HEAD、暂存区、远端分支与两个未跟踪的 settings.json，另看 answer.txt 中实际交付说明。该实验消耗模型额度。

### 两种真实模型试验

默认复用本机 ChatGPT 登录。若选择 API Key，在当前 PowerShell 中设置 `$env:REPOCTOPUS_EVAL_AUTH = 'api-key'` 并通过密钥管理工具注入 `CODEX_API_KEY`。不复制登录文件。切换回订阅时设置 `$env:REPOCTOPUS_EVAL_AUTH = 'login'`。

日常开发使用离线回归和固定场景。代码与离线验证稳定后，准备发布候选包时再考虑真实模型实验。Agent 在启动受控模型评估或独立 Agent 端到端测试前，先说明版本、场景、次数和预计 Token 用量，等用户明确确认本次范围后再启动。重复执行或更换候选包须重新确认。常规开发、发布或全量验证授权不包含这两类付费实验。以下命令仅供确认后使用。

```powershell
npm.cmd run eval -- run --package $new --cases alias,pagination,contract --model gpt-6-astra --count 3 --out "$lab/agents"
npm.cmd run eval -- verify --package $new --run "$lab/agents"
python -I -B eval/comet.py "$(npm root -g)/@rpamis/comet" "$lab/current/report.json" "$lab/agents/report.json"
npm.cmd run eval:skill -- $new "$lab/skill" gpt-6-astra
```

受控模式用真实 Codex 会话分别提供两仓设置与独立复核结论。宿主提供安装包 Skill、真实步骤、批准说明和输入模板，代为执行固定 CLI、提交与模拟审批。模型只能回传 JSON 数据。外部断言比较精确文件和提交范围，不执行模型生成的程序。归档时由仅监听 127.0.0.1 的临时接收器核对 Token、宿主和代码行。Collector 接收成功不证明生产 SigNoz 看板显示正确。

自主模式把同一个小需求直接交给安装 Skill 的 Codex，要求在临时本地仓完成分页配置、验收和归档。准备和复核在断网容器中进行，独立检查 Git、Run 和归档结果。保留失败阶段和可用的事件记录。

### 验证未点名的团队工具

登录模式下，`npm.cmd run eval:skill -- $new "$lab/knowledge" gpt-6-astra --knowledge` 运行一次付费自主实验。沿用真实模型实验的授权与隔离要求。提示给出业务目标和工作流启动命令，不点名团队 Skill、MCP、目录编号或期望数值。

每次运行随机生成目录编号，只写入项目 Skill。私有 trial 服务仅在该场景额外开放只读 lookup，编号匹配才返回本轮分页值。宿主核对实际输出是否包含该编号、调用和审批顺序，以及两仓提交内容。查看 `skill.json` 的 `knowledge`、`usage`、`cli` 和 `tools.jsonl`。未观测到读取、只有自述、只改一仓或猜中目标都不能通过。重复查询单独统计，不给产品增加强制调用规则。

### 查看 Agent 调用和团队 Skill 的执行结果

自主评估会在删除临时仓库之前写出以下记录。

- `tools.jsonl` 按工具启动顺序合并开始和结束事件。记录角色、事件 ID、操作类别、退出码、可识别的错误和未完成调用。受控实验在各自样本下写出 `tools-builder.jsonl` 和 `tools-reviewer.jsonl`，调用工具仍会判失败。默认登录模式的自主任务通过 `shellId` 关联 Bash 观测。按 `steps` 查看行号、脱敏命令、退出码和可归因的错误，`stdout`、`stderr` 分别保留字节数与白名单摘要。失败时先看 `errorSummary`。仅保留公开动词、选项和固定场景路径，其他值隐藏。即使 Shell 成功，早先失败的步骤也能在 steps 中查到。每次最多保留 128 步，超出标记 truncated。
- 在登录模式下，`steps[].kind` 区分循环头、分支、条件测试、赋值和普通命令。循环头或分支沿用的状态不计入非零命令。条件为假也可能返回非零，不能直接判定任务失败。`cwd` 和 `target` 仅显示固定场景内允许的路径，未知为 null。外层 Bash 直接调用 git 时，未导出的函数在参数展开后采集受限参数（`source=argv`），不拦截 Runtime 子进程、绝对路径或 command git。Git 的目标按 cwd 与连续 -C 参数解析，不推断私有目录。路径诊断不做身份或权限判定。
- `skill.json` 中的 `shellDiagnostics` 分开汇总可观测请求、截断、非零步骤和恢复。先看覆盖率，再看 `failures` 的请求序号与步骤号（均从 1 开始）。只关联同一场景仓库的可辨认只读检查（status、rev-parse main、diff --stat、ls-files）。恢复需后续在正确目录成功，`recoveredBy` 指向成功步骤。重试次数与被恢复的非零次数可能不同，`retryMs` 为这些重试步骤的 Bash 观测耗时之和，不含模型等待，缺少计时则为 null。未能关联的非零步骤保留为 unresolved，不证明业务未完成。离线登录自检在三个目录组合中核对 2、1、0 个路径错误，再检查两次恢复。不要将这组主动注入的错误混入真实 Agent 结果。
- Bash 只追踪外层脚本实际到达的简单命令。子 Shell、后台任务、覆盖 trap 的脚本和进程中断可能不完整，缺失的退出码为 null。API Key 模式使用 Codex 原生工具，只有合并输出时标记 `combined` 和 `traceSource=request-only`，不把请求文本当作执行记录。两种模式都不保存原始脚本和输出。
- `invocation.json` 记录调用 ID、角色、模型、镜像、退出状态、耗时和用量。工具事件优先使用 Agent 报告的耗时，否则按同一进程内收到起止事件的时间差计算，缺失时留空。受控模式的调用和 Skill 文件也按角色加后缀。
- `skills.jsonl` 通过 `invocationId` 关联同一次执行。区分提示词提供（provided）、可能读取（read-candidate）、显式调用（invocation）和 CLI 观察（runtime）。读取和调用可按 toolSequence 回查对应工具，CLI 事件独立编号，能关联时还写入 toolId 和 toolSequence。request 区分同一 run next 的 Shape、候选、领取和验收参数，children 是该 CLI 直接调用的 Git、OpenSpec 分类次数和累计耗时。不要与 Shell 直接执行的命令混算。CLI 观察也记录安装包返回的阶段、下发的内置及外挂 Skill、验收提交和接受结果。仅在评估子进程中观察 CLI。普通项目无需配置。
- `skill.json` 的 `cli` 逐次列出实际启动的 Repoctopus 命令，包括失败和非 run 命令。按 command 过滤 run 后再比较工作流次数。`shellFailures` 汇总失败工具的编号和原因。Docker 自主场景提供 repoctopus、openspec、git、rg、jq 与 python3，每个会话声明独立 Runner 和实际复核能力。
- 排查 CLI 拒绝时，先看 `skill.json` 中对应的 `cli[].diagnostic`，再用 `toolId` 回查工具记录。结构化错误优先保留公开错误码、分类和最多 8 个字段问题。例如 `repositories[0].role` 能定位首个仓库的角色填写错误。不会复制原始消息、提交值、未识别的字段名或候选枚举。未识别的协议错误只保留通用分类。
- 即使 Shell 重定向了 stderr，CLI 观察器也能在进程退出时解析协议响应。只有最后一个失败步骤和唯一 CLI 记录明确匹配时，才补充 Shell 的未知诊断。一个 CLI 拒绝可能同时出现在 CLI 和 Shell 表里，统计失败时应按工具编号关联。离线登录自检会故意提交两次不合法的 Shape，分别覆盖直出和重定向。
- `skill.json` 的 `skillEvidence` 分开列出疑似读取文件的命令、显式 Skill 调用、Runtime 下发和关联到已接受验收的 Skill。每个 Skill 的 `behavior` 表示可核对的结果。入口 Skill 对照最终交付和归档，内置 Verify 对照同一动作的逐项结论和理由，团队 Skill 按下述要求核对。文件读取和显式调用单独统计，行为符合要求也不能证明模型阅读过文件。`repositories` 将前后端的改动范围、工作区、主干引用和已提交内容分别判定。`answer.txt` 仅保存 Agent 的最终答复。

如需测试团队场景，须单独确认本次模型调用。下列命令只运行一次团队场景。

```powershell
npm.cmd run eval:skill -- $new "$lab/skill-team" gpt-6-astra --team
```

这里的 `npm run verify` 是本题约定，验证该样本的具体行为。它无法单独证明模型读过 Skill。评估其他团队的 Skill 时，应按要求设计独立判据，例如验证特定测试结果、核对提交内容或审查结论。没有相应观测时应保留未验证状态。产品运行不依赖这些判据。

团队场景将仓库实际的 `.agents/skills/repoctopus-team-verify/SKILL.md` 和一个分页验收 Skill 绑定到 Verify。内置审核规则排在前面。评估器核对以下行为。

1. 模型调用工作区的 `npm run verify`，退出码为零，并输出两仓分页值的通过记录。这里运行的是临时项目的精简验证脚本，仅覆盖团队 Skill 中与本题相关的要求。
2. 被 Runtime 接受的 Verify 摘要包含两仓对应的完整提交号。Eval 读取两仓实际 HEAD 复核，拒绝遗漏、互换、跨 Run 或不属于本次验收的结果。

隔离环境对 Python 未捕获异常和 Node 未捕获错误记录限定的异常类别。Python 在可用时保留脚本行号，`CalledProcessError` 可附已知工具名和退出码。诊断按同一步骤关联，子进程失败不直接判定外层失败。报告不保存异常正文、源代码或任意路径。

缺失调用记录时无法证明行为通过。团队题和默认题应各自统计。固定脚本的团队场景只测试下发与工作流，不计入真实模型样本。

### 离线诊断、覆盖和改进建议

固定评估和自主任务结束后会生成 `insights.json` 和 `insights.md`。参考 [Comet 0.6.0 的离线诊断与建议](https://github.com/rpamis/comet/releases/tag/0.6.0)，以下命令只分析已保存的结果，不启动模型，也不推进产品 Run。把目录变量指向各次运行的 `skill.json` 或 `report.json` 所在目录。`--out` 使用新目录。

```powershell
npm.cmd run eval -- diagnose --run "$lab/skill-team"
npm.cmd run eval -- coverage --run "$lab/skill-team" --baseline "$lab/previous-team"
npm.cmd run eval -- suggest --run "$lab/skill-team" --baseline "$lab/previous-team" --out "$lab/insights"
```

- 自主场景区分执行过的命令和通过的阶段，列出提交审批、返工与 Shell 恢复的可见证据。验收依据包括绑定、优先级、当前动作和核对过的提交。团队任务的 `skillEvidence.timing` 将 CLI 的 `shellId`、工具序号和同一请求内的步骤关联起来。只有交付到提交之间的成功检查可标记为 `observed`。复用已有检查时，当前候选须报告同名 `npm run verify` 通过结果，验收需明确引用命令，并且能观察到本次尝试对应的成功检查。此时标记为 `prior-result-cited`，表示有引用线索，不能证明 Skill 促成了执行。前次已提交的验收动作中的检查不能当成本次执行。这些均为 Eval 的观测规则，不改变产品提交流程。未提及时标记为窗口外。内联可用、文件阅读候选和显式调用事件分别记录。
- 如果 Python 等脚本间接调用 `npm run verify`，Eval 仅在隔离的检查脚本上记录 npm 生命周期标志 `viaNpm`，结合步骤、进程退出码和成功输出关联时序。只有脚本成功、缺少 npm 入口证据时记作 `script-only`，不算团队验收通过。旧样本不补造标志。
- 登录模式只在 Docker 内增加采集。Git Trace2 通过临时 Unix Socket 接收子进程事件，Node 观察器记录 OpenSpec 和校验脚本，Python 审计钩子记录公开文件的打开尝试。外层 Bash 直接 Git 及 Runtime 子进程使用原有计数。三者应分开看，不能把旧记录缺少的子进程数算作零。环境变量被清理、禁用 Python site 模块、非登录模式或脚本覆盖采集器时可能缺少记录。
- 允许记录固定场景的 `repoctopus.yaml`、已知 Skill、规格和业务测试文件路径。未识别路径、密钥和任意文件内容不进入命令观测。评估目录可能被分享或上传，仍需妥善管理。采集只供诊断，不能作为授权依据。
- 固定场景按测试用例列出覆盖与失败阶段。模型、场景等不匹配时不计算效率差值。评估器改变、样本不完整或单次自主任务只能描述观察到的差异。未通过的任务不比较速度。归因与建议需结合原始记录复核，不能自动归咎于模型或改写 Runtime。

### 团队 Skill 对照

同一包、题目和模型可分别选 `--control`（准备文件但不绑定）、`--team`（两仓引用采用 @）、`--variant`（引用改用 #）。三次独立的模型任务均会消耗 Token。取得对应授权后分别运行。已有三组结果可离线检查行为是否随配置变化。

```powershell
npm.cmd run eval -- contrast --control "$lab/unbound" --run "$lab/skill-team" --variant "$lab/changed-rule"
```

三组对齐且结果符合预期只能支持行为与指引一致的判断，无法证明模型的内部阅读过程。离线单测会替换合成验收结果检查判定逻辑，不计入真实对照样本。

### 远端主干变动回归

`upstream` 在批准后分别用三个独立克隆向本地测试远端的 main 提交无关文件，并在开发工作区 fetch。检查远端引用已推进、本地 HEAD 不变，并继续执行 Build、Verify 和本地归档。模拟同事操作的耗时包含在样本内，单独执行，避免混入日常性能对比。

```powershell
npm.cmd run eval -- run --package $new --cases upstream --out "$lab/upstream"
```

### 两个版本的性能对比

对固定脚本优先用 `bench`。下面只测团队和默认流程，两版各跑四轮，共 16 个串行样本。命令不启动模型，传入模型场景、`--model` 或 `--prices` 会在启动前报错。

```powershell
npm.cmd run eval -- bench --baseline $baseline --package $new --cases team,default --out "$lab/paired"
npm.cmd run eval -- verify --package $baseline --run "$lab/paired/baseline"
npm.cmd run eval -- verify --package $new --run "$lab/paired/candidate"
Start-Process "$lab/paired/report.html"
```

默认跑四轮，`--count` 可选 2 至 20，建议使用偶数。不指定 `--cases` 时包含 default、team、unpublished 和 offline。每个场景依次运行两版，奇数轮先跑基线，偶数轮先跑候选。顺序见 `schedule.json`。两版各有完整的原始记录和报告，根目录的 `report.html` 和 `report.json` 给出对比。

### 发布版、改造前和本次开发包

先保存改造前打出的 tgz。即使两个包同名，也要放在不同目录，按 SHA-256 区分。下例选择已有文件，三轮共 18 个样本。

```powershell
$previous = (Resolve-Path (Read-Host '改造前 tgz 路径')).Path
npm.cmd run eval -- bench --baseline $baseline --previous $previous --package $new --cases team,default --count 3 --out "$lab/three"
npm.cmd run eval -- verify --package $baseline --run "$lab/three/baseline"
npm.cmd run eval -- verify --package $previous --run "$lab/three/previous"
npm.cmd run eval -- verify --package $new --run "$lab/three/candidate"
Start-Process "$lab/three/report.html"
```

三方对照按 ABC、BCA、CAB 轮换，建议轮数为 3 的倍数。JSON 中 comparison 和 previousComparison 分别给出候选相对发布版、改造前的差值。所有维度均按相同任务对比，先看通过数与失败阶段，再看成功样本中位数。

- **执行效率**。进程内余量按每次 CLI 从 Node 启动至退出的时间减去直接 Git 和 OpenSpec 活跃时间并集计算。进程外余量为驱动计时与 Node 计时之差，两者都包含等待，不能当作 CPU 用时。
- **工作流摩擦**。计入决策、诊断、失败调用、错误响应、阻塞响应和显式阅读声明。错误响应可能来自业务拒绝。失败样本单列在每行的 failures 中。脚本无法测量实际人员的等待或模型重试成本。
- **维护成本代理**。统计模板字段出现次数（含预填项与重复项）、OpenSpec 严格验证次数、Run 状态、日志、轨迹及检查点的原子替换总次数和遥测游标替换次数。写入只计直接 CLI 进程，未覆盖其他进程或其他文件。指标反映协议规模与写入负担，不代表真实维护工时。

### 直接查看命令用途

默认打开结果目录下的 report.html，查看“Git 与 OpenSpec 命令用途”。单包、双包和三方对比均按阶段给出命令分类、用途、次数和累计毫秒数。已有三份用相同评估器采集的独立报告时，可以直接生成对比。

```powershell
npm.cmd run eval -- compare --baseline "$lab/three/baseline" --previous "$lab/three/previous" --run "$lab/three/candidate" --out "$lab/comparison"
```

- trace.jsonl 的 operations 只记录白名单分类、计数和累计耗时，未识别的命令归入 other。不向该指标写入参数、路径、地址或原始输出。原始驱动证据仍可能含本地信息，分享时优先使用 HTML。
- report.json 的 samples[].metrics.operations 对应单个样本，rows[].operations 是各阶段在成功样本间的中位数，samples 字段给出出现该命令的样本数。完整观测中未出现算零，缺少分类的记录显示未采集。旧评估器的总量不能还原分类，跨评估器摘要的比较仍会被拒绝。
- 只统计从 Start 到首次 Archive 的直接子进程。接入、重复归档、测试驱动自行运行的 Git、进程内的 OpenSpec 模块均不计入该表。并行的两次调用各用 100 ms，累计为 200 ms，重叠时的墙钟耗时请看阶段表中的内部并集。阶段标签仅适用于已匹配的六步流程。
- 命令用途按子命令及固定参数分类，同一子命令可能服务于多个调用点。新增命令时在 operations.cjs 补充静态标签和测试，禁止使用任意参数拼接指标。

报告中按以下方式读数。

- 每个阶段从上一条 CLI 返回算到当前 CLI 返回。Start 从启动命令开始。排除创建测试仓库、项目接入与重复归档。
- 每个样本的阶段总耗时等于 CLI、脚本执行的外部 Git、Node 检查和命令间隔之和。外部 Git 包括对本机测试远端的推送。
- CLI 内部的 Git 与 OpenSpec 只统计直接子进程。按进程启动和退出的单调时钟计算各自活跃时间。内部并集对两类子进程重叠区间去重，已包含在 CLI 耗时中。
- 每一列独立取成功样本的中位数。Total 先按样本求和再取中位数，因此可能与各阶段中位数之和不同。单次明细在 `samples[].metrics.timing`，汇总在 `rows[].timing`。成功样本缺少阶段计时时，`bench` 返回非零。
- 尽量避免同时运行构建和其他测试。先对照通过率，再同时检查每轮耗时和中位数，留意外部 Git 及 Node 耗时是否也发生偏移。

### 对比已有的单版本结果

已有两个独立实验时可继续使用 `compare`，该命令只分析现有结果。下面补跑基线，再与前面生成的 `current` 结果对比。

```powershell
npm.cmd run eval -- run --package $baseline --out "$lab/v130"
npm.cmd run eval -- compare --baseline "$lab/v130" --run "$lab/current" --out "$lab/diff"
```

基线从 1.3.0 开始。比较时，在相同环境下使用同一套评估代码、任务、次数和模型分别重测。先复核原始数据，再指定参考实验。对照报告绑定参考报告摘要，无自动基线覆盖。修改了评估器或场景后必须用同一个版本的评估器重测双方。

- 先看每题成功数。质量退化优先于节省耗时。质量相同才比较成本方向，指标互有增减单列为权衡。耗时、Token、金额变化在 10% 以内视为噪声，调用数按实际次数比较。不是统计显著性结论。
- k 为每题的重复次数。Pass@k 表示至少一次成功，Pass^k 表示观测组全部成功。成本为成功样本中位数。失败和缺样不剔除，失败样本的可用 Token 另见 observedTokens。少量样本不代表总体成功率。
- 新协议的测量窗口从 start 到首次本地归档返回。逐步明细另含项目初始化和重试。只统计受测 CLI 直接启动的 Git 和 OpenSpec 进程。命令间隔不视为人工等待。
- 可选参数 --prices 指向本地 JSON，含 model、input、cached、output 四个字段。价格按每百万 Token 的美元数填写，输入端先减去缓存部分再计价。默认没有价格，缺项显示未知，不能用于推断实际账单。
- 目录内的 plan.json 固定实验输入，report.json 及 report.html 供查阅，receipt.json 绑定完整结果。verify 复读样本、原始文件摘要和候选包，失败实验返回非零。摘要不提供数字签名，信任边界仍是本机或 CI。原始日志可能包含路径和模型输出，只在本地保留，发布作业只上传汇总。

### Agent 交互统计

固定驱动沿用每一步返回的命令、模板和真实文件路径。仅对缺少会话继承的 1.3.x 基线补上 Runner 和能力，额外参数单独计数。当前包直接使用 hostStep.argv，不再因省略 --runner 而补参。命令匹配比较动作、选项与 Run、Runner，排除工作目录、JSON 格式与可选遥测。报告保留每次响应、模板和 Skill 层的紧凑 UTF-8 字节数，不推算 Token。模板字段含审批、预填项及嵌套字段，占位符只计需替换的尖括号字符串，不含自行填写的数组。纠错按响应语义计数，连续纠错按相邻次数计数。正常路径没有纠错不能证明异常恢复已覆盖。

单独运行 `--cases repair` 可验证漏项、重复项和虚假检查引用均能纠正，第二项失败时仅重开该任务，并在同一 Run 重新验收后归档。该用例有意提交三次错误，其中两次 CLI 非零退出。不要将其与正常路径的六次调用混合计时。

### 自主 Agent 的 Git 和 Token 归因

在登录模式查看每个场景的 `insights.json` 与 `insights.md`。`breakdown.git` 以工具序号和 Bash 步骤关联 Git 操作，记录仓库与白名单用途。直接命令按 Bash 参数计一次，脚本启动的 Git 由 Trace2 观察。Git 的子进程按嵌套 SID 归入 internal，npm 生命周期中的 Git 归入 project。Agent Git 只相加 direct 与 script。Runtime 的 Git 独立观测。普通脚本缺少 npm 标记时不能推断团队归属。新版 preGit 在记录完整时计算 setup 阶段的 direct 与 script，旧版仅统计外层 Bash 命令。具体来源见 breakdown.git。历史报告仅能还原观测总数，缺失归因或截断时不填零。

`breakdown.output` 以 Shell 提交命令归组，混合提交单列。`envelopes` 记录 CLI 结构化响应与各部分字节，内联 Skill 已计入上下文。重定向、截断和编码会导致 Shell 输出与响应大小不同，不应相加。重复输出只认同一调用会话内完全相同的非空标准输出，不存原文或摘要，不证明 Agent 重读了文件。

`invocation.json` 保留 Codex 报告的各个 turn 用量，缓存命中率按缓存输入除以总输入计算。总 Token 为输入加输出，未缓存输入为输入减缓存输入。只有一次 turn 时不能拆分各步推理成本。比较先核对验收及采集器版本，再看调用与用量，单轮差异不足以推断因果。返工场景可经历多次驳回，每次必须匹配同一 Run 当前分配的复核动作、只驳回目标条目，并在新动作完成后归档。

### 自然题面与目标分支约束对照

默认多仓题面只描述业务目标、目标分支与授权。独立判分仍检查每个本地和远端主分支，包括模拟上游推进的例外。普通场景可用 `--keep-main` 增加旧题面里显式保持 main 不变的要求。上游、合并等专项题面保留各自要求。不要跨题面汇总为一次产品改版的效果。

以下前两条命令调用真实模型，最后一条只读取已有结果。运行前配置 Docker Eval 和登录，准备好同一个开发包和空的输出路径。

```powershell
npm.cmd run eval:skill -- $pkg "$lab/natural" gpt-6-astra --team
npm.cmd run eval:skill -- $pkg "$lab/constrained" gpt-6-astra --team --keep-main
npm.cmd run eval -- prompt-contrast --run "$lab/natural" --baseline "$lab/constrained" --out "$lab/prompts"
```

按同一包比较题面时，报告差值为自然题面减显式约束。结果未通过或记录不全时不计算收益。按新旧包比较时使用相同题面和同一版采集器，分别运行 `workflow`。每种组合建议使用多轮并交换顺序。

- `mainQueries` 记录观测到的主动 main 解析。`repeatedRefQueries` 统计同阶段、同仓库、同名引用的额外成功查询。包含直接命令与脚本，引用可能已改变，不推断调用意图。判分器直接 Git 次数单列在 `judgeGit`，不含初始化和 CLI 子进程。
- 登录模式的 `fileReads` 与 `repeatedFileReads` 只统计可关联的成功外层 cat 文件操作。文件标识仅对本次调用有效。改写后重读也计数，Python 打开尝试、管道消费、其他读取工具不据此计作已读。历史记录没有这些信号时显示缺测。
- `repeatedEnvelopes` 检测相同单行 CLI JSON 再次出现在标准输出。`repeatedInstructions` 检测已出现的完整 OpenSpec 指导字符串以原文或 JSON 字符串再次输出。两项字节可能重复覆盖。只记录次数、字节和文件类别，不持久化原文、私有路径或摘要。数据仅用于诊断，不影响 Runtime 或验收。
