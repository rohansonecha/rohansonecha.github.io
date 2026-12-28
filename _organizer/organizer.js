import * as api from './api.js';
import { describe } from './changes.js';
import { grouped, insert, settle } from './order.js';
import { createSaver } from './save-queue.js';

const $ = (id) => document.getElementById(id);
const main = $('main');
const nav = $('nav');
const dialog = $('dialog');

let live = null;       // what is on main: { pins: [{ id, name, lat, lng, photos: [{ path, live, place }] }] }
let draft = null;      // the same shape, with Rohan's edits
let rev = 0;           // the server's revision of the draft
let canRestore = false; // the last publish can be taken back
let show = 'all';      // all | live | hidden
const filters = {};    // pin id -> the only place shown
const selected = new Set();
const undoStack = [];
let sortables = [];
let dragging = false;

// ---------- helpers ----------
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  for (const [k, v] of Object.entries(props)) if (k.startsWith('data-') || k.startsWith('aria-') || k === 'role') node.setAttribute(k, v);
  node.append(...children);
  return node;
}
const plural = (n) => `${n} photo${n === 1 ? '' : 's'}`;
const pinById = (id) => draft.pins.find((p) => p.id === id);
const placesOf = (pin) => [...new Set(pin.photos.map((p) => p.place))];
const nameOf = (path) => path.split('/').pop().replace(/\.[^.]+$/, '').replace(/-+/g, ' ');
const allPhotos = () => draft.pins.flatMap((p) => p.photos);
// The photos to show, in the order of the page: on the site first, then the hidden ones.
const visible = (pin) => grouped(pin.photos).filter((ph) =>
  (show === 'all' || ph.live === (show === 'live')) && (!filters[pin.id] || ph.place === filters[pin.id]));

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

// ---------- saving ----------
const NOT_SAVED = 'Not saved: ';
const saver = createSaver({
  send: async () => { ({ rev } = await api.save(rev, draft)); },
  reload: async () => { await reload(); toast('Changed on another device: this page now shows that version'); },
  onError: (e) => notice(NOT_SAVED + e.message),
  onSaved: () => { if ($('notice').textContent.startsWith(NOT_SAVED)) notice(''); },
});
window.addEventListener('beforeunload', (e) => { if (saver.unsaved()) e.preventDefault(); });
function notice(text) {
  $('notice').textContent = text || '';
  $('notice').hidden = !text;
}
// Every edit goes through here: remember the old draft, change it, show it, save it.
// When change() returns false nothing changed: no undo step, nothing to save.
function edit(change, message) {
  undoStack.push(structuredClone(draft));
  if (change() === false) {
    undoStack.pop();
    render();
    return;
  }
  render();
  saver.changed();
  if (message) toast(message);
}

// ---------- edits ----------
function setLive(paths, on) {
  const set = new Set(paths);
  edit(() => { for (const ph of allPhotos()) if (set.has(ph.path)) ph.live = on; },
    `${plural(set.size)} ${on ? 'on the site' : 'hidden'}`);
}

// Move photos to a pin: to `spots` (see insert in order.js), or behind the last one of
// `place`, or to the end. Moving never hides or shows a photo. `place` is the new
// label; without one a photo keeps its label inside its own pin, and in another
// pin takes the label of the photo it lands next to.
function move(paths, pinId, { spots = null, place = null } = {}) {
  const target = pinById(pinId);
  const inTarget = new Set(target.photos.map((ph) => ph.path));
  const spotOf = (ph) => spots?.[ph.live ? 'live' : 'hidden'] || {};
  // Dropped where no other photo of its group is shown: nothing to sort it by, it stays.
  const stays = (ph) => spots && !place && inTarget.has(ph.path) && !spotOf(ph).prev && !spotOf(ph).next;
  const chosen = new Set(paths);
  const photos = allPhotos().filter((ph) => chosen.has(ph.path) && !stays(ph));
  const moving = new Set(photos);
  const crossed = photos.some((ph) => !inTarget.has(ph.path)) || place;
  let label = '';
  edit(() => {
    const before = JSON.stringify(draft);
    const earlier = target.photos;
    const known = placesOf(target);
    for (const pin of draft.pins) pin.photos = pin.photos.filter((ph) => !moving.has(ph));
    const list = insert(target.photos, photos, { spots: spots || {}, place });
    for (const ph of photos) {
      const { prev, next } = spotOf(ph);
      const neighbour = target.photos.find((o) => o.path === (prev || next)) || target.photos.at(-1);
      if (place) ph.place = place;
      else if (!inTarget.has(ph.path) && !known.includes(ph.place)) ph.place = neighbour?.place || target.name;
      label = ph.place;
    }
    target.photos = settle(list, earlier, live.pins.find((p) => p.id === pinId)?.photos || []);
    return JSON.stringify(draft) !== before;
  });
  if (crossed && photos.length) toast(`${plural(photos.length)} moved to ${label === target.name ? label : `${label}, ${target.name}`}`);
}

