# 目标

落实用户确认的三项改造，让 Repoctopus 的普通任务交互接近 Comet Native。宿主做工程判断，Runtime 负责关联状态和授权。

# 范围

沿用统一 Shape、Build、Verify、Archive。用同一个 Run 的候选与验收贯穿验证，避免新工作流。保留底层显式接口、已发布 Run 的恢复和人工结束。

## 目录结构

### 修改

- app/cli、services 和 domains 负责收取结果、验收关联与恢复检查。
- plugins 或构建脚本负责界定实际实现依赖。
- test 与 scripts 覆盖新接口、拒绝路径和多仓回归。
- skills、docs、website、openspec/specs 记录调用方式、适用边界及授权要求。

### 新建

- verification/simplify-agent-runtime/verification-report.md 记录验证及安装包。

# 非目标

不代替用户批准 Shape、决定发布或声称已读 Skill。不放宽团队必检、写入范围、分支和远端核对。不变更版本、发布或合并。

# 验收示例

- 普通任务由 Runtime 关联领取与回报，自动读取各仓干净 HEAD，关联任务、验收 ID 和摘要。重复提交、过期结果、错误执行者不能越过原有校验。
- 普通验收让 Agent 只提供真实检查、结果、观察和必要的覆盖判断，Runtime 整理记录。未覆盖、失败或未知不能通过，团队必检和独立复核仍按配置执行。
- 指纹按当前授权与执行依赖判断。无关展示或无关插件实现变动不打断任务，影响当前执行、权限及未决副作用的变化继续拦截或核对。
