import { readFileSync } from 'node:fs';

const source = (file) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const escape = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// Group the actual guide by section. Consecutive headings without any content
// (e.g. an H2 introducing three H3s) do not become blank slides.
export function presentation(chapters) {
  const slides = [];
  const links = [];
  for (const { title, slug, root } of chapters) {
    const key = slug.replaceAll('/', '-') || 'index';
    links.push(`<button data-go="${slides.length}">${escape(title)}</button>`);
    for (const node of root.querySelectorAll('starlight-tabs, .sl-heading-wrapper, details')) {
      node.replaceWith(node.innerHTML);
    }
    for (const node of root.querySelectorAll('[id]')) node.removeAttribute('id');
    let heading = title;
    let blocks = [];
    let number = 0;
    function flush() {
      if (!blocks.length) return;
      const id = number === 0 ? key : key + '-' + number;
      slides.push(`<section id="${id}" data-doc="${slug ? slug + '/' : './'}" ${slides.length ? 'hidden' : ''}>
        <div class="topic">${escape(title === heading ? 'Repoctopus' : title)}</div>
        <h1 tabindex="-1">${escape(heading)}</h1>
        <div class="content">${blocks.join('\n')}</div>
      </section>`);
      blocks = [];
      number++;
    }
    for (const node of root.childNodes) {
      if (!node.text.trim()) continue;
      if (['H2', 'H3', 'SUMMARY'].includes(node.tagName)) {
        flush();
        heading = node.text.trim();
      } else blocks.push(node.toString());
    }
    flush();
    if (!number) throw new Error('Empty presentation chapter: ' + title);
  }
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Repoctopus · 产品文档演示</title><style>${source('styles/workshop.css')}</style></head>
<body>
<header><strong><svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" d="M1 2h22v5H1zm0 8h14v5H1zm0 8h22v5H1z"/></svg> Repoctopus</strong>
<div><a id="doc" href="./">返回文档</a><button id="menu">目录</button><button id="full" title="快捷键 F">全屏</button></div></header>
<dialog aria-label="文档目录">${links.join('')}<button id="close">返回演示</button></dialog>
<main>${slides.join('')}</main>
<footer><output aria-live="polite"></output>
<progress aria-label="演示进度" max="${slides.length}" value="1"></progress>
<button id="back" aria-label="上一页">←</button><button id="next">下一页 →</button></footer>
<script>${source('lib/present.js')}</script></body></html>`;
}
