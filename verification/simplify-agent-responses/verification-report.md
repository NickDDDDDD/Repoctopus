# Agent 任务模板、按需详情与原任务纠错验收

Tested implementation commit: `760f8fc90653a15fb958c963e5e1e39f88df907d`

Package content SHA-256: `48da15290d3278b1496b13f36f9be7cbbcaa76a71848127f8d77ab0e5d77747a`

Package files: `552`

Package content bytes: `10281399`

Windows 本地工作树。运行 npm run build 和 npm pack --ignore-scripts 创建候选包，压缩文件 SHA-256 为 `09a065b066c7acf2e25328b5a26e6ffd43de1fb8b8851c30985f687edcfed0c7`。在独立临时目录安装生产依赖，使用隔离的 Git 远端。

## 使用场景

候选包由 f0c8372f 构建，760f8fc9 仅更新包外恢复测试夹具。执行 `npm run test:windows-multirepo-package-e2e -- <候选包>` 并分别附加案例选项。选项只选择测试场景，产品侧的两个案例共用同一个 tasks-v1 流程。计数范围为 run start 至首次 archive-prepare，含首尾。

| 案例 | CLI 次数 | 意外失败 | 状态查询 | 终态 |
| --- | ---: | ---: | ---: | --- |
| --tasks-hotfix，提交时同时领取 | 8 | 0 | 0 | completed |
| --tasks-full，分开领取 | 9 | 0 | 0 | completed |

两次均验证两个业务仓的标记文件、冷启动恢复、团队必检、OpenSpec 四份文档归档与远端分支 OID。与[上一次验收](../simplify-agent-runtime/verification-report.md)的调用次数相同。

## 只读与纠错

在第二个案例计数区间之后，针对已领取的 specification.close 执行一次只读查看。执行者相同，模板与原 action 相同，详情没有获得执行权。对 result 对象做紧凑 JSON 序列化后计算 UTF-8 字节数，默认领取响应 3,920 字节，带完整输入包和约束的详情 11,715 字节。该对照只针对这一任务的两种视图，不能推算整段会话的 Token 节省。

故意提交非法 status 和未替换的 summary。CLI 一次指出两处错误和可用状态。只读查看和错误提交前后，工作检查点和运行事件序列均相同。沿返回命令更正同一文件后完成归档。错误注入不计入正常路径调用数。

在 test/cli-task-flow.test.ts 覆盖错绑、未填写的模板、检查数组字段定位、禁止将详情和写入选项组合、审批已记录但未推进、原执行者读取、同一文件纠错和人工可读输出。数字编号仍按批准版本解释。决策和发布权限继续由原有流程判断。

## 跨版本恢复

旧包取自 [v1.2.0 发布附件](https://github.com/NickDDDDDD/Repoctopus/releases/tag/v1.2.0)，压缩包 SHA-256 已与历史记录核对，为 `0ee89b0a6759fac891c829c49932db29e2490fae0d22ddadeeb60618bc7db292`。同一测试命令在案例参数之后追加旧包路径。

| 案例 | 结果 |
| --- | --- |
| --recover-verify | 迁移后执行团队必检，归档完成，分支 OID 一致。 |
| --recover-archive | 使用宿主复核路径，没有伪造普通 Verify 通过事件，归档完成。 |
| --recover-end | 受阻的归档手动结束，未发布，保留活动规格。 |
| --recover-submitted | 原提交结算一次，重复推进没有再执行工作包，手动结束。 |

## 检查记录

首次 `npm run verify` 与多组 Windows 安装包用例同时运行。test/evidence-runtime-binding.test.ts 中的操作绑定用例超过 30 秒，另有 1,727 项通过和 4 项跳过。保持测试配置和超时不变，等待所有安装包场景结束后单独重跑。


在 760f8fc9 单独重跑 `npm run verify`，退出码 0。246 个测试文件通过、1 个跳过，1,728 项通过、4 项跳过、0 项失败。类型检查、Lint、构建、生成文件、品牌、架构、来源、Dashboard 台账、15 份 OpenSpec 严格校验和管理报告包摘要均通过。另行运行 `npm --prefix website run build` 通过，生成 17 页并核对站内链接。

验证限于本地 Windows、临时工作区和隔离远端。未升级全局 Repoctopus，未执行真实业务仓库发布。
