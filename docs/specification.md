# Specification Provider

Repoctopus 通过唯一的 Cordis `specification` Service 读取、校验和关闭规格变更。Workflow 使用稳定领域契约，不读取 `openspec/` 路径，也不解析 OpenSpec CLI 输出。当前内置 Provider 使用 OpenSpec `2.4.1`。

## Workspace、Store 与实现仓

- **Workspace** 是团队使用 Repoctopus 的入口，保存 `repoctopus.yaml`、Change 产物和工作流文档，团队也在这里发起最终 Change MR。单仓项目以业务仓作为 Workspace。多仓项目使用与业务仓同级的独立 Git 仓库作为 Workspace。
- **OpenSpec Store** 是 Workspace 中规格树的逻辑身份，不要求再建立第二个 Git 仓。`store: team-platform` 这类 ID 由团队自定义，但必须是 lowercase kebab-case。
- **实现仓** 保存产品代码并交付业务分支。它们的 `openspec/config.yaml` 只是可选 pointer，方便人在该目录直接运行 OpenSpec；Repoctopus Runtime 始终使用 Workspace 配置中的显式 Store identity，不依赖 pointer 猜测权威根。

Store registration 是每台机器的本地登记，不随 Git clone 同步。首次接入先判断 Workspace 是否已有健康 OpenSpec Root：缺失时由 `project review` 通过固定 OpenSpec `init` 创建最小根并重新验证；健康后才通过 `store register` 幂等登记当前 checkout。已有部分根、metadata 冲突或相同 Store ID 指向另一 checkout 时接入会阻断，不会自动覆盖。每位团队成员、CI 节点和开发机都要各自登记，并用下面的只读命令核对路径：

```powershell
$storeId = Read-Host 'repoctopus.yaml 中的团队 Store ID'
npx.cmd --yes --package=@fission-ai/openspec@2.4.1 openspec store list --json
npx.cmd --yes --package=@fission-ai/openspec@2.4.1 openspec context --store $storeId --json
npx.cmd --yes --package=@fission-ai/openspec@2.4.1 openspec doctor --store $storeId --json
```

### 注销本机 Store 登记

先停止使用该 Workspace 的 CLI 和 本地看板。OpenSpec 2.4.1 优先使用当前目录所属的同名 checkout。核对 `store list` 登记路径与 `context` 实际路径均指向准备注销的 checkout，再在同一终端运行下面的命令。

```powershell
npx.cmd --yes --package=@fission-ai/openspec@2.4.1 openspec store unregister $storeId --json
```

`unregister` 只移除本机登记，保留 checkout 和规格文件。`store remove` 会删除 Store 目录。需要删除或调整业务仓的 pointer 时，单独走 Git 评审。

## 规划产物与决策记录

所有新 Change 使用 OpenSpec 自带的 `spec-driven`。提案说明动机和影响，规格增量记录行为，设计列出改法和取舍，任务描述可验证的工作。修复和功能使用同一个入口。用户只需在 Shape 审阅一次。

首次创建用 `repoctopus spec create --change <id> --json` 或 `specification.createChange({ changeId })`。已有 Change 使用同一套四类工件校验。也可用 `localPreset` 指定已链接、Schema 匹配的本地 Preset。`lifecycleActions(changeId, hook)` 按需读取项目和所选 Preset 的指令，包含 `auto` 在内的指令均不产生必检结果。

Provider 把工件规范化为 `ready | skipped | missing`。`ready` 需要官方输出路径和内容摘要。`skipped` 只接受 OpenSpec 官方 status 明确声明的 Delta Specs，仍占四类工件中的一个位置。`missing` 不能满足规划条件。OpenSpec `issues[].level` 大小写无关地映射为 `info | warning | error`。未知级别或 `valid=true` 同时包含 error 时校验失败。

