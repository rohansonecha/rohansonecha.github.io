const overlay = document.getElementById('lightbox');
const prevBtn = overlay.querySelector('.lightbox-prev');
const nextBtn = overlay.querySelector('.lightbox-next');
const closeBtn = overlay.querySelector('.lightbox-close');

// Two figures (photo + caption): cur is on screen; spare is the neighbour that
// slides in beside it during a swipe. commit() swaps them, so the photo that
// slid in stays the same element and does not flash.
function slideParts(figure) {
  return {
    figure,
    img: figure.querySelector('.lightbox-image'),
    title: figure.querySelector('.lightbox-title'),
    counter: figure.querySelector('.lightbox-counter'),
  };
}
let cur = slideParts(overlay.querySelector('.lightbox-content'));
let spare = slideParts(cur.figure.cloneNode(true));
spare.figure.hidden = true;
cur.figure.after(spare.figure);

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
let preloads = new Map(); // photo index -> its Image, kept so the loads are not dropped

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
  preloads = new Map([index - 1, index + 1]
    .filter((i) => i >= 0 && i < photos.length)
    .map((i) => {
      const img = new Image();
      setImage(img, photos[i]);
      return [i, img];
    }));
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

function setCaption(slide, i) {
  slide.title.textContent = placeOf(location, location.photos[i]);
  slide.counter.textContent = `${i + 1} / ${location.photos.length}`;
}

function updateNav() {
  prevBtn.disabled = index === 0;
  nextBtn.disabled = index === location.photos.length - 1;
  preloadNeighbours();
}

function render() {
  if (!location) return;
  const path = location.photos[index];
  setImage(cur.img, path);
  cur.img.alt = altFromPath(path);
  setCaption(cur, index);
  updateNav();
}

// start: index of the first photo to show.
export function open(loc, start = 0) {
  resetGestures();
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
  resetGestures();
  overlay.classList.remove('open');
  overlay.inert = true;
  inertedSiblings.forEach((el) => { el.inert = false; });
  inertedSiblings = [];
  if (returnFocusEl && returnFocusEl !== document.body && document.contains(returnFocusEl)) {
    returnFocusEl.focus();
  }
  returnFocusEl = null;
  document.removeEventListener('keydown', onKey);
  for (const { img } of [cur, spare]) {
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    img.src = '';
    img.alt = '';
  }
  preloads = new Map();
  location = null;
  if (closeListener) closeListener();
}

// Changes index by dir (1 or -1) and runs show(). If that disables the focused
// arrow, focus moves to the other arrow, or to Close.
function step(dir, show) {
  const [btn, other] = dir > 0 ? [nextBtn, prevBtn] : [prevBtn, nextBtn];
  const hadFocus = document.activeElement === btn;
  index += dir;
  show();
  if (hadFocus && btn.disabled) (other.disabled ? closeBtn : other).focus();
}

function hasPhoto(i) {
  return !!location && i >= 0 && i < location.photos.length;
}

function next() {
  finishSlide();
  if (hasPhoto(index + 1)) step(1, render);
}

function prev() {
  finishSlide();
  if (hasPhoto(index - 1)) step(-1, render);
}

// Close on a backdrop click only when the press also started on the backdrop.
// On touch, the browser fires a click after pointerup at the same spot; without this
// check, the tap that opened the lightbox from the globe would land on the new
// backdrop and close it again at once.
let pressOnBackdrop = false;

// --- Swipe ---
// A finger drags the photo; the neighbour slides in beside it. The browser keeps
// vertical drags and pinches (touch-action on .lightbox).
const SLIDE_MS = 220;
const EDGE_PX = 24; // touches starting this near a side edge are the browser's back-swipe
const SLOP_PX = 10; // movement before a touch counts as a drag
const COMMIT_FRACTION = 0.2; // of the viewer's width: a drag this long changes photo
const FLICK_PX_PER_MS = 0.4; // a faster release changes photo after FLICK_MIN_PX
const FLICK_MIN_PX = 24;
const FLICK_WINDOW_MS = 100; // the release speed is measured over this time
const END_RESISTANCE = 0.25; // how much the photo follows at the first and last photo

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let slideTimer = 0;
let spareDir = 0; // side the spare is on: 1 = right (next), -1 = left (previous), 0 = hidden

function hideSpare() {
  spare.figure.hidden = true;
  spareDir = 0;
}

