---
comet_change: repair-approval-materials
role: technical-design
canonical_spec: openspec
archived-with: 2026-12-01-repair-approval-materials
status: final
---

# 审批材料与 Open 澄清

## Context

对照 Comet 上游 35c9860b77b42bafa0c2d80d8d695889f888a924 的 assets/skills-zh/comet-open/SKILL.md、comet-design/SKILL.md 及 domains/comet-classic/classic-sdk-guard.ts。上游复用已有事实，按依赖闭包列出实际产物，Open 预检哈希与 Design 提案各自确认。它没有 Repoctopus 的共享审批 Store、Open Work Outcome 或逐文件 Design 对比接口。

## Decisions

Provider 已从 OpenSpec status 获得每个实际文件。复用其安全文件读取与任务语义摘要校验，与请求快照逐类比对；由同次读取提取具体内容、路径和摘要。绝对路径仅用于本机展示。将 Open 确认时的相对路径和文件摘要与 Run 的 Open 快照关联；Design 逐文件对比，显示新增、已变、未变及已移除条目。实际批准时保存文件基线并纳入 Open approvalHash，以 Provider 提供的路径生成链接。

成功的 change.intake 结果携带有界的结构化澄清，区分已确认问答和有来源的已查证事实。请求读取和恢复沿用该 Run 的证据，旧记录明确缺少历史依据。当轮生成的材料不能证明它们所定义的新行为；宿主须从原始需求或既有权威确认，仍有业务疑问时先向人澄清。决策使用原有请求、可信 actor 及 Run 隔离。

外部宿主收到 CLI 成功响应后依据 Runtime 收据推进。Runtime 从当前 Work、attempt、checkEpoch、权威 invocation 与 packet 重建拒绝的原因及公开纠正 argv。Skill 消费校验报告缺少和多交的层；正常规划上下文不会作为 action 或 augmentation 的消费证明。受限诊断在异常大集合下保留总数与样例，宿主可读取完整冻结 packet 对照。

Verify 在同一 Run 两次并发进入 Open 等待时发现事务日志探测的竞态。锁外仅用 lstat 检查路径是否存在，正式取得事务锁后再用同一文件描述符核验内容和身份。已消失的日志表示没有遗留恢复工作。

CodeArts 原生导出证实模型将审批压缩为粗体标签。它在普通聊天中支持 `file:///` 和相对链接。Runtime 为当前请求生成可直接转发的 Markdown，按创建该 gate 的已接收 Host 绑定呈现。同一工作区和全部 Provider 文件用参数数组交给已安装的 CodeArts 可执行文件。重复呈现复用成功结果；请求或实文摘要改变则重新校验。回退至真实交互终端时，先逐份核验并输出全文。两种呈现都不代表用户读过、都不能产生批准。已有 Run 的关联只追溯当前请求前相同阶段、Work 与 attempt 的已接受调用。

待审事实已写入并释放锁后，`run next` 按已接受 Work 确认的宿主身份启动原有呈现动作。并发调用共享持久化启动意图。只有文件成功打开才向该宿主返回可提问的动作，失败或未知时保留同一请求和具体恢复命令。纯读查询不执行打开动作。

真实原生选择通过本次待决请求给出的 `presentation.choiceArgv` 转交。每组许可选择和适用隔离的命令预填请求、阶段、摘要和渠道，宿主填写实际回复引用。CLI 固定此路径的授权为真实用户答复，再交同一响应解析器和原审批权威，沿用呈现、身份、共享与重放约束。现有响应文件和交互终端继续可用。

## Risks / Trade-offs

宿主能提交结构化文本，Runtime 能验证形状、大小、来源引用和内容摘要，业务问答真实性由实际宿主交互验收。材料读失败或漂移须显示不可用，可通过原 Run 重观测。历史缺失信息必须显式标记。已跳过的 Provider 产物应明确其状态。
