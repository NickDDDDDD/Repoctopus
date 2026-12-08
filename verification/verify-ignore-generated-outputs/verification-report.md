# 多仓 Verify 输入回归

Tested implementation commit: `e2ed1984f782ddaea3a9b1190079029ace169987`

Package content SHA-256: `fe31ea69b464de8ba1f30c4e8a96d1909fd13d0dab0852dee45a1df7ea9607b0`

Package files: `502`

Package content bytes: `7128102`

Windows 双仓回归使用实际安装的 v0.1.7 发布包和本提交候选包运行相同的两条 Maven Verify 命令。两版都生成了编译产物。旧版回执被判为 superseded，修复候选的两条回执为 fresh，Bundle 为 passed。六个相关测试套件共 77 项通过、2 项跳过。类型、Lint 和 OpenSpec 严格校验通过。

[问题及验证结果](https://github.com/NickDDDDDD/Repoctopus/issues/134#issuecomment-7522989010) · [首次 CI 日志](https://github.com/NickDDDDDD/Repoctopus/actions/runs/48101137421)
