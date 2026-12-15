# Outcome

让用户在本地生成单条 Run 的脱敏 Markdown，审阅并复制到 Issue。桌面观测可能缺失，优先读取持久化数据。

# Scope

手动入口 dignos 调用确定性 CLI。只读取目标 Run 的状态、检查点与有界轨迹。使用独立 worktree，基于 main。

## Directory structure

### Created

- skills/support/dignos/ — 用户入口及分享边界。
- domains/trajectory/ — 安全报告格式与诊断事实。
- platform/runtime/ — 本地读取和报告落盘。
- test/ — CLI 集成、隐私及 Git 安全测试。

### Modified

- app/cli/ — 命令路由和帮助。
- platform/skill/、plugins/、platform/project-configuration/、skills/entry/ — 注册、安装与宿主适配。
- app/desktop/、scripts/ — 下线分享和同步契约。
- docs/、openspec/specs/、test/ — 使用说明、行为规范与回归断言。

### Deleted

- app/desktop/renderer/src/run-diagnostics.tsx — 旧预览及剪贴板控件。

# Non-goals

不自动发布 Issue，不采集原始日志、环境变量和文件正文，不增加桌面导出入口，不修复、升级或重放 Run。

# Acceptance examples

1. 用户主动请求诊断。内置 dignos 只允许用户调用，随工作区接入、补装和升级提供，覆盖现有宿主，保留文件冲突保护。
2. 选择本地 Run。Skill 调用 repoctopus run diagnose --workspace . --run <id>。必须明确目标，不猜最近一次。无桌面或遥测时也能导出，缺少或非法目标明确失败。
3. 查看 Issue 报告。Markdown 提供复现步骤、期望和实际表现填写区，列出版本环境、阶段与状态、策略、Work、等待或阻断、构建进度、验证与修复、检查点、首个已知异常和近期事件，标明缺失、损坏、不一致和截断。
4. 隔离敏感信息。只输出固定词表、校验后的版本与数值和报告内代号。恶意 Markdown、凭据、名称、路径、原始标识、命令、日志和自由文本不得穿透。只读诊断不推进 Run、不发遥测、不上传或代提 Issue。
5. 保存并分享。每次独立写入 .repoctopus/diagnostics/ 下的 Markdown，返回相对路径并提醒复核。Git 工作树中确认被忽略且未跟踪才写入，遇到不安全路径或忽略失效则拒绝，绝不覆盖文件或修改 Git 配置。
6. 替换桌面分享。移除诊断预览、复制、专用 IPC 和「复制给 Agent」审批定位按钮及其手动复制回退，保留 Run 详情、遥测健康、待审批状态和返回 Agent 的文字指引，审批流程不变。更新使用文档与相关规格，并用 CLI、安装和桌面回归测试验证。
