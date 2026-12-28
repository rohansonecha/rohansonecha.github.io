const overlay = document.getElementById('lightbox');
const prevBtn = overlay.querySelector('.lightbox-prev');
const nextBtn = overlay.querySelector('.lightbox-next');
const closeBtn = overlay.querySelector('.lightbox-close');
const status = overlay.querySelector('.lightbox-status');
const NAV = [[prevBtn, -1], [nextBtn, 1]];

// --- State ---
// The current photo is in the middle; the edges of the previous and next photo show
// left and right, smaller and paler. pos says where the viewer is, counted in photos:
// a whole number is a photo at rest, 0.3 is 30% of the way to the next one. pos does
// not wrap: with n photos, -1 is the last photo and n is the first again.
let location = null;
let pos = 0;
let target = 0; // the photo pos is at or moving to
let velocity = 0; // photos per second
let frame = 0; // the requestAnimationFrame of a running move, or 0
let geo = null; // sizes for this window and location, from measure()
let hovered = 0; // -1 or 1 while the mouse is on that neighbour
const slides = new Map(); // whole number -> { img, caption }, for the photos near pos

let returnFocusEl = null;
let inertedSiblings = [];
let closeListener = null;

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

// Called after the lightbox closes, by any path (X, Escape, backdrop, close()).
export function onClose(fn) {
  closeListener = fn;
}

const lerp = (a, b, t) => a + (b - a) * t;
const indexOf = (k) => ((k % location.photos.length) + location.photos.length) % location.photos.length;
const photoAt = (k) => location.photos[indexOf(k)];

// Three or more photos go round. One or two have ends: with two, going round would
// show the same photo on both sides.
function clamp(k) {
  const n = location.photos.length;
  return n > 2 ? k : Math.max(0, Math.min(n - 1, k));
}
const hasPhoto = (k) => clamp(k) === k;

// A drag past an end moves the photo only a little.
const END_RESISTANCE = 0.2;
const resist = (x) => clamp(x) + (x - clamp(x)) * END_RESISTANCE;