// ---------- drawing ----------
function tile(ph) {
  const node = el('div', { className: `tile${ph.live ? '' : ' off'}${selected.has(ph.path) ? ' sel' : ''}`, 'data-path': ph.path });
  const toggle = el('button', { type: 'button', className: 'toggle', role: 'checkbox', 'aria-checked': String(ph.live), 'aria-label': `On the site: ${nameOf(ph.path)}` }, el('i'));
  // The tile goes to the other group and the next one takes its place under the
  // pointer: the second click of a double click must not change that one.
  toggle.addEventListener('click', (e) => { if (e.detail < 2) setLive([ph.path], !ph.live); });
  const open = el('button', { type: 'button', className: 'open', 'aria-pressed': String(selected.has(ph.path)), 'aria-label': `Select ${nameOf(ph.path)}` });
  open.addEventListener('click', () => {
    if (!selected.delete(ph.path)) selected.add(ph.path);
    node.classList.toggle('sel');
    open.setAttribute('aria-pressed', String(selected.has(ph.path)));
    renderActions();
  });
  open.addEventListener('dblclick', () => viewPhoto(ph.path));
  node.append(el('img', { src: api.thumb(ph.path), loading: 'lazy', alt: '' }), open, toggle,
    el('div', { className: 'label', textContent: ph.place, title: nameOf(ph.path) }));
  return node;
}

function renderNav() {
  const scroll = nav.scrollLeft;
  nav.replaceChildren(...draft.pins.flatMap((pin) => {
    const places = placesOf(pin);
    const item = (label, n, place) => {
      const b = el('button', { type: 'button', className: place ? 'place' : '', 'data-pin': pin.id },
        el('span', { textContent: label }), el('span', { textContent: n }));
      if (place) b.dataset.place = place;
      if (place && filters[pin.id] === place) b.classList.add('current');
      b.addEventListener('click', () => {
        if (place && filters[pin.id] !== place) filters[pin.id] = place; else delete filters[pin.id];
        render();
        document.getElementById(`pin-${pin.id}`).scrollIntoView();
      });
      return b;
    };
    const on = (list) => list.filter((p) => p.live).length;
    return [item(pin.name, on(pin.photos)),
      ...(places.length > 1 ? places.map((pl) => item(pl, on(pin.photos.filter((p) => p.place === pl)), pl)) : [])];
  }));
  nav.scrollLeft = scroll;
}

function section(pin) {
  const photos = visible(pin);
  const on = pin.photos.filter((p) => p.live).length;
  const off = pin.photos.length - on;
  const filter = filters[pin.id];
  const head = el('div', { className: 'pin-head' },
    el('h2', { textContent: pin.name }),
    el('p', { textContent: on ? `${on} on site${off ? ` · ${off} hidden` : ''}` : 'Not on the globe: no photo is on the site' }));
  if (filter) {
    const clear = el('button', { type: 'button', textContent: `Only ${filter} ×` });
    clear.addEventListener('click', () => { delete filters[pin.id]; render(); });
    head.append(clear);
  }
  const every = photos.length > 0 && photos.every((p) => selected.has(p.path));
  const pick = el('button', { type: 'button', textContent: every ? 'Select none' : 'Select all', disabled: !photos.length });
  pick.addEventListener('click', () => {
    for (const p of photos) if (every) selected.delete(p.path); else selected.add(p.path);
    render();
  });
  const change = el('button', { type: 'button', textContent: 'Edit', 'aria-label': `Edit ${pin.name}` });
  change.addEventListener('click', () => editPin(pin));
  head.append(pick, change);
  const grid = el('div', { className: `grid${photos.length ? '' : ' empty'}`, 'data-pin': pin.id }, ...photos.map(tile));
  return el('section', { id: `pin-${pin.id}` }, head, grid);
}

