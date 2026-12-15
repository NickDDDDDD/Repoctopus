---
change: verify-each-accepted-behavior
design-doc: openspec/changes/verify-each-accepted-behavior/design.md
base-ref: 0e4521c3
archived-with: 2026-12-15-verify-each-accepted-behavior
---

# 按批准的行为逐项验收

<!-- comet-task-authority: openspec/changes/verify-each-accepted-behavior/tasks.md -->

<!-- comet-task-ref:8c53343d-ba69-4c0d-be65-b4b6397a7ceb -->
<!-- comet-task-ref:96537b3e-51a2-42dc-b890-4ce6b083a96a -->
<!-- comet-task-ref:201ae145-a0cd-4aaa-9111-26d045314369 -->

最终结论缺失一个验收标识或对应其他候选时，先构造失败用例，再按设计实现。完成后复核每项任务，运行类型检查、定向测试和集成回归。无法核对证据或归属时停止，保留原运行并隔离本次变动。
