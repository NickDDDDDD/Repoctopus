# 历史 Run 升级样本

1.0.1.json 来自 Windows x64 的正式 [v1.0.1 CLI](https://github.com/NickDDDDDD/Repoctopus/releases/tag/v1.0.1)。原包 SHA-256 在样本 source 字段中。使用隔离三仓、真实 Git 及 CLI、脚本宿主和本机 PR 服务。

在 Windows 运行以下命令生成新样本。旧文件禁止覆盖，保留脚本指定的基线摘要。新增版本时先从可信发布记录核对摘要，更新提取器支持的版本，在独立目录运行。

```powershell
$env:REPOCTOPUS_WORKFLOW_E2E_EVIDENCE = Join-Path $env:TEMP ("rp-sample-" + [guid]::NewGuid() + "/receipt.json")
npm.cmd run test:windows-multirepo-package-e2e -- ./repoctopus-1.0.1.tgz
node scripts/capture-upgrade-fixture.mjs (Split-Path $env:REPOCTOPUS_WORKFLOW_E2E_EVIDENCE) ./sample.json
npx.cmd --no-install prettier --write ./sample.json
```

仅从实验回执提取首个可见的不同阶段、等待、工作包数和执行状态。保留插件摘要、工作身份和授权相关字段，排除项目路径、业务文本、网络端点、令牌和决策正文。提交前逐项复查脱敏结果。不要把原始证据目录提交到 Git。

离线测试固定原配置摘要，验证当前插件目录能否识别这些组合与执行来源。样本只是只读判定所需字段，不能导入 Store 续跑。真实状态转换、Git 和外部响应由 Windows 两条实包测试验证。
