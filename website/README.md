# Repoctopus 产品文档

使用 Node.js 24，从仓库根目录安装网站依赖并预览。

```powershell
npm.cmd ci --prefix website
npm.cmd run dev --prefix website
```

打开终端输出的 `/Repoctopus/` 地址。文档位于 `src/content/docs/`，侧栏在 `astro.config.mjs`。安装页从仓库根目录的 `package.json` 读取版本，生成 CLI、安装器和发布页链接。

```powershell
npm.cmd run build --prefix website
```

构建会检查站内路径和锚点。合入 `main` 后，GitHub Actions 从 `website/dist/` 部署到 [GitHub Pages](https://nickdddddd.github.io/Repoctopus/)。
