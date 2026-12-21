---
title: 在浏览器查看本地进度
---

从 1.4.0 起，看板随 CLI 一起安装。更新 CLI 即可更新页面。图形会话中，启动或恢复 Run 默认尝试打开看板。新版在推进活动任务或提交审批时也会检查页面是否活跃。查看状态、读取步骤详情或处理已结束的任务不会自动弹窗。已有页面正在读取这个工作区时，不会反复打开。

在工作区根目录手动打开看板，PowerShell 可将命令名写成 `repoctopus.cmd`。

```powershell
repoctopus.cmd dashboard
```

只启动服务并打印本地网址时使用以下命令。网址包含访问凭据，请勿转发、上传或粘贴到 Issue。无页面访问约两分钟后服务自动退出，过期后重新执行命令。

```powershell
repoctopus.cmd dashboard --workspace . --no-open
```

## 找到要处理的任务

- 活动卡片显示 Shape、Build、Verify 和 Archive。只在旧记录明确上报 Open 或 Design 时展示旧阶段。缺失的事件不会被视为已完成。
- 点击任务名称可查看详情。需要审批时请回到对应 Agent 会话。按 Esc 或点击「全部 Run」返回。
- 展开「历史 Run」查看已完成和失败的任务，手动结束的记录单独列出。没有记录时隐藏对应分组。归档统计列出宿主、Token 和代码行数，缺失值显示为不可用。
- 通过 `--workspace <目录>` 查看其他工作区。每个工作区独立读取本地记录。关闭浏览器不会暂停工作流或中断事件持久化。

任务上的使用者来自工作区的 `git config --get user.name`，显示最近一次有记录的姓名。未配置时不推断提交作者，历史事件不回填。

## 运行与隐私

看板只监听本机回环地址，使用随机端口和会话凭据。页面只读取工作区 `.repoctopus/telemetry/observation-envelopes.json` 中保留的观测数据，最多 10,000 条事件。超出保留范围或仅存在于旧桌面程序中的记录不会自动导入。无需启动额外的 OTLP 接收器。团队汇总仍使用 [SigNoz](../observability/)。

CI、SSH 会话及没有图形会话的 Linux 默认跳过自动打开。如果 Agent 在有桌面的电脑上设置了 CI 标记，可在新版 CLI 启动前设置下列变量。已运行的 Agent 需要重启才能继承环境。远程环境只能打开运行 CLI 那台机器上的浏览器。

```powershell
$env:REPOCTOPUS_DASHBOARD = 'on'
```

需要关闭自动打开时，使用下面的设置。手动命令仍可用。

```powershell
$env:REPOCTOPUS_DASHBOARD = 'off'
```

若页面提示无法连接，请重新运行 `repoctopus dashboard`。查看不到预期 Run 时核对工作区目录，并执行 `repoctopus run status --run <run-id> --json` 确认实际状态。看板故障不会回滚 Run。
