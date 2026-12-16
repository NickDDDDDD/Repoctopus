# telemetry-dashboards

子任务归档: simplify-openspec-lifecycle

本归档仅覆盖以下已确认验收项。Spec 是 Parent 已确认内容的快照，不表示独立 Child Spec 变更或新增验收。

- A6: 现有 repoctopus.yaml、OTLP 地址和环境覆盖、认证头、原信号和字段继续有效。验证同一组事件可同时送达本机 Desktop 和模拟团队 Collector，未设新字段的历史事件仍可读。保留现有健康看板、诊断查询和脱敏规则。
- A7: SigNoz 导入看板按时间范围展示归档 Run 的 Token 总量和数据覆盖率、Agent 宿主分布、业务代码新增行、删除行和总变动行，支持按宿主对照。Desktop 详情显示对应单次数据、阶段、阻塞及已有子 Agent 活动。验证新旧阶段、重复投递、多仓、真实零值和不可用数据，恢复跳过不计为正常验收通过。手动结束在两端单列，排除在成功归档、正常失败和活跃阻塞之外，不虚构交付指标。

[Parent Spec](spec.md) · [来源与原始简报](archive-source.md) · [验收记录](verification.md)
