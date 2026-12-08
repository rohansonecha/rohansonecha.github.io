import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { locations } from './locations.js';
import * as lightbox from './lightbox.js';

const COASTLINE_URL =
  'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_110m_coastline.geojson';
const BORDERS_URL =
  'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_110m_admin_0_boundary_lines_land.geojson';

const canvas = document.getElementById('globe');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
const scene = new THREE.Scene();
// View angle across the canvas's SHORTER side. A PerspectiveCamera's fov is
// vertical, so on portrait canvases we widen it until this angle spans the width.
// That keeps the whole globe on screen at any aspect ratio.
const FIT_FOV = 45;
function fovForAspect(aspect) {
  if (aspect >= 1) return FIT_FOV;
  const half = (FIT_FOV * Math.PI) / 360;
  return (2 * Math.atan(Math.tan(half) / aspect) * 180) / Math.PI;
}
const camera = new THREE.PerspectiveCamera(FIT_FOV, 1, 0.1, 100);
camera.position.set(0, 0, 2.6);

const MIN_Z = 1.05;
const MAX_Z = 5;

// Input is decoupled from rendering: gestures feed a target zoom / pending velocities,
// and each frame the camera eases toward them. This is what keeps motion smooth instead
// of snapping to raw touch deltas. Lower = smoother but laggier.
const ZOOM_EASE = 0.18;
const ROT_DAMP = 0.3;
// prefers-reduced-motion: apply zoom and rotation in the same frame, with no
// easing or glide afterwards. Input still works; only the animation is removed.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let zoomEase = ZOOM_EASE;
let rotDamp = ROT_DAMP;
function setMotion() {
  zoomEase = reducedMotion.matches ? 1 : ZOOM_EASE;
  rotDamp = reducedMotion.matches ? 1 : ROT_DAMP;
}
setMotion();
reducedMotion.addEventListener('change', setMotion);
// Hard ceiling on roll speed so a fast twist-flick can't build up into a runaway spin
// around the view axis. Applied roll per frame is at most MAX_ROLL_VEL * rotDamp.
const MAX_ROLL_VEL = 0.3;

const RADIUS = 1;
const globe = new THREE.Group();
globe.scale.setScalar(0.875);
scene.add(globe);

const sphere = new THREE.Mesh(
  new THREE.SphereGeometry(RADIUS * 0.99, 96, 96),
  new THREE.MeshBasicMaterial(),
);
globe.add(sphere);

// Coastlines and borders share one material so a theme change recolors every line.
const lineMaterial = new THREE.LineBasicMaterial();

// Globe colors come from CSS custom properties (styles.css), so the
// prefers-color-scheme media query is the single source of truth for the theme.
function applyTheme() {
  const css = getComputedStyle(document.documentElement);
  sphere.material.color.set(css.getPropertyValue('--globe-sphere').trim());
  lineMaterial.color.set(css.getPropertyValue('--globe-line').trim());
}
applyTheme();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

scene.add(new THREE.AmbientLight(0xffffff, 0.55));
const keyLight = new THREE.DirectionalLight(0xffffff, 0.8);
keyLight.position.set(2, 3, 4);
scene.add(keyLight);

const pmremGen = new THREE.PMREMGenerator(renderer);
scene.environment = pmremGen.fromScene(new RoomEnvironment(), 0.04).texture;
pmremGen.dispose();

function latLngToVec3(lat, lng, radius) {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lng + 180) * Math.PI) / 180;
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

function arcPoints(a, b, radius, steps = 6) {
  const v1 = latLngToVec3(a[1], a[0], radius);
  const v2 = latLngToVec3(b[1], b[0], radius);
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    out.push(new THREE.Vector3().lerpVectors(v1, v2, t).normalize().multiplyScalar(radius));
  }
  return out;
}

