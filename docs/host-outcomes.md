# Host Outcome 字段参考

新 Run 按 [Shape、候选与验收模板](task-flow.md) 执行。`run work-claim` 在取得 Verify 执行权后返回 `result.hostStep.resultTemplate` 和绑定当前调用的提交参数。以下 Design 和 Build 包格式适用于旧 Run。

调用 `run work-claim --json` 后，从当前 packet 和 invocation 取值。将本阶段的 JSON 结果保存为 UTF-8，通过 `run work-outcome --result-file <file>` 提交。`--consumed-layers` 使用当前 packet 各必需层的 `digest`。[Design 与 Build 结果 JSON Schema](schemas/work-execution-result.schema.json)

## Design

| 字段                                   | 取值                                                         |
| -------------------------------------- | ------------------------------------------------------------ |
| `schemaVersion`、`kind`                | `1`、`build-strategy-candidate`                              |
| `executionMode`                        | `autonomous` 或 `subagent-driven-development`                |
| `tddMode`                              | `direct` 或 `tdd`                                            |
| `rationale.execution`、`rationale.tdd` | 各填 `summary` 和 `refs`。引用本次 Design 中支撑建议的资料。 |

先提交并推送 Workspace 中的规划文件，再用 `run next` 验证规划和 Verify 覆盖。预先提交的规划同样适用。等 Runtime 给出 Design 的人工决定后，再用 `run decision` 读取决定请求。遇到预检诊断时按诊断纠正，再拉取当前 Run。

## Build Configure 和 Plan

Configure 使用 `schemaVersion: 1`、`kind: execution-binding-candidate`，并把 packet 中当前 Strategy 的语义摘要写入 `strategyDigest`。

Plan 使用 `schemaVersion: 1`、`kind: build-plan-candidate` 及 `packages`。每个包包含以下字段。

| 字段                                                      | 数据来源                                                                                                                                                                                                  |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packageKey`、`dependsOn`                                 | 为包指定稳定键。依赖填写同一个候选中的 `packageKey`。                                                                                                                                                     |
| `taskIds`、`acceptanceRefs`                               | 使用当前 packet 中的 Task ID 和 Acceptance ID。                                                                                                                                                           |
| `repositoryIds`、`writeScopes`                            | 使用 Workspace 登记的仓库 ID。每个写入范围由 `repositoryId` 和 `paths` 组成。                                                                                                                             |
| `expectedOutcomes`、`validatorProfile`、`sideEffectClass` | 写明可检查的结果，设置 `build.package-valid` 和 `repository-write`。                                                                                                                                      |
| `completionContract`                                      | 填写 `schemaVersion: 1`、`behaviorSlice` 和 `requiredEvidence`。TDD 使用 `acceptance`、`implementation`、`red`、`green`、`regression`。Direct 使用 `acceptance`、`implementation`、`test`、`regression`。 |

## Build Execute 和 Check

在当前 Work Package 内提交实现，提交 Outcome 前完成该包的 Git commit。团队授权的分支应同时 push 到配置的远端。Runtime 在接受 Outcome 时记录本包的仓库与 HEAD。

- Execute 使用 `schemaVersion: 1` 和 `kind: build-package-completion`。填写当前 `packageId`、`acceptanceEvidenceIds`、`testEvidenceIds` 和 `implementationDigest`。TDD 再填写 `tddEvidence` 的 `redEvidenceId`、`greenEvidenceId`、`regressionEvidenceId`。
- Check 使用 `schemaVersion: 1` 和 `kind: build-check-candidate`。填写 `completedPackageIds`、`acceptedTaskIds`、`testEvidenceIds`、`implementationDigest` 和 `reviewerExecutionId`。
- Autonomous 的 Check 使用当前 reviewer invocation ID，并省略委派回执。Subagent-driven 使用实际 reviewer 的执行 ID，并提供与当前 invocation 绑定的委派回执。

## Verify 和 Archive

`run next` 返回 Verify 失败时，查看诊断中的节点和 Attempt ID。用 `repoctopus evidence inspect --attempt <attempt-id> --json` 读取同一 Attempt 的检查和本地证据。长命令可加 `--progress`，耗时提示写到 stderr。

Archive 的字段及填写方法见 [Delivery Intent schema](schemas/delivery-intent.schema.json) 和 [交付指南](delivery.md)。用 PowerShell 或从 Git Bash 直接运行 Node 包入口可避免额外的 `.cmd` 转发层。含空格的参数路径应加引号，长结构化内容保存到 `--result-file`、`--response-file` 或 `--intent` 指定的文件。

如果命令本身包含大量标点、空格或长参数，可把完整参数列表写成 UTF-8 JSON 文件，再运行 `repoctopus --args-file argv.json`。例如查看与当前 Workspace 绑定的证据时，文件内容为 `["evidence", "inspect", "--workspace", ".", "--attempt", "<attempt-id>", "--json"]`。
