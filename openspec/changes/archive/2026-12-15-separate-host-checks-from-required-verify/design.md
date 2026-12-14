---
comet_change: separate-host-checks-from-required-verify
role: technical-design
canonical_spec: openspec
archived-with: 2026-12-15-separate-host-checks-from-required-verify
status: final
---

# 区分宿主普通验收和团队必检

## Context

新接入项目需要先完成有依据的工作流，同时团队已经启用的检查不可降级。

## Decisions

新接入的普通验收由宿主按行为回报。配置显式表达普通验收政策，复用原验证输入、受保护提交与归档门禁。团队命令仍需真实机器回执，缺失、损坏、被移除时暂停。

## Risks / Trade-offs

不另建生命周期或存储。领域层校验身份，服务层负责读取与提交，CLI 展示结论。多仓中断时沿用同一运行；事实不足时停止，禁止根据日志推定成功。

## 验证

先验证新接入默认值与显式团队策略的区别。接入逐项结果，保留提交前指纹核验与归档恢复。验证强制检查缺失与配置漂移，更新教程。使用定向回归和安装包场景，沿用现有遥测和发布记录。