function render() {
  const y = window.scrollY;
  const known = new Set(allPhotos().map((p) => p.path));
  for (const p of selected) if (!known.has(p)) selected.delete(p);
  for (const id of Object.keys(filters)) if (!pinById(id) || !placesOf(pinById(id)).includes(filters[id])) delete filters[id];
  for (const s of sortables) s.destroy();
  main.replaceChildren(...draft.pins.map(section));
  sortables = [...main.querySelectorAll('.grid')].map(makeSortable);
  renderNav();
  renderActions();
  const on = allPhotos().filter((p) => p.live).length;
  $('counts').textContent = `${on} on site · ${allPhotos().length - on} hidden`;
  const n = describe(live, draft).length;
  $('review').textContent = n ? `Publish… (${n})` : 'No changes';
  $('review').disabled = !n;
  $('undo').disabled = !undoStack.length;
  $('restore').hidden = !canRestore || n > 0;
  window.scrollTo(0, y);
}

function renderActions() {
  $('actions').hidden = !selected.size;
  $('selected').textContent = selected.size;
  $('selected').setAttribute('aria-label', `${plural(selected.size)} selected`);
  $('actions').querySelector('[data-act="view"]').disabled = selected.size !== 1;
}

// ---------- drag and drop ----------
let over = null; // the entry of the locations list under the pointer
function trackPointer(e) {
  const p = e.touches?.[0] || e;
  const hit = document.elementsFromPoint(p.clientX, p.clientY).find((n) => n.closest?.('#nav [data-pin]'));
  over?.classList.remove('over');
  over = hit ? hit.closest('[data-pin]') : null;
  over?.classList.add('over');
}

function makeSortable(grid) {
  return new Sortable(grid, {
    group: 'photos',
    draggable: '.tile',
    filter: '.toggle',
    preventOnFilter: false,
    animation: 120,
    forceFallback: true,     // the same drag on a mouse and on a phone
    fallbackOnBody: true,
    fallbackTolerance: 5,    // a click that moves a little still selects
    delay: 220,              // on touch: press and hold, so a swipe scrolls
    delayOnTouchOnly: true,
    touchStartThreshold: 6,
    scrollSensitivity: 90,
    scrollSpeed: 18,
    onStart(e) {
      dragging = true;
      const n = selected.has(e.item.dataset.path) ? selected.size : 1;
      if (n > 1) document.querySelector('.sortable-drag')?.setAttribute('data-n', n);
      document.addEventListener('pointermove', trackPointer);
      document.addEventListener('touchmove', trackPointer);
    },
    onEnd(e) {
      document.removeEventListener('pointermove', trackPointer);
      document.removeEventListener('touchmove', trackPointer);
      setTimeout(() => {
        dragging = false;
        // Sortable swallows the next click after a drag. render() has replaced the
        // tiles, so the drag's own click may never come: use that up here.
        document.dispatchEvent(new MouseEvent('click'));
      });
      const path = e.item.dataset.path;
      const paths = selected.has(path) ? [...selected] : [path];
      const drop = over;
      over?.classList.remove('over');
      over = null;
      if (drop) {
        move(paths, drop.dataset.pin, { place: drop.dataset.place || null });
      } else if (e.from !== e.to || e.oldDraggableIndex !== e.newDraggableIndex) {
        const spots = spotsAt(e.item, paths);
        move(paths, e.to.dataset.pin, { spots, place: e.from !== e.to ? filters[e.to.dataset.pin] || null : null });
        const hidden = !draft.pins.some((p) => p.photos.some((ph) => ph.path === path && ph.live));
        if (hidden && e.from === e.to && spots.live.next) toast('Still hidden: tick a photo to put it on the site');
      } else {
        render();
        return;
      }
      selected.clear();
      render();
    },
  });
}

