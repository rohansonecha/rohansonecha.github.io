// The order of a location's photos. locations.js keeps photos on the site and
// hidden ones mixed in one list; the page shows the ones on the site first. These
// functions turn a drop on the page into a place in the mixed list.
// A photo: { path, live, place }.

export const grouped = (photos) => [...photos.filter((ph) => ph.live), ...photos.filter((ph) => !ph.live)];

// Put `moving` into `list`, which does not contain them. Photos on the site go
// among those on the site, hidden ones among the hidden ones:
// `spots` is { live, hidden }, each { prev, next }: the paths shown before and after the drop.
// With neither, they go behind the last one of `place`, else to the end.
export function insert(list, moving, { spots = {}, place = null } = {}) {
  const out = [...list];
  for (const live of [true, false]) {
    const { prev, next } = spots[live ? 'live' : 'hidden'] || {};
    const at = (path) => out.findIndex((ph) => ph.path === path);
    let to = out.length;
    if (next) to = at(next);
    else if (prev) to = at(prev) + 1;
    else if (place) {
      const same = out.findLastIndex((ph) => ph.place === place && ph.live === live);
      const any = same < 0 ? out.findLastIndex((ph) => ph.place === place) : same;
      if (any >= 0) to = any + 1;
    }
    out.splice(to, 0, ...moving.filter((ph) => ph.live === live));
  }
  return out;
}

// `photos` in the order of the first of `earlier` (lists of the same photos) that
// looks the same on the page. So a drag that changes nothing to see, or a drag
// back, leaves no change to publish.
export function settle(photos, ...earlier) {
  const shown = grouped(photos);
  const byPath = new Map(photos.map((ph) => [ph.path, ph]));
  for (const list of earlier) {
    const old = list.map((ph) => byPath.get(ph.path));
    if (old.length === photos.length && old.every(Boolean) && grouped(old).every((ph, i) => ph === shown[i])) return old;
  }
  return photos;
}
