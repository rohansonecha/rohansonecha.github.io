#!/usr/bin/env python3
"""Write assets/geo-110m.json, the globe's map data, from Natural Earth 1:110m.

land:    every polygon ring of ne_110m_land (outer rings and holes)
borders: every line of ne_110m_admin_0_boundary_lines_land
Each ring/line is a flat list [lng0, lat0, lng1, lat1, ...] of integers in tenths
of a degree. Source pinned to Natural Earth tag v5.1.2, so a re-run gives the
same file. Run once; re-run only to change the source data.
"""
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BASE = 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/'


def load(name):
    with urllib.request.urlopen(BASE + name, timeout=60) as r:
        return json.load(r)


def flat(points):
    return [round(v * 10) for pt in points for v in pt[:2]]


def main():
    land = []
    for f in load('ne_110m_land.geojson')['features']:
        g = f['geometry']
        polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
        for poly in polys:
            land += [flat(ring) for ring in poly]
    borders = []
    for f in load('ne_110m_admin_0_boundary_lines_land.geojson')['features']:
        g = f['geometry']
        lines = g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]
        borders += [flat(line) for line in lines]
    out = ROOT / 'assets' / 'geo-110m.json'
    out.write_text(json.dumps({'land': land, 'borders': borders}, separators=(',', ':')) + '\n')
    print(f'{out.relative_to(ROOT)}: {len(land)} land rings, {len(borders)} border lines, {out.stat().st_size} bytes')


if __name__ == '__main__':
    main()
