#!/usr/bin/env python3
"""Draw the open atlas on the front page: theme/assets/images/mm/atlas-open.svg

An atlas lying open at the Worksong Atlas map (Bennett, Dec 23, 2026: "Replace meet Bennett with an atlas"). The
coastline, the projection, the colors and the dots all come from the Atlas itself, so run this again when the Atlas
has grown and put the new picture in the theme:

    python3 scripts/atlas_spread/make.py

Sources: basemap/land.json (Natural Earth, public domain) and atlas-map.html (projection, traditions, dot colors).
A dot stands for a tradition with at least one video; the grey dots of the Atlas are left out.
The map is bent the way the pages are: they rise beside the gutter and fall into it. The dots are zero-length strokes
with round ends, so the style sheet inside the picture can make them bigger when the picture is small.
"""
import json
import math
import os
import random
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import build_tv as tv  # noqa: E402  (shares the projection)

ROOT = tv.ROOT
OUT = os.path.join(ROOT, 'theme', 'assets', 'images', 'mm', 'atlas-open.svg')
W, H, MID = 1200, 762, 600
CLOTH, DARK, PAPER = '#34495C', '#1c1612', '#fbf8f2'
SEA, LAND = '#e4d9c4', '#c2b59c'  # as in scripts/build_basemap.py
LEFT, TOP, WIDE = 84, 62, 1032    # where the map sits on the pages

rnd = random.Random(7)
src = open(os.path.join(ROOT, 'atlas-map.html'), encoding='utf-8').read()
P = tv.projection_constants(src)
project = tv.make_project(P)
K = WIDE / P['IMGW']


def bend(x):
    """How far the page lies below flat at x: up beside the gutter, down in it."""
    u = abs(x - MID) / (MID - 52)
    return 24 * math.exp(-u / 0.055) - 9 * math.exp(-((u - 0.27) / 0.2) ** 2)


def at(lat, lon):
    x, y = project(lat, lon)
    x, y = LEFT + x * K, TOP + y * K
    return x, y + bend(x)


