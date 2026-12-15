const one = (selector) => document.querySelector(selector);
const slides = [...document.querySelectorAll('main > section')];
const dialog = one('dialog');
let current = 0;

function fit() {
  const main = one('main');
  const slide = slides[current];
  slide.style.fontSize = '';
  // Retain a readable minimum. Long code and smaller windows can scroll.
  let size = parseFloat(getComputedStyle(slide).fontSize);
  while (size > 17 && main.scrollHeight > main.clientHeight + 1) {
    size -= 1;
    slide.style.fontSize = size + 'px';
  }
}

function show(index) {
  current = Math.max(0, Math.min(slides.length - 1, index));
  const slide = slides[current];
  slides.forEach((s, i) => {
    s.hidden = i !== current;
  });
  one('progress').value = current + 1;
  one('output').textContent = String(current + 1).padStart(2, '0') + ' / ' + slides.length;
  one('#back').disabled = current === 0;
  one('#next').textContent = current === slides.length - 1 ? '回到开头' : '下一页 →';
  one('#doc').href = slide.dataset.doc;
  history.replaceState(null, '', '#' + slide.id);
  fit();
  one('main').scrollTop = 0;
  slide.querySelector('h1').focus({ preventScroll: true });
}

one('#back').onclick = () => show(current - 1);
one('#next').onclick = () => show((current + 1) % slides.length);
one('#menu').onclick = () => dialog.showModal();
one('#close').onclick = () => dialog.close();
for (const link of dialog.querySelectorAll('[data-go]')) {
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

document.addEventListener('keydown', (event) => {
  if (dialog.open || event.altKey || event.metaKey || event.ctrlKey) return;
  const key = event.key.toLowerCase();
  if (key === ' ' && !event.target.closest('a,button')) {
    event.preventDefault();
    show(current + 1);
    return;
  }
  if (['arrowright', 'pagedown'].includes(key)) show(current + 1);
  else if (['arrowleft', 'pageup'].includes(key)) show(current - 1);
  else if (key === 'f' && document.fullscreenEnabled) one('#full').click();
  else return;
  event.preventDefault();
});
window.addEventListener('resize', fit);
show(slides.findIndex((slide) => slide.id === location.hash.slice(1)));
