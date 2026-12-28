import contextlib
import copy
import http.client
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / '_organizer'))
import model  # noqa: E402
import server  # noqa: E402

SITE_FILES = ['locations.js', 'build-travel.py', 'travel.template.html', 'serve.py', '404.html',
              'travel.html', 'index.html']


def git(cwd, *args):
    return subprocess.run(['git', *args], cwd=cwd, check=True, capture_output=True, encoding='utf-8').stdout


def pin(draft, pid):
    return next(p for p in draft['pins'] if p['id'] == pid)


def order(d, pid):
    return [ph['path'] for ph in pin(d, pid)['photos']]


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        # refresh and failed publishes write to the server's log
        err = contextlib.redirect_stderr(io.StringIO())
        err.__enter__()
        self.addCleanup(err.__exit__, None, None, None)
        self.tmp = Path(tmp.name)
        self.bare, self.site, self.other = (self.tmp / n for n in ('bare.git', 'site', 'other'))
        git(self.tmp, 'init', '-q', '--bare', '-b', 'main', str(self.bare))
        self.clone(self.other)
        for name in SITE_FILES:
            shutil.copy(ROOT / name, self.other / name)
        shutil.copytree(ROOT / 'travel', self.other / 'travel')
        git(self.other, 'checkout', '-q', '-B', 'main')
        self.push_other('start')
        self.clone(self.site)
        self.store = server.Store(self.site, self.tmp / 'data')
        self.start = (ROOT / 'locations.js').read_text('utf-8')

    def clone(self, to):
        git(self.tmp, 'clone', '-q', str(self.bare), str(to))
        git(to, 'config', 'user.name', 'Test')
        git(to, 'config', 'user.email', 'test@example.invalid')

    def push_other(self, message):
        git(self.other, 'add', '-A')
        git(self.other, 'commit', '-q', '-m', message)
        git(self.other, 'push', '-q', 'origin', 'main')

    def change_main(self, edit):
        """Another session edits locations.js on main."""
        git(self.other, 'pull', '-q', 'origin', 'main')
        file = self.other / 'locations.js'
        loc = model.parse(file.read_text('utf-8'))
        draft = model.draft_of(loc)
        edit(draft)
        file.write_text(model.render(loc, draft), 'utf-8')
        self.push_other('other session')

    def edit(self, change):
        """Load, change the draft, save. Returns the new rev and the draft."""
        state = self.store.state()
        draft = copy.deepcopy(state['draft'])
        change(draft)
        return self.store.save(state['rev'], draft)['rev'], draft

    def publish(self, rev, message):
        """Publish the way the page does: with the draft that the server has."""
        return self.store.publish(rev, message, self.store.draft)

    def on_main(self, file='locations.js'):
        return git(self.bare, 'show', f'main:{file}')

    def refused(self, status, call, *args):
        with self.assertRaises(server.Problem) as caught:
            call(*args)
        self.assertEqual(caught.exception.status, status, caught.exception)
        return str(caught.exception)

    def assert_clean(self):
        self.assertEqual(git(self.site, 'status', '--porcelain'), '')
        self.assertEqual(git(self.site, 'rev-parse', 'HEAD'), git(self.bare, 'rev-parse', 'main'))


def hide_first(d):
    next(ph for ph in pin(d, 'india')['photos'] if ph['live'])['live'] = False


def reverse_maine(d):
    pin(d, 'maine')['photos'].reverse()


def add_napa(d):
    photos = pin(d, 'california')['photos']
    mine = [ph for ph in photos if ph['path'].startswith('images/napa/')]
    pin(d, 'california')['photos'] = [ph for ph in photos if ph not in mine]
    d['pins'].append({'id': 'napa', 'name': 'Napa', 'lat': 38.2975, 'lng': -122.2869, 'photos': mine})


