---
comet_change: repair-open-github-issues
role: technical-design
canonical_spec: openspec
archived-with: 2026-11-29-repair-open-github-issues
status: final
---

# Design

## Checkout 选择

整合已有 #110 回归、候选 Git 身份与路径复核及对手写配置的 Verify ID 保留。用真实 Git 验证一次初始化审批、同进程与新进程、显式排除和既有登记。

## Workspace 入口和可读审批

生成的 Workspace 根级 AGENTS.md 将涉及实现、修改或修复的普通请求路由到 Repoctopus Skill。它要求确认已知 Run 或新 Change 的必要身份，在明确跳过或只读时保持原行为。使用当前已有的管理区块和重新接入更新入口。Skill 本身服从上下文的默认路由，宿主原来的真实用户交互和审批保持。

审批读取接口给出派生的 question、选项 id/label/后果，以及适用隔离选择说明。Open 展示当前 Proposal、Specs、Design、Tasks 路径；Design 补充已有策略的解释；Build 解释风险，Verify 解释仅授权一轮返工。暂缓是宿主本地操作，无对应提交。终端复用当前决定措辞和隔离说明。响应模板、授权值和历史查询保持。

## 恢复权威

Build Check 阻断发现使用已定义的领域 observation，提交当前 Check receipt、相关发现与包失效范围。保留受保护 checkout 与保留证据复核。真实工作包实际发生变化时沿既有失效规则。仅重复重入 Plan 不形成虚假 Plan 漂移。

Verify 基础设施异常不基于相同 Verification Input 自动产生新 epoch，保留原 Work、Host review 和已知机器 Attempt，返回可重观诊断。输入确实漂移仍使用既有受管重新验证；原不明副作用使用原 reconciliation，从不重复发出。实现失败遵守 #124 的稳定失败签名、一轮批准和保留有效包。已有已登记的 Attempt 用原身份继续。独立测试区分已确认路径与 #120 缺失现场。

## 实证

使用 Windows 当前包与独立 Git 工作区，运行契约及全量回归，针对生命周期变换验证冷恢复、实际证据和当前 Plan。发布阶段留给最终批准。
