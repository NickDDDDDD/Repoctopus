---
change: bind-verify-repair-approval-scope
design-doc: openspec/changes/bind-verify-repair-approval-scope/design.md
base-ref: 0e4521c3
archived-with: 2026-12-15-bind-verify-repair-approval-scope
---

# 返工审批与实际影响范围一致

<!-- comet-task-authority: openspec/changes/bind-verify-repair-approval-scope/tasks.md -->

<!-- comet-task-ref:d60c5785-afaf-4044-9563-1eec5d7ea7e8 -->
<!-- comet-task-ref:445e9a7d-28a5-4520-a403-37d08371554f -->
<!-- comet-task-ref:06fa14e0-cec6-4be6-8ddb-9a2b083f2628 -->

观察到一个包需要修复，创建工作前新增三个受影响包时，先构造失败用例，再按设计实现。完成后复核每项任务，运行类型检查、定向测试和集成回归。无法核对证据或归属时停止，保留原运行并隔离本次变动。
