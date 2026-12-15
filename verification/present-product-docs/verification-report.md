# 产品文档演示验证

Tested implementation commit: `d80895d092db463df1b7a73f38af1ab2beab0a57`

Package content SHA-256: `ebe4546e47ac5bbf9b3778653d91f151e9d2971efd661adeda6b88c7922a811f`

Package files: `512`

Package content bytes: `7285249`

14 个产品文档页面均可从标题进入对应章节，投屏页与 Markdown 直接使用渲染后的正文。构建校验页面、章节、链接、代码示例和 Markdown 导出。站点不再提供独立培训入口、情境题与问答。

Chrome 验证 1366×768 与 390×844 两种视口。检查各页演示入口与返回目标、全屏、目录、逐页翻页、当前页和完整手册下载。82 个演示页面在桌面尺寸下无需滚动，手机端 7 个较长章节需要纵向滚动。没有横向溢出。

安装包内容与 443bad08 对应候选一致，压缩包 SHA-256 为 145462a94f60270182d715088040fcad9340ef9cc9e4814d7405e54c48589667。已验证独立 npx 的版本、帮助及项目探测 JSON。
