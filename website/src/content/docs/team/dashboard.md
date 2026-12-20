---
title: 在浏览器查看本地进度
---

从 1.4.0 起，看板随 CLI 一起安装。更新 CLI 即可更新页面。可用图形界面时，成功启动或恢复 Run 会尝试在默认浏览器打开当前工作区的看板。同一个工作区已有活跃页面时，自动启动会复用本地服务。无需安装独立桌面程序。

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

## 运行与隐私

看板只监听本机回环地址，使用随机端口和会话凭据。页面只读取工作区 `.repoctopus/telemetry/observation-envelopes.json` 中保留的观测数据，最多 10,000 条事件。超出保留范围或仅存在于旧桌面程序中的记录不会自动导入。无需启动额外的 OTLP 接收器。团队汇总仍使用 [SigNoz](../observability/)。

CI、SSH 会话及没有图形会话的 Linux 默认跳过自动打开。需要主动关闭自动打开时，在运行 CLI 或启动 Agent 前设置环境变量。手动命令仍可用。

```powershell
$env:REPOCTOPUS_DASHBOARD = 'off'
```

若页面提示无法连接，请重新运行 `repoctopus dashboard`。查看不到预期 Run 时核对工作区目录，并执行 `repoctopus run status --run <run-id> --json` 确认实际状态。看板故障不会回滚 Run。