class StoreTest(Base):
    def test_save_and_reload(self):
        rev, draft = self.edit(hide_first)
        state = server.Store(self.site, self.tmp / 'data').state()
        self.assertEqual((state['draft'], state['rev'], state['notice']), (draft, rev, ''))
        self.assertNotEqual(state['live'], draft)
        self.assertFalse(state['canRestore'])
        self.store.save(rev, state['live'])
        self.assertIsNone(self.store.draft)
        self.assertEqual(self.store.data.stat().st_mode & 0o777, 0o700)

    def test_stale_rev_is_refused(self):
        rev, draft = self.edit(hide_first)
        self.refused(409, self.store.save, rev - 1, self.store.state()['live'])
        self.assertEqual(self.store.state()['draft'], draft)

    def test_open_page_is_stale_after_main_changed(self):
        old = self.store.state()
        self.change_main(reverse_maine)
        self.store.state()  # another device loads the new version
        self.refused(409, self.store.save, old['rev'], old['draft'])

    def test_draft_that_loses_a_photo_is_refused(self):
        def twice(d):
            pin(d, 'maine')['photos'].append(pin(d, 'india')['photos'][0])

        def unknown(d):
            pin(d, 'maine')['photos'][0]['path'] = 'images/acadia/none.jpg'

        for change in (lambda d: pin(d, 'india')['photos'].pop(), lambda d: d['pins'].pop(),
                       lambda d: d.clear(), twice, unknown):
            self.refused(400, self.edit, change)
        self.assertIsNone(self.store.draft)

    def test_draft_without_a_live_pin_is_accepted_when_it_keeps_all_photos(self):
        def drop_maine(d):
            pin(d, 'india')['photos'] += pin(d, 'maine')['photos']
            d['pins'].remove(pin(d, 'maine'))

        _, draft = self.edit(drop_maine)
        self.assertEqual(self.store.state()['draft'], draft)

    def test_bad_names_are_refused(self):
        for bad in ("O'ahu", 'a"b', 'a\\b', '<b>', 'a\nb', 'a\u2028b', '', '  ', 'x' * 81, None, 5):
            self.refused(400, self.edit, lambda d: d['pins'][0].update(name=bad))
            self.refused(400, self.edit, lambda d: d['pins'][0]['photos'][0].update(place=bad))
        for field, bad in (('lat', 91), ('lat', True), ('lat', '1'), ('lng', float('nan')),
                           ('lng', float('inf')), ('lng', 10 ** 400), ('id', 'A b'), ('id', 'maine')):
            self.refused(400, self.edit, lambda d: d['pins'][0].update({field: bad}))
        self.edit(lambda d: d['pins'][0].update(name='Île de Ré, 日本'))

    def test_publish_pushes_one_commit(self):
        before = git(self.bare, 'rev-parse', 'main').strip()
        rev, draft = self.edit(lambda d: (hide_first(d), reverse_maine(d)))
        done = self.publish(rev, 'Hide 1 photo in India\nReorder Maine')
        self.assertEqual(git(self.bare, 'rev-parse', 'main^').strip(), before)
        self.assertEqual(model.draft_of(model.parse(self.on_main())), draft)
        self.assertEqual(git(self.bare, 'log', '-1', '--format=%B', 'main').strip(),
                         'photos: Hide 1 photo in India and 1 more\n\n- Hide 1 photo in India\n- Reorder Maine\n\n'
                         'Photo-Organizer: publish')
        subprocess.run([sys.executable, 'build-travel.py', '--check'], cwd=self.site, check=True)
        self.assertEqual(done['state']['live'], draft)
        self.assertEqual(done['state']['draft'], draft)
        self.assertEqual(done['state']['rev'], rev + 1)
        self.assertTrue(done['state']['canRestore'])
        self.assert_clean()
        self.refused(400, self.store.publish, rev + 1, 'again', draft)

    def test_push_failure_keeps_the_draft(self):
        hook = self.bare / 'hooks/pre-receive'
        hook.parent.mkdir(exist_ok=True)
        hook.write_text('#!/bin/sh\nexit 1\n')
        hook.chmod(0o755)
        rev, draft = self.edit(add_napa)
        self.assertIn('Nothing was published: ', self.refused(502, self.publish, rev, 'New location Napa'))
        self.assert_clean()
        state = self.store.state()
        self.assertEqual((state['draft'], state['rev']), (draft, rev))
        hook.unlink()
        self.publish(rev, 'New location Napa')
        self.assertEqual(model.draft_of(model.parse(self.on_main())), draft)

    def test_publish_of_another_draft_is_refused(self):
        rev, draft = self.edit(hide_first)
        newer = copy.deepcopy(draft)
        reverse_maine(newer)
        for other in (newer, self.store.state()['live'], None):
            self.assertEqual(self.refused(409, self.store.publish, rev, 'x', other), server.STALE)
        self.assertEqual(self.on_main(), self.start)
        self.assertEqual((self.store.draft, self.store.rev), (draft, rev))

    def break_push(self, really_push, then_offline=False):
        """git push reports a failure, after it did or did not reach GitHub."""
        real = self.store.git

        def fake(*args, **kwargs):
            if args[0] != 'push':
                return real(*args, **kwargs)
            if really_push:
                real(*args, **kwargs)
            if then_offline:
                self.bare.rename(self.tmp / 'gone.git')
            raise server.Problem(502, 'git push took longer than 60 seconds')

        return mock.patch.object(self.store, 'git', fake)

    def test_push_that_arrived_but_failed_is_published(self):
        rev, draft = self.edit(hide_first)
        with self.break_push(True):
            done = self.publish(rev, 'Hide 1 photo in India')
        self.assertIn('Live on', done['message'])
        self.assertEqual(model.draft_of(model.parse(self.on_main())), draft)
        self.assertIsNone(self.store.draft)
        self.assertFalse(self.store.marker.exists())
        self.assert_clean()

    def test_push_failure_without_an_answer_is_not_called_unpublished(self):
        rev, draft = self.edit(hide_first)
        with self.break_push(True, then_offline=True):
            self.assertEqual(self.refused(502, self.publish, rev, 'Hide 1 photo in India'), server.UNSURE)
        self.assertEqual(self.store.draft, draft)
        self.assertFalse(self.store.marker.exists())
        (self.tmp / 'gone.git').rename(self.bare)
        state = self.store.state()  # it had arrived
        self.assertEqual((state['live'], state['draft']), (draft, draft))
        self.assertIsNone(self.store.draft)
        self.assert_clean()

    def test_start_after_a_stop_in_the_middle_of_publish(self):
        for stop_at in ('add', 'commit', 'push'):
            with self.subTest(stop_at):
                rev, draft = self.edit(lambda d: (hide_first(d), add_napa(d)) if stop_at == 'add' else None)
                real = self.store.git

                def stop(*args, **kwargs):
                    if args[0] == stop_at:
                        raise KeyboardInterrupt
                    return real(*args, **kwargs)

                with mock.patch.object(self.store, 'git', stop), self.assertRaises(KeyboardInterrupt):
                    self.publish(rev, 'x')
                with self.assertRaises(SystemExit):
                    server.check_site(self.site)
                httpd = server.make_server(self.site, self.tmp / 'data', 0)
                httpd.server_close()
                self.store = httpd.RequestHandlerClass.store
                self.assert_clean()
                self.assertFalse(self.store.marker.exists())
                self.assertEqual(self.store.draft, draft)
        self.publish(self.store.rev, 'x')
        self.assertEqual(model.draft_of(model.parse(self.on_main())), draft)

    def test_start_with_foreign_changes_resets_nothing(self):
        changed = self.site / 'index.html'
        changed.write_text('mine')
        for marker in (None, str(self.other)):  # none, or one of a server on another clone
            if marker:
                self.store.marker.write_text(marker)
            with self.assertRaisesRegex(SystemExit, 'not committed'):
                server.make_server(self.site, self.tmp / 'data', 0)
            self.assertEqual(changed.read_text(), 'mine')

    def test_offline_keeps_working_but_does_not_publish(self):
        rev, draft = self.edit(hide_first)
        self.bare.rename(self.tmp / 'gone.git')
        state = self.store.state()
        self.assertEqual((state['notice'], state['draft']), (server.OFFLINE, draft))
        self.refused(502, self.publish, rev, 'x')

    def test_main_changed_carries_the_draft(self):
        def flip_first(d):  # works whether or not the site hides that photo today
            photo = pin(d, 'maine')['photos'][0]
            photo['live'] = not photo['live']

        rev, draft = self.edit(flip_first)
        self.change_main(reverse_maine)
        state = self.store.state()
        self.assertEqual((state['notice'], state['rev']), (server.CARRIED, rev + 1))
        self.assertEqual(order(state['draft'], 'maine'), order(state['live'], 'maine'))
        self.assertEqual(pin(state['draft'], 'maine')['photos'], pin(draft, 'maine')['photos'][::-1])
        self.assertNotEqual(pin(state['draft'], 'maine')['photos'], pin(state['live'], 'maine')['photos'])
        self.assertEqual(self.store.state()['notice'], '')

    def test_publish_after_main_changed_asks_again(self):
        rev, _ = self.edit(hide_first)
        self.change_main(reverse_maine)
        self.assertIn('Look at the changes again', self.refused(409, self.publish, rev, 'x'))
        state = self.store.state()
        self.publish(state['rev'], 'Hide 1 photo in India')
        self.assertEqual(model.draft_of(model.parse(self.on_main())), state['draft'])

    def test_restore_last_publish(self):
        rev, _ = self.edit(add_napa)
        self.refused(409, self.store.restore, rev)
        rev = self.publish(rev, 'New location Napa')['state']['rev']
        state = self.store.restore(rev)
        self.assertNotEqual(state['draft'], state['live'])
        self.publish(state['rev'], 'Remove location Napa')
        self.assertEqual(self.on_main(), self.start)
        self.assertEqual(self.on_main('travel/napa.html'), (ROOT / 'travel/napa.html').read_text('utf-8'))
        self.change_main(reverse_maine)
        state = self.store.state()
        self.assertFalse(state['canRestore'])
        self.refused(409, self.store.restore, state['rev'])

    def test_edit_after_undoing_a_new_location(self):
        def add_big_sur(d):
            photo = pin(d, 'california')['photos'].pop()
            d['pins'].append({'id': 'big-sur', 'name': 'Big Sur', 'lat': 36.27, 'lng': -121.8, 'photos': [photo]})

        rev, _ = self.edit(add_big_sur)
        rev = self.publish(rev, 'New location Big Sur')['state']['rev']
        self.assertIn('travel/big-sur.html', git(self.bare, 'ls-tree', '-r', '--name-only', 'main'))
        self.store.restore(rev)
        rev, draft = self.edit(hide_first)
        self.publish(rev, 'Remove location Big Sur')
        self.assertEqual(model.draft_of(model.parse(self.on_main())), draft)
        self.assertNotIn('big-sur', git(self.bare, 'ls-tree', '-r', '--name-only', 'main'))
        subprocess.run([sys.executable, 'build-travel.py', '--check'], cwd=self.site, check=True)
        self.assert_clean()

    def test_new_pin_with_an_old_id(self):
        self.assertIn('http-equiv="refresh"', self.on_main('travel/napa.html'))
        rev, _ = self.edit(add_napa)
        self.assertTrue(self.store.is_new_pin('napa'))
        self.publish(rev, 'New location Napa')
        page = self.on_main('travel/napa.html')
        self.assertNotIn('http-equiv="refresh"', page)
        self.assertIn('Photos from Napa', page)

    def test_start_refuses_a_dirty_or_ahead_clone(self):
        def refuses(text, site=self.site):
            with self.assertRaisesRegex(SystemExit, text + '.*Use a clone made only for the organizer'):
                server.check_site(site)

        server.check_site(self.site)
        refuses('not a folder', self.tmp / 'none')
        refuses('cannot be used', self.tmp)
        refuses('top folder', self.site / 'travel')
        (self.site / 'new.txt').write_text('x')
        refuses('not committed')
        git(self.site, 'add', '-A')
        git(self.site, 'commit', '-q', '-m', 'local')
        refuses('not on origin/main')
        git(self.site, 'checkout', '-q', '-b', 'side', 'origin/main')
        refuses('not on branch main')


