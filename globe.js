import { locations } from './locations.js';
import { openPlace } from './travel-route.js';

// Two stacked canvases: #globe-land (WebGL) fills the land; the 2D overlay on
// top (#globe) draws the country borders, the ring, the red pins and the place
// names, and takes all input. Both use the same orthographic view.
const GEO_URL = 'assets/geo-110m.json'; // made by build-geo.py
const MASK_W = 4096; // land mask, equirectangular: x = longitude, y = latitude
const MASK_H = 2048;
const PIN_R = 3.2; // red pin radius, CSS px

const D = Math.PI / 180;
const SCALE = 0.84; // sphere diameter as a share of the canvas's shorter side
const ZOOM_MIN = 1; // today's view; the page loads here and cannot zoom out further
const ZOOM_MAX = 4;
const STD_TILT = 22; // tilt (degrees) the globe returns to when left alone
const IDLE_MS = 3000; // spin resumes this long after the last interaction (or a still mouse)
const SPIN_DEG_PER_S = 6; // one turn a minute
const RETURN_MS = 1200; // duration of the ease back to STD_TILT and zoom 1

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
const landCanvas = document.getElementById('globe-land');
const ctx = overlay.getContext('2d');

// ---- Theme ----------------------------------------------------------------
// Colours come from CSS custom properties (styles.css), so the
// prefers-color-scheme media query is the single source of truth.
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function readTheme() {
  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue(name).trim();
  return { bg: v('--bg'), fg: v('--fg'), border: v('--border'), red: v('--globe-red'), landRgb: toRgb(v('--globe-land')), line: v('--globe-line') };
}
// Any CSS colour -> [r, g, b] in 0..1, resolved by painting one pixel.
function toRgb(color) {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = color;
  x.fillRect(0, 0, 1, 1);
  const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}
let theme = readTheme();
darkQuery.addEventListener('change', () => {
  theme = readTheme();
  dirty = true;
});

// ---- View state -----------------------------------------------------------
// Centre longitude (lam) and latitude (phi) of the view, in degrees.
const view = { lam: -75, phi: STD_TILT };
// Magnification inside the ring. The ring (radius R) never changes size; the
// sphere is projected with radius R * zoom and clipped to the ring.
let zoom = ZOOM_MIN;
let auto = true; // spinning on its own
let spinT0 = -Infinity; // when the spin resumed; it eases in over 1 s (not on first load)
let lastInput = 0;
let held = false; // a pointer is pressed on the globe
let fly = null; // ease back to STD_TILT and zoom 1: { a: start tilt, za: start zoom, t0 }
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

// ---- Map data -------------------------------------------------------------
// Land rings feed the land mask; border lines are drawn on the overlay. Each is
// a flat [lng, lat, ...] list in tenths of a degree.
let borders = [];
fetch(GEO_URL)
  .then((r) => {
    if (!r.ok) throw new Error(`${GEO_URL}: ${r.status}`);
    return r.json();
  })
  .then((geo) => {
    borders = geo.borders;
    land?.setLand(geo.land);
    dirty = true;
  })
  .catch((err) => console.error(err)); // ring, pins, names and taps still work

