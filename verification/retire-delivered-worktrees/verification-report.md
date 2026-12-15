# 受管工作树回收验收

Tested implementation commit: `2d20585b5f3e64cd19be8b7e822b262800997cd0`

Package content SHA-256: `bf06803eb254c236ba5044bfe83619b50df6339abb41a3b934e5eeb34e751953`

Package files: `529`

Package content bytes: `7472291`

## 判定和恢复

- 参考 Comet Native 从主检出执行普通 Git 移除的做法。每个 Run 在用户目录保存独立创建记录。只处理从主检出新建的 worktree，逐仓校验公共目录、登记、物理目录、当前分支及实时远端提交。同一物理仓库处理一次，Workspace 最后处理。不会删除分支或执行全局 prune。
- WorkflowRuns 在完成回执持久化后返回 Run 标识。CLI 关闭应用并释放租约后，在同一把跨进程锁内调用回收服务。普通终态读取保持只读。手动重试只调用清理服务，没有归档或发布入口。执行前检查本地改动、锁、引用和运行数据，移除前写入中间状态，中断后同时检查路径和 Git 登记。
- 首次独立验收发现手工工作树的 Run 引用和公共分支锁会漏检。复验增加共享 Git 公共目录的启动、恢复、领取互斥，遍历同一 Workspace 的手工登记并复核活动引用，检查公共目录及目标分支锁。
- 第二次验收发现主检出同名 Run 可能导致保留入口不可读。现在主检出启动时保护同名 Change 和 Run，删除前、复查时和冷读取时共用同一项身份及冲突检查。若有同名本地记录或主检出身份改变，保留原目录。
- 主工作区和受管工作树使用各自的 OpenSpec 本机登记，沿用同一个 Store 身份。Workspace 中的运行数据移除前经过文件清单和内容摘要核对。终态读取从外部保留位置校验原始回执。重复调用不重新发布。
- 协调器新增交付后信号会改变源码指纹。合并 main 的 Dignos 诊断能力后，按完整指纹匹配 v1.1.0、诊断变更前后的主线目录和本次目标目录。仅对已审核的协调器及附加诊断 Skill 的生命周期提供方做兼容判断，所有配置必须匹配。保留 v1.0.1 的实现绑定，更新 Design 转换的完整目标目录指纹。未改动已发布阶段 Skill 的内容。
- 自动准备适用于单仓和使用相对路径的同级仓。已有目录、手工 worktree 和本机路径覆盖继续按原方式管理。持久记录依赖同一用户的本机目录。外部编辑器和独立 Git 进程不受 CLI 锁控制，清理时应暂停其他写入。

## 实包验证

在隔离的 Windows 临时目录中，用本地 Git 和模拟托管 API 启动独立三仓。各轮共用上方实现生成的 CLI 压缩包。原始回执保留在本目录，outcomes.json 只摘录仓库结论、终态摘要和远端计数，不包含本机路径。

| 模式 | 场景 | 证据 |
| --- | --- | --- |
| worktree | 交付响应丢失后恢复。前端自动回收，后端被锁定，Workspace 是当前目录。解锁后先单独回收后端，再处理 Workspace。新进程 locate、status、resume、next 和重复回收均不增加远端写入 | worktree.json、outcomes.json |
| branch | 同版本从初始化到归档，另用公开 v1.0.1 从 Build 续跑 | same-version.json、upgrades.json 第一项 |
| current | 公开 v0.1.10 经过 v1.0.0 继续 Design，完成返修和归档 | upgrades.json 第二项 |

每轮均核对 3 条 PR，发布回执与实际远端 OID 一致。受管模式还核对工作树登记、分支、主检出和原始运行轨迹。所有场景均在临时仓内完成，没有发布产品版本。

## 复现

1. 在 Windows 安装锁定依赖，执行 `npm run build` 和 `npm pack --ignore-scripts`。使用 `npm run check:managed-execution-report` 比较可复现的文件摘要。
2. 用 `npm run test:windows-multirepo-package-e2e -- <candidate.tgz>` 执行同版测试。另加 `--worktree`、`--build-upgrade <v1.0.1.tgz>` 分别复验。最后设置 `REPOCTOPUS_UPGRADE_ISOLATION=current`，加 `--design-upgrade <v0.1.10.tgz> <v1.0.0.tgz>`。各轮使用独立的 `REPOCTOPUS_WORKFLOW_E2E_EVIDENCE` 文件路径。
3. 运行 `node node_modules/vitest/vitest.mjs run test/worktree-cleanup.test.ts test/historical-run-upgrade.test.ts test/scoped-run-upgrade.test.ts test/locate-change.test.ts test/cli-envelope.test.ts test/cli-continuation.test.ts test/change-run-projection-cli.test.ts test/archive-publication-lifecycle.test.ts test/release-upgrade.test.ts test/release-seal-workflow.test.ts test/design-upgrade.test.ts test/run-upgrade.test.ts test/release-policy.test.ts test/release-workflow-contract.test.ts test/pre-release-runtime-schema-rejection.test.ts`。本机 15 个文件共 161 项通过，含 14 项真实 Git 保护和故障恢复用例。类型、lint、生成物、架构、来源、命名、Dashboard 检查和 15 项 OpenSpec 规格通过。