// Puts the photo at index + dir in the spare figure, or hides it past the ends.
function showSpare(dir) {
  if (dir === spareDir) return;
  hideSpare();
  const i = index + dir;
  if (dir === 0 || !hasPhoto(i)) return;
  const path = location.photos[i];
  let img = preloads.get(i);
  if (!img) {
    img = new Image();
    setImage(img, path);
  }
  img.className = 'lightbox-image';
  img.alt = altFromPath(path);
  spare.img.replaceWith(img);
  spare.img = img;
  setCaption(spare, i);
  spare.figure.setAttribute('aria-hidden', 'true');
  spare.figure.hidden = false;
  spareDir = dir;
}

// Moves the current photo to x px from the centre, the spare beside it.
function place(x, animate) {
  const transition = animate ? `transform ${SLIDE_MS}ms ease-out` : 'none';
  const width = overlay.clientWidth;
  for (const [slide, at] of [[cur, x], [spare, x + spareDir * width]]) {
    slide.figure.style.transition = transition;
    slide.figure.style.transform = `translateX(${at}px)`;
  }
}

// Ends a running slide at once: current photo centred, spare hidden.
function finishSlide() {
  clearTimeout(slideTimer);
  slideTimer = 0;
  hideSpare();
  for (const { figure } of [cur, spare]) {
    figure.style.transition = '';
    figure.style.transform = '';
  }
}

// Slides the current photo to the centre from wherever it is.
function settle() {
  if (reduceMotion.matches) { finishSlide(); return; }
  cur.figure.getBoundingClientRect(); // apply the start position before animating
  place(0, true);
  slideTimer = setTimeout(finishSlide, SLIDE_MS + 30);
}

// Makes the spare (the photo at index + dir) the current photo and slides it in.
// x: where the outgoing photo is now, px from the centre.
function commit(dir, x) {
  step(dir, () => {
    [cur, spare] = [spare, cur];
    cur.figure.removeAttribute('aria-hidden');
    spare.figure.setAttribute('aria-hidden', 'true');
    spareDir = -dir;
    updateNav();
  });
  place(x + dir * overlay.clientWidth, false);
  settle();
}

function zoomed() {
  return (window.visualViewport?.scale ?? 1) > 1.01;
}

function syncZoomed() {
  overlay.classList.toggle('zoomed', zoomed());
}
window.visualViewport?.addEventListener('resize', syncZoomed);

const touches = new Set(); // pointerIds of the fingers on the viewer
let drag = null; // { id, x0, y0, active, dx, samples: [{ t, x }] }
let swallowClick = false; // the press became a drag: its click must not act

function onSwipeDown(e) {
  if (e.pointerType === 'mouse') return;
  if (e.isPrimary) touches.clear(); // a first finger: earlier ones are gone
  touches.add(e.pointerId);
  if (touches.size > 1) { cancelDrag(); return; }
  finishSlide();
  drag = null;
  if (!location || zoomed()) return;
  if (e.clientX < EDGE_PX || e.clientX > overlay.clientWidth - EDGE_PX) return;
  drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, active: false, dx: 0, samples: [{ t: e.timeStamp, x: e.clientX }] };
}

function onSwipeMove(e) {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.active) {
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    if (Math.hypot(dx, dy) < SLOP_PX) return;
    if (Math.abs(dx) <= Math.abs(dy)) { drag = null; return; }
    drag.active = true;
    // Leave out only the slop, so the photo does not jump and no other movement is lost.
    drag.x0 += Math.sign(dx) * Math.min(Math.abs(dx), SLOP_PX);
    swallowClick = true;
    pressOnBackdrop = false;
    // showSpare() may remove the touched photo: send the rest of the touch to the overlay.
    if (e.type === 'pointermove') overlay.setPointerCapture(e.pointerId);
  }
  drag.dx = e.clientX - drag.x0;
  drag.samples.push({ t: e.timeStamp, x: e.clientX });
  // Always keep two samples: a busy page may deliver only a few moves.
  while (drag.samples.length > 2 && e.timeStamp - drag.samples[0].t > FLICK_WINDOW_MS) drag.samples.shift();
  showSpare(-Math.sign(drag.dx));
  place(offset(drag.dx), false);
}

// Where the photo is for a finger movement of dx: less than dx past the ends.
function offset(dx) {
  return hasPhoto(index - Math.sign(dx)) ? dx : dx * END_RESISTANCE;
}

