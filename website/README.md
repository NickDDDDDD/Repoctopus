# Repoctopus 产品文档

使用 Node.js 24，从仓库根目录安装网站依赖并预览。

```powershell
npm.cmd ci --prefix website
npm.cmd run dev --prefix website
```

打开终端输出的 `/Repoctopus/` 地址。文档位于 `src/content/docs/`，侧栏在 `astro.config.mjs`。Pages 构建使用最近公开的 Release 标签，本地默认用仓库根目录的 `package.json` 版本，生成 CLI、安装器和发布页链接。

仓库根目录的 README 用来介绍项目、下载入口和维护资料。用户的安装、接入、开发与团队配置步骤在文档站维护。

按读者要完成的任务组织导航。操作页开头说明适用的人和完成后的结果，再给出可以照做的步骤。每条主要路径都要有一个现场可核对的结果，并指出不符合预期时从哪里排查。

```powershell
npm.cmd run build --prefix website
```

构建会检查站内路径、锚点和文档侧栏。合入 `main` 后，GitHub Actions 从 `website/dist/` 部署到 [GitHub Pages](https://nickdddddd.github.io/Repoctopus/)。

## 演示与 Markdown

构建脚本按文档侧栏的顺序导出各页和完整手册的 Markdown，展开安装选项并保留代码缩进。

`workshop.html` 使用 `src/lib/talk.mjs` 的独立提纲。17 页约 30 分钟，以设置页显示发布渠道为例。每页的 `doc` 指向产品文档，文档标题旁的「演示」定位到该主题的第一张幻灯片。修改产品行为时，检查相关页的结论和讲者备注，具体步骤仍在产品文档中维护。构建会检查时长、备注、章节入口与文档链接。

分享时只投出演示窗口。按 S 打开独立讲者窗口，查看建议时间段、讲解要点和下一页标题。两个窗口均可用方向键或 Page Up、Page Down 翻页，Home、End 跳到首尾。按 F 在演示窗口切换全屏。
