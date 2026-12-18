---
change: repair-approval-materials
design-doc: openspec/changes/repair-approval-materials/design.md
base-ref: 61d801cf
archived-with: 2026-12-01-repair-approval-materials
---

# 审批材料的实施计划

<!-- comet-task-authority: openspec/changes/repair-approval-materials/tasks.md -->

## 交付当前材料

<!-- comet-task-ref:71d155ca-8f62-4bd5-bb2e-372eb4141cdd -->

先用两个能力的 delta、局部修改和漂移测试锁定快照边界。通过 Provider 官方状态读取并校验文件，保留原语义身份。按 Run 的已批准 Open 快照索引差异。

## 澄清结果与宿主审批

<!-- comet-task-ref:c7d942ca-c32f-4cbc-b839-d0ed0976f5b3 -->

校验成功 Open 结果的两个分支，测试遗漏与复用同一调用纠正。恢复到原请求时仍显示证据。核对投影和终端文字，保留审批重放和 actor/隔离检查；真实宿主最终回复由集成验收核验。补充外部宿主一次性提交 10 层但只有 2 个 Skill 的回归，检查公开诊断、内容读取与同调用纠正。并发进入 Open 审批要同时观察到同一请求；用两个真实日志事务的确定性交错验证锁外探测与锁内读取。CodeArts 另外重放极简需求与冷恢复，实际点击跨仓文件链接，核对当前工作区的每份原文标签。覆盖多窗口、未呈现批准拒绝、幂等、文档漂移、继承批准的本 Run 隔离与真实交互终端兜底。用实际被拒的字段重放 CodeArts 的点击回传，核对无文件的 Open 审批与隔离、Design 独立选择、旧文件重放和未填写回复引用。
