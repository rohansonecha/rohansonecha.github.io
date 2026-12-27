"""Read and write locations.js without losing anything.

parse(text) -> Locations; draft_of(...) -> the JSON the page edits; render(...) -> text.
render(parse(t), draft_of(parse(t))) == t for the committed file.
Headings such as "// Villanova" are written by render(); trailing comments on
photo lines are kept with their photo. A line parse() does not know is an error,
so nothing is ever dropped silently.
"""
import re
from collections import Counter
from dataclasses import dataclass, field

STR = r"'((?:[^'\\]|\\.)*)'"
HELPER = re.compile(r"^const (\w+) = make\('([^']+)'\);$")
PHOTO = re.compile(r"^      (// )?(\w+)\('([^']+)'\),(?: (//.*))?$")
HEADING = re.compile(r'^      // (.+)$')
START = 'export const locations = ['


class ParseError(ValueError):
    pass


@dataclass
class Pin:
    id: str
    name: str
    lat: str  # as written in the file, so -90.9660 stays -90.9660
    lng: str
    places: dict  # image folder, or folder/file for one photo -> label
    photos: list = field(default_factory=list)  # [(path, live)]


@dataclass
class Locations:
    head: str      # everything before `export const locations = [`
    tail: str      # everything after the array's closing `]`
    helpers: dict  # image folder -> helper name
    pins: list
    notes: dict    # path -> trailing comment


def unquote(s):
    return re.sub(r'\\(.)', r'\1', s)


def quote(s):
    return "'" + s.replace('\\', '\\\\').replace("'", "\\'") + "'"


def label_of(places, path, name):
    rel = path.removeprefix('images/')
    return places.get(rel) or places.get(rel.split('/')[0]) or name


def parse(text):
    head, found, rest = text.partition(START + '\n')
    end = re.search(r'^\]', rest, re.M)
    if not found or not end:
        raise ParseError('locations.js: the locations array was not found')
    body, tail = rest[:end.start()], rest[end.end():]
    helpers = {m[2]: m[1] for m in map(HELPER.match, head.split('\n')) if m}
    folders = {name: folder for folder, name in helpers.items()}
    pins, notes, seen = [], {}, set()
    lines = body.split('\n')[:-1]
    first_line = head.count('\n') + 2
    i = 0

    def need(pattern):
        nonlocal i
        m = re.fullmatch(pattern, lines[i]) if i < len(lines) else None
        if not m:
            got = lines[i] if i < len(lines) else 'end of array'
            raise ParseError(f'locations.js line {first_line + i}: not understood: {got.strip()}')
        i += 1
        return m

    while i < len(lines):
        need(r'  \{')
        pid = need(r"    id: '([a-z0-9-]+)',")[1]
        name = unquote(need(rf'    name: {STR},')[1])
        lat = need(r'    lat: (-?[\d.]+),')[1]
        lng = need(r'    lng: (-?[\d.]+),')[1]
        raw = need(r'    places: \{ (.*) \},')[1]
        places = {unquote(k): unquote(v) for k, v in re.findall(rf'{STR}: {STR}', raw)}
        pin = Pin(pid, name, lat, lng, places)
        need(r'    photos: \[')
        while i < len(lines) and lines[i] != '    ],':
            m = PHOTO.match(lines[i])
            if m and m[2] in folders:
                path = f'images/{folders[m[2]]}/{m[3]}'
                if path in seen:
                    raise ParseError(f'locations.js line {first_line + i}: {path} is listed twice')
                seen.add(path)
                pin.photos.append((path, not m[1]))
                if m[4]:
                    notes[path] = m[4]
                i += 1
                continue
            m = HEADING.match(lines[i])
            if not m or m[1] not in places.values():
                need(r'(?!)')
            i += 1
        need(r'    \],')
        need(r'  \},')
        pins.append(pin)
    return Locations(head, tail, helpers, pins, notes)


def draft_of(loc):
    return {'pins': [{
        'id': p.id, 'name': p.name, 'lat': float(p.lat), 'lng': float(p.lng),
        'photos': [{'path': path, 'live': live, 'place': label_of(p.places, path, p.name)}
                   for path, live in p.photos],
    } for p in loc.pins]}


def places_for(old, photos):
    """One entry per folder (its most common label), plus one per photo that differs."""
    by_folder = {}
    for ph in photos:
        by_folder.setdefault(ph['path'].split('/')[1], []).append(ph)
    order = [k for k in old if k in by_folder] + [k for k in by_folder if k not in old]
    out, single = {}, {}
    for folder in order:
        count = Counter(ph['place'] for ph in by_folder[folder])
        top = max(count.values())
        ties = [label for label in count if count[label] == top]
        out[folder] = old[folder] if old.get(folder) in ties else ties[0]
        for ph in by_folder[folder]:
            if ph['place'] != out[folder]:
                single[ph['path'].removeprefix('images/')] = ph['place']
    return out | single


def helper_name(folder, taken):
    first, *others = [w for w in re.split(r'[^A-Za-z0-9]+', folder) if w]
    base = first + ''.join(w.capitalize() for w in others)
    if base[0].isdigit():
        base = 'p' + base
    name, n = base, 2
    while name in taken:
        name, n = f'{base}{n}', n + 1
    return name


def render(loc, draft):
    old = {p.id: p for p in loc.pins}
    helpers = dict(loc.helpers)
    head = loc.head
    for folder in sorted({ph['path'].split('/')[1] for p in draft['pins'] for ph in p['photos']}):
        if folder not in helpers:
            helpers[folder] = helper_name(folder, set(helpers.values()) | {'make', 'locations'})
            head = head.rstrip('\n') + f"\nconst {helpers[folder]} = make('{folder}');\n\n"
    out = []
    for p in draft['pins']:
        was = old.get(p['id'])
        places = places_for(was.places if was else {}, p['photos'])
        if not p['photos'] and was:
            places = was.places
        coord = {k: getattr(was, k) if was and float(getattr(was, k)) == p[k] else repr(float(p[k]))
                 for k in ('lat', 'lng')}
        entries = ', '.join(f'{quote(k)}: {quote(v)}' for k, v in places.items())
        out += ['  {', f"    id: '{p['id']}',", f"    name: {quote(p['name'])},",
                f"    lat: {coord['lat']},", f"    lng: {coord['lng']},",
                f'    places: {{ {entries} }},', '    photos: [']
        many = len({ph['place'] for ph in p['photos']}) > 1
        previous = None
        for ph in p['photos']:
            if many and ph['place'] != previous:
                out.append(f"      // {ph['place']}")
                previous = ph['place']
            _, folder, name = ph['path'].split('/')
            note = f" {loc.notes[ph['path']]}" if ph['path'] in loc.notes else ''
            out.append(f"      {'' if ph['live'] else '// '}{helpers[folder]}('{name}'),{note}")
        out += ['    ],', '  },']
    return head + START + '\n' + '\n'.join(out) + '\n]' + loc.tail
