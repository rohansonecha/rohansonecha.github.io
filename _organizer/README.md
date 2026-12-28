# Photo organizer

A page to arrange the photos of the travel map: drag them into order or to
another location, tick which are on the site, look at the result, publish.
**Publish pushes to main**, so the live site changes about a minute later.

GitHub Pages does not publish this folder (its name starts with `_`).

## Setup

The server needs a clone of its own: a failed publish resets it to `origin/main`.
Git in that clone must be able to push, and needs a user name and email.

```bash
git clone <this repo> ~/.local/share/photo-organizer/site
cd ~/.local/share/photo-organizer/site
python3 _organizer/server.py --site .
tailscale serve --bg --https=8471 http://127.0.0.1:8471
```

Open `/organize/` on the `https` address that `tailscale serve` prints, with port
8471. `/` on the same address is the site with the unpublished changes.

- The server listens on 127.0.0.1 only; `tailscale serve` makes it reachable on
  the tailnet. Set `ORGANIZER_USER` to a Tailscale login name to refuse all others.
- The draft is in `~/.local/share/photo-organizer/draft.json` (`--data` changes the folder).
- Restart the server after a change to `_organizer/` or `serve.py`.

## Files

`server.py` is the server, `model.py` reads and writes `locations.js`, the rest is
the page. The page shows the photos on the site before the hidden ones;
`locations.js` keeps them mixed, and `order.js` translates. `Sortable.min.js` is SortableJS (MIT). New photos are still added by
hand: the file, its line in `locations.js`, then `./regen-manifest.sh`.

## Tests

```bash
python3 -m unittest discover -s _organizer -p 'test_*.py'
node --test _organizer/save-queue.test.mjs _organizer/order.test.mjs
```