export function altFromPath(path) {
  const base = path.split('/').pop().replace(/\.[^.]+$/, '');
  const words = base.replace(/-\d+$/, '').replace(/-+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Resized WebP copies written by regen-variants.py (keep in sync with its SIZES).
const VARIANT_SIZES = [1000, 2000];
let dims = {}; // "images/<place>/<name>.jpg" -> [width, height], from images-variants.json
let webp = false; // true once this browser has decoded a WebP
let preloads = []; // Images two photos away, kept so the loads are not dropped

const dimsLoaded = fetch('images-variants.json')
  .then((r) => (r.ok ? r.json() : {}))
  .then((d) => { dims = { ...dims, ...d }; })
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

// Pages opened by their own URL wait for this. If the lightbox opened earlier (a click
// on the globe), the photos get their real sizes now.
export const ready = Promise.all([dimsLoaded, webpChecked]);
ready.then(() => { if (location) layout(); });

function variantPath(path, size) {
  return path.replace(/^images\//, 'images-sized/').replace(/\.jpe?g$/i, `-${size}.webp`);
}

// srcset for one photo, or null to show the original JPEG.
function srcsetOf(path) {
  if (!webp || !dims[path]) return null;
  const [w, h] = dims[path];
  const long = Math.max(w, h);
  const widths = new Map(); // width -> its smallest file
  for (const size of VARIANT_SIZES) {
    const width = Math.round(w * Math.min(1, size / long));
    if (!widths.has(width)) widths.set(width, variantPath(path, size));
  }
  return [...widths].map(([width, file]) => `${file} ${width}w`).join(', ');
}

function setSource(img, path) {
  const srcset = srcsetOf(path);
  if (srcset) {
    img.sizes = `${Math.ceil(sizeOf(path).w)}px`;
    img.srcset = srcset;
  }
  img.src = path;
}

// Where a photo was taken ("New York, NY"): its own entry in the pin's places
// ("<folder>/<file>"), else its image folder's, else the pin's name.
function placeOf(loc, path) {
  const rel = path.replace(/^images\//, '');
  return loc.places?.[rel] || loc.places?.[rel.split('/')[0]] || loc.name;
}

// --- Layout ---
const MAX_W = 0.8; // of the viewer's width: the current photo
const MAX_H = 0.75; // of the viewer's height
const CAPTION_GAP = 20; // px between photo and caption
const CAPTION_H = 26; // line-height of .lightbox-caption in styles.css
const SMALL = 0.75; // size of a neighbour, relative to its size as the current photo
const PALE = 0.6; // opacity of a neighbour
const PALE_HOVER = 0.9;
const MAX_PEEK = 0.13; // of the viewer's width: the visible part of a neighbour

function measure() {
  const W = overlay.clientWidth;
  const H = overlay.clientHeight;
  geo = { W, H, cy: (H - CAPTION_GAP - CAPTION_H) / 2 };
  const gap = Math.max(12, W * 0.03);
  const widest = Math.max(...location.photos.map((p) => sizeOf(p).w));
  const peek = Math.min((W - widest) / 2 - gap, W * MAX_PEEK);
  Object.assign(geo, { gap, peek, edge: W / 2 - peek }); // edge: from the centre to a neighbour
}

// The size of a photo when it is the current one. 3:2 until its real size is known.
function sizeOf(path) {
  const [w, h] = dims[path] ?? [3000, 2000];
  const maxH = Math.min(geo.H * MAX_H, geo.H - 2 * (CAPTION_GAP + CAPTION_H) - 16);
  const f = Math.min((geo.W * MAX_W) / w, maxH / h, 1);
  return { w: w * f, h: h * f };
}

// Where photo k is while the viewer is at pos; x is from the viewer's centre. Between
// two photos every edge moves in a straight line, so photos never overlap.
function boxOf(k) {
  const away = Math.abs(k - pos);
  const side = Math.sign(k - pos) || 1;
  const { w, h } = sizeOf(photoAt(k));
  const t = Math.min(away, 1); // 0: current photo, 1: neighbour
  const scale = lerp(1, SMALL, t);
  const inner = away <= 1
    ? lerp(-w / 2, geo.edge, away)
    : geo.edge + (away - 1) * (SMALL * sizeOf(photoAt(k - side)).w + geo.gap);
  return { w, h, scale, t, x: side * (inner + (w * scale) / 2) };
}

// How far a finger moves to bring in the next photo, px.
function travel() {
  return geo.edge + (SMALL * sizeOf(photoAt(Math.round(pos))).w) / 2;
}

// --- Drawing ---
function makeSlide(k) {
  const path = photoAt(k);
  const img = new Image();
  img.className = 'lightbox-image';
  img.draggable = false;
  img.alt = altFromPath(path);
  img.addEventListener('load', () => {
    if (dims[path]) return; // not in images-variants.json: use the size of the file
    dims[path] = [img.naturalWidth, img.naturalHeight];
    if (location) layout();
  });
  setSource(img, path);
  const caption = document.createElement('div');
  caption.className = 'lightbox-caption';
  caption.textContent = placeOf(location, path);
  overlay.prepend(img, caption);
  return { img, caption };
}

function removeSlide(k) {
  const { img, caption } = slides.get(k);
  img.remove();
  caption.remove();
  slides.delete(k);
}

// Puts every photo near pos in its place.
function draw() {
  const first = Math.ceil(pos - 1.999);
  const last = Math.floor(pos + 1.999);
  for (const k of [...slides.keys()]) if (k < first || k > last) removeSlide(k);
  for (let k = first; k <= last; k++) {
    if (!hasPhoto(k)) continue;
    if (!slides.has(k)) slides.set(k, makeSlide(k));
    const { img, caption } = slides.get(k);
    const { w, h, scale, t, x } = boxOf(k);
    const current = k === Math.round(pos);
    const pale = hovered !== 0 && Math.sign(k - pos) === hovered ? PALE_HOVER : PALE;
    img.style.width = `${w}px`;
    img.style.height = `${h}px`;
    img.style.transform = `translate(${x - w / 2}px, ${geo.cy - h / 2}px) scale(${scale})`;
    img.style.opacity = lerp(1, pale, t);
    img.style.zIndex = current ? 2 : 1;
    caption.style.transform = `translate(calc(${x}px - 50%), ${geo.cy + (h * scale) / 2 + CAPTION_GAP}px)`;
    caption.style.opacity = Math.max(0, 1 - 2.2 * t); // gone before the next one shows
    for (const el of [img, caption]) {
      if (current) el.removeAttribute('aria-hidden');
      else el.setAttribute('aria-hidden', 'true');
    }
  }
}

// The buttons lie over the visible part of the neighbours, a little larger for fingers.
function placeButtons() {
  const focused = document.activeElement;
  for (const [btn, dir] of NAV) {
    btn.hidden = !hasPhoto(target + dir);
    if (btn.hidden) {
      if (hovered === dir) hovered = 0;
      continue;
    }
    const h = Math.max(88, sizeOf(photoAt(target + dir)).h * SMALL + 16);
    btn.style.width = `${Math.max(40, geo.peek + 8)}px`;
    btn.style.height = `${h}px`;
    btn.style.top = `${geo.cy - h / 2}px`;
  }
  // At an end the button just used goes away: focus moves to the other one.
  if (focused === prevBtn && prevBtn.hidden) nextBtn.focus({ focusVisible: false });
  if (focused === nextBtn && nextBtn.hidden) prevBtn.focus({ focusVisible: false });
}

// Runs when the photo to rest on changes.
function targetChanged() {
  placeButtons();
  const path = photoAt(target);
  status.textContent = `${placeOf(location, path)}, photo ${indexOf(target) + 1} of ${location.photos.length}`;
  preloads = [target - 2, target + 2].filter(hasPhoto).map((k) => {
    const img = new Image();
    setSource(img, photoAt(k));
    return img;
  });
}

// Sizes changed: the window, or the photos' real sizes became known.
function layout() {
  measure();
  for (const [k, { img }] of slides) if (img.srcset) img.sizes = `${Math.ceil(sizeOf(photoAt(k)).w)}px`;
  draw();
  placeButtons();
}
new ResizeObserver(() => { if (location) layout(); }).observe(overlay);

// --- Motion ---
const SPRING = 15; // higher is quicker; one photo takes about 0.35 s

function stopMove() {
  cancelAnimationFrame(frame);
  frame = 0;
}

// Moves to photo k from wherever the viewer is now, keeping its speed.
function goTo(k) {
  k = clamp(k);
  const changed = k !== target;
  target = k;
  if (changed) targetChanged();
  stopMove();
  if (reduceMotion.matches) {
    pos = target;
    velocity = 0;
    draw();
    return;
  }
  let last = performance.now();
  const tick = (now) => {
    const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000));
    last = now;
    // A critically damped spring, solved exactly for this frame.
    const x = pos - target;
    const c = velocity + SPRING * x;
    const decay = Math.exp(-SPRING * dt);
    pos = target + (x + c * dt) * decay;
    velocity = (velocity - SPRING * c * dt) * decay;
    const done = Math.abs(pos - target) < 0.0008 && Math.abs(velocity) < 0.02;
    if (done) {
      pos = target;
      velocity = 0;
    }
    frame = done ? 0 : requestAnimationFrame(tick);
    draw();
  };
  frame = requestAnimationFrame(tick);
}

const MAX_AHEAD = 3; // photos: a held arrow key must not run far ahead of the screen

function step(dir) {
  if (drag?.active || !hasPhoto(target + dir) || Math.abs(target + dir - pos) > MAX_AHEAD) return;
  dropSwipe();
  goTo(target + dir);
}

// --- Open and close ---
// Index of the first photo from an image folder, or 0 if the pin has none.
export function firstIndexOf(loc, folder) {
  return Math.max(0, loc.photos.findIndex((p) => p.split('/')[1] === folder));
}

function show(loc, start) {
  resetGestures();
  for (const k of [...slides.keys()]) removeSlide(k);
  location = loc;
  pos = target = start;
  hovered = 0;
  measure();
  draw();
  targetChanged();
}

// start: index of the first photo to show.
export function open(loc, start = 0) {
  pressOnBackdrop = false; // a stale press from an earlier session must not close this one
  if (overlay.classList.contains('open')) { show(loc, start); return; }
  returnFocusEl = document.activeElement;
  show(loc, start);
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
  for (const k of [...slides.keys()]) removeSlide(k);
  status.textContent = '';
  preloads = [];
  location = null;
  if (closeListener) closeListener();
}

// --- Drag with a finger or the mouse ---
// The photos follow the finger. The browser keeps vertical drags and pinches
// (touch-action on .lightbox).
const EDGE_PX = 24; // iPhones use a swipe that starts this near the left edge to go Back
const SLOP_PX = 8; // movement before a press counts as a drag
const COMMIT_PART = 0.18; // of the way to the next photo: a drag this long changes photo
const FLICK_PX_PER_MS = 0.35; // a faster release changes photo at any distance
const FLICK_WINDOW_MS = 100; // the release speed is measured over this time
const MAX_SPEED = 6; // photos per second handed to the spring

const touches = new Set(); // pointerIds on the viewer
let drag = null; // { id, x0, y0, active, from, travel, samples: [{ t, x }] }
let swallowClick = false; // the press became a drag: its click must not act

// Close on a backdrop click only when the press also started on the backdrop.
// On touch, the browser fires a click after pointerup at the same spot; without this
// check, the tap that opened the lightbox from the globe would land on the new
// backdrop and close it again at once.
let pressOnBackdrop = false;

function zoomed() {
  return (window.visualViewport?.scale ?? 1) > 1.01;
}

function syncZoomed() {
  overlay.classList.toggle('zoomed', zoomed());
}
window.visualViewport?.addEventListener('resize', syncZoomed);

function onPointerDown(e) {
  pressOnBackdrop = e.target === overlay;
  swallowClick = false;
  if (!location || e.button > 0 || closeBtn.contains(e.target)) return;
  if (e.isPrimary) touches.clear(); // a first finger: earlier ones are gone
  touches.add(e.pointerId);
  if (touches.size > 1) { cancelDrag(); return; }
  drag = null;
  if (zoomed()) return;
  if (e.pointerType === 'touch' && e.clientX < EDGE_PX) return; // a tap there still clicks
  drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, active: false, samples: [{ t: e.timeStamp, x: e.clientX }] };
}

function onPointerMove(e) {
  if (!drag || e.pointerId !== drag.id) return;
  // No button is down: the release happened outside the window and was missed.
  if (e.type === 'pointermove' && e.pointerType === 'mouse' && e.buttons === 0) { cancelDrag(); return; }
  if (!drag.active) {
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    if (Math.hypot(dx, dy) < SLOP_PX) return;
    if (Math.abs(dx) <= Math.abs(dy)) { drag = null; return; }
    stopMove(); // catches a photo that is still moving
    dropSwipe();
    velocity = 0;
    // Leave out the slop, so the photo does not jump.
    Object.assign(drag, { active: true, x0: drag.x0 + Math.sign(dx) * SLOP_PX, from: pos, travel: travel() });
    swallowClick = true;
    pressOnBackdrop = false;
    overlay.setPointerCapture(e.pointerId);
  }
  drag.samples.push({ t: e.timeStamp, x: e.clientX });
  // Always keep two samples: a busy page may deliver only a few moves.
  while (drag.samples.length > 2 && e.timeStamp - drag.samples[0].t > FLICK_WINDOW_MS) drag.samples.shift();
  pos = resist(drag.from - (e.clientX - drag.x0) / drag.travel);
  draw();
}

function onPointerUp(e) {
  touches.delete(e.pointerId);
  if (!drag || e.pointerId !== drag.id) return;
  onPointerMove(e); // the release can carry movement that no move event reported
  const done = drag;
  drag = null;
  if (!done?.active) return;
  if (!hasPhoto(pos)) { goTo(pos); return; } // past an end: goTo() clamps
  const { t, x } = done.samples[0];
  const speed = (x - e.clientX) / Math.max(1, e.timeStamp - t); // > 0: towards the next photo
  const moved = pos - done.from;
  velocity = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, (speed * 1000) / done.travel));
  goTo(restAfterDrag(moved, speed));
}

