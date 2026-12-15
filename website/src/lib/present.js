const one = (selector) => document.querySelector(selector);
const slides = [...document.querySelectorAll('section')];
const dialog = one('dialog');
let current = 0;

function show(index) {
  current = Math.max(0, Math.min(slides.length - 1, index));
  slides.forEach((s, i) => {
    s.hidden = i !== current;
  });
  one('progress').value = current + 1;
  one('output').textContent = String(current + 1).padStart(2, '0') + ' / ' + slides.length;
  one('#back').disabled = current === 0;
  one('#next').textContent = current === slides.length - 1 ? '回到开头' : '下一页 →';
  one('main').scrollTop = 0;
  slides[current].querySelector('h1').focus({ preventScroll: true });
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

one('#notes').onclick = () => {
  const showNotes = one('#notes').getAttribute('aria-pressed') !== 'true';
  one('#notes').setAttribute('aria-pressed', String(showNotes));
  document.querySelectorAll('aside').forEach((n) => {
    n.hidden = !showNotes;
  });
  if (showNotes) slides[current].querySelector('aside').scrollIntoView({ block: 'nearest' });
};

if (!document.fullscreenEnabled) one('#full').hidden = true;
one('#full').onclick = () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
document.onfullscreenchange = () => {
  one('#full').textContent = document.fullscreenElement ? '退出全屏' : '全屏';
};

for (const button of document.querySelectorAll('.answer')) {
  button.onclick = () => {
    const open = button.getAttribute('aria-expanded') === 'false';
    for (const other of slides[current].querySelectorAll('.answer')) {
      const expanded = other === button && open;
      other.setAttribute('aria-expanded', String(expanded));
      document.getElementById(other.getAttribute('aria-controls')).hidden = !expanded;
    }
    if (open) button.parentElement.scrollIntoView({ block: 'nearest' });
  };
}
document.addEventListener('keydown', (e) => {
  if (dialog.open || e.altKey || e.metaKey || e.ctrlKey) return;
  const key = e.key.toLowerCase();
  if (['arrowright', 'pagedown'].includes(key)) show(current + 1);
  else if (['arrowleft', 'pageup'].includes(key)) show(current - 1);
  else if (key === 'n') one('#notes').click();
  else if (key === 'f' && document.fullscreenEnabled) one('#full').click();
  else return;
  e.preventDefault();
});
show(0);
