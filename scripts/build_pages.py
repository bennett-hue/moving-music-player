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

The list pages (/atlas-regions/, /atlas-uses/) are Ghost pages. Their cards ride
along as cards/*.txt, so they can be fetched from Pages and put into Ghost. The
script prints each card's check value: the first 16 hex digits of the SHA-256 of
the card text with its ends trimmed.
"""
import hashlib
import os
import shutil
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = [
    ('tv.html', 'tv.html'),
    ('atlas-map.html', 'atlas-map.html'),
    ('basemap/land.json', 'basemap/land.json'),        # the land up close (scripts/build_map_lines.mjs)
    ('basemap/borders.json', 'basemap/borders.json'),  # the country lines
    ('pages/_headers', '_headers'),
    ('ghost/atlas-uses.card.html', 'cards/atlas-uses.txt'),
    ('ghost/atlas-regions.card.html', 'cards/atlas-regions.txt'),
]
LIVE = 'https://mmp-sync.bennett-727.workers.dev/tv-finds.json'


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
    with zipfile.ZipFile(out + '.zip', 'w', zipfile.ZIP_DEFLATED) as z:
        for _, dst in FILES:
            z.write(os.path.join(out, dst), dst)
    print('wrote %s and %s.zip' % (out, out))
    for name in ('atlas-uses', 'atlas-regions'):
        text = open(os.path.join(out, 'cards', name + '.txt'), encoding='utf-8').read().strip()
        print('  card %s: %s, %d characters' % (name, hashlib.sha256(text.encode('utf-8')).hexdigest()[:16], len(text)))


if __name__ == '__main__':
    main()