// Where a tile was dropped, for each group: the nearest photos shown before and
// after it that do not move themselves.
function spotsAt(item, paths) {
  const tiles = [...item.parentElement.querySelectorAll('.tile')];
  const at = tiles.indexOf(item);
  const near = (list, live) => list.find((t) => !paths.includes(t.dataset.path) && !t.classList.contains('off') === live)?.dataset.path;
  const spot = (live) => ({ prev: near(tiles.slice(0, at).reverse(), live), next: near(tiles.slice(at + 1), live) });
  return { live: spot(true), hidden: spot(false) };
}

// The click that ends a drag must not select the photo.
main.addEventListener('click', (e) => { if (dragging) { e.stopPropagation(); e.preventDefault(); } }, true);

// ---------- dialogs ----------
function openDialog(...children) {
  dialog.className = '';
  dialog.replaceChildren(...children);
  if (!dialog.open) dialog.showModal();
}
const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
const row = (...buttons) => el('div', { className: 'row' }, ...buttons);
let publishing = false; // the dialog stays open until the server has answered
dialog.addEventListener('click', (e) => { if (e.target === dialog && !publishing) dialog.close(); });
dialog.addEventListener('cancel', (e) => { if (publishing) e.preventDefault(); });
// A browser may close a dialog on a second Escape without asking.
dialog.addEventListener('close', () => { if (publishing) dialog.showModal(); });

function viewPhoto(path) {
  openDialog(el('img', { src: api.full(path), alt: nameOf(path) }), row(button('Close', () => dialog.close())));
  dialog.className = 'photo';
}

function chooseTarget(paths) {
  const go = (pinId, place) => { dialog.close(); selected.clear(); move(paths, pinId, { place }); };
  const list = draft.pins.flatMap((pin) => {
    const places = placesOf(pin);
    const many = places.length > 1;
    return [
      many ? el('p', { className: 'change', textContent: pin.name }) : button(pin.name, () => go(pin.id, places[0] || pin.name), 'choice'),
      ...(many ? places.map((pl) => button(pl, () => go(pin.id, pl), 'choice place')) : []),
      button(`+ New place in ${pin.name}`, () => newPlace(pin, paths), 'choice place new'),
    ];
  });
  openDialog(el('h2', { textContent: `Move ${plural(paths.length)} to` }), ...list,
    button('+ New location', () => editPin(null, paths), 'choice new'), row(button('Cancel', () => dialog.close())));
}

// fields: [[id, label, value]]; submit gets the trimmed values and returns an error text or nothing.
function form(title, fields, action, submit, ...extra) {
  const error = el('p', { className: 'error', role: 'alert' });
  const inputs = fields.map(([id, , value]) => el('input', { id, value, autocomplete: 'off' }));
  const f = el('form', {}, ...fields.map(([, label], i) => el('label', { textContent: label }, inputs[i])), error,
    row(...extra, button('Cancel', () => dialog.close()), el('button', { type: 'submit', textContent: action, className: 'primary' })));
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const problem = submit(...inputs.map((i) => i.value.trim().replace(/'/g, '’')));
    if (problem) error.textContent = problem; else dialog.close();
  });
  openDialog(el('h2', { textContent: title }), f);
  inputs[0].focus();
}

function newPlace(pin, paths) {
  form(`New place in ${pin.name}`, [['place-name', 'Name shown under the photo', '']], 'Move here', (place) => {
    if (!place) return 'Type a name';
    selected.clear();
    move(paths, pin.id, { place });
  });
}

function slug(name) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// Edit a location, or make a new one (pin = null) and move `paths` into it.
function editPin(pin, paths = []) {
  const extra = [];
  if (pin && !pin.photos.length && !live.pins.some((p) => p.id === pin.id)) {
    extra.push(button('Remove', () => { dialog.close(); edit(() => { draft.pins = draft.pins.filter((p) => p !== pin); }); }));
  }
  form(pin ? `Edit ${pin.name}` : 'New location', [
    ['pin-name', 'Name on the globe', pin?.name || ''],
    ['pin-coords', 'Latitude, longitude (in Google Maps: press and hold, then copy)', pin ? `${pin.lat}, ${pin.lng}` : ''],
  ], pin ? 'Save' : 'Create', (name, coords) => {
    const m = coords.match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?$/);
    if (!name) return 'Type a name';
    if (!m || Math.abs(m[1]) > 90 || Math.abs(m[2]) > 180) return 'Coordinates look like 38.2975, -122.2869';
    const [lat, lng] = [Number(m[1]), Number(m[2])];
    if (pin) {
      edit(() => {
        for (const ph of pin.photos) if (ph.place === pin.name) ph.place = name;
        Object.assign(pin, { name, lat, lng });
      });
      return;
    }
    const id = slug(name);
    if (!id) return 'The name needs a letter from A to Z';
    if (pinById(id)) return `There is already a location ${pinById(id).name}`;
    edit(() => { draft.pins.push({ id, name, lat, lng, photos: [] }); });
    if (paths.length) { selected.clear(); move(paths, id, { place: name }); }
    requestAnimationFrame(() => document.getElementById(`pin-${id}`).scrollIntoView());
  }, ...extra);
}