// The photo to rest on after a drag of `moved` photos released at `speed`.
function restAfterDrag(moved, speed) {
  const before = Math.floor(pos);
  const after = Math.ceil(pos);
  if (Math.abs(speed) > FLICK_PX_PER_MS) return speed > 0 ? after : before;
  if (moved >= COMMIT_PART) return pos - before >= COMMIT_PART ? after : before;
  if (moved <= -COMMIT_PART) return after - pos >= COMMIT_PART ? before : after;
  return Math.round(pos);
}

// A second finger, or the browser taking the touch over: rest on the nearest photo.
function cancelDrag() {
  const active = drag?.active;
  drag = null;
  if (active) goTo(Math.round(pos));
}

function onPointerCancel(e) {
  touches.delete(e.pointerId);
  if (drag && e.pointerId === drag.id) cancelDrag();
}

function resetGestures() {
  drag = null;
  touches.clear();
  swallowClick = false;
  resetWheel();
  stopMove();
  velocity = 0;
  syncZoomed();
}

overlay.addEventListener('pointerdown', onPointerDown);
overlay.addEventListener('pointermove', onPointerMove);
overlay.addEventListener('pointerup', onPointerUp);
overlay.addEventListener('pointercancel', onPointerCancel);

// --- Trackpad ---
// The photos follow a two-finger horizontal swipe, one photo per swipe. After the
// fingers lift, the trackpad keeps sending shrinking events (momentum): they finish
// the move and are then ignored until a new push.
const WHEEL_COMMIT_PX = 50; // a swipe this long changes photo
const WHEEL_TRAVEL_PX = 600; // at most this much scrolling brings in the next photo
const WHEEL_QUIET_MS = 130; // no wheel events for this long: the swipe is over
const WHEEL_PUSH_PX = 20; // smallest event that can be a new push during momentum

