# Repoctopus 产品文档

使用 Node.js 24，从仓库根目录安装网站依赖并预览。

```powershell
npm.cmd ci --prefix website
npm.cmd run dev --prefix website
```

打开终端输出的 `/Repoctopus/` 地址。文档位于 `src/content/docs/`，侧栏在 `astro.config.mjs`。Pages 构建使用最近公开的 Release 标签，本地默认用仓库根目录的 `package.json` 版本，生成 CLI 包和发布页链接。

整站共用一个首页、搜索和 Markdown 手册。侧栏先列使用者指南，再列团队维护者指南。每篇内容只归属一个章节，跨章节用链接衔接。架构页解释设计、实现与 Eval 的反馈机制，具体命令放在操作参考。

仓库根目录的 README 用来介绍项目、下载入口和维护资料。用户的安装、接入、开发与团队配置步骤在文档站维护。

## 操作页写作约定

按用户要完成的任务组织内容。先说明在哪个目录打开 Agent、需要准备什么，再给出可以原样发送的提示词，最后告诉用户要核对什么、遇到问题去哪里查。

- 保留两种操作入口。默认展示 `text` 提示词，在对应步骤的 `details` 里用 `powershell` 提供命令。站点按语言显示「复制提示词」或「复制命令」。需要插入发布包地址时用 MDX 的 `Code` 组件和 `src/lib/release.ts`。
- 提示词可原样发送，让 Agent 读取项目并询问缺失信息。命令注明执行目录，使用 `Read-Host` 获取项目参数。避免虚构业务场景和仓名。预览、写入和审批分开说明，标明哪些操作只需执行一次。
- 区分查询、执行和审批。查询提示词保持只读，涉及审批的提示词明确等待本人决定。演示及讲者备注沿用这套约定。

## 构建与部署

```powershell
npm.cmd run build --prefix website
```

构建会检查站内路径、锚点和文档侧栏。合入 `main` 后，GitHub Actions 从 `website/dist/` 部署到 [GitHub Pages](https://nickdddddd.github.io/Repoctopus/)。

## 演示与 Markdown

构建脚本按文档侧栏的顺序导出各页和完整手册的 Markdown，校验提示词和命令的显示、复制及导出内容一致，并保留各自的语言标记。

`workshop.html` 使用 `src/lib/talk.mjs` 的独立提纲。20 页约 30 分钟，按接入、审批、验证和交付说明用户需要做的事。每页的 `doc` 指向产品文档，文档标题旁的「演示」定位到该主题的第一张幻灯片。修改产品行为时，检查相关页的结论和讲者备注，具体步骤仍在产品文档中维护。构建会检查时长、备注、章节入口与文档链接。

分享时只投出演示窗口。按 S 打开独立讲者窗口，查看建议时间段、讲解要点和下一页标题。两个窗口均可用方向键或 Page Up、Page Down 翻页，Home、End 跳到首尾。按 F 在演示窗口切换全屏。
