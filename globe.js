import { locations } from './locations.js';
import { openPlace } from './travel-route.js';

// Two stacked canvases: cobe (WebGL, #globe-dots) draws the dotted land and the red
// markers; the 2D overlay on top (#globe) draws the ring, the place names and the
// hover ring, and takes all input. Both use the same orthographic view.
const COBE_URL = 'https://cdn.jsdelivr.net/npm/cobe@2.0.1/dist/index.esm.js';

const D = Math.PI / 180;
const SCALE = 0.84; // sphere diameter as a share of the canvas's shorter side
const STD_TILT = 22; // tilt (degrees) the globe returns to when left alone
const IDLE_MS = 3000; // spin resumes this long after the last interaction (or a still mouse)
const SPIN_DEG_PER_S = 6; // one turn a minute
const RETURN_MS = 1200; // duration of the ease back to STD_TILT

const LABEL_FONT = '500 15px "Cormorant Garamond", Georgia, serif';
const LABEL_H = 15;
const LABEL_GAP = 8;

const TAP_MOVE = { mouse: 8, pen: 8, touch: 12 }; // px a press may move and still be a tap
const TAP_MAX_MS = 600; // a longer touch press is not a tap

const places = locations.map((loc) => ({
  loc,
  lat: loc.lat,
  lng: loc.lng,
  name: loc.name,
  n: loc.photos.length,
}));

const overlay = document.getElementById('globe');
const dotsCanvas = document.getElementById('globe-dots');
const ctx = overlay.getContext('2d');

// ---- Theme ----------------------------------------------------------------
// Colours come from CSS custom properties (styles.css), so the
// prefers-color-scheme media query is the single source of truth.
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function readTheme() {
  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue(name).trim();
  return { bg: v('--bg'), fg: v('--fg'), border: v('--border'), red: v('--globe-red'), dark: darkQuery.matches };
}
let theme = readTheme();
darkQuery.addEventListener('change', () => {
  theme = readTheme();
  // cobe wraps its canvas in a div when created and destroy() does not undo
  // that, so cobe is never destroyed and recreated: update its colours instead.
  globe?.update(cobeColors());
  dirty = true;
});

// ---- View state -----------------------------------------------------------
// Centre longitude (lam) and latitude (phi) of the view, in degrees.
const view = { lam: -75, phi: STD_TILT };
let auto = true; // spinning on its own
let spinT0 = -Infinity; // when the spin resumed; it eases in over 1 s (not on first load)
let lastInput = 0;
let held = false; // a pointer is pressed on the globe
let fly = null; // ease back to STD_TILT: { a: start tilt, t0 }
let dirty = true;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
// Computers with a mouse: hover pauses the spin and leaving resumes it at once.
const fineHover = matchMedia('(hover: hover) and (pointer: fine)');
let mouse = null; // last mouse client position over the canvas, or null

// Any interaction stops the spin and any ease back to the standard tilt; the
// spin comes back IDLE_MS after the last one.
function pause() {
  auto = false;
  fly = null;
  lastInput = performance.now();
}

