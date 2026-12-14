## Why

每日检查已经连续四十次失败。维护者只能翻日志辨认差异，后续修复也难以确认依赖哪一版参考实现。

## What Changes

- 按登记来源与产品边界审查 DSH 和 Comet，记录风险、采纳决定与后续改动，独立更新已审计提交。
- 每日检查统一维护一条可追溯的 GitHub Issue，保留本地严格退出约定。
- 本次仅核对上游源码及 MIT 许可证。依赖升级、第三方快照替换和产品行为修改按审查结论另行实施。

## Capabilities

### Modified Capabilities

- `runtime-foundation`：上游审计证据和每日跟踪。

## Impact

维护脚本、工作流、第三方审计清单和测试。发布仍暂停。
