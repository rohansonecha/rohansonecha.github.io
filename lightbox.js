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
let closeListener = null;

// Called after the lightbox closes, by any path (X, Escape, backdrop, close()).
export function onClose(fn) {
  closeListener = fn;
}

export function altFromPath(path) {
  const base = path.split('/').pop().replace(/\.[^.]+$/, '');
  const words = base.replace(/-\d+$/, '').replace(/-+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function focusables() {
  return [...overlay.querySelectorAll('button:not(:disabled)')];
}

// Resized WebP copies written by regen-variants.py (keep in sync with its SIZES).
const VARIANT_SIZES = [1000, 2000];
// Mirror the limits on the photo in styles.css:
// .lightbox-content max-width 80vw, .lightbox-image max-height 75vh.
const MAX_W_VW = 0.8;
const MAX_H_VH = 0.75;

let dims = {}; // "images/<place>/<name>.jpg" -> [width, height], from images-variants.json
let webp = false; // true once this browser has decoded a WebP
let preloads = []; // neighbour Image objects, kept so their loads are not dropped

const dimsLoaded = fetch('images-variants.json')
  .then((r) => (r.ok ? r.json() : {}))
  .then((d) => { dims = d; })
  .catch(() => {});

const probe = new Image();
const webpChecked = new Promise((resolve) => {
  probe.onload = () => {
    webp = probe.width > 0 && probe.height > 0;
    resolve();
  };
  probe.onerror = resolve;
});
probe.src = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';

// If the lightbox opened before these were ready, its preloads were JPEGs:
// redo them as WebP. The photo on screen stays the JPEG it already loaded.
export const ready = Promise.all([dimsLoaded, webpChecked]);
ready.then(() => { if (location) preloadNeighbours(); });

function variantPath(path, size) {
  return path.replace(/^images\//, 'images-sized/').replace(/\.jpe?g$/i, `-${size}.webp`);
}

// srcset and sizes for one photo, or null to show the original JPEG.
function sources(path) {
  const d = dims[path];
  if (!webp || !d) return null;
  const [w, h] = d;
  const long = Math.max(w, h);
  const seen = new Set();
  const srcset = [];
  for (const size of VARIANT_SIZES) {
    const width = Math.round(w * Math.min(1, size / long));
    if (seen.has(width)) continue;
    seen.add(width);
    srcset.push(`${variantPath(path, size)} ${width}w`);
  }
  const cssWidth = Math.min(window.innerWidth * MAX_W_VW, window.innerHeight * MAX_H_VH * (w / h));
  return { srcset: srcset.join(', '), sizes: `${Math.ceil(cssWidth)}px` };
}

function setImage(img, path) {
  const s = sources(path);
  if (s) {
    img.sizes = s.sizes;
    img.srcset = s.srcset;
  } else {
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
  }
  img.src = path;
}

function preloadNeighbours() {
  const photos = location.photos;
  preloads = [index - 1, index + 1]
    .filter((i) => i >= 0 && i < photos.length)
    .map((i) => {
      const img = new Image();
      setImage(img, photos[i]);
      return img;
    });
}

// Where a photo was taken ("New York, NY"): its own entry in the pin's places
// ("<folder>/<file>"), else its image folder's, else the pin's name.
function placeOf(loc, path) {
  const rel = path.replace(/^images\//, '');
  return loc.places?.[rel] || loc.places?.[rel.split('/')[0]] || loc.name;
}

// Index of the first photo from an image folder, or 0 if the pin has none.
export function firstIndexOf(loc, folder) {
  return Math.max(0, loc.photos.findIndex((p) => p.split('/')[1] === folder));
}

function render() {
  if (!location) return;
  const photos = location.photos;
  setImage(imgEl, photos[index]);
  imgEl.alt = altFromPath(photos[index]);
  titleEl.textContent = placeOf(location, photos[index]);
  counterEl.textContent = `${index + 1} / ${photos.length}`;
  prevBtn.disabled = index === 0;
  nextBtn.disabled = index === photos.length - 1;
  preloadNeighbours();
}

// start: index of the first photo to show.
export function open(loc, start = 0) {
  pressOnBackdrop = false; // a stale press from an earlier session must not close this one
  if (overlay.classList.contains('open')) { location = loc; index = start; render(); return; }
  returnFocusEl = document.activeElement;
  location = loc;
  index = start;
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
  imgEl.removeAttribute('srcset');
  imgEl.removeAttribute('sizes');
  imgEl.src = '';
  imgEl.alt = '';
  preloads = [];
  location = null;
  if (closeListener) closeListener();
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
// Close on a backdrop click only when the press also started on the backdrop.
// On touch, the browser fires a click after pointerup at the same spot; without this
// check, the tap that opened the lightbox from the globe would land on the new
// backdrop and close it again at once.
let pressOnBackdrop = false;
overlay.addEventListener('pointerdown', (e) => {
  pressOnBackdrop = e.target === overlay;
});
overlay.addEventListener('click', (e) => {
  if (e.target === overlay && pressOnBackdrop) close();
  pressOnBackdrop = false;
});
