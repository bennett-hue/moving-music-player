#!/usr/bin/env python3
"""Draw the globe on the cover of the front page's atlas: theme/assets/images/mm/atlas-globe.svg

The front page shows the Worksong Atlas as a closed book (Bennett, Dec 23, 2026: "just showing a cover of an atlas").
The coastline, the colors and the dots all come from the Atlas itself, so run this again when the Atlas has grown and
put the new picture in the theme:

    python3 scripts/atlas_globe/make.py

Sources: basemap/land.json (Natural Earth, public domain) and atlas-map.html (traditions, dot colors). A dot stands for
a tradition with at least one video. The globe is turned to show the Atlantic: the Americas, Europe and Africa.
The dots are zero-length strokes with round ends, so the style sheet inside the picture can make them bigger when the
picture is small.
"""
import json
import math
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import build_tv as tv  # noqa: E402

ROOT = tv.ROOT
OUT = os.path.join(ROOT, 'theme', 'assets', 'images', 'mm', 'atlas-globe.svg')
SIZE, R = 400, 190
LAT, LON = 22, -30                # the middle of the picture
PAPER, SEA, LAND = '#fbf8f2', '#e4d9c4', '#c2b59c'  # as in scripts/build_basemap.py

src = open(os.path.join(ROOT, 'atlas-map.html'), encoding='utf-8').read()
base = json.load(open(os.path.join(ROOT, 'basemap', 'land.json')))


def look(lat, lon):
    """Where a place lies on the picture, and whether it is on the near side."""
    a, b, c = math.radians(lat), math.radians(lon - LON), math.radians(LAT)
    x = math.cos(a) * math.sin(b)
    y = math.cos(c) * math.sin(a) - math.sin(c) * math.cos(a) * math.cos(b)
    near = math.sin(c) * math.sin(a) + math.cos(c) * math.cos(a) * math.cos(b)
    if near < 0:  # the far side: move it to the rim
        d = math.hypot(x, y) or 1e-9
        x, y = x / d, y / d
    return SIZE / 2 + R * x, SIZE / 2 - R * y, near


def thin(points, tol):
    """Douglas-Peucker."""
    keep, stack = {0, len(points) - 1}, [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = points[a], points[b]
        d = math.hypot(x2 - x1, y2 - y1)
        far, k = 0, None
        for i in range(a + 1, b):
            x, y = points[i]
            e = abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / d if d > 1e-6 else math.hypot(x - x1, y - y1)
            if e > far:
                far, k = e, i
        if far > tol:
            keep.add(k)
            stack += [(a, k), (k, b)]
    return [points[i] for i in sorted(keep)]


def area(p):
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(p, p[1:] + p[:1]))) / 2


def path(points, close=True):
    out, (px, py) = [], (0, 0)
    for i, (x, y) in enumerate(points):
        x, y = round(x, 1), round(y, 1)
        out.append(('M%g %g' % (x, y)) if i == 0 else 'l%g %g' % (round(x - px, 1), round(y - py, 1)))
        px, py = x, y
    return ''.join(out).replace(' -', '-') + ('z' if close else '')


def rings(kind, smallest, tol):
    out = []
    for r in base[kind]:
        lon = lat = 0
        pts, seen = [], False
        for i in range(0, len(r), 2):
            was, (lon, lat) = (lon, lat), (lon + r[i], lat + r[i + 1])
            # Long sides (the cut where the flat map ends) go in small steps, so they follow the globe.
            n = max(1, math.ceil(max(abs(lon - was[0]), abs(lat - was[1])) / 300)) if i else 1
            for k in range(1, n + 1):
                # basemap/land.json counts longitude from the middle of the flat map, not from Greenwich.
                x, y, near = look((was[1] + (lat - was[1]) * k / n) / base['q'], base['lon0'] + (was[0] + (lon - was[0]) * k / n) / base['q'])
                pts.append((x, y))
                seen = seen or near > 0
        if not seen or len(pts) < 4:
            continue
        half = len(pts) // 2
        pts = thin(pts[:half + 1], tol)[:-1] + thin(pts[half:], tol)
        if len(pts) > 3 and area(pts) > smallest:
            out.append(path(pts))
    return ''.join(out)


def line(places):
    """A line of places, broken where it goes behind the globe."""
    out, run = [], []
    for x, y, near in (look(*p) for p in places):
        if near > 0:
            run.append((x, y))
        elif run:
            out.append(path(thin(run, 0.2), False) if len(run) > 1 else '')
            run = []
    return ''.join(out) + (path(thin(run, 0.2), False) if len(run) > 1 else '')


grid = ''.join(line([(lat, lon) for lon in range(-180, 181, 3)]) for lat in range(-60, 61, 30))
grid += ''.join(line([(lat, lon) for lat in range(-87, 88, 3)]) for lon in range(-180, 180, 30))
dots, colors = {}, dict(re.findall(r"'([a-z-]+)': '(#[0-9A-Fa-f]{6})'", re.search(r'DELIVERY_COLOR = \{(.*?)\}', src).group(1)))
for la, lo, d in re.findall(r'\bla:(-?[\d.]+),lo:(-?[\d.]+),d:(\[[^\]]*\])', src):
    kind = (json.loads(d) or [''])[0]
    x, y, near = look(float(la), float(lo))
    if kind and near > 0.2:  # not on the rim, where dots pile up
        dots.setdefault(kind, []).append((x, y))
spots = lambda v: ''.join('M%.1f %.1fh.01' % q for q in v)

svg = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %(n)d %(n)d" width="%(n)d" height="%(n)d">
<style>.w{stroke-width:15}.d{stroke-width:11}@media (max-width:130px){.w{stroke-width:20}.d{stroke-width:15}}</style>
<defs><radialGradient id="g" cx=".36" cy=".3" r=".78"><stop offset="0" stop-color="#fff" stop-opacity=".38"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset=".78" stop-color="#2d2212" stop-opacity=".1"/><stop offset="1" stop-color="#2d2212" stop-opacity=".42"/></radialGradient></defs>
<circle cx="%(m)d" cy="%(m)d" r="%(r)d" fill="%(sea)s"/>
<path d="%(grid)s" fill="none" stroke="%(paper)s" stroke-opacity=".7" stroke-width="1.6"/>
<path d="%(land)s" fill="%(ink)s"/><path d="%(lakes)s" fill="%(sea)s"/>
<circle cx="%(m)d" cy="%(m)d" r="%(r)d" fill="url(#g)"/>
<g fill="none" stroke-linecap="round"><path class="w" d="%(all)s" stroke="%(paper)s"/>%(dots)s</g>
<circle cx="%(m)d" cy="%(m)d" r="%(ring)d" fill="none" stroke="%(paper)s" stroke-width="7"/>
</svg>
''' % dict(n=SIZE, m=SIZE // 2, r=R, ring=R + 3, sea=SEA, ink=LAND, paper=PAPER, grid=grid, land=rings('land', 1.2, 0.4), lakes=rings('lakes', 5, 0.5),
           all=''.join(spots(v) for v in dots.values()), dots=''.join('<path class="d" d="%s" stroke="%s"/>' % (spots(dots[k]), colors[k]) for k in ('concert', 'shared', 'at-work')))
open(OUT, 'w', encoding='utf-8').write(svg)
print('%s: %d bytes, %d dots' % (os.path.relpath(OUT, ROOT), len(svg), sum(map(len, dots.values()))))