// ---- Land layer (WebGL) ---------------------------------------------------
// Each pixel inside the sphere is turned back into (lat, lng) with the inverse
// of project() and looked up in an equirectangular land mask. A per-pixel lookup
// cannot swap land and sea at the horizon, as a clipped polygon fill can.
const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uMask;
uniform vec2 uCenter; // sphere centre, device px from the bottom-left
uniform float uR;     // sphere radius (ring radius * zoom), device px
uniform float uClip;   // ring radius, device px: nothing is drawn outside it
uniform vec2 uView;   // centre longitude, centre latitude (radians)
uniform vec3 uColor;  // land colour
const float PI = 3.141592653589793;
void main() {
  vec2 p = gl_FragCoord.xy - uCenter;
  if (dot(p, p) >= uClip * uClip) discard;
  vec2 d = p / uR; // y up, as in project()
  float q = dot(d, d);
  if (q >= 1.0) discard;
  float cc = sqrt(1.0 - q);
  float s0 = sin(uView.y);
  float c0 = cos(uView.y);
  float lat = asin(clamp(cc * s0 + d.y * c0, -1.0, 1.0));
  float lng = uView.x + atan(d.x, cc * c0 - d.y * s0);
  vec2 uv = vec2(fract((lng + PI) / (2.0 * PI)), (0.5 * PI - lat) / PI);
  float a = texture2D(uMask, uv).r;
  gl_FragColor = vec4(uColor * a, a);
}`;

function createLand(canvas) {
  let gl = null;
  let prog = null;
  let tex = null;
  let rings = null; // kept to rebuild the texture after a lost context
  const u = {};

  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function init() {
    gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false });
    if (!gl) throw new Error('WebGL unavailable: the globe draws without land');
    prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    for (const name of ['uMask', 'uCenter', 'uR', 'uClip', 'uView', 'uColor']) u[name] = gl.getUniformLocation(prog, name);
    // One quad over the whole canvas.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); // longitude wraps at ±180°
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(u.uMask, 0);
    if (rings) upload();
  }

  // Draw the land rings white on black, equirectangular, and upload as the mask.
  // Even-odd fill keeps lakes that are holes in a land polygon as water.
  function upload() {
    // Full size where the device allows it; half size on old GPUs.
    const big = gl.getParameter(gl.MAX_TEXTURE_SIZE) >= MASK_W;
    const mw = big ? MASK_W : MASK_W / 2;
    const mh = big ? MASK_H : MASK_H / 2;
    const c = document.createElement('canvas');
    c.width = mw;
    c.height = mh;
    const x = c.getContext('2d');
    x.fillStyle = '#000';
    x.fillRect(0, 0, mw, mh);
    x.beginPath();
    for (const r of rings) {
      for (let i = 0; i < r.length; i += 2) {
        const px = ((r[i] / 10 + 180) / 360) * mw;
        const py = ((90 - r[i + 1] / 10) / 180) * mh;
        if (i) x.lineTo(px, py);
        else x.moveTo(px, py);
      }
      x.closePath();
    }
    x.fillStyle = '#fff';
    x.fill('evenodd');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, c);
  }

  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => {
    try {
      init();
    } catch (err) {
      console.error(err); // land stays empty; the overlay still works
    }
    dirty = true;
  });
  init();

  return {
    setLand(landRings) {
      rings = landRings;
      upload();
    },
    // Fill the land for the current view. R (ring radius), cx, cy, W, H in CSS px; z = zoom; rgb in 0..1.
    draw(R, z, cx, cy, W, H, dpr, rgb) {
      const w = Math.round(W * dpr);
      const h = Math.round(H * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!rings || gl.isContextLost()) return;
      gl.uniform2f(u.uCenter, cx * dpr, (H - cy) * dpr);
      gl.uniform1f(u.uR, R * z * dpr);
      gl.uniform1f(u.uClip, R * dpr);
      gl.uniform2f(u.uView, view.lam * D, view.phi * D);
      gl.uniform3f(u.uColor, ...rgb);
      // Shade only the sphere's bounding box: pixels outside it would be
      // discarded anyway. gl_FragCoord stays in canvas coordinates.
      const x0 = clamp(Math.floor((cx - R) * dpr), 0, w);
      const y0 = clamp(Math.floor((H - cy - R) * dpr), 0, h);
      const x1 = clamp(Math.ceil((cx + R) * dpr), 0, w);
      const y1 = clamp(Math.ceil((H - cy + R) * dpr), 0, h);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x0, y0, x1 - x0, y1 - y0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.SCISSOR_TEST);
    },
  };
}

let land = null;
try {
  land = createLand(landCanvas);
} catch (err) {
  console.error(err); // no land fill; the overlay still works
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
  const P = project(R * zoom, cx, cy);
  land?.draw(R, zoom, cx, cy, W, H, dpr, theme.landRgb);

  // Country borders: hairlines on the front of the sphere only.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, 2 * Math.PI);
  ctx.clip(); // zoomed-in borders stop at the ring
  if (borders.length) {
    ctx.beginPath();
    for (const line of borders) {
      let pen = false;
      for (let i = 0; i < line.length; i += 2) {
        const [x, y, c] = P(line[i] / 10, line[i + 1] / 10);
        if (c > 0) {
          if (pen) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
          pen = true;
        } else pen = false;
      }
    }
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 0.6;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = theme.line;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // 1px ring at the sphere's edge, in the header rule's grey.
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, 2 * Math.PI);
  ctx.lineWidth = 1;
  ctx.strokeStyle = theme.border;
  ctx.stroke();

  // Pins: a red dot with a page-colour outline; names keep clear of it, and it
  // has a 44px tap target. The hovered one gets a ring.
  const occ = [];
  hits = [];
  pinsDrawn = [];
  for (const place of places) {
    const [x, y, c] = P(place.lng, place.lat);
    // How far inside the ring, on the same 0..1 scale as c (equal to c at zoom 1).
    const s = Math.sqrt(Math.max(0, 1 - ((x - cx) ** 2 + (y - cy) ** 2) / (R * R)));
    if (c <= 0.02 || s <= 0.02 || x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
    pinsDrawn.push({ place, x, y, c: Math.min(c, s) });
    occ.push({ x: x - 5, y: y - 5, w: 10, h: 10 });
    hits.push({ x: x - 22, y: y - 22, w: 44, h: 44, place });
    ctx.beginPath();
    ctx.arc(x, y, place === hovered ? PIN_R + 1.5 : PIN_R, 0, 2 * Math.PI);
    ctx.fillStyle = theme.red;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = theme.bg;
    ctx.stroke();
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
    // Halo in the page colour keeps the name readable over land and borders.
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

// Ease back to the standard tilt and zoom 1 (keeping the longitude) while the spin builds up.
function resume(now) {
  if ((Math.abs(view.phi - STD_TILT) > 0.3 || zoom > ZOOM_MIN) && !reduce.matches) {
    fly = { a: view.phi, za: zoom, t0: now };
  } else {
    view.phi = STD_TILT;
    zoom = ZOOM_MIN;
  }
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
    zoom = fly.za + (ZOOM_MIN - fly.za) * e; // about the centre
    dirty = true;
    moved = true;
    if (t >= 1) fly = null;
  }
  if (auto && !reduce.matches) {
    const k = Math.min(1, (now - spinT0) / 1000);
    view.lam += (SPIN_DEG_PER_S / zoom) * dt * k * k;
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

// Map point [lng, lat] under canvas point (x, y) for the current view and zoom,
// or null off the sphere. The inverse of project(), as in the land shader.
function unproject(x, y) {
  const r = R * zoom;
  const dx = (x - cx) / r;
  const dy = (cy - y) / r; // y up
  const q = dx * dx + dy * dy;
  if (q >= 1) return null;
  const cc = Math.sqrt(1 - q);
  const p0 = view.phi * D;
  const s0 = Math.sin(p0);
  const c0 = Math.cos(p0);
  const lat = Math.asin(clamp(cc * s0 + dy * c0, -1, 1)) / D;
  const lng = view.lam + Math.atan2(dx, cc * c0 - dy * s0) / D;
  return [lng, lat];
}

// Turn the globe until map point [lng, lat] lies under canvas point (x, y). Each
// drag undershoots, so it repeats until the point is within 0.01 px. With no
// roll, a point can only reach |x - cx| <= R * zoom * cos(lat): past that it aims
// at the nearest reachable x, and if the point would end on the back of the
// globe the view stays where it was. Either way the point slips.
function turnTo(anchor, x, y) {
  const lim = 0.98 * R * zoom * Math.cos(anchor[1] * D);
  x = cx + clamp(x - cx, -lim, lim);
  const start = { lam: view.lam, phi: view.phi };
  const k = 57.3 / (R * zoom);
  for (let i = 0; i < 50; i++) {
    const [px, py] = project(R * zoom, cx, cy)(anchor[0], anchor[1]);
    if (Math.abs(x - px) < 0.01 && Math.abs(y - py) < 0.01) break;
    view.lam -= (x - px) * k;
    view.phi = clamp(view.phi + (y - py) * k, -85, 85);
  }
  if (project(R * zoom, cx, cy)(anchor[0], anchor[1])[2] < 0.05) {
    view.lam = start.lam;
    view.phi = start.phi;
  }
}

// Set the zoom, keeping the map point under canvas point (x, y) in place.
function zoomAt(z, x, y) {
  const z1 = clamp(z, ZOOM_MIN, ZOOM_MAX);
  pause();
  if (z1 === zoom || !R) return;
  const anchor = unproject(x, y);
  zoom = z1;
  if (anchor) turnTo(anchor, x, y);
  dirty = true;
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
const touches = new Map(); // touch pointer id -> { x, y } client px, anywhere on the canvas
let pinch = null; // two-finger zoom: { d0, z0, anchor: [lng, lat] under the start midpoint, or null }
const touchPair = () => [...touches.values()].slice(0, 2);

// Start (or restart) a pinch from the first two touches: their spread, the zoom
// now, and the map point under their midpoint.
function startPinch() {
  const [a, b] = touchPair();
  const [mx, my] = toCanvas((a.x + b.x) / 2, (a.y + b.y) / 2);
  pinch = { d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), z0: zoom, anchor: unproject(mx, my) };
}

overlay.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return; // left button only
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // A second finger anywhere on the canvas starts a globe pinch: drop the
    // first finger's press so it neither taps nor rotates. A third is ignored.
    if (touches.size >= 2) {
      press = null;
      if (touches.size === 2) {
        startPinch();
        held = true;
        pause();
      }
      return;
    }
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
  if (touches.has(e.pointerId)) {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size >= 2) {
      const [a, b] = touchPair();
      const [x, y] = toCanvas((a.x + b.x) / 2, (a.y + b.y) / 2);
      zoom = clamp(pinch.z0 * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d0), ZOOM_MIN, ZOOM_MAX);
      if (pinch.anchor) turnTo(pinch.anchor, x, y); // the start point stays under the fingers
      pause();
      dirty = true;
      return;
    }
  }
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
    const k = 57.3 / (R * zoom);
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
  if (touches.delete(e.pointerId) && pinch) {
    // Two or more left: carry on with the new first pair, without a jump. One
    // left: it does nothing until lifted.
    if (touches.size >= 2) startPinch();
    else pinch = null;
  }
  activePointers.delete(e.pointerId);
  if (overlay.hasPointerCapture(e.pointerId)) overlay.releasePointerCapture(e.pointerId);
  if (!press || press.id !== e.pointerId) {
    if (!activePointers.size && !touches.size) held = false;
    lastInput = performance.now();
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
    if (!onSphere(e.clientX, e.clientY)) return; // off the sphere: page zoom stays with the browser
    e.preventDefault();
    pause();
    if (e.ctrlKey) {
      // Trackpad pinch (Chrome, Firefox) and Ctrl+scroll zoom the globe.
      const dy = clamp(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -25, 25);
      const [x, y] = toCanvas(e.clientX, e.clientY);
      zoomAt(zoom * Math.exp(-dy * 0.01), x, y);
      return;
    }
    view.lam += (e.deltaX * 0.1) / zoom;
    view.phi = clamp(view.phi - (e.deltaY * 0.1) / zoom, -85, 85);
    dirty = true;
  },
  { passive: false },
);

// Safari sends a trackpad pinch as gesture events, not ctrl+wheel. iOS also
// sends them during a touch pinch, which the pointer handlers already take, so
// then they only stop the page from zooming.
let gesture = null; // { z0 }
overlay.addEventListener('gesturestart', (e) => {
  if (touches.size) return e.preventDefault();
  if (!onSphere(e.clientX, e.clientY)) return;
  e.preventDefault();
  gesture = { z0: zoom };
  pause();
});
overlay.addEventListener('gesturechange', (e) => {
  if (touches.size) return e.preventDefault();
  if (!gesture) return;
  e.preventDefault();
  const [x, y] = toCanvas(e.clientX, e.clientY);
  zoomAt(gesture.z0 * e.scale, x, y);
});
overlay.addEventListener('gestureend', (e) => {
  if (touches.size || gesture) e.preventDefault();
  gesture = null;
});

// ---- Test hook ------------------------------------------------------------
// For the Playwright checks in test-plan.md: client-pixel positions of the
// visible pins and drawn names, the view, setView to fix it, project to find
// a map point on screen, zoom and setZoom, ring (which must not move with zoom),
// and loseLand to test WebGL context loss.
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
  // Client-pixel position of a lng/lat for the current view; c > 0 = front side.
  project: (lng, lat) => {
    const rect = overlay.getBoundingClientRect();
    const [x, y, c] = project(R * zoom, cx, cy)(lng, lat);
    return { x: rect.left + x, y: rect.top + y, c };
  },
  setView: (lam, phi) => {
    view.lam = lam;
    view.phi = phi;
    pause();
    dirty = true;
  },
  zoom: () => zoom,
  zoomRange: () => [ZOOM_MIN, ZOOM_MAX],
  // Zoom about the centre (clamped to the range); pauses the spin like any input.
  setZoom: (z) => zoomAt(z, cx, cy),
  // Map point [lng, lat] under a client point, or null off the sphere.
  unproject: (clientX, clientY) => unproject(...toCanvas(clientX, clientY)),
  // The ring in client px: its size and place must not change with zoom.
  ring: () => {
    const rect = overlay.getBoundingClientRect();
    return { x: rect.left + cx, y: rect.top + cy, r: R };
  },
  // Lose the land layer's WebGL context and restore it 100 ms later.
  loseLand: () => {
    if (!land) return;
    const ext = landCanvas.getContext('webgl')?.getExtension('WEBGL_lose_context');
    if (!ext) return;
    ext.loseContext();
    setTimeout(() => ext.restoreContext(), 100);
  },
};