function onSwipeUp(e) {
  touches.delete(e.pointerId);
  if (!drag || e.pointerId !== drag.id) return;
  onSwipeMove(e); // the release can carry movement that no move event reported
  if (!drag) return;
  const { active, dx, samples } = drag;
  drag = null;
  if (!active) return;
  const speed = (e.clientX - samples[0].x) / Math.max(1, e.timeStamp - samples[0].t);
  const toward = speed * Math.sign(dx); // > 0: still moving away from the centre
  const far = Math.abs(dx) >= overlay.clientWidth * COMMIT_FRACTION && toward > -FLICK_PX_PER_MS;
  const flick = Math.abs(dx) >= FLICK_MIN_PX && toward >= FLICK_PX_PER_MS;
  const dir = -Math.sign(dx);
  if (dir !== 0 && (far || flick) && hasPhoto(index + dir)) commit(dir, dx);
  else settle();
}

// A second finger, or the browser taking the touch over: the photo goes back.
function cancelDrag() {
  const active = drag?.active;
  drag = null;
  if (active) settle();
}

function onSwipeCancel(e) {
  touches.delete(e.pointerId);
  if (drag && e.pointerId === drag.id) cancelDrag();
}

function resetGestures() {
  drag = null;
  touches.clear();
  swallowClick = false;
  resetWheel();
  finishSlide();
  syncZoomed();
}

overlay.addEventListener('pointermove', onSwipeMove);
overlay.addEventListener('pointerup', onSwipeUp);
overlay.addEventListener('pointercancel', onSwipeCancel);

// --- Trackpad: a two-finger horizontal swipe changes one photo ---
const WHEEL_STEP_PX = 50;
const WHEEL_QUIET_MS = 150; // no wheel events for this long: the swipe is over
const WHEEL_PUSH_PX = 20; // smallest event that can be a new push during momentum

let wheelTimer = 0;
let wheelSum = 0;
let wheelLock = null; // after a step: { dir, peak, low } until the next swipe

function resetWheel() {
  clearTimeout(wheelTimer);
  wheelSum = 0;
  wheelLock = null;
}

// After a step the trackpad keeps sending shrinking momentum events. A new swipe
// is a reversal, or events that shrank below half the peak and then doubled.
function isNewPush(dx) {
  const size = Math.abs(dx);
  if (Math.sign(dx) !== wheelLock.dir) return size >= WHEEL_PUSH_PX / 2;
  wheelLock.peak = Math.max(wheelLock.peak, size);
  if (size < wheelLock.peak / 2) wheelLock.low = Math.min(wheelLock.low, size);
  return size >= WHEEL_PUSH_PX && size >= wheelLock.low * 2;
}

function onWheel(e) {
  if (e.ctrlKey || zoomed()) return; // a trackpad pinch, or panning a zoomed page
  e.preventDefault(); // nothing scrolls here; stops the browser's swipe to go Back
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(resetWheel, WHEEL_QUIET_MS);
  if (drag || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
  const dx = e.deltaX * (e.deltaMode === 1 ? 16 : 1); // mode 1 counts lines
  if (wheelLock) {
    if (!isNewPush(dx)) return;
    wheelLock = null;
    wheelSum = 0;
  }
  wheelSum += dx;
  if (Math.abs(wheelSum) < WHEEL_STEP_PX) return;
  const dir = Math.sign(wheelSum);
  wheelLock = { dir, peak: Math.abs(dx), low: Infinity };
  finishSlide();
  if (!hasPhoto(index + dir)) return;
  showSpare(dir);
  commit(dir, 0);
}
overlay.addEventListener('wheel', onWheel, { passive: false });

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

// The click that can follow a swipe must not press a button or close the viewer.
// Keyboard clicks (detail 0) always pass.
overlay.addEventListener('click', (e) => {
  if (swallowClick && e.detail > 0) e.stopPropagation();
  swallowClick = false;
}, { capture: true });
prevBtn.addEventListener('click', prev);
nextBtn.addEventListener('click', next);
closeBtn.addEventListener('click', close);
overlay.addEventListener('pointerdown', (e) => {
  pressOnBackdrop = e.target === overlay;
  swallowClick = false;
  onSwipeDown(e);
});
overlay.addEventListener('click', (e) => {
  if (e.target === overlay && pressOnBackdrop) close();
  pressOnBackdrop = false;
});
