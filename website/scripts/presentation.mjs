import { readFileSync } from 'node:fs';
import { talk } from '../src/lib/talk.mjs';

const source = (file) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const escape = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function exhibit({ kind, command, rows }) {
  if (command) return '<pre><code>' + escape(command) + '</code></pre>';
  if (!rows) return '';
  if (kind === 'architecture') {
    return (
      '<ol class="run-path" aria-label="一次任务的双向调用关系">' +
      rows
        .map(
          ([name, role]) => `<li><strong>${escape(name)}</strong><span>${escape(role)}</span></li>`,
        )
        .join('') +
      '</ol>'
    );
  }
  if (kind === 'case' || kind === 'evidence') {
    return `<table><thead><tr><th>接口响应</th><th>设置页显示</th></tr></thead>
      <tbody>${rows.map(([input, output]) => `<tr><td>${escape(input)}</td><td>${escape(output)}</td></tr>`).join('')}</tbody></table>`;
  }
  return `<dl>${rows
    .map(
      ([label, value, detail]) => `<div>
    <dt>${escape(label)}</dt><dd>${escape(value)}${detail ? '<small>' + escape(detail) + '</small>' : ''}</dd>
  </div>`,
    )
    .join('')}</dl>`;
}

// Use chapter metadata only. The handbook and slides serve different reading speeds.
export function presentation(chapters, base) {
  const titles = new Map(chapters.map(({ slug, title }) => [slug, title]));
  const counts = new Map();
  const links = [];
  let minutes = 0;
  const slides = talk.map((slide, index) => {
    const { doc, title, lead, notes, takeaway, kind = 'rows' } = slide;
    if (!titles.has(doc) || !notes?.length || !Number.isInteger(slide.minutes) || slide.minutes < 1)
      throw new Error('Invalid presentation topic: ' + title);
    const key = doc.replaceAll('/', '-') || 'index';
    const n = counts.get(key) ?? 0;
    counts.set(key, n + 1);
    const id = n ? key + '-' + n : key;
    const start = minutes;
    minutes += slide.minutes;
    links.push(
      `<button data-go="${index}"><span>${String(index + 1).padStart(2, '0')}</span>${escape(title)}<span>${slide.minutes} 分钟</span></button>`,
    );
    return `<section id="${id}" class="${kind}" data-start="${start}" data-end="${minutes}" ${index ? 'hidden' : ''}>
      ${kind === 'cover' ? '<p class="intro">团队开发工作流</p>' : ''}
      <h1 tabindex="-1">${escape(title)}</h1>
      ${lead ? '<p class="lead">' + escape(lead) + '</p>' : ''}
      ${exhibit(slide)}
      ${takeaway ? '<p class="takeaway">' + escape(takeaway) + '</p>' : ''}
      <a href="${doc ? doc + '/' : './'}" target="_blank" rel="noopener">产品文档　${escape(titles.get(doc))} ↗</a>
      <template><ul>${notes.map((note) => '<li>' + escape(note) + '</li>').join('')}</ul></template>
    </section>`;
  });
  if (minutes !== 30) throw new Error('Check the presentation schedule: ' + minutes + ' minutes');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Repoctopus 跨仓开发演示</title><style>${source('styles/workshop.css')}\n${source('styles/architecture.css')}</style></head>
<body>
<header><strong><img width="34" height="34" src="favicon.ico" alt=""> Repoctopus</strong>
<nav aria-label="演示工具"><button id="menu">目录</button><button id="speaker" title="在独立窗口打开讲者备注 (S)">讲者备注 ↗</button><button id="full" title="快捷键 F">全屏</button></nav></header>
<dialog aria-label="演示目录"><div><strong>演示目录　约 ${minutes} 分钟</strong><button id="close">关闭</button></div>${links.join('')}</dialog>
<main data-site="${base.href}">${slides.join('')}</main>
<footer><output aria-live="polite"></output>
<progress aria-label="演示进度" max="${slides.length}" value="1"></progress>
<button id="back" aria-label="上一页">←</button><button id="next">下一页 →</button></footer>
<template id="notes">
  <header><strong>讲者备注</strong><span id="schedule"></span></header>
  <main><h2></h2><article></article><p id="upcoming"></p></main>
  <footer><button id="previous">上一页</button><button id="forward">下一页</button></footer>
</template>
<script>${source('lib/present.js')}</script></body></html>`;
}
