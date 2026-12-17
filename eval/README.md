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
 '1.2.0' = '0ee89b0a6759fac891c829c49932db29e2490fae0d22ddadeeb60618bc7db292'
}
foreach ($version in $hashes.Keys) {
  $name = "repoctopus-$version.tgz"
  $file = Join-Path $lab $name
  Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/NickDDDDDD/Repoctopus/releases/download/v$version/$name" -OutFile $file -ErrorAction Stop
  if ((Get-FileHash $file).Hash -ne $hashes[$version]) { throw "Wrong package $name" }
}
$new = Join-Path $lab 'repoctopus-1.3.0.tgz'
$old = Join-Path $lab 'repoctopus-1.2.0.tgz'
$lab
```

### 脚本和历史回归

```powershell
npm.cmd run test:eval
npm.cmd run build:cli
npm.cmd run eval:regressions
npm.cmd run eval:regressions -- 105 168
npm.cmd run eval -- list
npm.cmd run eval -- run --package $new --out "$lab/current"
npm.cmd run eval -- verify --package $new --run "$lab/current"
npm.cmd run eval -- run --package $new --legacy $old --cases submitted,verify,end,archive --out "$lab/recovery"
npm.cmd run eval -- verify --package $new --legacy $old --run "$lab/recovery"
```

- default、team、offline、unpublished 使用同一 tasks-v1 协议。tasks-hotfix 和 tasks-full 只是驱动的两组输入。正常路径校验 6 次 CLI、真实红绿测试、进程重启、逐项验收、归档文件、Git HEAD、个人改动和幂等重试。offline 只在归档时切断 Git 传输。
- submitted 验证首包结算一次后手动停止，end 验证阻塞后手动停止，两者的目标为 manually_ended。verify 和 archive 要求恢复后完成。Issue 映射仅表示相应的故障机制，无法重建用户未提供的私人状态。
- GitHub 发布在同一份封存包上先跑 default，再跑旧发布与恢复验收。两者都须通过。PR CI 跑评估器反例与历史用例，不默认调用模型。

### 两种真实模型试验

```powershell
npm.cmd run eval -- run --package $new --cases alias,pagination,contract --model gpt-6-astra --count 3 --out "$lab/agents"
npm.cmd run eval -- verify --package $new --run "$lab/agents"
python -I -B eval/comet.py "$(npm root -g)/@rpamis/comet" "$lab/current/report.json" "$lab/agents/report.json"
npm.cmd run eval:skill -- $new "$lab/skill" gpt-6-astra
```

受控模式用真实 Codex 会话分别提供两仓设置与独立复核结论。宿主提供安装包 Skill、真实步骤、批准说明和输入模板，代为执行固定 CLI、提交与模拟审批。模型只能回传 JSON 数据。外部断言比较精确文件和提交范围，不执行模型生成的程序。归档时由仅监听 127.0.0.1 的临时接收器核对 Token、宿主和代码行。Collector 接收成功不证明生产 SigNoz 看板显示正确。

自主模式把同一个小需求直接交给安装 Skill 的 Codex，要求在临时本地仓完成分页配置、验收和归档。只使用 workspace-write 沙箱，独立读取 Git、Run 和归档结果。账号或沙箱阻塞时保留失败结果，不降级成脚本通过。此模式的 skill.json 和 answer.txt 单独报告。

### 判断一次优化是否有效

```powershell
npm.cmd run eval -- run --package $old --cases legacy --out "$lab/v120"
npm.cmd run eval -- run --package $new --cases legacy --out "$lab/v130"
npm.cmd run eval -- compare --baseline "$lab/v120" --run "$lab/v130" --out "$lab/diff"
```

旧包没有 tasks-v1，跨 1.2.0 和 1.3.0 只能对照共同的旧协议。以后比较两个支持新流程的版本时，在相同环境下使用同一套评估代码、任务、次数和模型分别重测。先复核原始数据，再指定参考实验。对照报告绑定参考报告摘要，无自动基线覆盖。修改了评估器或场景后必须用同一个版本的评估器重测双方。

- 先看每题成功数。质量退化优先于节省耗时。质量相同才比较成本方向，指标互有增减单列为权衡。耗时、Token、金额变化在 10% 以内视为噪声，调用数按实际次数比较。不是统计显著性结论。
- k 为每题的重复次数。Pass@k 表示至少一次成功，Pass^k 表示观测组全部成功。成本为成功样本中位数。失败和缺样不剔除，失败样本的可用 Token 另见 observedTokens。少量样本不代表总体成功率。
- 新协议的测量窗口从 start 到首次本地归档返回。逐步明细另含项目初始化和重试。只统计受测 CLI 直接启动的 Git 和 OpenSpec 进程。旧协议全程另含发布、冷启动、故障注入和重复操作，不跨终点比较。命令间隔不视为人工等待。
- 可选参数 --prices 指向本地 JSON，含 model、input、cached、output 四个字段。价格按每百万 Token 的美元数填写，输入端先减去缓存部分再计价。默认没有价格，缺项显示未知，不能用于推断实际账单。
- 目录内的 plan.json 固定实验输入，report.json 及 report.html 供查阅，receipt.json 绑定完整结果。verify 复读样本、原始文件摘要和候选包，失败实验返回非零。摘要不提供数字签名，信任边界仍是本机或 CI。原始日志可能包含路径和模型输出，只在本地保留，发布作业只上传汇总。
