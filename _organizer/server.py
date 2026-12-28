#!/usr/bin/env python3
"""The photo organizer's server: the page at /organize/, the site with the draft
applied at /, and Publish, which commits locations.js and pushes it to main.
Setup and use: _organizer/README.md.

Usage: python3 _organizer/server.py --site DIR [--data DIR] [--port 8471]
DIR is a clone of the site's repo made only for the organizer: it is reset to
origin/main when a publish fails.
"""
import argparse
import copy
import http.server
import json
import os
import re
import subprocess
import sys
import threading
import traceback
import unicodedata
from pathlib import Path
from urllib.parse import unquote, urlsplit

sys.dont_write_bytecode = True  # keeps the clone clean when the server runs from it
HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
import model  # noqa: E402
import serve  # noqa: E402

TRAILER = 'Photo-Organizer: publish'
OFFLINE = 'GitHub cannot be reached; showing the last known version.'
CARRIED = 'The site changed since your last edit. Your changes were carried over.'
UNSURE = ('GitHub did not answer. It is not known whether this was published; '
          'look at the site in a minute.')
STALE = 'The draft was changed on another device.'
PAGE_FILES = {
    'index.html': 'text/html; charset=utf-8',
    'organizer.css': 'text/css; charset=utf-8',
    'organizer.js': 'text/javascript; charset=utf-8',
    'changes.js': 'text/javascript; charset=utf-8',
    'order.js': 'text/javascript; charset=utf-8',
    'api.js': 'text/javascript; charset=utf-8',
    'save-queue.js': 'text/javascript; charset=utf-8',
    'Sortable.min.js': 'text/javascript; charset=utf-8',
}
MAX_BODY = 1_000_000
MARKER = 'publishing'  # in the data folder while a publish changes the clone; holds the clone's path


class Problem(Exception):
    """An error to show on the page, with its HTTP status."""

    def __init__(self, status, text):
        super().__init__(text)
        self.status = status


