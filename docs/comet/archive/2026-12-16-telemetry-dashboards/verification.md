---
generated_from_state_version: 1
---

# 验证

## 当前结果

- 结果: **已归档**
- 验证情况: **已完成检查，验证结果已确认**
- 目标周期: 1
- 迭代: 1
- 验证器尝试次数: 1
- 完成时间: 2026-12-16T23:07:41+08:00
- 摘要: e662de79 双端事件与投影复测通过，SigNoz 为离线聚合验证，未在生产实例导入。

## 验收

| 编号 | 结果 | 来源 | 验收项 | 原因 |
| --- | --- | --- | --- | --- |
| A6 | passed | brief.md | 现有 repoctopus.yaml、OTLP 地址和环境覆盖、认证头、原信号和字段继续有效。验证同一组事件可同时送达本机 Desktop 和模拟团队 Collector，未设新字段的历史事件仍可读。保留现有健康看板、诊断查询和脱敏规则。 | OTLP 与 Desktop 真实双目的地、认证和重放测试通过，未改变原地址、环境覆盖及历史字段。 |
| A7 | passed | brief.md | SigNoz 导入看板按时间范围展示归档 Run 的 Token 总量和数据覆盖率、Agent 宿主分布、业务代码新增行、删除行和总变动行，支持按宿主对照。Desktop 详情显示对应单次数据、阶段、阻塞及已有子 Agent 活动。验证新旧阶段、重复投递、多仓、真实零值和不可用数据，恢复跳过不计为正常验收通过。手动结束在两端单列，排除在成功归档、正常失败和活跃阻塞之外，不虚构交付指标。 | Desktop 投影和 Dashboard 回归覆盖旧阶段、子 Agent、行数去重、真实零值、缺数、按宿主分组、跳过与手动结束排除，离线聚合覆盖率 2/4、合计 47 Token。独立运行五文件 63 项通过。 |

## 检查

| Agent 报告的检查 | 结果 | 执行与证据 |
| --- | --- | --- |
| Telemetry and dashboard | passed | Child 127 tests passed including offline SQL aggregation, 1 excluded Git case. Type check and lint passed. |
| Supervisor dual delivery | passed | 63 tests in 5 files passed including actual Git archive-change metrics, Desktop projection, authenticated OTLP delivery and replay. Desktop typecheck and architecture passed. |

### Builder 报告的证据

以下为 Builder 报告，不等同于 Runtime 检查凭据或独立验收结果。


## 阻塞项

_无。_

## 风险与跳过的工作

_未报告风险。_

## 之前的迭代

_没有之前的迭代。_



## 结论

e662de79 双端事件与投影复测通过，SigNoz 为离线聚合验证，未在生产实例导入。