class CarryTest(unittest.TestCase):
    @staticmethod
    def make(**pins):
        return {'pins': [{'id': i, 'name': i, 'lat': 1.0, 'lng': 2.0, 'photos': [
            {'path': f'images/x/{c}.jpg', 'live': True, 'place': i} for c in photos]} for i, photos in pins.items()]}

    @staticmethod
    def short(d):
        return {p['id']: ''.join(ph['path'][-5] for ph in p['photos']) for p in d['pins']}

    def carried(self, base, draft, live):
        return self.short(server.carry(self.make(**base), self.make(**draft), self.make(**live)))

    def test_moves_orders_and_new_photos(self):
        base = {'a': 'abc', 'b': 'de'}
        self.assertEqual(self.carried(base, {'a': 'ac', 'b': 'dbe'}, {'a': 'abcx', 'b': 'ed'}),
                         {'a': 'acx', 'b': 'dbe'})
        self.assertEqual(self.carried(base, {'a': 'cba', 'b': 'de'}, {'a': 'abc', 'b': 'ed'}),
                         {'a': 'cba', 'b': 'ed'})
        self.assertEqual(self.carried(base, base, {'a': 'ab', 'b': 'dec'}), {'a': 'ab', 'b': 'dec'})

    def test_new_and_removed_pins(self):
        base = {'a': 'abc', 'b': 'de'}
        self.assertEqual(self.carried(base, {'a': 'ab', 'b': 'de', 'n': 'c'}, {'a': 'bac', 'b': 'de'}),
                         {'a': 'ab', 'b': 'de', 'n': 'c'})
        self.assertEqual(self.carried(base, {'a': 'cba', 'b': 'de'}, {'a': 'abcde'}), {'a': 'cbade'})
        self.assertEqual(self.carried(base, {'a': 'bc', 'b': 'dea'}, {'a': 'abcde'}), {'a': 'bcde', 'b': 'a'})

    def test_fields(self):
        base, draft, live = (self.make(a='ab') for _ in range(3))
        draft['pins'][0].update(name='Mine')
        live['pins'][0].update(name='Theirs', lat=5.0)
        live['pins'][0]['photos'][0].update(live=False)
        draft['pins'][0]['photos'][0].update(place='Beach')
        got = server.carry(base, draft, live)['pins'][0]
        self.assertEqual((got['name'], got['lat']), ('Mine', 5.0))
        self.assertEqual(got['photos'][0], {'path': 'images/x/a.jpg', 'live': False, 'place': 'Beach'})


