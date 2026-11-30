## 1. Open 精确预检和返工

- [x] 1.1 复现并修复 Open 成品规格校验，覆盖原始短 Purpose、合法边界及其他合并错误。 <!-- comet-task:fbfa4acb-999a-4cbd-bfff-72fd095673ba -->
  **Acceptance:** 真实 Provider 能在读操作中拒绝坏规格，并允许满足严格规则的规格。
  **Requirements:** specification-authority#open-预检成品规格并交付可操作的返工信息
- [x] 1.2 贯通任务和工作区的返工诊断，保留临时错误、恢复及审批边界。 <!-- comet-task:cdd6ed35-6a15-4f95-bd22-a0109bf25840 -->
  **Acceptance:** 宿主可从公开工作状态定位文件、条件与下一步动作。
  **Requirements:** specification-authority#open-预检成品规格并交付可操作的返工信息
- [x] 1.3 安装候选包并运行验收，记录上游实现来源与回归证据。 <!-- comet-task:2de8da72-3313-49e4-b5c4-362eb56e1360 -->
  **Acceptance:** 三组真实失败输入得到正确反馈，修复后能够继续。
  **Requirements:** specification-authority#open-预检成品规格并交付可操作的返工信息
