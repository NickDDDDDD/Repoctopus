# 目标

允许 Agent 在 Build 期间更新当前任务进度，不因任务勾选额外申请 Workspace 写入范围。

# 范围

Comet Native 0.6.0 的普通 Builder 汇报验收 ID、检查和限制。沿用 Repoctopus 已有的规划语义审批，避免重复按业务路径判断任务进度。多仓业务文件仍遵循用户批准的路径。

## 目录结构

### 修改

- services 和 domains 下的 Build 候选范围判定。
- skills 中的 Agent 说明、test 下的回归、单工作流规范。

# 非目标

不放开整棵 openspec 目录，不修改业务需求，不合入或发布 1.4.0。

# 验收示例

1. 当前工作区 Change 只更新 tasks.md 进度时，已提交或未提交均可从 Build 进入 Verify，无须扩大业务写入范围。
2. 验收语义漂移、其他 Change、业务越界改动、受保护分支与 Runtime 输出仍受原有保护。
3. 对照 Comet Native 0.6.0 记录取舍，运行回归和同包普通、团队自主实测，分别报告真实结果、工具、Skill 与用量，不发布版本。
