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

构建脚本按文档侧栏的顺序读取已经渲染的正文。它展开安装选项并保留代码缩进，生成单页、完整 Markdown 和演示页。演示按章节标题切页，每个正文标题旁的入口定位到当前章节。用构建后的预览检查演示和下载。
