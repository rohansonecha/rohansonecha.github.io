// URLs for the travel pages: /travel is the globe, /travel/<id> is a place with
// its lightbox open (<id> = the place's id in locations.js). build-travel.py
// writes a real HTML file for each URL; this module keeps the address bar, the
// browser history and the lightbox in step. Loaded by globe.js and places.js.
import { locations } from './locations.js';
import * as lightbox from './lightbox.js';

const byId = new Map(locations.map((loc) => [loc.id, loc]));

// The place a path names, or null for the globe (/, /index.html, /travel, ...).
// Accepts /travel/<id>, /travel/<id>/ and /travel/<id>.html.
export function placeFromPath(path) {
  const m = path.match(/^\/travel\/([^/]+?)(?:\.html)?\/?$/);
  if (!m) return null;
  return byId.get(decodeURIComponent(m[1])) || null;
}

function placeUrl(loc) {
  return `/travel/${loc.id}`;
}

// Open a place from a pin or the Places list: add a history entry for it.
export function openPlace(loc) {
  if (placeFromPath(window.location.pathname) !== loc) {
    history.pushState({ place: loc.id }, '', placeUrl(loc));
  }
  lightbox.open(loc);
}

// Closing the lightbox (X, Escape, backdrop) is the same as Back: every place
// entry has a /travel entry under it, so history.back() lands on the globe.
// When the close came from popstate the URL is already /travel: nothing to do.
lightbox.onClose(() => {
  if (placeFromPath(window.location.pathname)) history.back();
});

window.addEventListener('popstate', () => {
  const loc = placeFromPath(window.location.pathname);
  if (loc) lightbox.open(loc);
  else lightbox.close();
});

// First load. history.state is set only on entries this module made, so a
// reload keeps the history as it is; a fresh visit gets the canonical URL, and
// a fresh visit to a place gets a /travel entry under it so Back shows the globe.
const first = placeFromPath(window.location.pathname);
// Old place URLs redirect to /travel/<pin>#<folder> (build-travel.py): start at that place's photos.
const start = first ? lightbox.firstIndexOf(first, decodeURIComponent(window.location.hash.slice(1))) : 0;
if (history.state && 'place' in history.state) {
  if (first) history.replaceState({ place: first.id }, '', placeUrl(first));
  else history.replaceState({ place: null }, '', '/travel');
} else {
  history.replaceState({ place: null }, '', '/travel');
  if (first) history.pushState({ place: first.id }, '', placeUrl(first));
}
if (first) lightbox.ready.then(() => { if (placeFromPath(window.location.pathname) === first) lightbox.open(first, start); });
