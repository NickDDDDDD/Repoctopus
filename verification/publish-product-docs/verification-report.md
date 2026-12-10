# 产品文档站验证

Tested implementation commit: `399c4279d6f1dab0ecf1ed353a92cc7a7c9023dc`

Package content SHA-256: `17573afaad51290c16f7ad4a62609869d92719342a1b31ecbc7d0c281798c867`

Package files: `503`

Package content bytes: `7165903`

使用锁定依赖构建 Starlight 静态文档站，校验 12 页的站内链接与锚点。Playwright 验证桌面安装选项标签、中文搜索「隔离」并打开对应页面，以及 390px 移动视口下的可读布局。

README 和仓库内技术指南更新后，重新打包 v0.1.9 源码候选，隔离 npx 版本、帮助和 project detect JSON 检查均通过。网站部署由独立 GitHub Pages 工作流负责。
