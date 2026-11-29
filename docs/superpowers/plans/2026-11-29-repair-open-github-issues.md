---
change: repair-open-github-issues
design-doc: openspec/changes/repair-open-github-issues/design.md
base-ref: 6c48d96dd1d1d9b6628e388ca4cd444fcc6d5934
archived-with: 2026-11-29-repair-open-github-issues
---

# Implementation plan

<!-- comet-task-authority: openspec/changes/repair-open-github-issues/tasks.md -->

## 1.1 整合 #110 的既有候选，并验证两个 checkout 候选、显式排除、保留已登记目录及重新校验选中路径。

<!-- comet-task-ref:5807e785-b8dc-4773-8347-2f634c4c15d5 -->

逐笔保留已有复现和实现提交，重跑多仓接入、身份复核和断点测试。

## 1.2 更新 Workspace 默认路由，验证普通开发请求优先走原 Run 或正常 Open，保留问答和显式跳过行为。

<!-- comet-task-ref:fe5c7938-c4cd-4465-a03e-90cebfa4f05f -->

先补入口契约和生成引导回归，再更新 Skill 及 Workspace 文档。按宿主能力核对实际加载。

## 1.3 为生命周期审批提供材料、问题、选项后果与条件输入提示，并验证原生宿主消费的结构和终端输出。

<!-- comet-task-ref:600f4b14-ecd0-49b8-968a-d06ce533a0f4 -->

先补各审批类型和暂缓契约，复用真实选择与响应模板；给终端和宿主统一呈现。

## 2.1 用失败回归区分真实 Build Check 发现和计划漂移，保护已接受计划和无关包。

<!-- comet-task-ref:114daab3-5216-457e-85c6-90275ec1fdf3 -->

先在受管 Check 复现错误的 Plan 变更标签，使用当前 Check observation，约束同一 accepted candidate。

## 2.2 用失败回归证明证据暂不可用时不重派 Verify；证明实际输入变化仍能刷新 Verify，真正实现失败仍走现有受控返工。

<!-- comet-task-ref:6a68b878-c28f-4bfa-a4be-3fa9058e952d -->

注入暂时不可用和已证实漂移两类结果，核对当前 Work/Attempt 保留和真实漂移再派发。

## 2.3 对照 #105/#120 重跑安装包多仓 Verify，核对冷恢复、全绿证据、两轮 Build 检查及 Build/Verify 的实际转换分类。

<!-- comet-task-ref:0015420a-e253-4cc7-95c8-e6fe3d8eed48 -->

用固定候选包和独立多仓 Git 复验，保留 trajectory、Machine Gate 与生命周期坐标。

## 3.1 运行完整校验和独立审查，汇总五个 Issue 的证明、现场限制和待批准的交付范围。

<!-- comet-task-ref:0d4aeb3c-f3da-408f-b965-7af022564045 -->

运行完整 verify，独立审查实现和部署影响，记录每个 Issue 的结论与可复现性。
