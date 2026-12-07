const overlay = document.getElementById('lightbox');
const imgEl = overlay.querySelector('.lightbox-image');
const titleEl = overlay.querySelector('.lightbox-title');
const counterEl = overlay.querySelector('.lightbox-counter');
const prevBtn = overlay.querySelector('.lightbox-prev');
const nextBtn = overlay.querySelector('.lightbox-next');
const closeBtn = overlay.querySelector('.lightbox-close');

let location = null;
let index = 0;
let returnFocusEl = null;
let inertedSiblings = [];

export function altFromPath(path) {
  const base = path.split('/').pop().replace(/\.[^.]+$/, '');
  const words = base.replace(/-\d+$/, '').replace(/-+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function focusables() {
  return [...overlay.querySelectorAll('button:not(:disabled)')];
}

function render() {
  if (!location) return;
  const photos = location.photos;
  imgEl.src = photos[index];
  imgEl.alt = altFromPath(photos[index]);
  titleEl.textContent = location.name;
  counterEl.textContent = `${index + 1} / ${photos.length}`;
  prevBtn.disabled = index === 0;
  nextBtn.disabled = index === photos.length - 1;
}

export function open(loc) {
  if (overlay.classList.contains('open')) { location = loc; index = 0; render(); return; }
  returnFocusEl = document.activeElement;
  location = loc;
  index = 0;
  render();
  overlay.classList.add('open');
  overlay.inert = false;
  inertedSiblings = [...document.body.children].filter(
    (el) => el !== overlay && el.tagName !== 'SCRIPT' && !el.inert
  );
  inertedSiblings.forEach((el) => { el.inert = true; });
  closeBtn.focus();
  document.addEventListener('keydown', onKey);
}

export function close() {
  if (!overlay.classList.contains('open')) return;
  overlay.classList.remove('open');
  overlay.inert = true;
  inertedSiblings.forEach((el) => { el.inert = false; });
  inertedSiblings = [];
  if (returnFocusEl && returnFocusEl !== document.body && document.contains(returnFocusEl)) {
    returnFocusEl.focus();
  }
  returnFocusEl = null;
  document.removeEventListener('keydown', onKey);
  imgEl.src = '';
  imgEl.alt = '';
  location = null;
}

function next() {
  if (location && index < location.photos.length - 1) {
    const hadFocus = document.activeElement === nextBtn;
    index++;
    render();
    if (hadFocus && nextBtn.disabled) (prevBtn.disabled ? closeBtn : prevBtn).focus();
  }
}

function prev() {
  if (location && index > 0) {
    const hadFocus = document.activeElement === prevBtn;
    index--;
    render();
    if (hadFocus && prevBtn.disabled) (nextBtn.disabled ? closeBtn : nextBtn).focus();
  }
}

function onKey(e) {
  if (e.key === 'Tab') {
    const items = focusables();
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const i = items.indexOf(document.activeElement);
    if (e.shiftKey && (i <= 0)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (i === -1 || i === items.length - 1)) { e.preventDefault(); first.focus(); }
    return;
  }
  if (e.key === 'Escape') close();
  else if (e.key === 'ArrowLeft') prev();
  else if (e.key === 'ArrowRight') next();
}

prevBtn.addEventListener('click', prev);
nextBtn.addEventListener('click', next);
closeBtn.addEventListener('click', close);
overlay.addEventListener('click', (e) => {
  if (e.target === overlay) close();
});
