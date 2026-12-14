---
comet_change: simplify-host-run-continuation
role: technical-design
canonical_spec: openspec
archived-with: 2026-12-15-simplify-host-run-continuation
status: final
---

# 宿主只读定位与续跑指引

## Context

入口中启动顺序不清，已有任务需要人工寻找运行标识，部分操作仍依赖占位命令。

## Decisions

从当前工作区与用户指定变更查找原运行，歧义时只读澄清。沿用 Runtime 当前 Work 和恢复决定，返回已绑定参数的下一步，区分宿主补充信息、人工等待与终态。

## Risks / Trade-offs

不另建生命周期或存储。领域层校验身份，服务层负责读取与提交，CLI 展示结论。多仓中断时沿用同一运行；事实不足时停止，禁止根据日志推定成功。

## 验证

验证明确变更的只读查找以及歧义和未知任务。统一实际参数和等待提示，修正入口执行顺序。验证冷恢复、人工等待与终态无重复副作用。使用定向回归和安装包场景，沿用现有遥测和发布记录。
