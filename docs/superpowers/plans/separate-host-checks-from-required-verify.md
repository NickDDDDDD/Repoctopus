---
change: separate-host-checks-from-required-verify
design-doc: openspec/changes/separate-host-checks-from-required-verify/design.md
base-ref: 0e4521c3
archived-with: 2026-12-15-separate-host-checks-from-required-verify
---

# 区分宿主普通验收和团队必检

<!-- comet-task-authority: openspec/changes/separate-host-checks-from-required-verify/tasks.md -->

<!-- comet-task-ref:7e3b2fab-8c23-4f6c-9498-b308b8c4dd2b -->
<!-- comet-task-ref:8604555b-7ed4-468b-8a5c-843da890a0c4 -->
<!-- comet-task-ref:5223ff3f-211c-4c4e-891d-a6bb424cc84c -->

新接入项目选择普通验收且每项有当前候选的依据时，先构造失败用例，再按设计实现。完成后复核每项任务，运行类型检查、定向测试和集成回归。无法核对证据或归属时停止，保留原运行并隔离本次变动。