// The mouse left the globe: let frame() resume the spin on its next tick.
function release() {
  lastInput = -Infinity;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Orthographic projection for the current view. Returns (lng, lat) => [x, y, c],
// where c > 0 means the point faces the viewer (c = 1 at the centre).
function project(R, cx, cy) {
  const l0 = view.lam * D;
  const p0 = view.phi * D;
  const s0 = Math.sin(p0);
  const c0 = Math.cos(p0);
  return (lng, lat) => {
    const l = lng * D - l0;
    const p = lat * D;
    const cp = Math.cos(p);
    const sp = Math.sin(p);
    const cl = Math.cos(l);
    return [cx + R * cp * Math.sin(l), cy - R * (c0 * sp - s0 * cp * cl), s0 * sp + c0 * cp * cl];
  };
}

// ---- cobe -----------------------------------------------------------------
let createGlobe = null;
let globe = null;
let cobeSize = '';
import(COBE_URL)
  .then((m) => {
    createGlobe = m.default;
    dirty = true;
  })
  .catch((err) => console.error(err)); // the overlay (ring, names, taps) still works

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

// The theme-dependent part of cobe's config, used at creation and on a theme change.
function cobeColors() {
  const dark = theme.dark;
  return {
    dark: dark ? 1 : 0,
    mapBrightness: dark ? 5 : 6,
    // A base colour of 2 saturates cobe's pow(i, .4) edge shading so the
    // sphere stays flat until the last pixels.
    baseColor: dark ? [0.3, 0.3, 0.3] : [2, 2, 2],
    glowColor: rgb(theme.bg),
    markerColor: rgb(theme.red),
  };
}

// cobe uses the same orthographic view as the overlay: phi = 3π/2 − centre
// longitude, theta = centre latitude. Its sphere radius is 0.8 × scale × H/2,
// so scale = 2R / (0.8 H).
function syncCobe(R, W, H, dpr) {
  if (!createGlobe) return;
  if (!globe) {
    globe = createGlobe(dotsCanvas, {
      devicePixelRatio: dpr,
      width: W,
      height: H,
      phi: 0,
      theta: 0,
      scale: 1,
      ...cobeColors(),
      // No edge fading: diffuse ~0 keeps dots full strength to the rim (0 itself
      // falls back to cobe's default of 1).
      diffuse: 0.01,
      mapSamples: 16000,
      mapBaseBrightness: 0,
      markerElevation: 0,
      // Marker size grows with the number of photos.
      markers: places.map((p) => ({ location: [p.lat, p.lng], size: 0.014 + 0.0035 * Math.sqrt(p.n) })),
    });
    cobeSize = W + 'x' + H + '@' + dpr;
    // cobe uploads its land map in an image onload and does not redraw then.
    // Without the spin (reduced motion) nothing else redraws, so ask until 5 s.
    for (const t of [100, 400, 1200, 2500, 5000]) setTimeout(() => { dirty = true; }, t);
  }
  const u = { phi: 1.5 * Math.PI - view.lam * D, theta: view.phi * D, scale: (2 * R) / (0.8 * H) };
  const size = W + 'x' + H + '@' + dpr;
  if (size !== cobeSize) {
    u.width = W;
    u.height = H;
    u.devicePixelRatio = dpr;
    cobeSize = size;
  }
  globe.update(u);
}

// ---- Render ---------------------------------------------------------------
// Overlay geometry and hit boxes from the last render, in canvas CSS px.
let R = 0;
let cx = 0;
let cy = 0;
let hits = []; // { x, y, w, h, place }
let pinsDrawn = []; // { place, x, y, c }
let named = []; // { place, x, y, w, h, alpha }
let hovered = null; // place under the mouse

const overlaps = (a, list) =>
  list.some((b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y);
// Names fade out toward the limb.
const fade = (c) => clamp((c - 0.08) / 0.3, 0, 1);

function render() {
  const W = overlay.clientWidth;
  const H = overlay.clientHeight;
  if (!W || !H) return; // hidden or not laid out yet
  const dpr = Math.min(devicePixelRatio || 1, 2);
  if (overlay.width !== Math.round(W * dpr) || overlay.height !== Math.round(H * dpr)) {
    overlay.width = Math.round(W * dpr);
    overlay.height = Math.round(H * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  R = (Math.min(W, H) / 2) * SCALE;
  cx = W / 2;
  cy = H / 2;
  const P = project(R, cx, cy);
  syncCobe(R, W, H, dpr);

  // 1px ring at the sphere's edge, in the header rule's grey.
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, 2 * Math.PI);
  ctx.lineWidth = 1;
  ctx.strokeStyle = theme.border;
  ctx.stroke();

  // Pins: cobe draws the markers; the overlay keeps their space free of names,
  // registers a 44px tap target, and rings the hovered one.
  const occ = [];
  hits = [];
  pinsDrawn = [];
  for (const place of places) {
    const [x, y, c] = P(place.lng, place.lat);
    if (c <= 0.02 || x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
    pinsDrawn.push({ place, x, y, c });
    occ.push({ x: x - 5, y: y - 5, w: 10, h: 10 });
    hits.push({ x: x - 22, y: y - 22, w: 44, h: 44, place });
    if (place === hovered) {
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, 2 * Math.PI);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = theme.red;
      ctx.stroke();
    }
  }

  // Names: greedy placement, the places with most photos first. Each tries six
  // spots around its pin; a name with no free spot is skipped. Hover only
  // restyles a name, so the layout does not shift under the mouse.
  ctx.font = LABEL_FONT;
  ctx.textBaseline = 'top';
  named = [];
  const order = [...pinsDrawn].sort((a, b) => b.place.n - a.place.n);
  for (const pin of order) {
    const label = pin.place.name;
    const w = ctx.measureText(label).width;
    const h = LABEL_H;
    const gp = LABEL_GAP;
    const spots = [
      [gp, -h / 2 - 1], // right
      [-gp - w, -h / 2 - 1], // left
      [gp * 0.6, -h - gp * 0.5], // upper right
      [gp * 0.6, gp * 0.4], // lower right
      [-w / 2, -h - gp], // above
      [-w / 2, gp], // below
    ];
    let ok = null;
    for (const [dx, dy] of spots) {
      const r = { x: pin.x + dx, y: pin.y + dy, w, h };
      if (r.x < 2 || r.y < 2 || r.x + w > W - 2 || r.y + h > H - 2) continue;
      if (!overlaps(r, occ)) {
        ok = r;
        break;
      }
    }
    if (!ok) continue;
    occ.push({ x: ok.x - 2, y: ok.y - 1, w: ok.w + 4, h: ok.h + 2 });
    hits.push({ x: ok.x - 4, y: ok.y + h / 2 - 22, w: ok.w + 8, h: 44, place: pin.place });
    const alpha = fade(pin.c);
    if (alpha < 0.05) continue; // too close to the limb to draw; still tappable
    ctx.globalAlpha = alpha;
    // Halo in the page colour keeps the name readable over the dots.
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = theme.bg;
    ctx.strokeText(label, ok.x, ok.y);
    const hot = pin.place === hovered;
    ctx.fillStyle = hot ? theme.red : theme.fg;
    ctx.fillText(label, ok.x, ok.y);
    if (hot) ctx.fillRect(ok.x, ok.y + h + 1, w, 1);
    ctx.globalAlpha = 1;
    named.push({ place: pin.place, ...ok, alpha });
  }
}

// ---- Frame loop -----------------------------------------------------------
const lightboxEl = document.getElementById('lightbox');

// Ease back to the standard tilt (keeping the longitude) while the spin builds up.
function resume(now) {
  if (Math.abs(view.phi - STD_TILT) > 0.3 && !reduce.matches) fly = { a: view.phi, t0: now };
  else view.phi = STD_TILT;
  auto = true;
  spinT0 = now;
  dirty = true;
}

let lastFrame = performance.now();

function frame() {
  const now = performance.now();
  // Seconds since the last frame, capped so a background tab does not jump.
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  let moved = false;
  // While a photo is open, hold the globe still; the idle timer starts after it closes.
  if (!lightboxEl.hasAttribute('inert')) pause();
  if (!auto && !fly && !held && now - lastInput > IDLE_MS) resume(now);
  if (fly) {
    const t = Math.min(1, (now - fly.t0) / RETURN_MS);
    const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; // ease-in-out-quad
    view.phi = fly.a + (STD_TILT - fly.a) * e;
    dirty = true;
    moved = true;
    if (t >= 1) fly = null;
  }
  if (auto && !reduce.matches) {
    const k = Math.min(1, (now - spinT0) / 1000);
    view.lam += SPIN_DEG_PER_S * dt * k * k;
    dirty = true;
    moved = true;
  }
  if (dirty) {
    dirty = false;
    render();
  }
  // The globe turns under a still mouse: keep the hover on what is now under it.
  if (moved && mouse && !press) refreshHover(mouse.x, mouse.y);
  requestAnimationFrame(frame);
}

// Handles every canvas size change: window resizes, browser zoom, the mobile URL
// bar and orientation changes.
new ResizeObserver(() => { dirty = true; }).observe(overlay);
// A window dragged to a monitor with another devicePixelRatio keeps its CSS size,
// so no resize fires. Listen for the DPR change itself; the query matches one DPR
// only, so re-arm it after each change.
function watchDpr() {
  const mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
  mq.addEventListener('change', () => { dirty = true; watchDpr(); }, { once: true });
}
watchDpr();
// Names are measured with the web font: redraw once it has loaded.
document.fonts.load(LABEL_FONT).then(() => { dirty = true; });
window.addEventListener('load', () => { dirty = true; });
requestAnimationFrame(frame);

// ---- Input ----------------------------------------------------------------
// Client px -> overlay CSS px.
function toCanvas(clientX, clientY) {
  const rect = overlay.getBoundingClientRect();
  return [clientX - rect.left, clientY - rect.top];
}

// The hit box (pin or name) under a client point, nearest centre first, or null.
function hitAt(clientX, clientY) {
  const [x, y] = toCanvas(clientX, clientY);
  let best = null;
  let bestD = Infinity;
  for (const h of hits) {
    if (x < h.x || x > h.x + h.w || y < h.y || y > h.y + h.h) continue;
    const d = Math.hypot(x - h.x - h.w / 2, y - h.y - h.h / 2);
    if (d < bestD) {
      bestD = d;
      best = h;
    }
  }
  return best;
}

function onSphere(clientX, clientY) {
  const [x, y] = toCanvas(clientX, clientY);
  return Math.hypot(x - cx, y - cy) <= R;
}

function setHover(place) {
  if (place === hovered) return;
  hovered = place;
  dirty = true;
}

// Ring and cursor for what is under the mouse. Returns true over the globe
// (the circle at R, or a name/pin hit box).
function refreshHover(clientX, clientY) {
  const hit = hitAt(clientX, clientY);
  setHover(hit ? hit.place : null);
  const sphere = onSphere(clientX, clientY);
  if (hit) overlay.style.cursor = 'pointer';
  else overlay.style.cursor = sphere ? 'grab' : 'default';
  return Boolean(hit || sphere);
}

// A mouse move: over the globe it pauses the spin (resumes IDLE_MS after the
// mouse stops); off the globe, on a fine-hover device, the spin resumes at once.
function updateHover(clientX, clientY) {
  mouse = { x: clientX, y: clientY };
  if (refreshHover(clientX, clientY)) pause();
  else if (fineHover.matches) release();
}

function clearHover() {
  mouse = null;
  setHover(null);
  overlay.style.cursor = 'default';
}

// The current single-pointer press: { id, type, x0, y0, t0, lx, ly, dragging }. It
// stays a tap (globe does not move) until it travels more than TAP_MOVE px.
let press = null;
const activePointers = new Set();

overlay.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return; // left button only
  // A second finger anywhere on the canvas starts a page pinch (touch-action:
  // pinch-zoom): drop the first finger's press so it neither taps nor rotates.
  if (e.pointerType === 'touch' && (press || activePointers.size) && press?.id !== e.pointerId) {
    press = null;
    held = false;
    return;
  }
  if (!hitAt(e.clientX, e.clientY) && !onSphere(e.clientX, e.clientY)) return;
  activePointers.add(e.pointerId);
  pause();
  held = true;
  press = {
    id: e.pointerId,
    type: e.pointerType,
    x0: e.clientX,
    y0: e.clientY,
    t0: performance.now(),
    lx: e.clientX,
    ly: e.clientY,
    dragging: false,
  };
  overlay.setPointerCapture(e.pointerId);
});

overlay.addEventListener('pointermove', (e) => {
  if (press && press.id === e.pointerId) {
    if (!press.dragging) {
      const moved = Math.hypot(e.clientX - press.x0, e.clientY - press.y0);
      if (moved <= (TAP_MOVE[press.type] ?? TAP_MOVE.mouse)) return; // still a tap
      // Becomes a drag. Turn from here on, so the globe doesn't jump by the slop.
      press.dragging = true;
      press.lx = e.clientX;
      press.ly = e.clientY;
      setHover(null);
      overlay.style.cursor = 'grabbing';
      return;
    }
    // The point under the pointer follows it: 57.3 = degrees per radian.
    const k = 57.3 / R;
    view.lam -= (e.clientX - press.lx) * k;
    view.phi = clamp(view.phi + (e.clientY - press.ly) * k, -85, 85);
    press.lx = e.clientX;
    press.ly = e.clientY;
    dirty = true;
    lastInput = performance.now();
    return;
  }
  if (e.pointerType === 'mouse' && !press) updateHover(e.clientX, e.clientY);
});

function endPress(e, cancelled) {
  activePointers.delete(e.pointerId);
  if (overlay.hasPointerCapture(e.pointerId)) overlay.releasePointerCapture(e.pointerId);
  if (!press || press.id !== e.pointerId) {
    if (!activePointers.size) held = false;
    return;
  }
  const p = press;
  press = null;
  held = false;
  lastInput = performance.now();
  // A tap: not cancelled, never moved past the slop. Pick where it started. Only
  // touch has a time limit: there a long press is a different gesture.
  const maxMs = p.type === 'touch' ? TAP_MAX_MS : Infinity;
  let opened = false;
  if (!cancelled && !p.dragging && performance.now() - p.t0 <= maxMs) {
    const hit = hitAt(p.x0, p.y0);
    if (hit) {
      openPlace(hit.place.loc);
      opened = true;
    }
  }
  // After opening the lightbox, drop the hover: moves over the lightbox never
  // reach the canvas, so the ring would otherwise stay behind it.
  if (e.pointerType === 'mouse' && !opened && !cancelled) updateHover(e.clientX, e.clientY);
  else clearHover();
}
overlay.addEventListener('pointerup', (e) => endPress(e, false));
overlay.addEventListener('pointercancel', (e) => endPress(e, true));
// pointerleave clears the hover and, on a fine-hover device, resumes the spin at
// once. It never ends a press (pointer capture keeps the press on the canvas, and
// touch fires pointerleave right after pointerup).
overlay.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse' && !press) {
    clearHover();
    if (fineHover.matches) release();
  }
});

