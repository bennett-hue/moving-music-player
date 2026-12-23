#!/usr/bin/env python3
"""Draw the map on the cover of the front page's atlas: theme/assets/images/mm/atlas-cover.svg

The Worksong Atlas lies on the front page as a closed book, 17 by 11, with the Atlas's own map on its cover (Bennett,
Dec 23, 2026: "Instead of a globe on the cover of the atlas, use the projection / map we use in the actual atlas"). The
coastline, the projection, the colors and the dots all come from the Atlas itself, so run this again when the Atlas has
grown and put the new picture in the theme:

    python3 scripts/atlas_cover/make.py

Sources: basemap/land.json (Natural Earth, public domain) and atlas-map.html (projection, traditions, dot colors).
A dot stands for a tradition with at least one video; the grey dots of the Atlas are left out. The dots are zero-length
strokes with round ends, so the style sheet inside the picture can make them bigger when the picture is small. The page
draws the book at twice its size and scales it down: 330px there is 165px on the screen.
"""
import json
import math
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import build_tv as tv  # noqa: E402  (shares the projection)

ROOT = tv.ROOT
OUT = os.path.join(ROOT, 'theme', 'assets', 'images', 'mm', 'atlas-cover.svg')
WIDE, RIM = 1000, 12              # the map's width, and the white line around the world
PAPER, SEA, LAND = '#fbf8f2', '#e4d9c4', '#c2b59c'  # as in scripts/build_basemap.py

src = open(os.path.join(ROOT, 'atlas-map.html'), encoding='utf-8').read()
P = tv.projection_constants(src)
project = tv.make_project(P)
e, lon0 = 1e-6, P['LAM0']
# Past 78 degrees this projection draws the rounded shoulders of the world and its flat top, so go in small steps there.
lats = [90 - i * 0.05 for i in range(241)] + [77 - i for i in range(155)] + [-78 - i * 0.05 for i in range(241)]
edge = [project(la, lon0 + s * (180 - e)) for s in (1, -1) for la in lats]
X0, Y0 = min(x for x, y in edge), min(y for x, y in edge)
K = WIDE / (max(x for x, y in edge) - X0)
W, H = WIDE + 2 * RIM, round((max(y for x, y in edge) - Y0) * K) + 2 * RIM


def at(lat, lon):
    x, y = project(lat, lon)
    return RIM + (x - X0) * K, RIM + (y - Y0) * K


def thin(points, tol):
    """Douglas-Peucker."""
    if len(points) < 3:
        return points
    keep, stack = {0, len(points) - 1}, [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = points[a], points[b]
        d = math.hypot(x2 - x1, y2 - y1)
        far, k = 0, None
        for i in range(a + 1, b):
            x, y = points[i]
            off = abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / d if d > 1e-6 else math.hypot(x - x1, y - y1)
            if off > far:
                far, k = off, i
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
    # basemap/land.json counts longitude from the middle of the map, not from Greenwich, and is cut at the map's edge.
    base = json.load(open(os.path.join(ROOT, 'basemap', 'land.json')))

    def there(lon, lat):
        return at(lat / base['q'], lon0 + max(-180 + e, min(180 - e, lon / base['q'])))
    out = []
    for r in base[kind]:
        lon = lat = 0
        pts = []
        for i in range(0, len(r), 2):
            was, (lon, lat) = (lat, lon), (lon + r[i], lat + r[i + 1])
            # Long sides (the cut along the map's edge, the foot of Antarctica) follow the curve of the world.
            n = max(1, math.ceil(max(abs(lat - was[0]) / 10, abs(lon - was[1]) / 100))) if i else 1
            pts += [there(was[1] + (lon - was[1]) * k / n, was[0] + (lat - was[0]) * k / n) for k in range(1, n)]
            pts.append(there(lon, lat))
        half = len(pts) // 2
        # A ring ends where it starts, so it is thinned in two halves.
        pts = thin(pts[:half + 1], tol)[:-1] + thin(pts[half:], tol)
        if len(pts) > 3 and area(pts) > smallest:
            out.append(path(pts))
    return ''.join(out)


world = path(thin([at(la, lon0 + 180 - e) for la in lats], 0.15) + thin([at(la, lon0 - 180 + e) for la in reversed(lats)], 0.15))
lines = ''.join(path([at(lat, lon0 - 180 + e + k * (360 - 2 * e) / 120) for k in range(121)], False) for lat in range(-60, 61, 30))
lines += ''.join(path([at(90 - k * 6, lon0 + d) for k in range(1, 30)], False) for d in range(-150, 151, 30))
dots, colors = {}, dict(re.findall(r"'([a-z-]+)': '(#[0-9A-Fa-f]{6})'", re.search(r'DELIVERY_COLOR = \{(.*?)\}', src).group(1)))
for la, lo, d in re.findall(r'\bla:(-?[\d.]+),lo:(-?[\d.]+),d:(\[[^\]]*\])', src):
    kind = (json.loads(d) or [''])[0]
    if kind:
        dots.setdefault(kind, []).append(at(float(la), float(lo)))
spots = lambda v: ''.join('M%.1f %.1fh.01' % q for q in v)

svg = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d">
<style>.w{stroke-width:21}.d{stroke-width:15}@media (max-width:330px){.w{stroke-width:25}.d{stroke-width:18}}</style>
<path d="%s" fill="%s" stroke="%s" stroke-width="%d"/>
<path d="%s" fill="none" stroke="%s" stroke-opacity=".6" stroke-width="2.5"/>
<path d="%s" fill="%s"/><path d="%s" fill="%s"/>
<g fill="none" stroke-linecap="round"><path class="w" d="%s" stroke="%s"/>%s</g>
</svg>
''' % (W, H, W, H, world, SEA, PAPER, 2 * RIM, lines, PAPER, rings('land', 2.5, 0.6), LAND, rings('lakes', 9, 0.7), SEA,
       ''.join(spots(v) for v in dots.values()), PAPER, ''.join('<path class="d" d="%s" stroke="%s"/>' % (spots(dots[k]), colors[k]) for k in ('concert', 'shared', 'at-work')))
open(OUT, 'w', encoding='utf-8').write(svg)
print('%s: %d by %d, %d bytes, %d dots' % (os.path.relpath(OUT, ROOT), W, H, len(svg), sum(map(len, dots.values()))))
