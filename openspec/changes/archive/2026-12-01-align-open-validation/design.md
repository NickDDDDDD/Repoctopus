---
comet_change: align-open-validation
role: technical-design
canonical_spec: openspec
archived-with: 2026-12-01-align-open-validation
status: final
---

## 方案

在 Provider 适配层调用锁定的 OpenSpec 1.14.3 的只读 delta 合成器及严格内容校验器，校验和归档采用相同的 Purpose 选择与占位替换。运行期观测错误保留原动作。确定性失败记录在新的 Open Work 中，随不可变输入与当前状态一并交付，保留已有 epoch、revision、approval hash 防线。

Design Work 结果已接受时，Git 的确定性状态通过 next、status、resume 的恢复提示交付。Host 修正指定工作区后继续同一 Run。Runtime 保留成果与 Open 决定，直到独立 Design 审批验证当前已发布内容。

Open 的严格修复 Work 保存 Provider 变更摘要、校验证据及可执行的校验参数。成功回传先作为候选保存。相同错误和证据仍存在时，用原提交拒绝机制保留可写 invocation 和 epoch。Provider 不可读时恢复同一候选。证据改变时经原有 Open 门禁重新确认，成功后请求独立人工审批。

## 取舍

复制长度常数无法发现已有能力合成后的其他错误。克隆后执行归档会写入临时仓库，增加每次状态观察的进程、复制与清理成本。在已锁版本的 Provider 边界隔离 OpenSpec 读取器 API；包级回归覆盖其内部模块契约。

## 验证

使用三个原始失败样本、正反任务语法、Git 提交与远端暂时不可达的隔离夹具对照发布版和候选包。检查原始文件与 Run 不变，再走正常审批和归档。
