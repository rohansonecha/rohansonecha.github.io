#!/usr/bin/env python3
"""Write the travel pages from travel.template.html.

One page per URL, so GitHub Pages serves each with status 200:
  index.html, travel.html, travel/index.html   -> the globe (/, /travel)
  travel/<id>.html                             -> one place (/travel/<id>)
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
