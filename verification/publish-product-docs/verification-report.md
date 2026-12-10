# 产品文档站验证

Tested implementation commit: `f957a558ce36086a97bbf9817ad3238dba3f53cb`

Package content SHA-256: `2b04ad8462671c29d8455bdd06dd5436cca2f427f3c616956c83ba28a1fe5a0c`

Package files: `503`

Package content bytes: `7165857`

使用锁定依赖构建 Starlight 静态文档站，校验 12 页的站内链接与锚点。Playwright 验证桌面安装选项标签、中文搜索「隔离」并打开对应页面，以及 390px 移动视口下的可读布局。

README 和仓库内技术指南更新后，重新打包 v0.1.9 源码候选，隔离 npx 版本、帮助和 project detect JSON 检查均通过。网站部署由独立 GitHub Pages 工作流负责。
