---
change: align-open-validation
design-doc: openspec/changes/align-open-validation/design.md
base-ref: 6dc3c71f989ba45cfd7eb126a08446be41166f22
archived-with: 2026-12-01-align-open-validation
---

<!-- comet-task-authority: openspec/changes/align-open-validation/tasks.md -->

## 合成校验

<!-- comet-task-ref:fbfa4acb-999a-4cbd-bfff-72fd095673ba -->

从原始三个归档失败 Run 的只读 spec validate 复现 RED；使用 Provider 的原生合成与严格成品校验，覆盖 proposal 后备 Purpose 和不适用的 delta。

## 返工与重观测

<!-- comet-task-ref:cdd6ed35-6a15-4f95-bd22-a0109bf25840 -->

逐项给出 tasks.md 的确切标记，将 Git 的确定性状态与远端失败分开。Open 返工绑定 Work 输入。Design 工作区纠正保留已接受的工作结果、Run 与 Open 决定，通过真实安装包验证提交和推送前后的审批边界。

严格修复以原 Work 的证据对照候选。实包连续回传两次原样的无效任务文档后，同一 invocation 仍可修文件并进入 Open 审批。

## 发布格式验收

<!-- comet-task-ref:2de8da72-3313-49e4-b5c4-362eb56e1360 -->

针对候选包重放相同原始输入。Verify 暴露并发替换 transition.json 的竞争，以锁外存在性探测和锁内读取恢复当前日志，使用竞争交错测试及真实多仓链路核对。主协调者独立执行跨 Change 的正向审批归档检查。