普通设计决定、实施约束和偏差写入当前 change 的 `design.md`，测试结果进入 Evidence 和正式验证报告。需要长期约束多个组件、难以回退或影响公共契约、持久数据、安全及团队边界的架构变更，应为该工作单独建立一个普通 change；这不是特殊的 change 类型。该 change 的 Design 记录背景、备选方案、取舍、迁移与回退方式，并通过正常评审确认。纯内部架构调整没有改变可观察行为时，OpenSpec change 使用 `skip_specs: true`，不虚构 delta spec；行为契约改变时才同时更新 delta specs。归档后的 change 保留决策历史，`docs/architecture.md` 只描述当前架构，不再维护独立 ADR 或实施日志权威。

## 检查与校验变更

在 Workspace 根目录运行。将命令中带尖括号的值替换成实际标识，保留 PowerShell 引号。

```powershell
repoctopus.cmd spec inspect --workspace . --change '<change-id>' --json
repoctopus.cmd spec validate --workspace . --change '<change-id>' --json
```

`spec inspect` 返回规范化的 change 身份、规划产物状态、受影响能力和语义摘要。结果不暴露 Provider 的绝对路径。

Shape 与旧版的 Open、Design gate 不直接拼接 `inspect`、目录或 CLI 输出，而只消费版本化 `SpecificationPlanningManifest`。该契约由 Provider 映射 change、Specification Root、Provider/schema identity、Proposal、Delta Specs、Design、Tasks、会影响 Provider 行为的 Change-local 元数据与受影响能力，并计算稳定 `semanticDigest`；OpenSpec 的文件路径和命令结果不会进入 Engine 或持久 Run。Provider contract test 会验证四类工件完整、元数据语义变化会改变摘要、摘要可重算且序列化结果不泄露 checkout 路径。

`spec validate` 始终执行严格校验。传入 `--run <run-id>` 时，CLI 核对当前 Workspace、Run 和 Change 的归属，并返回本次严格校验的结果。Runtime 在接受 Shape 或旧版的 Open、Design 时记录该阶段的有效规格证据。恢复时继续核对已绑定的 Provider 身份和版本。

## 公开 Change 分支与规划批准

新 Run 先将规划文件提交并在授权范围内推送到 Workspace Change 分支。编号任务中直接写明可验证的结果。用 `run next --run <id> --shape-file <file> --auto --json` 获取当前 Shape 决定。获批后直接按任务实施并提交 [候选与检查](task-flow.md)，无需构造计划或工作包。

## 把规格校验加入 Evidence

在 `repoctopus.yaml` 的 Evidence Profile 中加入 `specification` 节点：

```yaml
profiles:
  - id: verify
    nodes:
      - id: specification
        type: specification
        repository: workspace
        changeId: example-change
        strict: true
      - id: tests
        type: command
        repository: workspace
        dependsOn: [specification]
        executable: npm
        args: [test]
```

Specification 节点直接调用当前 Provider。验证失败会生成 `verified` Evidence Receipt，并阻断依赖节点；调用方不能用自述成功替代该 Receipt。

## 本地关闭与交付

新 Run 在本地归档并保留结果，独立的 Git 操作遵循[交付指南](delivery.md)。

## 替换 Provider

一个 project composition 必须恰好提供一个 `specification` Service。零个 Provider 会触发缺少服务诊断；两个 Provider 会触发权威冲突。兼容 Provider 必须实现 `inspect`、`validate`、`evidenceProjection`、`closureExecutionStarted`、`prepareClosure` 和 `close`，并返回 `repoctopus.specification/v1alpha1` 类型。

OpenSpec 是首个内置 Provider，不是 Workflow 写死的规格体系。Provider 可以使用不同的规格工具，并把自己的产物规范化为稳定领域契约；专有目录、文件名和 CLI 输出不得成为 Workflow 分支条件。更换 Provider 只影响新 Run，已有 Run 保留原 Provider 快照；如果新 Provider 无法兼容旧快照，Runtime 必须停止并进入迁移诊断。

## 权威资料冲突

规格、设计图、接口契约或其他权威资料出现实质冲突时，Repoctopus 生成 `requirements-conflict` Human Decision。请求列出冲突来源和受影响步骤，不提供默认选择。

用户选择后还必须提供已经同步权威资料的摘要。没有该摘要，受影响步骤保持暂停。这条规则防止 Agent 仅选择设计图或规格后继续实现，却把冲突留给后续 Agent。