def run(args, cwd, input=None):
    """stdout of a command; Problem(502) with the last line it printed when it fails."""
    try:
        r = subprocess.run(args, cwd=cwd, input=input, capture_output=True, encoding='utf-8',
                           timeout=60, env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'})
    except subprocess.TimeoutExpired:
        raise Problem(502, f'{" ".join(args[:2])} took longer than 60 seconds')
    if r.returncode:
        lines = (r.stderr.strip() or r.stdout.strip() or f'{args[0]} failed').splitlines()
        raise Problem(502, lines[-1])
    return r.stdout


def reset(site):
    """Put the clone back to origin/main, as last fetched."""
    run(['git', 'reset', '--hard', 'origin/main'], site)
    run(['git', 'clean', '-fd', '--', 'travel'], site)


# ---------- the draft ----------
def by_id(d):
    return {p['id']: p for p in d['pins']}


def by_path(d):
    """path -> (pin id, photo)"""
    return {ph['path']: (p['id'], ph) for p in d['pins'] for ph in p['photos']}


def carry(base, draft, live):
    """The edits that turned base into draft, applied to live."""
    in_base, in_draft, in_live = by_path(base), by_path(draft), by_path(live)
    base_pins, draft_pins, live_pins = by_id(base), by_id(draft), by_id(live)

    def merged(was, mine, now, keys):
        """now, with the keys that the draft changed."""
        out = dict(now)
        for k in keys:
            if mine and (not was or mine[k] != was[k]):
                out[k] = mine[k]
        return out

    owner, photo = {}, {}
    for path, (pid, now) in in_live.items():
        was_pin, was = in_base.get(path, (None, None))
        my_pin, mine = in_draft.get(path, (None, None))
        owner[path] = my_pin if my_pin and my_pin != was_pin else pid
        photo[path] = merged(was, mine, now, ('live', 'place'))

    # A pin that main removed stays only if the draft made it or moved a photo to it.
    ids = list(live_pins) + [i for i in draft_pins if i not in live_pins
                             and (i not in base_pins or i in owner.values())]
    pins = []
    for pid in ids:
        was, mine, now = base_pins.get(pid), draft_pins.get(pid), live_pins.get(pid)

        def order(pin):
            return [ph['path'] for ph in pin['photos']] if pin else []

        # Only the order counts here: hiding a photo must not undo a new order on main.
        start = order(mine) if mine and order(mine) != order(was) else order(now)
        paths = [p for p in start if owner.get(p) == pid]
        have = set(paths)
        paths += [p for p in in_live if owner[p] == pid and p not in have]
        pin = merged(was, mine, now or mine, ('name', 'lat', 'lng'))
        pins.append({**pin, 'photos': [photo[p] for p in paths]})
    return copy.deepcopy({'pins': pins})


def check(draft, live):
    """Refuse a draft that would lose a photo or break locations.js."""
    def need(ok, text):
        if not ok:
            raise Problem(400, text)

    def need_text(s, what):
        need(isinstance(s, str) and s.strip(), f'{what} is empty')
        need(len(s) <= 80, f'{what} is longer than 80 characters')
        need(not any(c in '\'"\\<>' or unicodedata.category(c) in ('Cc', 'Cs', 'Zl', 'Zp') for c in s),
             f'{what} has a character that is not allowed: \' " \\ < >')

    def need_number(n, limit, what):
        need(type(n) in (int, float) and -limit <= n <= limit,
             f'{what} is not a number from -{limit} to {limit}')

    need(isinstance(draft, dict) and set(draft) == {'pins'} and isinstance(draft['pins'], list),
         'The draft has no list of locations')
    ids, paths = set(), set()
    known = set(by_path(live))
    for pin in draft['pins']:
        need(isinstance(pin, dict) and set(pin) == {'id', 'name', 'lat', 'lng', 'photos'}
             and isinstance(pin['photos'], list), 'A location has missing or unknown fields')
        pid = pin['id']
        need(isinstance(pid, str) and re.fullmatch(r'[a-z0-9-]+', pid), f'Not a location id: {pid!r}')
        need(pid not in ids, f'The location {pid} is there twice')
        ids.add(pid)
        need_text(pin['name'], f'The name of {pid}')
        need_number(pin['lat'], 90, f'The latitude of {pid}')
        need_number(pin['lng'], 180, f'The longitude of {pid}')
        for ph in pin['photos']:
            need(isinstance(ph, dict) and set(ph) == {'path', 'live', 'place'}
                 and isinstance(ph['path'], str) and isinstance(ph['live'], bool),
                 f'A photo in {pid} has missing or unknown fields')
            need(ph['path'] in known, f'Unknown photo: {ph["path"]}')
            need(ph['path'] not in paths, f'{ph["path"]} is there twice')
            paths.add(ph['path'])
            need_text(ph['place'], f'The place of {ph["path"]}')
    lost = sorted(known - paths)
    need(not lost, f'The draft has lost {len(lost)} photos, such as {lost[0] if lost else ""}')


class Store:
    """The clone and the draft. Public methods hold the lock; the others need it held."""

    def __init__(self, site, data):
        self.site, self.data = Path(site).resolve(), Path(data)
        self.lock = threading.Lock()
        self.data.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.file = self.data / 'draft.json'
        self.marker = self.data / MARKER
        if self.file.exists():
            saved = json.loads(self.file.read_text('utf-8'))
            self.rev, self.base, self.draft = saved['rev'], saved['base'], saved['draft']
        else:
            self.rev, self.base, self.draft = 0, self._live(), None

    def git(self, *args, input=None):
        return run(['git', *args], self.site, input)

    # ---------- public ----------
    def state(self):
        with self.lock:
            return self._state()

    def save(self, rev, draft):
        with self.lock:
            self._need_rev(rev)
            live = self._live()
            check(draft, live)
            self._store(live, draft)
            return {'rev': self.rev}

    def publish(self, rev, message, draft):
        with self.lock:
            notice = self._refresh()
            if notice == CARRIED:
                raise Problem(409, 'The site changed meanwhile. Look at the changes again, then publish.')
            if notice:
                raise Problem(502, 'GitHub cannot be reached. Nothing was published.')
            self._need_rev(rev)
            if draft != (self._live() if self.draft is None else self.draft):
                raise Problem(409, STALE)
            if self.draft is None:
                raise Problem(400, 'Nothing to publish')
            lines = [s.strip() for s in message.splitlines() if s.strip()] if isinstance(message, str) else []
            if not lines:
                raise Problem(400, 'The list of changes is missing')
            text = self._preview()
            self.marker.write_text(str(self.site), 'utf-8')
            try:
                self._commit(text, lines)
                self._push()
            except Exception as e:
                if not isinstance(e, Problem):
                    traceback.print_exc()
                reset(self.site)
                self.marker.unlink()
                raise Problem(502, UNSURE if str(e) == UNSURE else f'Nothing was published: {e}')
            self.marker.unlink()
            self._store(self._live(), None)
            return {'message': 'Live on rohansonecha.github.io in about a minute.', 'state': self._answer('')}

    def restore(self, rev):
        with self.lock:
            self._need_rev(rev)
            last = self._last_publish()
            if self.draft is not None or not last:
                raise Problem(409, 'The last publish cannot be undone: the site or the draft has changed since.')
            before = model.draft_of(self._parse(self.git('show', f'{last}^:locations.js')))
            self._store(self._live(), before)
            return self._state()

    def preview(self):
        with self.lock:
            return self._preview()

    def is_new_pin(self, pid):
        """A location of the draft that has no page on the site yet."""
        with self.lock:
            return self.draft is not None and pid in by_id(self.draft) and pid not in by_id(self._live())

    # ---------- with the lock held ----------
    def _text(self):
        return (self.site / 'locations.js').read_bytes().decode('utf-8')

    def _parse(self, text):
        try:
            return model.parse(text)
        except model.ParseError as e:
            raise Problem(500, str(e))

    def _live(self):
        return model.draft_of(self._parse(self._text()))

    def _preview(self):
        text = self._text()
        if self.draft is None:
            return text
        last = self._last_publish()
        if last:  # undoing the last publish gives back the exact earlier file
            before = self.git('show', f'{last}^:locations.js')
            if model.draft_of(self._parse(before)) == self.draft:
                return before
        return model.render(self._parse(text), self.draft)

    def _need_rev(self, rev):
        if rev != self.rev:
            raise Problem(409, STALE)

    def _store(self, base, draft):
        """The next revision: draft (None when it equals base), made from base."""
        new = {'rev': self.rev + 1, 'base': base, 'draft': None if draft == base else draft}
        tmp = self.file.with_suffix('.tmp')
        tmp.write_text(json.dumps(new, ensure_ascii=False), 'utf-8')
        os.replace(tmp, self.file)
        self.rev, self.base, self.draft = new['rev'], new['base'], new['draft']

    def _refresh(self):
        """Get main from GitHub. Returns the notice to show, or ''."""
        notice = ''
        try:
            self.git('fetch', 'origin', 'main')
            self.git('merge', '--ff-only', 'origin/main')
        except Problem as e:
            print(f'refresh: {e}', file=sys.stderr)
            notice = OFFLINE
        live = self._live()
        if live != self.base:
            # A new revision without a draft too: an open page still has the old
            # order, and its next save would put that back.
            had_draft = self.draft is not None
            self._store(live, carry(self.base, self.draft, live) if had_draft else None)
            if had_draft:
                notice = CARRIED
        return notice

    def _state(self):
        return self._answer(self._refresh())

    def _answer(self, notice):
        live = self._live()
        return {'live': live, 'draft': live if self.draft is None else self.draft, 'rev': self.rev,
                'canRestore': bool(self._last_publish()), 'notice': notice}

    def _last_publish(self):
        """The last publish commit, or '' when locations.js has changed since."""
        last = self.git('log', '-1', '--format=%H', '--grep', f'^{TRAILER}').strip()
        return last if last and self.git('show', f'{last}:locations.js') == self._text() else ''

    def _commit(self, text, lines):
        (self.site / 'locations.js').write_bytes(text.encode('utf-8'))
        if self._live() != self.draft:
            raise Problem(500, 'the new locations.js does not match the draft')
        run([sys.executable, 'build-travel.py'], self.site)
        more = f' and {len(lines) - 1} more' if len(lines) > 1 else ''
        listed = '\n'.join(f'- {s}' for s in lines)
        self.git('add', '-A', '--', 'locations.js', 'index.html', 'travel.html', 'travel')
        self.git('commit', '-F', '-', input=f'photos: {lines[0]}{more}\n\n{listed}\n\n{TRAILER}\n')

    def _push(self):
        try:
            self.git('push', 'origin', 'HEAD:main')
        except Problem:
            # The commit can be on GitHub all the same, for example after a timeout.
            try:
                self.git('fetch', 'origin', 'main')
            except Problem:
                raise Problem(502, UNSURE)
            if self.git('rev-list', 'origin/main..HEAD'):
                raise


# ---------- HTTP ----------
class Handler(serve.Handler):
    store = None  # set by make_server, with root
    timeout = 60

    def do_GET(self):
        self.answer(self.get)

    def do_HEAD(self):
        self.answer(super().do_HEAD)

    def do_PUT(self):
        self.answer(self.write)

    do_POST = do_PUT

    def answer(self, handle):
        """Check the request, handle it, and turn an exception into a JSON error."""
        try:
            # A page on another domain that resolves to this machine has its own name here.
            host = re.sub(r':\d+$', '', self.headers.get('Host', '')).lower()
            if host not in ('127.0.0.1', 'localhost') and not host.endswith('.ts.net'):
                raise Problem(403, 'Unknown host')
            user = os.environ.get('ORGANIZER_USER')
            if user and self.headers.get('Tailscale-User-Login') != user:
                raise Problem(403, 'This organizer belongs to another user.')
            self.route = unquote(urlsplit(self.path).path)
            if any(part.startswith('.') for part in self.route.split('/')):
                raise Problem(404, 'Not found')
            handle()
        except Problem as e:
            self.send_json({'error': str(e)}, e.status)
        except ConnectionError:
            self.close_connection = True
        except Exception:
            traceback.print_exc()
            self.send_json({'error': 'The organizer had a problem; see its log.'}, 500)

    def get(self):
        route = self.route
        if route == '/organize':
            self.send_response(301)
            self.send_header('Location', '/organize/')
            self.send_header('Content-Length', '0')
            return self.end_headers()
        if route == '/organize/api/state':
            return self.send_json(self.store.state())
        if route.startswith('/organize/'):
            name = route.removeprefix('/organize/') or 'index.html'
            if name not in PAGE_FILES:
                raise Problem(404, 'Not found')
            return self.send_body((HERE / name).read_bytes(), PAGE_FILES[name])
        if route == '/locations.js':
            return self.send_body(self.store.preview().encode('utf-8'), 'text/javascript; charset=utf-8')
        m = re.fullmatch(r'/travel/([a-z0-9-]+)', route)
        if m and self.store.is_new_pin(m[1]):
            self.path = '/travel.html'
        super().do_GET()

    def write(self):
        body = self.read_json()
        action = (self.command, self.route)
        if action == ('PUT', '/organize/api/draft'):
            answer = self.store.save(body.get('rev'), body.get('draft'))
        elif action == ('POST', '/organize/api/publish'):
            answer = self.store.publish(body.get('rev'), body.get('message'), body.get('draft'))
        elif action == ('POST', '/organize/api/restore'):
            answer = self.store.restore(body.get('rev'))
        else:
            raise Problem(404, 'Not found')
        self.send_json(answer)

    def read_json(self):
        length = self.headers.get('Content-Length', '')
        if not re.fullmatch(r'[0-9]{1,12}', length):
            raise Problem(400, 'The request has no length')
        if int(length) > MAX_BODY:
            raise Problem(413, 'The request is too large')
        raw = self.rfile.read(int(length))
        host = self.headers.get('Host')
        if not host or urlsplit(self.headers.get('Origin', '')).netloc != host:
            raise Problem(403, 'Only the organizer page can change photos.')
        if self.headers.get_content_type() != 'application/json':
            raise Problem(400, 'The request is not JSON')
        try:
            body = json.loads(raw)
        except (ValueError, RecursionError):
            body = None
        if not isinstance(body, dict):
            raise Problem(400, 'The request is not JSON')
        return body

    def send_json(self, data, status=200):
        self.send_body(json.dumps(data, ensure_ascii=False).encode('utf-8', 'replace'),
                       'application/json; charset=utf-8', status)

    def send_body(self, body, content_type, status=200):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def end_headers(self):
        images = getattr(self, 'path', '').startswith(('/images/', '/images-sized/'))
        self.send_header('Cache-Control', 'max-age=3600' if images else 'no-store')
        super().end_headers()


def check_site(site):
    """Exit unless site is a clean clone on main with nothing that is not on GitHub."""
    def stop(why):
        sys.exit(f'server.py: {site} {why}. Use a clone made only for the organizer.')

    if not Path(site).is_dir():
        stop('is not a folder')
    try:
        top = run(['git', 'rev-parse', '--show-toplevel'], site).strip()
        branch = run(['git', 'branch', '--show-current'], site).strip()
        changes = run(['git', 'status', '--porcelain'], site).strip()
        ahead = run(['git', 'rev-list', 'origin/main..HEAD'], site).strip()
    except Problem as e:
        stop(f'cannot be used ({e})')
    if Path(top).resolve() != Path(site).resolve():
        stop('is not the top folder of a git clone')
    if branch != 'main':
        stop('is not on branch main')
    if changes:
        stop('has changes that are not committed')
    if ahead:
        stop('has commits that are not on origin/main')


def recover(site, data):
    """Reset the clone when the last server stopped in the middle of a publish."""
    marker = Path(data) / MARKER
    if not marker.exists() or marker.read_text('utf-8') != str(Path(site).resolve()):
        return
    try:
        run(['git', 'fetch', 'origin', 'main'], site)
    except Problem as e:
        print(f'recover: {e}', file=sys.stderr)
    reset(site)
    marker.unlink()


def make_server(site, data, port):
    recover(site, data)
    check_site(site)
    store = Store(site, data)
    handler = type('SiteHandler', (Handler,), {'store': store, 'root': store.site})
    return http.server.ThreadingHTTPServer(('127.0.0.1', port), handler)


def main():
    parser = argparse.ArgumentParser(description='The photo organizer; see _organizer/README.md.')
    parser.add_argument('--site', required=True, help='a clone of the repo made only for the organizer')
    parser.add_argument('--data', default=Path.home() / '.local/share/photo-organizer', type=Path,
                        help='where the draft is kept (default: %(default)s)')
    parser.add_argument('--port', default=8471, type=int)
    args = parser.parse_args()
    try:
        server = make_server(args.site, args.data, args.port)
    except Problem as e:
        sys.exit(f'server.py: {e}')
    print(f'http://127.0.0.1:{server.server_port}/organize/', flush=True)
    server.serve_forever()


if __name__ == '__main__':
    main()
