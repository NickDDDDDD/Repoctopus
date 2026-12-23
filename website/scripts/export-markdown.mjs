import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'node-html-parser';
import { NodeHtmlMarkdown } from 'node-html-markdown';

import { presentation } from './presentation.mjs';
import config from '../astro.config.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const base = new URL(config.base.replace(/\/$/, '') + '/', config.site);
const output = join(dist, 'markdown');
const load = (slug) => parse(readFileSync(join(dist, slug, 'index.html'), 'utf8'));
const md = new NodeHtmlMarkdown({ bulletMarker: '-', blockElements: ['summary', 'details'] });

// Export rendered prompts and commands so dynamic package URLs match the published guides.
function chapter(slug) {
  const page = load(slug);
  const title = page.querySelector('main h1').text;
  const root = page.querySelector('main .sl-markdown-content');
  const url = new URL(slug ? slug + '/' : '', base);
  const blocks = [];
  for (const pre of root.querySelectorAll('pre')) {
    const lines = parse(pre.innerHTML).querySelectorAll('.ec-line .code');
    const language = pre.getAttribute('data-language');
    const content = lines.map((line) => line.text).join('\n');
    const copied = pre.parentNode.querySelector('.copy button')?.getAttribute('data-code');
    if (!['text', 'powershell', 'yaml'].includes(language) || !content.trim())
      throw new Error('Expected a prompt, PowerShell command or YAML configuration: ' + url);
    if (copied?.replaceAll('\x7f', '\n') !== content)
      throw new Error('Copy button does not match the displayed block: ' + url);
    blocks.push({ language, content });
    pre.replaceWith(
      `<pre><code class="language-${language}">` +
        lines.map((l) => l.rawText).join('\n') +
        '</code></pre>',
    );
  }
  for (const el of root.querySelectorAll('script,style,svg,button,link,.sl-anchor-link,.sr-only'))
    el.remove();
  for (const a of root.querySelectorAll('a[href]')) {
    a.setAttribute('href', new URL(a.getAttribute('href'), url).href);
  }
  const body = md.translate(root.innerHTML).trim();
  if (
    blocks.some(
      ({ language, content }) => !body.includes('```' + language + '\n' + content + '\n```'),
    )
  )
    throw new Error('Example changed during Markdown export: ' + url);
  if (!body || /^import .*from /mu.test(body)) throw new Error('Invalid export for ' + url);
  return { title, slug, text: '# ' + title + '\n\n' + body + '\n' };
}

const slugs = new Set();
const sections = new Map();
for (const anchor of load('').querySelectorAll('#starlight__sidebar a[href]')) {
  const { pathname } = new URL(anchor.getAttribute('href'), base);
  if (!pathname.startsWith(base.pathname)) continue;
  const slug = pathname.slice(base.pathname.length).replace(/\/$/u, '');
  if (slugs.has(slug)) throw new Error('Duplicate navigation entry: ' + slug);
  slugs.add(slug);
  const section = anchor.closest('details')?.querySelector('summary')?.text.trim();
  if (slug && !section) throw new Error('Missing chapter for ' + slug);
  if (section) sections.set(slug, section);
}
if (!slugs.has('')) throw new Error('Missing documentation navigation');
mkdirSync(output, { recursive: true });
const chapters = [];
for (const slug of slugs) {
  const page = chapter(slug);
  writeFileSync(join(output, (slug.replaceAll('/', '-') || 'index') + '.md'), page.text);
  chapters.push(page);
}
// Keep individual exports unchanged. In the single handbook, mirror the sidebar hierarchy.
const handbook = [];
let current;
for (const page of chapters) {
  const section = sections.get(page.slug);
  if (section && section !== current) {
    current = section;
    handbook.push('# ' + section);
  }
  handbook.push(section ? page.text.replace(/^(#{1,5}) /gmu, '#$1 ') : page.text);
}
writeFileSync(join(output, 'repoctopus.md'), handbook.join('\n---\n\n'));
writeFileSync(join(dist, 'workshop.html'), presentation(chapters, base));
console.log('Exported ' + chapters.length + ' Markdown pages and a complete handbook');
