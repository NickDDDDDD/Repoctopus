---
change: simplify-host-run-continuation
design-doc: openspec/changes/simplify-host-run-continuation/design.md
base-ref: 0e4521c3
archived-with: 2026-12-15-simplify-host-run-continuation
---

# 宿主只读定位与续跑指引

<!-- comet-task-authority: openspec/changes/simplify-host-run-continuation/tasks.md -->

<!-- comet-task-ref:c1616b0a-85a8-4e37-a6dd-a4286b53ef14 -->
<!-- comet-task-ref:46fe123c-747c-4473-83c8-a1230f4820ad -->
<!-- comet-task-ref:d04cf5a6-3e93-4889-b233-01948c3cfed8 -->

用户已明确指定当前工作区的变更时，先构造失败用例，再按设计实现。完成后复核每项任务，运行类型检查、定向测试和集成回归。无法核对证据或归属时停止，保留原运行并隔离本次变动。
