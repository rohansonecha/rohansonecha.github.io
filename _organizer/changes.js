// What a draft changes compared with the live site: a list of
// { text, paths } for the review dialog and the commit message.
const plural = (n) => `${n} photo${n === 1 ? '' : 's'}`;

export function describe(live, draft) {
  const out = [];
  const add = (text, paths = []) => out.push({ text, paths });
  const before = new Map();
  for (const pin of live.pins) for (const ph of pin.photos) before.set(ph.path, { ...ph, pin: pin.id });
  const oldPins = new Map(live.pins.map((p) => [p.id, p]));

  for (const pin of draft.pins) {
    const old = oldPins.get(pin.id);
    if (!old) add(`New location ${pin.name}`);
    else {
      if (old.name !== pin.name) add(`Rename ${old.name} to ${pin.name}`);
      if (old.lat !== pin.lat || old.lng !== pin.lng) add(`Move the ${pin.name} pin to ${pin.lat}, ${pin.lng}`);
    }
    const shown = [], hidden = [], moved = new Map();
    for (const ph of pin.photos) {
      const was = before.get(ph.path);
      if (ph.live && !was?.live) shown.push(ph.path);
      if (!ph.live && was?.live) hidden.push(ph.path);
      if (was && (was.pin !== pin.id || was.place !== ph.place)) {
        moved.set(ph.place, [...(moved.get(ph.place) || []), ph.path]);
      }
    }
    if (shown.length) add(`Show ${plural(shown.length)} in ${pin.name}`, shown);
    if (hidden.length) add(`Hide ${plural(hidden.length)} in ${pin.name}`, hidden);
    for (const [place, paths] of moved) {
      add(`Move ${plural(paths.length)} to ${place === pin.name ? place : `${place}, ${pin.name}`}`, paths);
    }
    if (old) {
      const now = new Set(pin.photos.map((p) => p.path));
      const had = new Set(old.photos.map((p) => p.path));
      const a = old.photos.map((p) => p.path).filter((p) => now.has(p));
      const b = pin.photos.map((p) => p.path).filter((p) => had.has(p));
      if (a.some((p, i) => p !== b[i])) add(`Reorder ${pin.name}`, b.slice(0, 8));
    }
    const wasOn = old?.photos.some((p) => p.live);
    if (wasOn && !pin.photos.some((p) => p.live)) add(`${pin.name} leaves the globe: none of its photos is on the site`);
  }
  for (const old of live.pins) if (!draft.pins.some((p) => p.id === old.id)) add(`Remove location ${old.name}`);
  return out;
}
