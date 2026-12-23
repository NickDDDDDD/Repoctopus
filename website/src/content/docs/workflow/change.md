---
title: 完成一次 Change
description: 向 Agent 提交需求，确认工作目录，审阅范围、方案、验收结果和交付清单。
---

一次要交付的需求就是一个 **Change**。在团队的 Workspace 打开 Agent，选择 `repoctopus`。如果这项需求已经启动过，先[找回原来的进度](../recover/)。

看板按个人偏好打开。只想在需要时查看，可以执行 `repoctopus preferences --dashboard off`，之后在工作区运行 `repoctopus dashboard`。[查看或恢复自动打开设置](../../team/dashboard/#个人自动打开偏好)

## 把需求说到可以验收

可以附上需求文档或工单，也可以先发这段话，再回答 Agent 的问题。

```text
请用 repoctopus 帮我开始一项需求。先了解我要实现的结果、范围和验收条件，结合当前项目核对涉及的仓库和目标分支。不清楚的地方请问我。检查有没有同一需求正在进行，避免重复启动。需要审批时展示当前材料，等我决定。
```

告诉 Agent 哪些行为必须改变、哪些要保持原样、怎样算完成。启动后记下本次执行的 **Run ID**，换会话时可用它继续。

## 选择工作区隔离

先核对 Agent 列出的实际目录、分支和未提交改动。已有改动归属不清时，先查清再切换分支。[只读预览工作目录](../../reference/cli/#启动前)

| 你的安排                             | 选择                               |
| ------------------------------------ | ---------------------------------- |
| 沿用专用分支，已有改动与本次任务无关 | `current`，继续使用当前目录和分支  |
| 在同一目录一次做一项需求             | `branch`，切换到新分支             |
| 同时做多项需求                       | `worktree`，为这次工作单独准备目录 |

<details>
<summary>命令行 · 准备工作树和启动任务</summary>

仅在选择 `worktree` 且需要新建受管目录时，在主 Workspace 运行。支持单仓和使用同级相对路径的多仓项目。已有工作树时跳过此步。

```powershell
$changeId = Read-Host '本次 Change ID'
$target = Read-Host '目标分支'
repoctopus.cmd worktree prepare --change $changeId --target $target --json
```

如果各仓分支有不同的命名要求，用下面这段替代上面的准备命令。示例里的 `api` 和 `web` 要换成 `repoctopus.yaml` 中的仓库 ID。未列出的仓库沿用 `--branch`。新分支的起点由 `--target` 指定，与启动时保持一致。默认先找本地缓存的远端跟踪分支，再找同名本地分支。需要远端最新提交时加 `--fetch`。各仓起点不同时用 `--bases-file bases.json` 覆盖，例如 `{"api":"release","web":"main"}`。只有明确要沿用当前检出时才用 `--base HEAD` 替代目标。任一基线找不到时不会创建工作树。已有 `feature` 分支时，Git 无法再创建 `feature/BE-175`，可改用 `feature-BE-175`。

```powershell
$changeId = Read-Host '本次 Change ID'
$target = Read-Host '目标分支'
$file = New-TemporaryFile
try {
  @{ api = 'feature-BE-175'; web = 'feature-FE-175' } | ConvertTo-Json | Set-Content -LiteralPath $file.FullName -Encoding utf8
  repoctopus.cmd worktree prepare --change $changeId --target $target --branch "plan/$changeId" --branches-file $file.FullName --json
} finally {
  Remove-Item -LiteralPath $file.FullName
}
```

核对每个仓库返回的 `base.ref` 和 `base.oid`。记下返回的 Workspace 路径，在对应目录确认各仓已位于本次任务的开发分支。启动前无需推送。确认没有同名任务后，执行一次以下命令。

```powershell
$changeId = Read-Host '本次 Change ID'
$target = Read-Host '目标分支'
$isolation = Read-Host '隔离方式（current、branch 或 worktree）'
repoctopus.cmd run start --change $changeId --target $target --isolation $isolation --auto --json
```

</details>

## 在关键节点审阅

每次审批都对应当前请求。没看到材料时，先[找回待审内容](../recover/#等待你确认)。需要修改时，先让 Agent 用原请求提交 `revise`，再修改文档并重新提交 Shape。若已提前修改，可保留改动，[重新送审](../recover/#等待你确认)。

### Shape · 一次确认需求、验收与授权

新任务按 Shape → Build ⇄ Verify → Archive 推进。修复和功能统一审阅下面四类材料，连同实际工作目录、各仓的实施、规格或只读角色、团队检查方法及独立复核要求一起确认。

| 材料                   | 你要核对的内容                       |
| ---------------------- | ------------------------------------ |
| `proposal.md` 提案     | 目标、涉及的仓库和明确排除的工作     |
| `specs/…/spec.md` 规格 | 预期行为、边界条件和验收标准         |
| `design.md` 方案       | 各仓职责、依赖和主要风险             |
| `tasks.md` 任务        | 每项需求是否都有对应的实现与验证任务 |

#### 确认怎么做和怎么验

```text
请列出实现方案和授权范围，说明各仓的实施顺序和风险。逐条对照验收条件，告诉我用什么检查、能发现哪种错误、还有哪些遗漏。说明推荐的执行和测试方式，等我审阅。
```

核对[执行策略](#看懂执行策略)后批准方案，Agent 随即进入实施。多个仓库可以使用不同的开发分支。

<span id="build--让-agent-实施"></span>

### Build · 跟踪实现

Agent 在获准的仓库里实施，交回修改摘要和检查结果。规划和代码可以留在工作区。验收者结合各仓基线检查已提交、暂存、未暂存和新增的文件。你可以在[看板](../../team/dashboard/)查看已完成的工作。需要你决定时，回到对应会话查看请求。

<span id="verify--看验收结果"></span>

### Verify · 核对验收结果

```text
请把这次 Run 的每条验收条件与实际检查结果、证据位置对应起来，单列失败、未执行和缺少依据的项目。配置了团队检查方法时，逐项列出执行记录。
```

检查结果是否覆盖约定的行为。缺少依据时要求补充，检查失败时先[查明原因](../recover/#verify-缺少配置或检查失败)，再继续原 Run。

<span id="archive--审阅并交付"></span>

### Archive · 本地归档

验收通过后，Agent 在本地归档 OpenSpec。如果改动影响了验收结论，先复核受影响的部分。默认保留代码和归档文件，方便你自己检查和提交。需要在归档后自动提交或推送时，可以设置[个人 Git 交付偏好](../deliver/)。

## 看懂执行策略

有明确执行或测试要求时，请在 Shape 中写入约束。其余安排由 Agent 根据任务决定。

- **谁来做**　任务依赖紧密时由当前 Agent 执行（`autonomous`）。任务可独立推进且工具支持时，可以分给子 Agent（`subagent-driven-development`）。
- **何时写测试**　选择 `tdd`，先看失败用例，再实现并复测。选择 `direct`，先实现再验证。两种方式都要保留验收依据。

范围、公共契约或架构发生实质变化时，需要暂停并重新确认。恢复已有行为时，可参考[缺陷修复示例](../hotfix/)。

## 交付后回收工作树

归档后默认保留工作树。确认交付和个人修改都已妥善保存后再清理。手动创建的目录和分支由你自行管理。

有目录被保留时，回到主 Workspace 发送下面的提示词。

```text
请查找本次交付的 Run，预览受管工作树的回收结果，列出可回收目录和保留原因。等我确认具体目录后再执行回收。不要强制删除或重复发布。完成后列出已移除和保留的目录。
```

<details>
<summary>命令行 · 预览并重试回收</summary>

回到主 Workspace，先只读预览。

```powershell
$runId = Read-Host '准备工作树时返回的 Run ID'
repoctopus.cmd worktree cleanup --run $runId --json
```

确认可移除的目录后，才在同一终端执行。要限制为一个仓库，可在回收命令中加 `--repository-id` 并指定仓库 ID。

```powershell
repoctopus.cmd worktree cleanup --run $runId --apply --json
repoctopus.cmd run status --run $runId --json
```

</details>

正在使用、含有本地文件或无法核实远端的目录会保留。回收 Workspace 前，工具会把记录和证据复制到用户目录的 `.repoctopus/managed-worktrees` 并校验。请妥善保管这份存档。
