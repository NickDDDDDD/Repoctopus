# 产品文档站验证

Tested implementation commit: `2e3d48937653c083021fdfce8378d12d8328ade1`

Package content SHA-256: `d90179f05ce263474cb1dae436f299b7f4e76361ba6fc5c00c10087644a3f6f1`

Package files: `503`

Package content bytes: `7165902`

使用锁定依赖构建 Starlight 静态文档站，校验 12 页的站内链接与锚点。Playwright 验证桌面安装选项标签、中文搜索「隔离」并打开对应页面，以及 390px 移动视口下的可读布局。

README 和仓库内技术指南更新后，重新打包 v0.1.9 源码候选，隔离 npx 版本、帮助和 project detect JSON 检查均通过。网站部署由独立 GitHub Pages 工作流负责。
