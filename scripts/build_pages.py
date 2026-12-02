#!/usr/bin/env python3
"""Build the Cloudflare Pages copy of the Atlas: the Scroll, the Map, and the list cards.

    python3 scripts/build_atlas_pages.py
    python3 scripts/build_tv.py
    python3 scripts/build_pages.py [OUT]      # OUT defaults to /tmp/atlas-pages

Since Nov 28, 2026 the Ghost Atlas page loads the Scroll from the Pages project
movingmusic-atlas (https://movingmusic-atlas.pages.dev/tv), and the Scroll loads the
Map from the same place. This script copies the built pages into OUT and writes
OUT.zip for the dashboard upload (Workers & Pages, movingmusic-atlas, Create
deployment, Production). The pages are the repository's own files, unchanged: both
read the sent videos (finds) live from the worker's /tv-finds.json.

Since Dec 2, 2026 it also carries the share pages: pages/_worker.js answers /v/<id> at
atlas.movingmusic.works (the project's custom domain) from share/items.json, which this
script writes from the built Scroll, with share/atlas.jpg as the picture for videos
that have none to link to. _routes.json keeps every other path a plain static file.

The list pages (/atlas-regions/, /atlas-uses/) are Ghost pages. Their cards ride
along as cards/*.txt, so they can be fetched from Pages and put into Ghost. The
script prints each card's check value: the first 16 hex digits of the SHA-256 of
the card text with its ends trimmed.
"""
import hashlib
import json
import os
import re
import shutil
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
FILES = [
    ('tv.html', 'tv.html'),
    ('atlas-map.html', 'atlas-map.html'),
    ('basemap/land.json', 'basemap/land.json'),        # the land up close (scripts/build_map_lines.mjs)
    ('basemap/borders.json', 'basemap/borders.json'),  # the country lines
    ('pages/_headers', '_headers'),
    # Share pages at /v/<id> (Dec 2, 2026). Only /v/* reaches the worker; the rest is served as before.
    ('pages/_worker.js', '_worker.js'),
    ('pages/_routes.json', '_routes.json'),
    ('ghost/atlas-uses.card.html', 'cards/atlas-uses.txt'),
    ('ghost/atlas-regions.card.html', 'cards/atlas-regions.txt'),
]
# Written here from the built Scroll, for pages/_worker.js.
SHARE_ITEMS = 'share/items.json'
SHARE_IMAGE = 'share/atlas.jpg'
LIVE = 'https://mmp-sync.bennett-727.workers.dev/tv-finds.json'
# The picture a share page shows when the video has none we can link to (Facebook, Instagram and
# TikTok pictures expire): the Atlas map, in the map's own colors (scripts/build_basemap.py), with
# a dot for each tradition, colored by what its first video shows.
SHARE_W, SHARE_H = 1200, 630
PAPER, SEA, LAND = '#ebe2d1', '#e4d9c4', '#c2b59c'
DOT = {'at-work': '#2A8C82', 'shared': '#a67c52', 'concert': '#7b6d9a', '': '#9a9488'}


def scroll_data():
    """The data the built Scroll page carries (tv.html, from scripts/build_tv.py)."""
    src = open(os.path.join(ROOT, 'tv.html'), encoding='utf-8').read()
    m = re.search(r'<script id="tv-data" type="application/json">(.*?)</script>', src, re.S)
    if not m:
        sys.exit('tv.html: no tv-data; run scripts/build_tv.py')
    return json.loads(m.group(1).replace('<\\/', '</'))


def share_items(data):
    """share/items.json: t maps a tradition's slug to its name and place; v maps a video's id to its
    label, tradition slug, place (finds only; an Atlas video takes its pin's), and YouTube id."""
    import build_tv as tv
    stops = data['stops']
    t = {s['id']: [s['n'], s['p']] for s in stops if s.get('atlas')}
    v = {}
    for it in data['items']:
        yt = it['k'] if it['p'] == 'yt' else (it.get('th') or '')
        v[it['id']] = [it['t'], stops[it['s']]['id'], '', yt]
    hidden = set(data.get('hide') or [])
    for f in data['finds']:
        if f['id'] in hidden or f['id'] in v:
            continue
        pv = tv.parse_video(f['url'])
        v[f['id']] = [f.get('label', ''), f.get('tradition', ''), f.get('place', ''),
                      pv['k'] if pv and pv['p'] == 'yt' else '']
    return {'t': t, 'v': v}


def share_image(data, path):
    from PIL import Image, ImageDraw
    land = Image.open(os.path.join(ROOT, 'tv', 'land.png'))  # a palette picture: 0 is sea, the top index land
    px = list(land.get_flattened_data() if hasattr(land, 'get_flattened_data') else land.getdata())
    top = max(px) or 1
    rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
    sea, ground = rgb(SEA), rgb(LAND)
    shade = [tuple(round(s + (g - s) * min(i, top) / top) for s, g in zip(sea, ground)) for i in range(256)]
    pic = Image.new('RGB', land.size)
    pic.putdata([shade[i] for i in px])
    pic = pic.resize((SHARE_W, round(land.height * SHARE_W / land.width)), Image.LANCZOS)
    off = (pic.height - SHARE_H) // 2  # trim the poles to the 1.91:1 shape link previews use
    pic = pic.crop((0, off, SHARE_W, off + SHARE_H))
    draw = ImageDraw.Draw(pic)
    k = SHARE_W / data['img'][0]  # the stops' x and y are in base-map pixels
    for s in data['stops']:
        x, y = s['x'] * k, s['y'] * k - off
        if 0 <= y < SHARE_H:
            draw.ellipse((x - 5, y - 5, x + 5, y + 5), fill=rgb(DOT.get(s.get('d') or '', DOT[''])),
                         outline=rgb(PAPER), width=2)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    pic.save(path, 'JPEG', quality=86, optimize=True)


def main():
    out = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else '/tmp/atlas-pages')
    if os.path.exists(out):
        shutil.rmtree(out)
    for src, dst in FILES:
        path = os.path.join(out, dst)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        shutil.copyfile(os.path.join(ROOT, src), path)
    for page in ('tv.html', 'atlas-map.html'):
        if LIVE not in open(os.path.join(out, page), encoding='utf-8').read():
            sys.exit(page + ' does not read the live picks from ' + LIVE)
    data = scroll_data()
    items = share_items(data)
    os.makedirs(os.path.join(out, 'share'), exist_ok=True)
    with open(os.path.join(out, SHARE_ITEMS), 'w', encoding='utf-8') as f:
        json.dump(items, f, ensure_ascii=False, separators=(',', ':'))
    share_image(data, os.path.join(out, SHARE_IMAGE))
    names = [dst for _, dst in FILES] + [SHARE_ITEMS, SHARE_IMAGE]
    with zipfile.ZipFile(out + '.zip', 'w', zipfile.ZIP_DEFLATED) as z:
        for dst in names:
            z.write(os.path.join(out, dst), dst)
    print('wrote %s and %s.zip (%d files, share pages for %d videos)' % (out, out, len(names), len(items['v'])))
    for name in ('atlas-uses', 'atlas-regions'):
        text = open(os.path.join(out, 'cards', name + '.txt'), encoding='utf-8').read().strip()
        print('  card %s: %s, %d characters' % (name, hashlib.sha256(text.encode('utf-8')).hexdigest()[:16], len(text)))


if __name__ == '__main__':
    main()
