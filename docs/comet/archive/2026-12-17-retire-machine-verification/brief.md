# 目标

在 1.3.0 发布前收敛到一套 Verify，团队的检查习惯由 Verify Skill 表达，Verifier 执行并逐项判断。

# 范围

新建 Run 的验证、交付、配置、团队 Skill、迁移提示和历史收尾。沿用已批准的分支、安全和遥测边界。

## 目录结构

### 修改

- app、services、domains、plugins、platform 负责新流程与历史隔离
- skills、docs、website、openspec、repoctopus.yaml 负责引导、迁移和项目示例
- scripts、test、verification 负责真实安装、回归与结论

# 非目标

不擅自发布、合入或推送，不删除在途 Run 依赖的历史记录，不把 Skill 声称为 CI 强制门禁。

# 验收示例

1. 新 Change 统一由 Verifier 按候选和逐条验收标准作结论，退役新流程中的验证 Profile、执行计划、机器指纹、证据包、DAG、缓存与派生证明，Archive 不再复算机器证据。
2. 团队通过现有 Verify guidance 或 verify-review 插槽提供检查方法，项目接入、CLI、Skill、配置示例和文档统一引导，已有机器配置给出可执行的迁移提示，不静默放行。
3. 旧 Run 保留安全收尾和直接结束手段，保留授权、候选、独立审查、四份 OpenSpec 文档、发布保护与 SigNoz 和 Dashboard 遥测。
4. 以自动化回归、Windows 三仓安装验证和实测对比覆盖默认与团队 Skill 路径、过期配置及恢复。
