# #146 · 在保留归档与配置恢复提交的情况下续跑

Tested implementation commit: `fd800aae1c4d153e875dedf48765f8a59b158e6f`

Package content SHA-256: `4394c5e71ee94d4e728a90364be08aa2095dbdeadf8b72ef55ca986d78b9f029`

Package files: `519`

Package content bytes: `7413153`

## 问题与复现

[反馈](https://github.com/NickDDDDDD/Repoctopus/issues/146#issuecomment-7748346107)给出了两个提交。9db177b 已归档，eb486de 在其后恢复启动配置。没有说明第二笔是否已推送。原 Run 的 .9 接管尚未成功。

先在独立 Windows 环境安装 .8。使用三个真实 Git 仓、隔离远端与本地 HTTPS PR 模拟服务。启动时 profiles 为空，Build Check 后在同一 Run 执行 project configure-verify，批准并提交配置，通过实际 Verify。在规格关闭工作中归档并推送，提交 Outcome，触发原 planning-incomplete，再提交原策略，连续三次重现 planning-observation-unavailable。随后仅提交 repoctopus.yaml 恢复启动配置。使用独立 --policy 和公开 .9 CLI，确认正确的归档提交被拒绝，错误为 Unapproved Workspace or business checkout change。

原实现让一个 OID 同时代表归档提交、本地 HEAD 和源分支远端引用，又把启动时的配置摘要用作唯一许可值。合法的补配已有独立的 Verify 输入摘要。配置恢复后的干净检出无法同时满足这些条件。

## 修复约束

- 从已通过的 Verify 输入取出执行配置摘要，核对归档树内的 repoctopus.yaml。若存在后继配置恢复提交，使用启动摘要核对恢复结果。继续要求工作区干净、业务仓符合预检、发布策略与原快照相同。
- Provider 只接受预检基线的直接归档提交。若有恢复提交，它必须是归档提交的唯一一层直接后继，只能修改 repoctopus.yaml。远端必须指向归档或该恢复提交。归档中若有配置差异，单独核验配置后再比较隔离重放的完整 Git 树。
- 分别记录本地 HEAD 和远端源分支，原规格提交仍是归档发布的精确对象。支持配置恢复已推送及仅在本地两种状态，不改写原工作目录或替用户推送配置恢复提交。领取发布 Work、发布时的原始策略和幂等检查继续生效。
- 第一轮实包实验中，验收脚本仍拿 HEAD^ 作为错误 OID，而它已是正确的归档提交。修正为用归档提交的父提交作为反例，再从全新仓库重跑。

## 验证

36 个相关测试文件共 409 项通过，类型、架构、lint 均通过。包括错误的配置证据、策略变动、额外文件、多个后继提交、脏工作区、错误主规格和未推送归档。两次打包的 CLI 压缩包 SHA-256 相同，为 `3e5e7505d6383f981ce53d8faf22775ecb3bce9e32f8af5becb1a9047b445fba`。

运行 scripts/windows-multirepo-package-e2e.mjs，起始包为公开的 .8，设置 REPOCTOPUS_EXTERNAL_ARCHIVE=1、REPOCTOPUS_RECOVER_TGZ 指向 .10，并分别设置 REPOCTOPUS_RESTORE_CONFIG=pushed 和 local。每组在独立目录运行，使用原 Run ID。恢复命令始终指定归档提交和独立发布策略。

| 配置恢复提交 | 归档提交 | 配置恢复提交号 | 规格 PR 实际提交 | PR 响应丢失前后写入数 | 终态 |
| --- | --- | --- | --- | --- | --- |
| 已推送 | 6eaf0233 | 8a513d9f | 6eaf0233 | 22 / 22 | completed |
| 仅本地 | a01e3e76 | 10d17165 | a01e3e76 | 21 / 21 | completed |

两组均拒绝归档父提交，正确提交首次采纳，重复调用未重复写入。保留两个工作包和原 Verify Bundle。恢复阶段不新增远端写入。各创建两个业务 PR 和一个规格 PR。模拟规格 PR 已创建但响应丢失后复用原记录。终态跨进程执行 resume、next、next、resume，状态与远端写入保持不变。

[CLI 临时预发布](https://github.com/NickDDDDDD/Repoctopus/releases/tag/v1.0.3-issue146.10) 仅针对本次恢复。未使用用户私有仓库，未执行正式发布全量 CI。现场尚需原 Run 操作者确认。
