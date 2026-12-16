# Repoctopus 产品文档

使用 Node.js 24，从仓库根目录安装网站依赖并预览。

```powershell
npm.cmd ci --prefix website
npm.cmd run dev --prefix website
```

打开终端输出的 `/Repoctopus/` 地址。文档位于 `src/content/docs/`，侧栏在 `astro.config.mjs`。Pages 构建使用最近公开的 Release 标签，本地默认用仓库根目录的 `package.json` 版本，生成 CLI、安装器和发布页链接。

仓库根目录的 README 用来介绍项目、下载入口和维护资料。用户的安装、接入、开发与团队配置步骤在文档站维护。

## 操作页写作约定

按用户要完成的任务组织内容。先说明在哪个目录打开 Agent、需要准备什么，再给出可以原样发送的提示词，最后告诉用户要核对什么、遇到问题去哪里查。

- 只把 Agent 提示词放进 `text` 代码块。站点会添加「发给 Agent」和复制按钮。需要插入发布包地址时用 MDX 的 `Code` 组件和 `src/lib/release.ts`。
- 让 Agent 读取项目，向用户询问缺失信息。避免虚构业务场景、示例仓名、待替换参数和需要用户自行执行的命令。命令与配置语法留在仓库的技术手册里。
- 区分查询、执行和审批。查询提示词保持只读，涉及审批的提示词明确等待本人决定。演示及讲者备注沿用这套约定。

## 构建与部署

```powershell
npm.cmd run build --prefix website
```

构建会检查站内路径、锚点和文档侧栏。合入 `main` 后，GitHub Actions 从 `website/dist/` 部署到 [GitHub Pages](https://nickdddddd.github.io/Repoctopus/)。

## 演示与 Markdown

构建脚本按文档侧栏的顺序导出各页和完整手册的 Markdown，校验页面显示的提示词、复制内容和导出文本一致。

`workshop.html` 使用 `src/lib/talk.mjs` 的独立提纲。19 页约 30 分钟，按接入、审批、验证和交付说明用户需要做的事。每页的 `doc` 指向产品文档，文档标题旁的「演示」定位到该主题的第一张幻灯片。修改产品行为时，检查相关页的结论和讲者备注，具体步骤仍在产品文档中维护。构建会检查时长、备注、章节入口与文档链接。

分享时只投出演示窗口。按 S 打开独立讲者窗口，查看建议时间段、讲解要点和下一页标题。两个窗口均可用方向键或 Page Up、Page Down 翻页，Home、End 跳到首尾。按 F 在演示窗口切换全屏。
