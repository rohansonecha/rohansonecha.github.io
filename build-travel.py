#!/usr/bin/env python3
"""Write the travel pages from travel.template.html.

One page per URL, so GitHub Pages serves each with status 200:
  index.html, travel.html, travel/index.html   -> the globe (/, /travel)
  travel/<id>.html                             -> one place (/travel/<id>)
  travel/<old id>.html                         -> redirect, for places merged or renamed (MOVED)
<id> is each place's id in locations.js. travel-route.js opens the place.
Run after editing travel.template.html or adding/removing a place.
--check: write nothing; exit 1 if any page is missing, stale or extra.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SITE_URL = 'https://rohansonecha.github.io'
SITE = 'Rohan Sonecha'

# Old place URLs: old id -> (pin id, image folder to start at, or None for the first photo).
MOVED = {
    'ahmedabad': ('india', None),
    'acadia': ('maine', None),
    'nyc': ('new-york', None),
    'antigua': ('guatemala', 'antigua'),
    'atitlan': ('guatemala', 'atitlan'),
    'hallstatt': ('austria', 'hallstatt'),
    'salzburg': ('austria', 'salzburg'),
    'sf': ('california', 'sf'),
    'peninsula': ('california', 'lah'),
    'lah': ('california', 'lah'),
    'baylands': ('california', 'baylands'),
    'hmb': ('california', 'hmb'),
    'santa-cruz': ('california', 'davenport'),
    'davenport': ('california', 'davenport'),
    'napa': ('california', 'napa'),
    'sierra-nevada': ('california', 'yosemite'),
    'yosemite': ('california', 'yosemite'),
    'tahoe': ('california', 'tahoe'),
    'pittsburgh': ('pennsylvania', 'pittsburgh'),
    'villanova': ('pennsylvania', 'villanova'),
    'pa-farm': ('pennsylvania', 'pa-farm'),
}

REDIRECT = '''<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="robots" content="noindex">
  <title>{site}</title>
  <link rel="canonical" href="{url}">
  <meta http-equiv="refresh" content="0; url={target}">
  <script>location.replace({target_js});</script>
</head>
<body>
  <p><a href="{target}">{site} · Travel</a></p>
</body>
</html>
'''


def redirect(pid, folder):
    target = f'/travel/{pid}' + (f'#{folder}' if folder else '')
    return REDIRECT.format(site=html.escape(SITE), url=html.escape(SITE_URL + '/travel/' + pid),
                           target=html.escape(target), target_js=repr(target))


def places():
    src = (ROOT / 'locations.js').read_text()
    found = re.findall(r"\{\s*id:\s*'([^']+)',\s*name:\s*'([^']+)'", src)
    if len(found) != len(re.findall(r"^\s*id:\s*'", src, re.M)):
        sys.exit('build-travel.py: every place in locations.js must start with id then name')
    for pid, _ in found:
        if not re.fullmatch(r'[a-z0-9-]+', pid):
            sys.exit(f'build-travel.py: place id {pid!r} is not a URL slug (a-z, 0-9, -)')
    return found


def render(template, title, description, path):
    out = template
    for key, value in (('SITE', SITE), ('TITLE', title), ('DESCRIPTION', description), ('URL', SITE_URL + path)):
        out = out.replace('{{' + key + '}}', html.escape(value))
    return out


def pages():
    template = (ROOT / 'travel.template.html').read_text()
    globe = render(template, f'{SITE} · Travel',
                   f'Photos by {SITE}, pinned on a globe.', '/travel')
    out = {'index.html': globe, 'travel.html': globe, 'travel/index.html': globe}
    for pid, name in places():
        out[f'travel/{pid}.html'] = render(
            template, f'{SITE} · Travel · {name}',
            f'Photos from {name} by {SITE}.', f'/travel/{pid}')
    ids = {pid for pid, _ in places()}
    for old, (pid, folder) in MOVED.items():
        if old in ids:
            sys.exit(f'build-travel.py: {old!r} is in MOVED and is also a place in locations.js')
        if pid not in ids:
            sys.exit(f'build-travel.py: MOVED sends {old!r} to {pid!r}, which is not a place')
        out[f'travel/{old}.html'] = redirect(pid, folder)
    return out


def main():
    check = sys.argv[1:] == ['--check']
    if sys.argv[1:] and not check:
        sys.exit('usage: build-travel.py [--check]')
    want = pages()
    extra = {str(p.relative_to(ROOT)) for p in (ROOT / 'travel').glob('*.html')} - set(want)
    bad = sorted(p for p, text in want.items()
                 if not (ROOT / p).exists() or (ROOT / p).read_text() != text)
    if check:
        for p in bad:
            print(f'stale or missing: {p}')
        for p in sorted(extra):
            print(f'extra: {p}')
        sys.exit(1 if bad or extra else 0)
    (ROOT / 'travel').mkdir(exist_ok=True)
    for p in bad:
        (ROOT / p).write_text(want[p])
    for p in extra:
        (ROOT / p).unlink()
    print(f'build-travel.py: {len(want)} pages, {len(bad)} written, {len(extra)} removed')


if __name__ == '__main__':
    main()
