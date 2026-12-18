# 短生命周期自举

Repoctopus 使用自己的 Project composition 执行开发、Archive 发布和一致性检查。没有常驻 Runner、Webhook、Inbox、Lease 或后台轮询；每个命令装配同一套受保护 Service/Contributor，完成后通过 Cordis 生命周期释放资源。

## 新 Run

[统一流程](task-flow.md)采用 Shape、Build、Verify 和 Archive。先在 OpenSpec 中说明目标、改法和验收，经一次 Shape 授权后交付实际提交与检查。只有交付得到授权时，才能执行发布。

先公开 Change 分支，再启动 Run。按[任务流程](task-flow.md)提交 Shape、候选和验收结果。Archive 仅在本地归档，Git 交付需要另行授权。已有的历史交付可以使用 change reconcile 做只读核对。

## 1. 准备共享配置

从[完整项目配置示例](examples/repoctopus.yaml)开始，至少确认：

- `repositories` 使用稳定逻辑 ID，路径都相对 Workspace；
- `workspace.repositoryId` 指向保存 OpenSpec change 和归档分支 的仓库；
- `skillProviders` 与 `specificationProvider` 是团队准入的插件；
- [全局、阶段与工作配置](skills.md#全局阶段与工作配置)可按范围追加 Skill 和声明宿主 MCP 工具，连接和凭据由宿主管理；
- `lifecycle.skillBindings` 只引用项目 Provider 中受评审的逻辑 Skill，并只使用允许的 guidance/replacement slot；
- `specificationProvider.store` 声明唯一 OpenSpec Store identity；
- `delivery.publication` 声明 Git 远端及可选归档分支前缀；
- Evidence profile 覆盖所有需要验证的业务仓。

`repoctopus.yaml` 可以提交 Git。不要把凭据值写进配置、日志或规格。旧 `platformEvents` 与 `postMerge` 字段不再使用。

## 2. 检查 Git 访问

用 Git 的凭据管理器配置各仓远端访问。在每个仓用 `git ls-remote --heads origin` 确认能读取远端分支，并另行确认有权限推送计划内分支。新 Run 的 Archive 不需要 GitHub Token。只有核对历史 MR 时才可能需要托管平台凭据。

## 3. 运行与恢复

### 多仓验收默认：隔离安装包

多仓验收使用实际候选安装包。在源码根目录构建并安装到隔离目录，再把 CLI 指向已接入的验收 Workspace。先在该 Workspace 准备真实验收需求及已推送的 Change 分支。[启动条件](project-onboarding.md#启动和恢复-change)

```powershell
$packageDirectory = Join-Path ([IO.Path]::GetTempPath()) ('repoctopus-pack-' + [guid]::NewGuid())
$consumerDirectory = Join-Path ([IO.Path]::GetTempPath()) ('repoctopus-consumer-' + [guid]::NewGuid())
$workspace = Read-Host '已接入的验收 Workspace 路径'
$changeId = Read-Host '本轮验收的 Change ID'
$target = Read-Host '验收目标分支'
New-Item -ItemType Directory -Path $packageDirectory, $consumerDirectory | Out-Null

npm run build
$package = npm pack --json --pack-destination $packageDirectory | ConvertFrom-Json
$tarball = Join-Path $packageDirectory $package[0].filename
npm install --ignore-scripts --omit=dev --prefix $consumerDirectory $tarball
node (Join-Path $consumerDirectory 'node_modules/repoctopus/bin/repoctopus.js') run start --workspace $workspace --change $changeId --target $target --json
```

首次 checkout、`node_modules` 缺失或 `package-lock.json` 更新时，先执行 `npm ci`；依赖未变化时不要求每次验收都重复安装。验收结束后可以删除这两个唯一命名的临时目录。仓库的 `npm run test:package-e2e` 会自动执行同样的打包、隔离安装和公共 `bin` 边界检查，但不能替代针对真实多仓拓扑的生命周期验收。

### 诊断例外：直接运行源码

只有在诊断尚未打包的源码改动时才直接运行源码 checkout。每次切换、拉取或合入源码后，都必须从当前 checkout 重新构建并先执行 freshness preflight：

```powershell
npm ci
npm run build
node scripts/build.mjs --check
$workspace = Read-Host '已接入的验收 Workspace 路径'
$runId = Read-Host '原 Run ID'
node bin/repoctopus.js run status --workspace $workspace --run $runId --json
node bin/repoctopus.js run resume --workspace $workspace --run $runId --json
```

`npm ci` 仍只在依赖需要恢复时执行；后两个构建命令则不能因为 `dist/` 已存在而省略。缺失 `dist/` 表示源码 CLI 尚未构建；历史 `dist/` 即使仍能启动，也可能属于旧提交，不能作为验证证据。CLI launcher 不会隐式重建源码。

仓库内的 `Continuous integration / verify` 会在 pull request、`main` push 和人工触发时，从干净 checkout 执行 `npm ci` 与 `npm run verify`。这份检查状态不等于服务端已经启用合入保护；如果团队要求失败时阻止合入，仓库管理员还必须在 GitHub 规则中把该稳定检查配置为 required check，并单独验证平台配置。

`run start` 在创建新 Run 前执行一次有界 consistency reconcile。平台暂时不可用只产生警告，不阻断新任务；命令不会启动 listener 或 Timer。

启动或恢复 Run 后，CLI 默认在本地浏览器打开只读看板。手动查看时执行 `node bin/repoctopus.js dashboard`，详见[本地浏览器看板](desktop-dashboard.md)。

## 4. 数据边界

| 数据                                         | 权威位置                       | 运维要求                                |
| -------------------------------------------- | ------------------------------ | --------------------------------------- |
| 团队配置和 Provider 选择                     | `repoctopus.yaml`              | 进入 Git，只引用 Credential 名称        |
| 本机覆盖                                     | `.repoctopus/local.yaml`       | 不提交，不得扩大共享权限                |
| Run、Trajectory、Evidence、Action、Delivery  | `.repoctopus/`                 | 受限权限、备份和保留策略                |
| Publication Receipt 与一致性审查             | `.repoctopus/` 对应领域 Store  | 不手工编辑；通过命令恢复                |
| Host Hook、rules、Skill 与 Agent instruction | 原 Host 约定路径               | 保持原位；由输入策略登记并绑定 Evidence |
| OpenSpec change 与主规格                     | Workspace Repository           | 由 Specification Provider 关闭和归档    |
| Token                                        | Credential Provider / 进程环境 | 不落配置、digest、持久状态或 OTel       |

删除 `.repoctopus/` 会丢失本机恢复和幂等事实，不能作为重试手段。全新 clone 不会凭空重建未同步的本地历史；团队应通过受控备份、共享工作目录或后续显式迁移保存仍需恢复的状态。

Host 文件不需要在 Verify 或 Archive 前临时移出 Workspace。已登记的未跟踪 Host 输入会进入
独立 control-plane fingerprint；未知文件仍按产品 dirty 输入处理，已跟踪的团队 Agent
instructions/Skills 仍是产品输入。若 Host 内容在 Evidence 后变化，应重新运行验证，而不是
修改 `.gitignore`、清空状态或绕过 Archive 重验。

## 5. 上游关系

- Cordis / Loader 是唯一应用 Runtime 和插件生命周期内核。
- DSH 提供固定版本 Skill Registry；其 Agent、Session、Workspace 和 Webhook Runtime 不进入产品运行时。
- Comet 提供 Engine、Guardrail、Evidence、Journal、Checkpoint、恢复和 Receipt 的设计/源码证据；Repoctopus 采用其短生命周期 Change 思想并扩展多仓 Publication Receipt。
- OpenSpec 是当前可替换的 Specification Provider。
- Matt Skills 只提供方法能力，不建立第二套规格或任务权威。

机器固定基线见 `third_party/upstream-baselines.json`。`npm run check:upstream` 联网检查上游漂移但不自动升级；移动基线必须重新执行采用审计、来源摘要和完整验证。

后续阅读：[交付治理](delivery.md)、[状态与恢复](runtime-state.md)、[插件内核架构](architecture.md)、[启动本地看板](desktop-activation.md)、[OpenTelemetry 与本地看板](telemetry.md)。
