const one = (selector) => document.querySelector(selector);
const slides = [...document.querySelectorAll('main > section')];
const dialog = one('dialog');
const chapterButtons = [...dialog.querySelectorAll('[data-go]')];
let current = 0;
let speaker;

// A local slide preview still opens the published guides.
if (location.protocol === 'file:') {
  for (const link of document.querySelectorAll('main section a')) {
    link.href = new URL(link.getAttribute('href'), one('main').dataset.site).href;
  }
}

function updateNotes() {
  if (!speaker || speaker.closed) return;
  const doc = speaker.document;
  const slide = slides[current];
  const { start, end } = slide.dataset;
  doc.querySelector('#schedule').textContent =
    current + 1 + ' / ' + slides.length + '　' + start + '–' + end + ' 分钟';
  doc.querySelector('h2').textContent = slide.querySelector('h1').textContent;
  doc
    .querySelector('article')
    .replaceChildren(slide.querySelector('template').content.cloneNode(true));
  doc.querySelector('#upcoming').textContent = slides[current + 1]
    ? '下一页　' + slides[current + 1].querySelector('h1').textContent
    : '演示结束';
  doc.querySelector('main').scrollTop = 0;
  doc.querySelector('#previous').disabled = !current;
  doc.querySelector('#forward').disabled = current === slides.length - 1;
}

one('#speaker').onclick = () => {
  if (speaker && !speaker.closed) return speaker.focus();
  speaker = window.open('', '_blank', 'popup,width=650,height=780');
  if (!speaker) {
    one('#speaker').textContent = '请允许弹窗后重试';
    return;
  }
  one('#speaker').textContent = '讲者备注 ↗';
  const doc = speaker.document;
  doc.title = 'Repoctopus 讲者备注';
  doc.documentElement.lang = 'zh-CN';
  doc.head.append(one('style').cloneNode(true));
  doc.body.className = 'speaker';
  doc.body.append(one('#notes').content.cloneNode(true));
  doc.querySelector('#previous').onclick = () => show(current - 1);
  doc.querySelector('#forward').onclick = () => show(current + 1);
  doc.addEventListener('keydown', navigate);
  updateNotes();
};
window.addEventListener('pagehide', () => speaker?.close());

function show(index) {
  current = Math.max(0, Math.min(slides.length - 1, index));
  const slide = slides[current];
  slides.forEach((s, i) => {
    s.hidden = i !== current;
    chapterButtons[i].setAttribute('aria-current', String(i === current));
  });
  one('progress').value = current + 1;
  one('output').textContent = String(current + 1).padStart(2, '0') + ' / ' + slides.length;
  one('#back').disabled = current === 0;
  one('#next').textContent = current === slides.length - 1 ? '回到开头' : '下一页 →';
  history.replaceState(null, '', '#' + slide.id);
  one('main').scrollTop = 0;
  updateNotes();
  if (document.hasFocus()) slide.querySelector('h1').focus({ preventScroll: true });
}

one('#back').onclick = () => show(current - 1);
one('#next').onclick = () => show((current + 1) % slides.length);
one('#menu').onclick = () => {
  dialog.showModal();
  chapterButtons[current].focus();
};
one('#close').onclick = () => dialog.close();
for (const link of chapterButtons) {
  link.onclick = () => {
    dialog.close();
    show(Number(link.dataset.go));
  };
}
if (!document.fullscreenEnabled) one('#full').hidden = true;
one('#full').onclick = () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
document.onfullscreenchange = () => {
  one('#full').textContent = document.fullscreenElement ? '退出全屏' : '全屏';
};

function navigate(event) {
  if (dialog.open || event.altKey || event.metaKey || event.ctrlKey) return;
  const key = event.key.toLowerCase();
  if (key === ' ' && event.target.closest('a,button')) return;
  if (['arrowright', 'pagedown', ' '].includes(key)) show(current + 1);
  else if (['arrowleft', 'pageup'].includes(key)) show(current - 1);
  else if (key === 'home') show(0);
  else if (key === 'end') show(slides.length - 1);
  else if (key === 's') one('#speaker').click();
  else if (key === 'f' && document.fullscreenEnabled) one('#full').click();
  else return;
  event.preventDefault();
}
function fromHash() {
  const id = location.hash.slice(1);
  const index = slides.findIndex((s) => s.id === id);
  // Old bookmarks for a long guide still open its topic.
  show(index < 0 ? slides.findIndex((s) => s.id === id.replace(/-\d+$/, '')) : index);
}
document.addEventListener('keydown', navigate);
window.addEventListener('hashchange', fromHash);
fromHash();
