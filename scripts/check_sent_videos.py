#!/usr/bin/env python3
"""Find sent Facebook videos that no longer play in the Scroll.

Asks Facebook's video player, the one the Scroll embeds, about every sent Facebook video
that is not hidden, and lists those it calls unavailable. On Nov 30, 2026, Bennett saw a
bunch of pile-driving videos stop playing: all 11 reels from the Chang Boss crew were gone
from Facebook, while the Ta Ton crew's 5 still played. Nothing had checked them.

    python3 scripts/check_sent_videos.py

Hide each one it lists:
    python3 scripts/tv_intake.py hide --id <id> --why "<reason>"

Exits 1 when it finds any.
"""
import concurrent.futures as cf
import json
import os
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FINDS = os.path.join(ROOT, 'tv', 'finds.json')
UA = ('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0 Safari/537.36')
GONE = ('Video Unavailable', 'no longer exist')


def player_says(url):
    """'ok', 'unavailable', or the error that kept the player from answering."""
    plugin = ('https://www.facebook.com/plugins/video.php?href='
              + urllib.parse.quote(url, safe='') + '&show_text=false')
    try:
        req = urllib.request.Request(plugin, headers={'User-Agent': UA})
        html = urllib.request.urlopen(req, timeout=25).read().decode('utf-8', 'replace')
    except Exception as e:  # a network error says nothing about the video
        return 'no answer: %s' % str(e)[:80]
    return 'unavailable' if any(g in html for g in GONE) else 'ok'


def main():
    data = json.load(open(FINDS, encoding='utf-8'))
    hidden = {h.get('id') if isinstance(h, dict) else h for h in data.get('hide', [])}
    fb = [f for f in data['finds'] if f.get('platform') == 'facebook' and f['id'] not in hidden]
    with cf.ThreadPoolExecutor(6) as ex:
        said = list(ex.map(lambda f: (f, player_says(f['url'])), fb))
    gone = [(f, s) for f, s in said if s != 'ok']
    print('%d sent Facebook videos checked, %d play' % (len(fb), len(fb) - len(gone)))
    for f, s in gone:
        print('  %s  %s  %s  %s' % (s, f['id'], f.get('tradition') or '-', f.get('label', '')[:80]))
    return 1 if gone else 0


if __name__ == '__main__':
    sys.exit(main())
