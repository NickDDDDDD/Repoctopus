# #146 · 核验外部归档重放差异

Tested implementation commit: `81484f7457b899660380841d49d7a43f9e60b31e`

Package content SHA-256: `8bf6b4999ae5a8363c9ddb308192f2811076328eedd5586d4af32a16aa438048`

Package files: `520`

Package content bytes: `7419031`

## 现场信息与证据边界

[最新反馈](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7752120023)确认归档提交 9db177b 位于 b0ed2ae 后，配置恢复提交 eb486de 已推送。OpenSpec 1.14.3 以 --yes --store 执行，用户报告没有手工调整。旧 CLI 在树比较处拒绝，未给出路径。未取得用户的 Git 对象，无法据此确认其具体差异。

## Windows 对照

- 在临时 Store 中生成六个文件，包含七条合成需求和一个新 capability。使用 OpenSpec 1.14.3 的 --store 和隔离重放的 --json 分别归档，两个 write-tree 均为 `26f89407eda5115dc8cc98997c81e9b2a9e7fcc4`，主规格含七条需求。
- 三仓实包使用公开 .8 创建新 Run，启动配置无 Verify Profile，在 Build Check 后补配并获批。通过 Verify 后用安装包依赖中的 OpenSpec 和独立 Store 执行外部归档，提交六个移动文件和一个新主规格，推送后提交关闭结果。连续复现三次观察失败，再单独推送仅恢复配置的提交。使用独立策略文件接管。
- 默认换行对照中，.10 完成原 Run，规格发布为 a8e88dc，未发布配置恢复提交 38445ec。
- 换行对照使用 core.autocrlf=true 的 Windows 工作目录，外部 git add openspec/ 以单次 -c core.autocrlf=false 执行。未编辑归档输出。归档提交 b8643a7 相对 4d48add 的六个移动文件在 --ignore-cr-at-eol 下各自为零行差异。用相同的公开 .10 重现 Published tree differs from the approved OpenSpec archive。这个对照说明一种可复现机制，仍需现场确认。

## 处理原则

完全相同的树直接通过。树不同时，使用不检测重命名、NUL 分隔的 Git 原始差异逐项校验。只有相对基线确实被重放修改的归档 Markdown、.openspec.yaml 和合并后的主 spec.md，且两端均为普通 100644 文件，才可以按 CRLF 到 LF 归一后精确比较。二进制或解码异常、缺失、额外文件、文件模式变化、正文及其他格式变化均拒绝。限制展示数量不限制核验范围。诊断仅提供相对路径、类别及可用的文本差异行号，保留原提交和审批边界。

## 验证

36 个测试文件共 418 项通过。类型、架构和 lint 检查通过。首次修正后新增无关主规格换行反例，确认旧判断过宽后收紧到本次重放实际改变的路径。两次独立打包 SHA-256 均为 `41e98af1ddecbe31b87a7e500d3c85084f14e30c75a7ea817b855d4da3779fac`。

使用 scripts/windows-multirepo-package-e2e.mjs，设置 REPOCTOPUS_EXTERNAL_ARCHIVE=1、REPOCTOPUS_RESTORE_CONFIG=pushed、REPOCTOPUS_ARCHIVE_EOL=1、REPOCTOPUS_RECOVER_TGZ 指向 .11。三仓 Git 和进程恢复使用真实安装包，发布端使用隔离的本地 HTTPS 模拟服务。

实包最终结果为 completed。错误的父提交被拒绝，第一次接管 adopted=true，第二次 adopted=false。冷恢复进入 delivery.publish，保留原 Run、证据包与 Build 完成事实。规格发布 OID 等于归档提交 25dd80c，未把后继配置恢复提交 af37150 当成归档。模拟响应丢失前后写入数均为 22，最终只有三个 PR。

[临时包](https://github.com/NickDDDDDD/Repoctopus/releases/tag/v1.0.3-issue146.11)的公开下载与 SHA256SUMS 核对通过。npx 从公开地址返回正确版本，run recover-archive --help 可用。[复测步骤已回复](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7752435543)，等待现场结果。