def mix(a, b, k):
    A, B = ([int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in (a, b))
    return '#' + ''.join('%02x' % round(p * k + q * (1 - k)) for p, q in zip(A, B))


def thin(points, tol):
    """Douglas-Peucker."""
    if len(points) < 3:
        return points
    keep, stack = {0, len(points) - 1}, [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = points[a], points[b]
        d = math.hypot(x2 - x1, y2 - y1) or 1e-9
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
    # basemap/land.json counts longitude from the middle of the map, not from Greenwich, and is cut at the map's edge.
    def there(lon, lat):
        return at(lat / base['q'], P['LAM0'] + max(-180 + 1e-6, min(180 - 1e-6, lon / base['q'])))
    base = json.load(open(os.path.join(ROOT, 'basemap', 'land.json')))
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


# ---- The map
e = 1e-6
lon0 = P['LAM0']
# Past 78 degrees this projection draws the rounded shoulders of the world and its flat top, so go in small steps there.
lats = [90 - i * 0.05 for i in range(241)] + [77 - i for i in range(155)] + [-78 - i * 0.05 for i in range(241)]
world = path(thin([at(la, lon0 + 180 - e) for la in lats], 0.15) + thin([at(la, lon0 - 180 + e) for la in reversed(lats)], 0.15))
lines = ''.join(path([at(lat, lon0 - 180 + e + k * (360 - 2 * e) / 120) for k in range(121)], False) for lat in range(-60, 61, 30))
lines += ''.join(path([at(90 - k * 6, lon0 + d) for k in range(1, 30)], False) for d in range(-150, 151, 30))
dots = {}
for la, lo, d in re.findall(r'\bla:(-?[\d.]+),lo:(-?[\d.]+),d:(\[[^\]]*\])', src):
    kind = (json.loads(d) or [''])[0]
    if kind:
        dots.setdefault(kind, []).append(at(float(la), float(lo)))
colors = dict(re.findall(r"'([a-z-]+)': '(#[0-9A-Fa-f]{6})'", re.search(r'DELIVERY_COLOR = \{(.*?)\}', src).group(1)))


# ---- The book
def j(n):
    return rnd.uniform(-n, n)


def sheet(x0, y0, x1, y1, n):
    """A piece cut with a knife: long, nearly straight strokes (as book-drawing.js cuts the songbooks)."""
    c = [(x0 + j(n), y0 + j(n)), (x1 + j(n), y0 + j(n)), (x1 + j(n), y1 + j(n)), (x0 + j(n), y1 + j(n))]
    out = []
    for i, a in enumerate(c):
        b = c[(i + 1) % 4]
        out.append(a)
        for t in (0.3 + j(0.1), 0.68 + j(0.1)):
            out.append((a[0] + (b[0] - a[0]) * t + j(n / 2), a[1] + (b[1] - a[1]) * t + j(n / 2)))
    return out


def shift(p, dx, dy):
    return [(x + dx, y + dy) for x, y in p]


board = sheet(16, 24, W - 24, H - 32, 2.2)
boards = ''.join('<path d="%s" fill="%s"/>' % (path(shift(board, 8 * t, 12 * t)), mix(CLOTH, DARK, 0.55)) for t in (1, 0.8, 0.6, 0.4, 0.2))
boards += '<path d="%s" fill="%s" stroke="%s" stroke-width="1.4"/>' % (path(board), CLOTH, mix(CLOTH, '#ffffff', 0.7))
spine = '<path d="M%d 22L%d %dL%d %dL%d 22z" fill="%s"/>' % (MID - 26, MID - 27, H - 30, MID + 27, H - 30, MID + 26, mix(CLOTH, DARK, 0.86))


def page(side, grow):
    """One half of the book: the outline of a page, `grow` px further out for each sheet under it."""
    edge = MID + side * (548 + grow)
    xs = [MID + side * t * (548 + grow) / 40 for t in range(41)]
    up = [(x, 44 - grow * 0.15 + bend(x)) for x in xs]
    down = [(x, H - 62 + grow * 1.15 + bend(x)) for x in reversed(xs)]
    up[-1], down[0] = (edge + j(0.8), up[-1][1] + j(0.8)), (edge + j(0.8), down[0][1] + j(0.8))
    return path(up + down)


sheets = ''
for side in (-1, 1):
    for k in range(7, 0, -1):
        sheets += '<path d="%s" fill="%s" stroke="#7d6c50" stroke-opacity=".55" stroke-width=".8"/>' % (page(side, k * 2), '#e9dec6' if k % 2 else '#f4ecdc')
leaves = ''.join('<path d="%s" fill="%s" stroke="#7d6c50" stroke-opacity=".6" stroke-width=".9"/>' % (page(side, 0), PAPER) for side in (-1, 1))
clip = page(-1, 0) + page(1, 0)

svg = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d">
<style>.w{stroke-width:14.5}.d{stroke-width:11}@media (max-width:640px){.w{stroke-width:22}.d{stroke-width:16.5}}</style>
<defs><clipPath id="p"><path d="%s"/></clipPath>
<linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#4a3a22" stop-opacity=".1"/><stop offset=".05" stop-color="#4a3a22" stop-opacity="0"/><stop offset=".36" stop-color="#fff" stop-opacity="0"/><stop offset=".43" stop-color="#fff" stop-opacity=".22"/><stop offset=".47" stop-color="#4a3a22" stop-opacity=".1"/><stop offset=".497" stop-color="#2d2212" stop-opacity=".5"/><stop offset=".503" stop-color="#2d2212" stop-opacity=".5"/><stop offset=".53" stop-color="#4a3a22" stop-opacity=".1"/><stop offset=".57" stop-color="#fff" stop-opacity=".22"/><stop offset=".64" stop-color="#fff" stop-opacity="0"/><stop offset=".95" stop-color="#4a3a22" stop-opacity="0"/><stop offset="1" stop-color="#4a3a22" stop-opacity=".12"/></linearGradient></defs>
%s%s%s%s
<g clip-path="url(#p)"><path d="%s" fill="%s" stroke="#a8997b" stroke-width="1.6"/>
<path d="%s" fill="none" stroke="#fbf8f2" stroke-opacity=".55" stroke-width="1"/>
<path d="%s" fill="%s"/><path d="%s" fill="%s"/>
<g fill="none" stroke-linecap="round"><path class="w" d="%s" stroke="%s"/>
%s</g>
<rect width="%d" height="%d" fill="url(#g)"/></g>
</svg>
''' % (W, H, W, H, clip, boards, spine, sheets, leaves, world, SEA, lines, rings('land', 1.6, 0.45), LAND, rings('lakes', 5, 0.5), SEA,
       ''.join('M%.1f %.1fh.01' % q for v in dots.values() for q in v), PAPER,
       '\n'.join('<path class="d" d="%s" stroke="%s"/>' % (''.join('M%.1f %.1fh.01' % q for q in dots[k]), colors[k]) for k in ('concert', 'shared', 'at-work')), W, H)
open(OUT, 'w', encoding='utf-8').write(svg)
print('%s: %d bytes, %d dots (%s)' % (os.path.relpath(OUT, ROOT), len(svg), sum(map(len, dots.values())), ', '.join('%d %s' % (len(dots[k]), k) for k in dots)))