class HttpTest(Base):
    def setUp(self):
        super().setUp()
        self.httpd = server.make_server(self.site, self.tmp / 'data', 0)
        self.store = self.httpd.RequestHandlerClass.store
        thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        self.host = f'127.0.0.1:{self.httpd.server_port}'

    def ask(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection(self.host, timeout=30)
        self.addCleanup(conn.close)
        if body is not None:
            headers = {'Content-Type': 'application/json', 'Origin': f'http://{self.host}'} | (headers or {})
            body = body if isinstance(body, str) else json.dumps(body)
        conn.request(method, path, body, headers or {})
        r = conn.getresponse()
        return r.status, r.read().decode('utf-8'), r.headers

    def test_save_and_publish_over_http(self):
        status, text, headers = self.ask('GET', '/organize/api/state')
        self.assertEqual((status, headers['Cache-Control']), (200, 'no-store'))
        state = json.loads(text)
        hide_first(state['draft'])
        status, text, _ = self.ask('PUT', '/organize/api/draft', {'rev': state['rev'], 'draft': state['draft']})
        self.assertEqual(status, 200)
        rev = json.loads(text)['rev']
        self.assertEqual(self.ask('PUT', '/organize/api/draft', {'rev': rev - 1, 'draft': state['live']})[0], 409)
        status, text, _ = self.ask('POST', '/organize/api/publish', {'rev': rev, 'message': 'Hide 1 photo', 'draft': state['draft']})
        self.assertEqual(status, 200, text)
        status, text, _ = self.ask('POST', '/organize/api/restore', {'rev': json.loads(text)['state']['rev']})
        self.assertEqual((status, json.loads(text)['draft']), (200, state['live']))

    def test_cross_origin_write_is_refused(self):
        body = {'rev': 0, 'draft': self.store.state()['live']}
        put = ('PUT', '/organize/api/draft')
        for origin in ('https://example.com', 'null', '', f'http://{self.host}.example.com'):
            self.assertEqual(self.ask(*put, body, {'Origin': origin})[0], 403)
        self.assertEqual(self.ask(*put, body, {'Content-Type': 'text/plain'})[0], 400)
        self.assertEqual(self.ask(*put, '[1]')[0], 400)
        self.assertEqual(self.ask(*put, '{')[0], 400)
        self.assertEqual(self.ask(*put, None, {'Content-Length': str(10 ** 7)})[0], 413)
        self.assertEqual(self.store.rev, 0)
        self.assertEqual(self.ask(*put, body)[0], 200)

    def test_unknown_host_is_refused(self):
        body = {'rev': 0, 'draft': self.store.state()['live']}
        port = self.httpd.server_port
        for host in ('evil.example', f'evil.example:{port}', 'evil-ts.net', '127.0.0.1.evil.example', ''):
            for path in ('/', '/organize/api/state', '/locations.js'):
                status, text, _ = self.ask('GET', path, None, {'Host': host})
                self.assertEqual((status, json.loads(text)), (403, {'error': 'Unknown host'}), host)
            self.assertEqual(self.ask('PUT', '/organize/api/draft', body,
                                      {'Host': host, 'Origin': f'http://{host}'})[0], 403)
        for host in ('localhost', f'127.0.0.1:{port}', 'box.tail1234.ts.net:8471'):
            self.assertEqual(self.ask('GET', '/organize/', None, {'Host': host})[0], 200, host)
        self.assertEqual(self.ask('PUT', '/organize/api/draft', body, {
            'Host': 'box.tail1234.ts.net:8471', 'Origin': 'https://box.tail1234.ts.net:8471'})[0], 200)

    def test_user_header(self):
        with mock.patch.dict(os.environ, {'ORGANIZER_USER': 'me@example.invalid'}):
            for method, path in (('GET', '/organize/'), ('GET', '/'), ('HEAD', '/'), ('PUT', '/organize/api/draft')):
                self.assertEqual(self.ask(method, path)[0], 403)
                self.assertEqual(self.ask(method, path, None, {'Tailscale-User-Login': 'other'})[0], 403)
            self.assertEqual(self.ask('GET', '/', None, {'Tailscale-User-Login': 'me@example.invalid'})[0], 200)

    def test_preview_serves_the_draft(self):
        self.assertEqual(self.ask('GET', '/locations.js')[1], self.start)
        self.edit(add_napa)
        status, text, headers = self.ask('GET', '/locations.js?x=1')
        self.assertEqual((status, headers['Content-Type']), (200, 'text/javascript; charset=utf-8'))
        self.assertEqual(model.draft_of(model.parse(text)), self.store.draft)
        self.assertEqual((self.site / 'locations.js').read_text('utf-8'), self.start)
        page = (ROOT / 'travel.html').read_text('utf-8')
        self.assertEqual(self.ask('GET', '/travel/napa')[:2], (200, page))
        self.assertIn('http-equiv="refresh"', self.ask('GET', '/travel/sf')[1])
        self.assertEqual(self.ask('GET', '/travel/nowhere')[0], 404)

    def test_dot_paths_are_404(self):
        for path in ('/.git/config', '/%2egit/config', '/travel/../.git/config', '/organize/../serve.py',
                     '/organize/%2e%2e/serve.py'):
            for method in ('GET', 'HEAD'):
                self.assertEqual(self.ask(method, path)[0], 404, path)

    def test_only_page_files_are_served(self):
        status, _, headers = self.ask('GET', '/organize')
        self.assertEqual((status, headers['Location']), (301, '/organize/'))
        self.assertEqual(self.ask('GET', '/organize/')[1], (ROOT / '_organizer/index.html').read_text('utf-8'))
        for name in server.PAGE_FILES:
            self.assertEqual(self.ask('GET', f'/organize/{name}')[0], 200, name)
        for name in ('server.py', 'model.py', 'README.md', 'api/draft', 'x'):
            self.assertEqual(self.ask('GET', f'/organize/{name}')[0], 404, name)
        self.assertEqual(self.ask('GET', '/images/none.jpg')[2]['Cache-Control'], 'max-age=3600')


if __name__ == '__main__':
    unittest.main()
