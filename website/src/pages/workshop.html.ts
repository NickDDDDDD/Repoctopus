import { practice } from '../lib/practice';
import { chapters } from '../lib/workshop';
import styles from '../styles/workshop.css?raw';
import client from '../lib/present.js?raw';

const escape = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const number = (n: number) => String(n).padStart(2, '0');

// Keep the projected session usable from a file:// URL without a server or a network.
export function GET() {
  const slides = chapters.flatMap(({ topic, minutes, slides }) =>
    slides.map((slide) => ({ ...slide, topic, minutes })),
  );
  const sections = slides
    .map((slide, index) => {
      const quiz = slide.quiz ? practice[slide.quiz] : undefined;
      const content = quiz
        ? `
      <h2>${escape(quiz.question)}</h2>
      <div class="choices">${quiz.answers
        .map(
          ([choice, response], i) => `
        <div>
          <button class="answer" aria-expanded="false" aria-controls="answer-${index}-${i}">
            <b>${i === 0 ? 'A' : 'B'}</b>${escape(choice)}
          </button>
          <p class="feedback" id="answer-${index}-${i}" hidden>${escape(response)}</p>
        </div>`,
        )
        .join('')}</div>`
        : slide.command
          ? `<pre>${escape(slide.command)}</pre>`
          : `<dl>${slide
              .points!.map(
                ([label, text]) => `<div><dt>${escape(label)}</dt><dd>${escape(text)}</dd></div>`,
              )
              .join('')}</dl>`;
      return `<section aria-label="第 ${index + 1} 页" ${index ? 'hidden' : ''}>
      <div class="topic">${slide.minutes} 分钟　 /　${escape(slide.topic)}</div>
      <h1 tabindex="-1">${escape(slide.title)}</h1>
      <p class="lead">${escape(slide.lead)}</p>
      ${content}
      <aside hidden><strong>讲解提示</strong>　${escape(slide.notes)}</aside>
    </section>`;
    })
    .join('');
  const links = chapters
    .map(
      ({ topic, minutes }) =>
        `<button data-go="${slides.findIndex((s) => s.topic === topic)}">${minutes}　${escape(topic)}</button>`,
    )
    .join('');
  return new Response(
    `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Repoctopus · 团队实战课</title><style>${styles}</style></head>
<body>
<header><strong><svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" d="M1 2h22v5H1zm0 8h14v5H1zm0 8h22v5H1z"/></svg> Repoctopus</strong>
<div><button id="menu">目录</button><button id="notes" aria-pressed="false" title="快捷键 N">讲解提示</button><button id="full" title="快捷键 F">全屏</button></div></header>
<dialog aria-label="课程目录">${links}<button id="close">返回课程</button></dialog>
<main>${sections}</main>
<footer><output aria-live="polite">01 / ${number(slides.length)}</output>
<progress aria-label="课程进度" max="${slides.length}" value="1"></progress>
<button id="back" aria-label="上一页">←</button><button id="next">下一页 →</button></footer>
<script>${client}</script></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}
