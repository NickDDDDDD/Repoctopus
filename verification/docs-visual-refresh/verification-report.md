# 文档站样式验证

Tested implementation commit: `f463a3c205e9647efd60925415ff6b7a8841d495`

Package content SHA-256: `de827c1e5ef5cd6797880b8082dd89649a96cfc955effd9f2f1b6906d711c5ba`

Package files: `503`

Package content bytes: `7163503`

- Built all 12 Pages routes. The static check passed links, anchors and document sidebars.
- Compared the rendered overview and installation guide in Chrome in both themes at desktop and mobile widths. Confirmed the shared mark, active navigation, table of contents, search, responsive installation tabs and no page overflow at 1,440, 800, 390 and 320 pixels.
- Copied the local installation command through the rendered code block and checked its text. The CLI package passed isolated npx version, help and project detection checks.