overlay.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey) return; // page zoom (trackpad pinch, ctrl+scroll) stays with the browser
    if (!onSphere(e.clientX, e.clientY)) return;
    e.preventDefault();
    pause();
    view.lam += e.deltaX * 0.1;
    view.phi = clamp(view.phi - e.deltaY * 0.1, -85, 85);
    dirty = true;
  },
  { passive: false },
);

// ---- Test hook ------------------------------------------------------------
// For the Playwright checks in test-plan.md: client-pixel positions of the
// visible pins and drawn names, the view, and setView to fix it for screenshots.
window.__globe = {
  pins: () => {
    const rect = overlay.getBoundingClientRect();
    return pinsDrawn.map((p) => ({
      id: p.place.loc.id,
      x: rect.left + p.x,
      y: rect.top + p.y,
      r: 5,
      facing: p.c,
    }));
  },
  labels: () => {
    const rect = overlay.getBoundingClientRect();
    return named.map((l) => ({
      id: l.place.loc.id,
      x: rect.left + l.x,
      y: rect.top + l.y,
      w: l.w,
      h: l.h,
      alpha: l.alpha,
    }));
  },
  view: () => ({ lam: view.lam, phi: view.phi }),
  setView: (lam, phi) => {
    view.lam = lam;
    view.phi = phi;
    pause();
    dirty = true;
  },
};