async function loadLineFeatures(url, radiusOffset) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch failed for ${url}: ${res.status}`);
  const geo = await res.json();

  const lineRadius = RADIUS * radiusOffset;

  for (const feature of geo.features) {
    const g = feature.geometry;
    if (!g) continue;
    const segments = g.type === 'MultiLineString' ? g.coordinates : [g.coordinates];
    for (const seg of segments) {
      const points = [];
      for (let i = 0; i < seg.length - 1; i++) {
        const arc = arcPoints(seg[i], seg[i + 1], lineRadius);
        if (i === 0) points.push(...arc);
        else points.push(...arc.slice(1));
      }
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      globe.add(new THREE.Line(geometry, lineMaterial));
    }
  }
}

loadLineFeatures(COASTLINE_URL, 1.001).catch((err) => console.error(err));
loadLineFeatures(BORDERS_URL, 1.001).catch((err) => console.error(err));

const pinGroups = [];
const HEAD_RADIUS = 0.009;
const STEM_RADIUS = 0.0015;
const STEM_HEIGHT = 0.021;
const stemGeometry = new THREE.CylinderGeometry(STEM_RADIUS, STEM_RADIUS, STEM_HEIGHT, 12);
const headGeometry = new THREE.SphereGeometry(HEAD_RADIUS, 24, 24);
const upY = new THREE.Vector3(0, 1, 0);

function placePin(lat, lng, headMat, stemMat, location) {
  const surfacePoint = latLngToVec3(lat, lng, RADIUS);
  const group = new THREE.Group();
  group.position.copy(surfacePoint);
  group.quaternion.setFromUnitVectors(upY, surfacePoint.clone().normalize());

  const stem = new THREE.Mesh(stemGeometry, stemMat);
  stem.position.y = STEM_HEIGHT / 2;
  group.add(stem);

  const head = new THREE.Mesh(headGeometry, headMat);
  head.position.y = STEM_HEIGHT + HEAD_RADIUS * 0.85;
  group.add(head);

  if (location) {
    stem.userData.location = location;
    head.userData.location = location;
    pinGroups.push(group);
  }
  globe.add(group);
}

const headMaterial = new THREE.MeshPhongMaterial({ color: 0xff1f1f, specular: 0xffffff, shininess: 80 });
const stemMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1.0, roughness: 0.08 });

for (const loc of locations) {
  placePin(loc.lat, loc.lng, headMaterial, stemMaterial, loc);
}

function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return; // hidden or not laid out yet
  // Re-read every time: devicePixelRatio changes when the window moves to another
  // monitor or the browser zoom changes.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = fovForAspect(camera.aspect);
  camera.updateProjectionMatrix();
}
resize();
// Handles every canvas size change: window resizes, browser zoom, the mobile URL
// bar and orientation changes.
new ResizeObserver(resize).observe(canvas);
// A window dragged to a monitor with another devicePixelRatio keeps its CSS size,
// so no resize fires. Listen for the DPR change itself; the query matches one DPR
// only, so re-arm it after each change.
function watchDpr() {
  const mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
  mq.addEventListener('change', () => { resize(); watchDpr(); }, { once: true });
}
watchDpr();

globe.quaternion.setFromEuler(new THREE.Euler(0.35, -0.6, 0));

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

function setRayFromClient(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
}

function pointerOnSphere(clientX, clientY) {
  setRayFromClient(clientX, clientY);
  return raycaster.intersectObject(sphere).length > 0;
}

// Pin picking happens in screen space: project every pin head that faces the camera
// to CSS pixels and take the nearest one within a tolerance. Raycasting the tiny pin
// meshes gave a target of a few pixels, far smaller than a fingertip.
const TAP_MOVE = { mouse: 8, pen: 8, touch: 12 }; // px a press may move and still be a tap
const TAP_MAX_MS = 600; // a longer press is not a tap
const HIT_RADIUS = { mouse: 12, pen: 12, touch: 24 }; // px around a pin head that count as on it
const HOVER_SCALE = 1.4; // hovered pin grows by this much
const headWorld = new THREE.Vector3();
const pinNormal = new THREE.Vector3();
const toCamera = new THREE.Vector3();

// Visible pins with their head position in client (CSS) pixels and head radius in px.
function visiblePins() {
  const rect = canvas.getBoundingClientRect();
  const pxPerUnitAt1 = rect.height / 2 / Math.tan((camera.fov * Math.PI) / 360);
  const out = [];
  for (const g of pinGroups) {
    const head = g.children[1];
    head.getWorldPosition(headWorld);
    pinNormal.copy(g.position).applyQuaternion(globe.quaternion).normalize();
    toCamera.copy(camera.position).sub(headWorld);
    const dist = toCamera.length();
    const facing = pinNormal.dot(toCamera.normalize());
    if (facing <= 0.05) continue; // on the far side, or edge-on at the limb
    const r = ((HEAD_RADIUS * globe.scale.x * g.scale.x) / dist) * pxPerUnitAt1;
    headWorld.project(camera);
    out.push({
      group: g,
      location: head.userData.location,
      x: rect.left + ((headWorld.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - headWorld.y) / 2) * rect.height,
      r,
      facing,
    });
  }
  return out;
}

// Nearest visible pin to a client point, or null. Tolerance grows with the pin's
// on-screen size so big (zoomed-in) heads are hittable across their whole face.
function pinAt(clientX, clientY, pointerType) {
  const base = HIT_RADIUS[pointerType] ?? HIT_RADIUS.mouse;
  let best = null;
  let bestD = Infinity;
  for (const p of visiblePins()) {
    const d = Math.hypot(p.x - clientX, p.y - clientY);
    if (d <= Math.max(base, p.r + 6) && d < bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

// Direction (from globe center) of the sphere point under a screen position, or null.
function sphereHitDir(clientX, clientY) {
  setRayFromClient(clientX, clientY);
  const hits = raycaster.intersectObject(sphere);
  return hits.length ? hits[0].point.clone().normalize() : null;
}

// The current single-pointer press: { id, type, x0, y0, t0, dragging }. It stays a
// tap (globe does not move) until it travels more than TAP_MOVE px.
let press = null;
let hoveredGroup = null;
// Last mouse position over the canvas, so hover can follow pins that move under a
// still mouse (wheel, zoom, glide). hoverStale forces one refresh on the next frame.
let lastPointerMouse = false;
let lastMouseX = 0;
let lastMouseY = 0;
let hoverStale = false;
let prevX = 0;
let prevY = 0;

// Smoothed motion state — written by input handlers, consumed each frame in tick().
let targetZ = camera.position.z;
let zoomFocusX = 0;
let zoomFocusY = 0;
let yawVel = 0;
let pitchVel = 0;
let rollVel = 0;

const activePointers = new Map();
let pinching = false;
let pinchStartDist = 0;
let pinchStartZ = 0;
let pinchPrevAngle = 0;

function pinchDistance() {
  const pts = [...activePointers.values()];
  return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
}

function pinchMidpoint() {
  const pts = [...activePointers.values()];
  return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
}

function pinchAngle() {
  const pts = [...activePointers.values()];
  return Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
}

const ROTATE_SPEED = 0.005;
// Camera-to-surface distance at the default zoom (2.6). Drag/scroll rotation is
// scaled relative to this so the surface tracks the cursor at the same on-screen
// rate at any zoom — otherwise a fixed angle whips the view around when zoomed in.
const REF_SURFACE_DIST = 2.6 - RADIUS * globe.scale.x;

// How much pins grow as you zoom in: 0 = constant on-screen size, 1 = glued to the globe.
const PIN_ZOOM_GROWTH = 0.25;

function applyRotation(dx, dy) {
  const surfaceDist = Math.max(camera.position.z - RADIUS * globe.scale.x, 0.05);
  const speed = ROTATE_SPEED * (surfaceDist / REF_SURFACE_DIST);
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx * speed);
  const qPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy * speed);
  globe.quaternion.premultiply(qYaw).premultiply(qPitch);
}

// Roll: spin the globe around the view axis (straight out of the screen), like turning
// a wheel — the third rotation axis alongside drag-yaw and drag-pitch.
function applyRoll(angle) {
  globe.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle));
}

// Mouse hover: same picking as taps; the hovered pin grows (see tick) and the cursor
// becomes a pointer.
function updateHover(clientX, clientY) {
  const pin = pinAt(clientX, clientY, 'mouse');
  hoveredGroup = pin ? pin.group : null;
  if (pin) canvas.style.cursor = 'pointer';
  else canvas.style.cursor = pointerOnSphere(clientX, clientY) ? 'grab' : 'default';
}

function clearHover() {
  hoveredGroup = null;
  canvas.style.cursor = 'default';
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return; // left button only
  const pinUnder = pinAt(e.clientX, e.clientY, e.pointerType);
  if (!pinUnder && !pointerOnSphere(e.clientX, e.clientY)) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size >= 2) {
    pinching = true;
    press = null; // a second finger turns any tap into a pinch
    yawVel = 0;
    pitchVel = 0;
    pinchStartDist = pinchDistance();
    pinchStartZ = targetZ;
    pinchPrevAngle = pinchAngle();
    canvas.style.cursor = 'default';
    return;
  }

  press = { id: e.pointerId, type: e.pointerType, x0: e.clientX, y0: e.clientY, t0: performance.now(), dragging: false };
  prevX = e.clientX;
  prevY = e.clientY;
  // Stop any glide so a pin under the finger stays put for the tap.
  yawVel = 0;
  pitchVel = 0;
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = pinUnder ? 'pointer' : 'grabbing';
});

canvas.addEventListener('pointermove', (e) => {
  lastPointerMouse = e.pointerType === 'mouse';
  if (lastPointerMouse) {
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  }
  if (activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  if (pinching && activePointers.size >= 2) {
    const d = pinchDistance();
    const ang = pinchAngle();
    // Absolute zoom from the gesture start — stable, so a single noisy frame can't
    // compound into a runaway zoom the way a per-frame ratio can. 8px guards div-by-tiny.
    if (pinchStartDist > 8 && d > 8) {
      targetZ = THREE.MathUtils.clamp(pinchStartZ * (pinchStartDist / d), MIN_Z, MAX_Z);
      const mid = pinchMidpoint();
      zoomFocusX = mid.x;
      zoomFocusY = mid.y;
    }
    let dAng = ang - pinchPrevAngle;
    if (dAng > Math.PI) dAng -= 2 * Math.PI;
    else if (dAng < -Math.PI) dAng += 2 * Math.PI;
    // Only roll from a deliberate twist; ignore large per-frame jumps from touch noise
    // or finger re-indexing, which otherwise fling the globe around the view axis.
    if (Math.abs(dAng) < 0.25) rollVel += -dAng;
    pinchPrevAngle = ang;
    return;
  }

  if (press && press.id === e.pointerId) {
    if (!press.dragging) {
      const moved = Math.hypot(e.clientX - press.x0, e.clientY - press.y0);
      if (moved <= (TAP_MOVE[press.type] ?? TAP_MOVE.mouse)) return; // still a tap
      // Becomes a drag. Rotate from here on, so the globe doesn't jump by the slop.
      press.dragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
      hoveredGroup = null;
      canvas.style.cursor = 'grabbing';
      return;
    }
    yawVel += e.clientX - prevX;
    pitchVel += e.clientY - prevY;
    prevX = e.clientX;
    prevY = e.clientY;
    return;
  }
  if (e.pointerType === 'mouse' && !press) updateHover(e.clientX, e.clientY);
});

function endPress(e, cancelled) {
  activePointers.delete(e.pointerId);
  if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);

  if (pinching) {
    if (activePointers.size < 2) {
      pinching = false;
      pinchStartDist = 0;
      // Don't fall through into a single-finger drag; require a fresh press.
      press = null;
    }
    return;
  }

  if (!press || press.id !== e.pointerId) return;
  const p = press;
  press = null;
  // A tap: not cancelled, never moved past the slop. Pick where it started. Only
  // touch has a time limit: there a long press is a different gesture, while a slow
  // mouse or pen click is still a click.
  const maxMs = p.type === 'touch' ? TAP_MAX_MS : Infinity;
  let opened = false;
  if (!cancelled && !p.dragging && performance.now() - p.t0 <= maxMs) {
    const pin = pinAt(p.x0, p.y0, p.type);
    if (pin) {
      lightbox.open(pin.location);
      opened = true;
    }
  }
  // After opening the lightbox, drop the hover: moves over the overlay never reach
  // the canvas, so the pin would otherwise stay enlarged behind it.
  if (e.pointerType === 'mouse' && !opened) updateHover(e.clientX, e.clientY);
  else clearHover();
  if (opened) lastPointerMouse = false; // no hover refresh until the mouse is back
}
canvas.addEventListener('pointerup', (e) => endPress(e, false));
canvas.addEventListener('pointercancel', (e) => endPress(e, true));
// pointerleave only clears hover; it never ends a press (pointer capture keeps the
// press on the canvas, and touch fires pointerleave right after pointerup).
canvas.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse' && !press) {
    clearHover();
    lastPointerMouse = false;
  }
});
// Coming back onto the canvas (for example after the lightbox closes): refresh hover.
canvas.addEventListener('pointerenter', () => {
  hoverStale = true;
});

canvas.addEventListener(
  'wheel',
  (e) => {
    hoverStale = true; // the pins move under a still mouse
    if (e.ctrlKey) {
      // Trackpad pinch (and ctrl+scroll) arrive as wheel events — zoom the globe
      // toward the cursor instead of letting the browser page-zoom.
      e.preventDefault();
      targetZ = THREE.MathUtils.clamp(targetZ * Math.exp(e.deltaY * 0.01), MIN_Z, MAX_Z);
      zoomFocusX = e.clientX;
      zoomFocusY = e.clientY;
      return;
    }
    if (!pointerOnSphere(e.clientX, e.clientY)) return;
    e.preventDefault();
    if (e.shiftKey) {
      // Shift + scroll rolls the globe (the cross-browser fallback for the twist).
      rollVel += (e.deltaX || e.deltaY) * 0.0015;
      return;
    }
    yawVel += -e.deltaX;
    pitchVel += -e.deltaY;
  },
  { passive: false },
);

// Safari reports the trackpad two-finger twist as GestureEvents (Chrome/Firefox fire
// nothing for it — they use Shift+scroll above). Read only the rotation here; zoom
// still flows through the ctrl+wheel path so the two gestures don't fight.
let gesturePrevRotation = 0;
canvas.addEventListener('gesturestart', (e) => {
  e.preventDefault();
  gesturePrevRotation = e.rotation;
});
canvas.addEventListener('gesturechange', (e) => {
  e.preventDefault();
  rollVel += (-(e.rotation - gesturePrevRotation) * Math.PI) / 180;
  gesturePrevRotation = e.rotation;
});
canvas.addEventListener('gestureend', (e) => e.preventDefault());

function tick() {
  let moving = false;
  // Ease the camera toward the target zoom, keeping the focal point pinned on screen.
  if (Math.abs(targetZ - camera.position.z) > 1e-4) {
    moving = true;
    const before = sphereHitDir(zoomFocusX, zoomFocusY);
    camera.position.z += (targetZ - camera.position.z) * zoomEase;
    camera.updateMatrixWorld();
    if (before) {
      const after = sphereHitDir(zoomFocusX, zoomFocusY);
      // Re-center only when the focal point barely moves. Near the globe's limb the hit
      // direction swings wildly and setFromUnitVectors can flip ~180° around the view
      // axis — that was the rogue spin while zooming. Skip the correction there.
      if (after && before.dot(after) > 0.99) {
        globe.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(before, after));
      }
    }
  }

  // Pins hold a constant on-screen size when zoomed out, then grow modestly once you
  // zoom past the default — enough to read each marker without fully re-clustering them.
  const cs = Math.max(camera.position.z - RADIUS * globe.scale.x, 0.01) / REF_SURFACE_DIST;
  const pinScale = THREE.MathUtils.clamp(cs < 1 ? Math.pow(cs, 1 - PIN_ZOOM_GROWTH) : cs, 0.05, 3);
  for (const g of pinGroups) g.scale.setScalar(g === hoveredGroup ? pinScale * HOVER_SCALE : pinScale);

  // Consume a fraction of the pending rotation/roll each frame: smooths noisy touch
  // input and turns leftover motion into a gentle glide instead of a single-frame fling.
  if (Math.abs(yawVel) > 0.01 || Math.abs(pitchVel) > 0.01) {
    applyRotation(yawVel * rotDamp, pitchVel * rotDamp);
    moving = true;
  }
  yawVel *= 1 - rotDamp;
  pitchVel *= 1 - rotDamp;
  rollVel = THREE.MathUtils.clamp(rollVel, -MAX_ROLL_VEL, MAX_ROLL_VEL);
  if (Math.abs(rollVel) > 1e-5) {
    applyRoll(rollVel * rotDamp);
    moving = true;
  }
  rollVel *= 1 - rotDamp;

  // Keep mouse hover on whatever pin is under the still mouse after the globe moved.
  if (!press && lastPointerMouse && (hoverStale || moving)) {
    updateHover(lastMouseX, lastMouseY);
    hoverStale = false;
  }

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
tick();

// Test hook: client-pixel positions of the visible pins (used by the tap test).
window.__globe = {
  pins: () => visiblePins().map((p) => ({ id: p.location.id, x: p.x, y: p.y, r: p.r, facing: p.facing })),
};
