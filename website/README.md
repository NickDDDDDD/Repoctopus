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

## 维护教程和团队培训

学习目标覆盖独立接入、日常交付、异常处理和团队维护。先给一段实际情境，再让读者选择，选后解释每个选项的影响。发布构建从渲染后的页面生成单页及全本 Markdown。开发时请在构建后的预览站检查下载。网页练习不发出工作流请求，不记录读者选择。临时调试和个人学习资料不入库。

- 在 `src/content/docs/lessons/` 写情境，在 `src/lib/practice.ts` 维护可复用的选择和反馈。选项长度接近，答案位置交替。
- `src/lib/workshop.ts` 安排授课时间、问题和讲解提示。引用练习 ID 时，保证给出的情境能独立支持判断。
- 构建后用浏览器断网打开 `dist/workshop.html`，用键盘翻页、作答、切换提示。打印预览应包含每道题的两份反馈和讲解提示，每张投影片一页。
- 当安装、审批或交付方式变化时，同时核对练习和投影片。以仓库中的接入、规格、交付、Skill、Evidence、遥测手册和公开 CLI 为准。
