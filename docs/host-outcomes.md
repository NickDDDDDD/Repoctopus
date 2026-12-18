# 宿主验收结果

领取 Verify 后，检查 executionAcquired。只有获得本次执行权的宿主才能提交。读取返回的上下文和必需 Skill，填写 resultTemplate。保持 action 不变，使用真实 runner 和逐项结论。没有执行的检查如实说明。超时先读原 Run 状态。

```powershell
repoctopus.cmd run next --run $run --runner $runner --details --json
repoctopus.cmd run next --run $run --runner $runner --task-result result.json --auto --json
```

详见[完整任务流程](task-flow.md)。