// message: why the last try to publish needs another look.
async function review(message = '') {
  if (!await saver.flush()) return; // the notice says why
  const changes = describe(live, draft);
  if (!changes.length) return;
  const error = el('p', { className: 'error', role: 'alert', textContent: message });
  const busy = (on) => {
    publishing = on;
    for (const b of [drop, keep, go]) b.disabled = on;
    go.textContent = on ? 'Publishing…' : 'Publish now';
  };
  const drop = button('Discard all', discard);
  const keep = button('Keep editing', () => dialog.close());
  const go = button('Publish now', async () => {
    busy(true);
    try {
      const done = await api.publish(rev, changes.map((c) => c.text).join('\n'), draft);
      busy(false);
      apply(done.state);
      openDialog(el('h2', { textContent: 'Published' }), el('p', { textContent: done.message }), row(button('Close', () => dialog.close())));
    } catch (e) {
      let problem = e;
      if (e.status === 409) {
        // The server has a newer draft: load it and show its changes.
        try {
          await reload();
          busy(false);
          if (describe(live, draft).length) return review(e.message);
          dialog.close();
          return toast(e.message);
        } catch (failed) { problem = failed; }
      }
      error.textContent = problem.message;
      busy(false);
    }
  }, 'primary');
  openDialog(el('h2', { textContent: 'Publish to the live site' }),
    ...changes.map((c) => el('div', { className: 'change' }, el('p', { textContent: c.text }),
      el('div', { className: 'thumbs' }, ...c.paths.slice(0, 16).map((p) => el('img', { src: api.thumb(p), alt: nameOf(p) }))))),
    error, row(drop, keep, go));
}

function discard() {
  dialog.close();
  edit(() => { draft = structuredClone(live); }, 'All changes discarded. Undo brings them back.');
}

// ---------- start ----------
function apply(state) {
  ({ live, draft, rev, canRestore } = state);
  undoStack.length = 0;
  selected.clear();
  saver.reset();
  notice(state.notice);
  render();
}
async function reload() { apply(await api.load()); }

$('undo').addEventListener('click', () => { draft = undoStack.pop(); render(); saver.changed(); });
$('review').addEventListener('click', () => review());
$('restore').addEventListener('click', async () => {
  try {
    apply(await api.restorePrevious(rev));
    review();
  } catch (e) { notice(e.message); }
});
new ResizeObserver(() => {
  document.documentElement.style.setProperty('--top', `${document.querySelector('.top').offsetHeight}px`);
}).observe(document.querySelector('.top'));
$('new-pin').addEventListener('click', () => editPin(null));
$('actions').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  const paths = allPhotos().map((p) => p.path).filter((p) => selected.has(p));
  if (act === 'show' || act === 'hide') { selected.clear(); setLive(paths, act === 'show'); }
  if (act === 'move') chooseTarget(paths);
  if (act === 'view') viewPhoto(paths[0]);
  if (act === 'clear') { selected.clear(); render(); }
});
for (const b of document.querySelectorAll('[data-show]')) {
  b.addEventListener('click', () => {
    show = b.dataset.show;
    for (const x of document.querySelectorAll('[data-show]')) x.setAttribute('aria-pressed', String(x === b));
    render();
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !dialog.open && selected.size) { selected.clear(); render(); }
  if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !dialog.open && undoStack.length) { e.preventDefault(); $('undo').click(); }
});
reload().catch((e) => { $('counts').textContent = ''; notice(e.message); });
