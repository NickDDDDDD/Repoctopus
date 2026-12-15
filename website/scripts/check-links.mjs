import { globSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import config from '../astro.config.mjs';

const distribution = fileURLToPath(new URL('../dist/', import.meta.url));
const base = new URL(`${config.base.replace(/\/$/u, '')}/`, config.site);
const files = new Set(
  globSync('**/*', { cwd: distribution })
    .filter((file) => statSync(join(distribution, file)).isFile())
    .map((file) => file.replaceAll('\\', '/')),
);
const pages = new Map(
  [...files]
    .filter((file) => file.endsWith('.html'))
    .map((file) => [file, readFileSync(join(distribution, file), 'utf8')]),
);
const anchors = new Map(
  [...pages].map(([file, html]) => [
    file,
    new Set([...html.matchAll(/\sid="([^"]+)"/gu)].map((match) => match[1])),
  ]),
);
const errors = [];
for (const [file, html] of pages) {
  if (file.endsWith('index.html') && !anchors.get(file).has('starlight__sidebar')) {
    errors.push(`${file}: expected the documentation sidebar`);
  }
  const current = new URL(file.replace(/(^|\/)index\.html$/u, '$1'), base);
  for (const [, href] of html.matchAll(/<a\b[^>]*?\shref="([^"]+)"/gu)) {
    const url = new URL(href, current);
    if (url.origin !== base.origin) continue;
    const relative = decodeURIComponent(url.pathname.slice(base.pathname.length));
    const target = relative === '' || relative.endsWith('/') ? `${relative}index.html` : relative;
    if (!url.pathname.startsWith(base.pathname) || !files.has(target)) {
      errors.push(`${file}: missing ${href}`);
    } else if (
      url.hash &&
      anchors.has(target) &&
      !anchors.get(target).has(decodeURIComponent(url.hash.slice(1)))
    ) {
      errors.push(`${file}: missing anchor ${href}`);
    }
  }
}
const workshop = pages.get('workshop.html');
if (!workshop || !workshop.includes('<section') || !workshop.includes('aria-controls="answer-')) {
  errors.push('Expected workshop.html with interactive practice');
} else if (/<(?:script|link|img|iframe)\b[^>]*\s(?:src|href)=|@import\s|url\(/iu.test(workshop)) {
  errors.push('Keep the training session usable offline without external assets');
}
if (errors.length) throw new Error(errors.join('\n'));
console.log(`Verified links, anchors and documentation sidebars under ${base.pathname}`);