let wheelTimer = 0;
let wheel = null; // the swipe: { base, from, sum, peak, low, dir }; dir is set once it has moved on

function resetWheel() {
  clearTimeout(wheelTimer);
  wheel = null;
}

// A key, click or drag takes over from an unfinished swipe. After a swipe that has moved
// on, wheel stays: it marks the rest of the events as momentum to ignore.
function dropSwipe() {
  if (!wheel?.dir) resetWheel();
}

function endWheel() {
  const { base, sum, dir } = wheel;
  resetWheel();
  if (!dir) goTo(Math.abs(sum) >= WHEEL_COMMIT_PX ? base + Math.sign(sum) : base);
}

// A new swipe is a reversal, or events that shrank below half the peak and then doubled.
function isNewPush(dx) {
  const size = Math.abs(dx);
  if (Math.sign(dx) !== wheel.dir) return size >= WHEEL_PUSH_PX / 2;
  wheel.peak = Math.max(wheel.peak, size);
  if (size < wheel.peak / 2) wheel.low = Math.min(wheel.low, size);
  return size >= WHEEL_PUSH_PX && size >= wheel.low * 2;
}

function onWheel(e) {
  if (!location || e.ctrlKey || zoomed()) return; // a trackpad pinch, or panning a zoomed page
  e.preventDefault(); // nothing scrolls here; stops the browser's swipe to go Back
  if (wheel) { // during a drag too, so momentum that outlasts the drag stays ignored
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(endWheel, WHEEL_QUIET_MS);
  }
  if (drag?.active) return;
  if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
  const dx = e.deltaX * (e.deltaMode === 1 ? 16 : 1); // mode 1 counts lines
  if (wheel?.dir) {
    if (!isNewPush(dx)) return;
    resetWheel();
  }
  if (!wheel) {
    stopMove();
    velocity = 0;
    // from: the last photo may still be moving in when the next swipe starts.
    wheel = { base: target, from: pos, sum: 0, peak: 0, low: Infinity, dir: 0 };
    wheelTimer = setTimeout(endWheel, WHEEL_QUIET_MS);
  }
  wheel.sum += dx;
  wheel.peak = Math.max(wheel.peak, Math.abs(dx));
  const dir = Math.sign(wheel.sum);
  const next = wheel.base + dir;
  const wanted = wheel.from + wheel.sum / Math.min(travel(), WHEEL_TRAVEL_PX);
  const arrived = dir > 0 ? wanted >= next : wanted <= next;
  pos = resist(arrived ? next : wanted);
  draw();
  const fading = wheel.peak >= 15 && Math.abs(dx) < wheel.peak / 2 && Math.sign(dx) === dir;
  if (arrived || (fading && Math.abs(wheel.sum) >= WHEEL_COMMIT_PX)) {
    wheel.dir = dir;
    if (!arrived && hasPhoto(next)) velocity = dir * Math.min(3, (Math.abs(dx) * 60) / travel());
    goTo(next);
  }
}
overlay.addEventListener('wheel', onWheel, { passive: false });

// --- Keys and clicks ---
function onKey(e) {
  if (e.key === 'Tab') { // everything outside the viewer is inert: Tab goes round in it
    e.preventDefault();
    const stops = [closeBtn, prevBtn, nextBtn].filter((b) => !b.hidden);
    const at = Math.max(0, stops.indexOf(document.activeElement));
    stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
    return;
  }
  if (e.key === 'Escape') close();
  else if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
}

// The click that can follow a drag must not press a button or close the viewer.
// Keyboard clicks (detail 0) always pass.
overlay.addEventListener('click', (e) => {
  if (swallowClick && e.detail > 0) e.stopPropagation();
  swallowClick = false;
}, { capture: true });
overlay.addEventListener('click', (e) => {
  if (e.target === overlay && pressOnBackdrop) close();
  pressOnBackdrop = false;
});
closeBtn.addEventListener('click', close);
for (const [btn, dir] of NAV) {
  btn.addEventListener('click', () => step(dir));
  btn.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') setHovered(dir); });
  btn.addEventListener('pointerleave', () => setHovered(0));
}

// The neighbour under the mouse gets clearer.
function setHovered(dir) {
  hovered = dir;
  if (location && !frame) draw();
}
