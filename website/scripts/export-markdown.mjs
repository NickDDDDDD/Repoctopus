import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'node-html-parser';
import { NodeHtmlMarkdown } from 'node-html-markdown';

import config from '../astro.config.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const base = new URL(config.base.replace(/\/$/, '') + '/', config.site);
const output = join(dist, 'markdown');
const load = (slug) => parse(readFileSync(join(dist, slug, 'index.html'), 'utf8'));
const md = new NodeHtmlMarkdown({ bulletMarker: '-', blockElements: ['summary', 'details'] });

// Export rendered content so CLI versions, exercises and all installation tabs
// match the published pages without shipping MDX components or site navigation.
function chapter(slug) {
  const page = load(slug);
  const title = page.querySelector('main h1').text;
  const root = page.querySelector('main .sl-markdown-content');
  const url = new URL(slug ? slug + '/' : '', base);
  for (const tab of root.querySelectorAll('[role="tabpanel"]')) {
    const label = root.querySelector('#' + tab.getAttribute('aria-labelledby')).rawText;
    tab.replaceWith('<h3>' + label + '</h3>' + tab.innerHTML);
  }
  for (const el of root.querySelectorAll(
    'script,style,svg,button,link,.sl-anchor-link,[role="tablist"],.sr-only',
  ))
    el.remove();
  const examples = [];
  for (const pre of root.querySelectorAll('pre')) {
    const lines = parse(pre.innerHTML).querySelectorAll('.ec-line .code');
    if (!lines.length) throw new Error('Unrecognized code block in ' + url);
    examples.push(lines.map((line) => line.text).join('\n'));
    const lang = pre.getAttribute('data-language') ?? '';
    pre.replaceWith(
      '<pre><code class="language-' +
        lang +
        '">' +
        lines.map((l) => l.rawText).join('\n') +
        '</code></pre>',
    );
  }
  for (const a of root.querySelectorAll('a[href]')) {
    a.setAttribute('href', new URL(a.getAttribute('href'), url).href);
  }
  for (const item of root.querySelectorAll('.practice-map a')) {
    const heading = item.querySelector('strong').text.replace(/^\d+/, '').trim();
    const description = item.querySelector('small').rawText;
    item.replaceWith(
      '<p><a href="' + item.getAttribute('href') + '">' + heading + '</a>　' + description + '</p>',
    );
  }
  const body = md.translate(root.innerHTML).trim();
  if (examples.some((example) => !body.includes(example)))
    throw new Error('Code changed during Markdown export: ' + url);
  if (!body || /<Practice |^import .*from /mu.test(body))
    throw new Error('Invalid export for ' + url);
  return '# ' + title + '\n\n' + body + '\n';
}

const slugs = new Set();
for (const anchor of load('').querySelectorAll('#starlight__sidebar a[href]')) {
  const { pathname } = new URL(anchor.getAttribute('href'), base);
  if (pathname.startsWith(base.pathname))
    slugs.add(pathname.slice(base.pathname.length).replace(/\/$/, ''));
}
if (!slugs.has('') || !slugs.has('training')) throw new Error('Missing documentation navigation');
mkdirSync(output, { recursive: true });
const chapters = [];
for (const slug of slugs) {
  const text = chapter(slug);
  writeFileSync(join(output, (slug.replaceAll('/', '-') || 'index') + '.md'), text);
  chapters.push(text);
}
writeFileSync(join(output, 'repoctopus.md'), chapters.join('\n---\n\n'));
console.log('Exported ' + chapters.length + ' Markdown pages and a complete handbook');
