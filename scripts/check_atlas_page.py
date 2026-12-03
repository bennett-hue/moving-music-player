#!/usr/bin/env python3
"""Open the Atlas page (tv.html) in headless Chrome and check its layout.

Run it after any change to tv/template.html, before the pin:

    python3 scripts/build_tv.py
    python3 scripts/check_atlas_page.py                   # the checks
    python3 scripts/check_atlas_page.py --shots /tmp/atlas  # and screenshots to look at

It opens the page at desktop, mid-width and phone sizes, opens the Browse panel,
picks every channel, and checks that nothing covers the map, that the map shows
the land, that every channel pill fits and shows a count, and that the video
keeps its size. It also presses Mix and Journey and opens two day links. The
rules of the order itself have their own check: scripts/check_scroll_order.js.
It checks the scroll nudge and the tradition's tape: in the header on a phone, at the
top right of each video on wider windows.
On the map it taps a stack of dots that share a spot, picks dots from the fan,
and double taps to zoom. It presses Add a song with suggestions open: the form
opens in the map with no dot, sends a new song, and Send or Cancel brings the
visitor back to the same video. The worker, the bot check and the send are stubbed.
On the List by activity page it opens popups and checks See on map and each video's Share,
then follows See on map to the map, at the tradition's dot.

The page runs inside a stand-in for the Ghost page: the real HTML card
(ghost/atlas.card.html) under a look-alike of the site header, on a second
origin, so it is framed the way the live site frames it. Videos, posters and
the live finds feed are stubbed, so nothing leaves this machine.

Needs Playwright for Python (pip install playwright) and Chrome, or the browser
from `playwright install chromium`.

Fonts: pass --fonts DIR to draw with the site's real fonts, where DIR comes from
    npm i --prefix /tmp/atlas-fonts @fontsource/eb-garamond @fontsource/alegreya-sans @fontsource/work-sans
and is /tmp/atlas-fonts/node_modules/@fontsource. Without it the page asks
Google Fonts, and falls back to system fonts when offline. Widths then shift a
little, so judge screenshots only with the real fonts.
"""
import argparse
import json
import os
import re
import sys

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE, PAGES, FONT_HOST = 'http://site.test', 'http://pages.test', 'http://fonts.test/'
PAGES_PAGE = 'https://movingmusic-atlas.pages.dev/tv'
SHARE = 'https://atlas.movingmusic.works/v/'  # SHARE_URL in scripts/build_tv.py: a video's share page
FAN_CHECK = 12  # FAN_MAX in atlas-map.html: a bigger stack zooms in before it fans out
FONT_FILES = (
    ('eb-garamond', ('500.css', '600.css', '500-italic.css')),
    ('alegreya-sans', ('500.css', '700.css', '800.css')),
    ('work-sans', ('400.css', '500.css', '600.css')),
)

# A look-alike of the site header. Its job is to give the page about the same
# header height the live site reports, so the left column starts where it does.
HOST_HEAD = """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Worksong Atlas</title>
<link href="https://fonts.googleapis.com/css2?family=Alegreya+Sans:wght@500;700;800&family=EB+Garamond:ital,wght@0,500;0,600;1,500&family=Work+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  body{margin:0;background:#F3EDE1;color:#231F1B;font-family:'Work Sans',sans-serif}
  .mm-head{padding:14px 20px 10px;border-bottom:1px solid #d6c9b3}
  .mm-head-inner{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;max-width:1460px;margin:0 auto}
  .mm-brand{display:flex;flex-direction:column}
  .mm-lockup{display:flex;align-items:baseline;gap:10px;text-decoration:none;color:inherit}
  .mm-lockup .l1{font-family:'Alegreya Sans';font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#4d6f96;font-size:22px}
  .mm-lockup .l2{font-family:'EB Garamond';font-style:italic;font-weight:500;font-size:19px}
  .mm-strap{display:flex;flex-wrap:wrap;font-family:'EB Garamond';font-weight:500;font-size:15px;gap:0 8px;line-height:1.55}
  .mm-strap i{font-style:normal;color:#a39582}
  .mm-nav{display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px;margin-left:auto}
  .mm-nav a.menu{font-family:'Alegreya Sans';font-weight:800;letter-spacing:.1em;text-transform:uppercase;font-size:15px;line-height:1.5;text-decoration:none;color:inherit}
  .mm-login{font-family:'Alegreya Sans';font-weight:700;font-size:14px;color:#4d6f96;text-decoration:none;padding:5px 12px}
  .mm-pagewrap{padding:24px 0}
  .mm-wrap{max-width:1100px;margin:0 auto;padding:0 20px}
  .mmp-bar{position:fixed;left:0;right:0;bottom:0;height:64px;background:#231F1B}
</style></head><body class="page-atlas">
<header class="mm-head"><div class="mm-head-inner">
  <div class="mm-brand">
    <a class="mm-lockup" href="#"><span class="l1">Bennett's Songbook</span><span class="l2">Moving Music</span></a>
    <div class="mm-strap"><span>Worksongs</span><i>&middot;</i><span>Original Songwriting</span><i>&middot;</i><span>Songs of Courage</span><i>&middot;</i><span>Dance Tunes</span></div>
  </div>
  <nav class="mm-nav"><a class="menu" href="#">Chorus</a><a class="menu" href="#">Songbooks</a><a class="menu" href="#">Index</a><a class="menu" href="#">About</a><a class="mm-login" href="#">Account</a></nav>
</div></header>
<main class="mm-pagewrap"><div class="mm-wrap"><div class="gh-content mm-prose">
"""
HOST_FOOT = '\n</div></div></main><div class="mmp-bar"></div></body></html>'
POSTER = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360" preserveAspectRatio="none"><defs>'
          '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3d4a3a"/>'
          '<stop offset="1" stop-color="#1e2a26"/></linearGradient></defs><rect width="480" height="360" fill="url(#g)"/></svg>')

# What the page looks like right now, measured inside the page.
MEASURE = r"""() => {
  const q = s => document.querySelector(s);
  const box = el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
  const shown = el => !!el && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0;
  // The map in the left column: on a wide window the Atlas map itself, small (Nov 29, 2026).
  const small = q('#mapview'), map = shown(small) && !q('#tv').classList.contains('m') ? small : q('#mapwrap');
  const top = q('.top'), browse = q('#browse'), cur = q('#cur'), side = q('.side'), frame = q('.card .frame');
  const out = {
    open: top.classList.contains('open'), expanded: q('#o-more').getAttribute('aria-expanded'),
    inLine: getComputedStyle(browse).position === 'static', browse: shown(browse) ? box(browse) : null,
    map: shown(map) ? box(map) : null, side: shown(side) ? box(side) : null,
    cur: shown(cur) ? Object.assign(box(cur), { clipped: cur.scrollWidth > cur.clientWidth + 1 }) : null,
    curText: cur.textContent, pos: q('.now .pos') ? q('.now .pos').textContent : '',
    video: frame ? [Math.round(frame.getBoundingClientRect().width), Math.round(frame.getBoundingClientRect().height)] : null,
    keys: shown(q('.keys')), view: [innerWidth, innerHeight], cls: q('#tv').className.split(' '),
  };
  out.pills = [...document.querySelectorAll('#chan .pill')].map(p => { const r = p.getBoundingClientRect(); return {
    ch: p.dataset.ch, name: [...p.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(''),
    cnt: p.querySelector('.cnt').textContent, off: p.disabled, title: p.title, x: r.left, y: r.top, r: r.right }; });
  // Nine points across the map: is the map itself on top at each one?
  out.mapClear = !!out.map;
  if (out.map) for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.05, 0.5, 0.95]) {
    const e = document.elementFromPoint(out.map.x + out.map.w * fx, out.map.y + out.map.h * fy);
    if (!e || !e.closest('#mapwrap, #mapview')) out.mapClear = false;
  }
  return out;
}"""

# The playing video's caption: under the map in the left column, or under the video.
CAPTION = r"""() => {
  const q = s => document.querySelector(s), feed = q('#feed');
  const box = el => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width ? { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom } : null; };
  const top = feed.getBoundingClientRect().top, cur = [...document.querySelectorAll('.card')].find(c => Math.abs(c.getBoundingClientRect().top - top) < 3);
  return { cap: box(q('.now .cap')), title: (q('.now .cap .ti') || {}).textContent || '', feed: box(feed),
    info: cur ? box(cur.querySelector('.info')) : null, cardTitle: cur ? cur.querySelector('.ti').textContent : '',
    video: cur ? Math.round(cur.querySelector('.frame').getBoundingClientRect().width) : 0 };
}"""

# The tradition's sentence: in the entry, beside its name, and in no video's caption (Nov 30, 2026).
NOSUM = r"""() => {
  const f = document.getElementById('feed'), cur = [...f.children].find(c => Math.abs(c.offsetTop - f.scrollTop) < 4);
  const p = document.querySelector('.now > p'), sentence = p ? p.textContent.trim() : '';
  const caps = [...document.querySelectorAll('.card .info, .now .cap')].map(e => e.textContent);
  return { sentence, atlas: !!document.querySelector('#nowmap'), card: !!cur,
           inCaption: !!sentence && caps.some(t => t.includes(sentence)), sums: document.querySelectorAll('.sum').length };
}"""

# The line that says what the Atlas holds, beside or under the title.
# The scroll nudge: shown or not, its words, any button it covers, and the wide window's bobbing Next.
NUDGE = r"""() => {
  const b = document.getElementById('nudge'), r = b.getBoundingClientRect(), tv = document.getElementById('tv');
  const shown = !b.hidden && getComputedStyle(b).display !== 'none' && r.width > 0;
  const covers = [];
  if (shown) document.querySelectorAll('.card .act, .card button, .card a, .top .pill').forEach(el => {
    const q = el.getBoundingClientRect();
    if (q.width && q.height && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) covers.push(el.textContent.trim().slice(0, 20));
  });
  const nb = document.querySelector('#next button');
  let stored = null;
  try { stored = localStorage.getItem('mm-scroll-nudged'); } catch (e) {}
  return { shown, on: b.classList.contains('on'), text: b.textContent, covers, nudging: tv.classList.contains('nudging'),
           bob: nb ? getComputedStyle(nb, '::after').animationName : '', stored };
}"""

# The tradition's tape: on a phone, the header's, against the card in view's words, what it overlaps, its lean;
# wider, the card's own, where it sits on the video and whether it stays.
HTAPE = r"""() => {
  const h = document.getElementById('htape'), r = h.getBoundingClientRect(), cs = getComputedStyle(h);
  const f = document.getElementById('feed'), cur = [...f.children].find(c => Math.abs(c.offsetTop - f.scrollTop) < 4);
  const b = h.querySelector('b').textContent, s = h.querySelector('span').textContent;
  const over = [...document.querySelectorAll('.top .lists .pill, #o-view, #o-more, .brand')].map(e => e.getBoundingClientRect())
    .filter(q => q.left < r.right - 1 && q.right > r.left + 1 && q.top < r.bottom - 1 && q.bottom > r.top + 1).length;
  const pills = Math.max(document.getElementById('o-view').getBoundingClientRect().bottom, document.getElementById('o-more').getBoundingClientRect().bottom);
  const ct = cur && cur.querySelector('.tape'), sc = cur && cur.querySelector('.screen');
  let video = null;
  if (ct && sc) {
    const q = ct.getBoundingClientRect(), v = sc.getBoundingClientRect(), cc = getComputedStyle(ct);
    video = { shown: cc.display !== 'none' && q.width > 0, opacity: cc.opacity, live: cur.classList.contains('live'),
              text: ct.querySelector('b').textContent + (ct.querySelector('span') ? ' / ' + ct.querySelector('span').textContent : ''),
              rightGap: Math.round(v.right - q.right), topGap: Math.round(q.top - v.top), leftShare: +((q.left - v.left) / v.width).toFixed(2) };
  }
  return { shown: !h.hidden && cs.display !== 'none' && r.width > 0, text: s ? b + ' / ' + s : b, card: cur ? cur.getAttribute('data-tape') : '',
           video, over, under: r.top >= pills - 2, tilt: new DOMMatrix(cs.transform).b };
}"""

# Beside a tall video: the tradition's list under the caption, its rows in view, the one playing marked.
NOWLIST = r"""() => {
  const side = document.querySelector('.side'), box = document.getElementById('nowlist'), cap = document.querySelector('.now .cap');
  const f = document.getElementById('feed'), cur = [...f.children].find(c => Math.abs(c.offsetTop - f.scrollTop) < 4);
  const sr = side.getBoundingClientRect(), bottom = Math.min(sr.bottom, innerHeight);
  const rows = box ? [...box.querySelectorAll('a[data-watch-v]')] : [];
  const seen = rows.filter(a => { const r = a.getBoundingClientRect(); return r.height > 0 && r.top >= sr.top - 0.5 && r.bottom <= bottom + 0.5; });
  const head = box && box.querySelector('.wi-n'), sent = box && box.querySelector('.wi-s'), now = box && box.querySelector('a.is-now');
  const cr = cap && cap.getBoundingClientRect(), br = box && box.getBoundingClientRect();
  return { v: document.getElementById('tv').classList.contains('v'), rows: rows.length, seen: seen.length,
           ids: rows.map(a => a.getAttribute('data-watch-v')), now: now ? now.getAttribute('data-watch-v') : '',
           head: head && getComputedStyle(head).display !== 'none' ? head.textContent.trim() : '',
           sent: sent && getComputedStyle(sent).display !== 'none' ? sent.textContent.trim() : '',
           sentInCap: !!(sent && cap && cap.textContent.includes(sent.textContent.trim())),
           stop: cur ? (cur.getAttribute('data-tape') || '').split(' / ')[0] : '',
           under: !!(cr && br && cr.height && br.top >= cr.bottom - 0.5) };
}"""

# Viewer suggestions, stubbed: Cloudflare Turnstile passes at once with a test token, and
# reset passes again, the way the real widget calls back after a reset.
TURNSTILE = r"""(function () {
  var opts = null;
  window.turnstile = {
    render: function (el, o) { opts = o; setTimeout(function () { o.callback('test-token'); }, 20); return 1; },
    reset: function () { if (opts) setTimeout(function () { opts.callback('test-token'); }, 20); }
  };
  var m = String(document.currentScript && document.currentScript.src || '').match(/onload=([\w$]+)/);
  if (m && window[m[1]]) window[m[1]]();
})();"""

# The Add a song buttons (Dec 2, 2026): the header pill, the Browse panel's, and the header pills' row.
ADD_SONG = r"""() => {
  const vis = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
  const head = document.querySelector('.lists .addsong'), menu = document.querySelector('.browse .addsong'), lists = document.querySelector('.lists');
  const pills = [...lists.querySelectorAll('.pill')].filter(vis).map((e) => { const r = e.getBoundingClientRect();
    return { t: e.textContent.trim(), top: Math.round(r.top), w: Math.round(r.width), right: Math.round(r.right) }; });
  const ctrl = [...document.querySelectorAll('#ctrl .pill')].filter(vis);
  return { on: document.getElementById('tv').classList.contains('sg-on'), head: vis(head), menu: vis(menu),
           menuLast: !!menu && ctrl[ctrl.length - 1] === menu, pills, listsRight: Math.round(lists.getBoundingClientRect().right),
           open: document.querySelector('.top').classList.contains('open'), map: document.getElementById('tv').classList.contains('m'),
           mapShown: !document.getElementById('mapview').hidden };
}"""

# The suggestion form in the map's frame.
SG_FORM = r"""() => {
  const q = (s) => document.querySelector(s);
  const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0;
  const b = q('.sg-box'), r = b ? b.getBoundingClientRect() : null;
  return { open: vis(q('.sg-back')), h: (q('#sg-h') || {}).textContent || '', sub: vis(q('#sg-sub')) ? q('#sg-sub').textContent : '',
           link: vis(q('.sg-linkrow')), linkLabel: (q('.sg-linkrow label') || {}).textContent || '', textLabel: (q('#sg-text-l') || {}).textContent || '',
           name: vis(q('#sg-name')), email: vis(q('#sg-email')), fine: vis(q('.sg-fine')), check: !!q('.sg-ts'),
           text: (q('#sg-text') || {}).value || '', msg: (q('.sg-msg') || {}).textContent || '', done: vis(q('.sg-done')),
           dot: !!sel, ring: map.hasLayer(halo), mini: document.documentElement.classList.contains('mini'),
           inView: !!r && r.top >= -0.5 && r.left >= -0.5 && r.bottom <= innerHeight + 0.5 && r.right <= innerWidth + 0.5 };
}"""

# Previous and Next in the left column (Nov 30, 2026): shown or not, words, order, arrow, place in line.
PREVNEXT = r"""() => {
  const p = document.getElementById('prev'), n = document.getElementById('next');
  const shown = el => !!el && !el.hidden && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0;
  const part = (el, s) => ((el.querySelector(s) || {}).textContent || '').trim();
  const pb = p.querySelector('button');
  return { prev: shown(p), prevLbl: part(p, '.lbl'), prevText: part(p, 'button'), next: shown(n), nextLbl: part(n, '.lbl'),
           above: p.getBoundingClientRect().bottom <= n.getBoundingClientRect().top + 1,
           arrow: pb ? getComputedStyle(pb, '::after').content : '', pos: document.querySelector('.now .pos').textContent };
}"""

# The title on its own: no line under it (Nov 30, 2026), whole, and clear of the buttons.
SAY = r"""() => {
  const b = document.querySelector('.brand'), r = b.getBoundingClientRect();
  const hits = sel => { const e = document.querySelector(sel); if (!e) return false; const q = e.getBoundingClientRect(); return !(r.right <= q.left || q.right <= r.left || r.bottom <= q.top || q.bottom <= r.top); };
  return { alone: !document.querySelector('.say') && !/from around the world/i.test(document.querySelector('.top').textContent),
           whole: r.width > 0 && b.scrollWidth <= b.clientWidth + 1, over: hits('#o-view') || hits('#o-more') };
}"""

# How much of a map its second most common color covers: the land, after the sea.
LAND_SHARE = r"""id => {
  const cv = document.getElementById(id);
  if (!cv || !cv.width) return 0;
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, n = new Map();
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255) { const k = d[i] << 16 | d[i + 1] << 8 | d[i + 2]; n.set(k, (n.get(k) || 0) + 1); }
  const top = [...n.values()].sort((a, b) => b - a);
  return (top[1] || 0) / (cv.width * cv.height);
}"""


# A royal barge reel of He ruea (Chao Phraya, Bangkok), a tradition with three YouTube videos and two reels.
TALL_IN_TRADITION = 'fb-4621759294817803'

# A stand-in for the List by activity page: its HTML card in a bare page.
LIST_HEAD = ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
             '<meta name="viewport" content="width=device-width, initial-scale=1"><title>List by activity</title></head>'
             '<body class="page-atlas-uses"><main class="site-content"><article class="single-content">')
LIST_FOOT = '</article></main></body></html>'
MAP_AT = 'https://movingmusic.works/atlas/#tradition='  # See on map, as On the map in the Scroll
# Popups to open: two YouTube videos; one sent video only; no video yet.
LIST_POPUPS = (
    ('kheltris-naduri-keda', ['yt-v08BspyGw1U', 'yt-qMLMhC_xDQ8'], ('Kheltris naduri (Keda)', 'Spinning and handwork bee songs')),
    ('mahajil-yemen-highlands', ['fb-1634010434541221'], ('Mahajil (Yemen highlands)', 'Plowing songs')),
    ('kahar-palanquin-songs', [], ('Kahar palanquin songs', "Palanquin bearers' songs")),
)


class Run:
    def __init__(self, args):
        self.args, self.fails, self.passes = args, [], 0
        self.sg_open, self.sent = False, []  # viewer suggestions: open in the add_song check only
        self.tv = open(os.path.join(ROOT, 'tv.html'), encoding='utf-8').read()
        self.atlas = open(os.path.join(ROOT, 'atlas-map.html'), encoding='utf-8').read()
        self.basemap = {k: open(os.path.join(ROOT, 'basemap', k + '.json'), 'rb').read() for k in ('land', 'borders')}
        card = open(os.path.join(ROOT, 'ghost', 'atlas.card.html'), encoding='utf-8').read()
        if PAGES_PAGE not in card:
            sys.exit('ghost/atlas.card.html no longer points at ' + PAGES_PAGE)
        self.host = HOST_HEAD + card.replace(PAGES_PAGE, PAGES + '/tv.html') + HOST_FOOT
        uses = open(os.path.join(ROOT, 'ghost', 'atlas-uses.card.html'), encoding='utf-8').read()
        self.list_host = LIST_HEAD + uses + LIST_FOOT
        finds = json.load(open(os.path.join(ROOT, 'tv', 'finds.json'), encoding='utf-8'))
        self.live = json.dumps({'finds': finds['finds'], 'hide': finds['hide']})
        self.font_css = None
        if args.fonts:
            css = []
            for pkg, files in FONT_FILES:
                for f in files:
                    text = open(os.path.join(args.fonts, pkg, f), encoding='utf-8').read()
                    css.append(text.replace('url(./files/', 'url(%s%s/files/' % (FONT_HOST, pkg)))
            self.font_css = '\n'.join(css)
        else:
            print('note: no --fonts, so the page asks Google Fonts and falls back to system fonts offline')

    def ok(self, cond, msg, detail=None):
        if cond:
            self.passes += 1
        else:
            self.fails.append(msg)
        if not cond or self.args.verbose:
            print(('  ok   ' if cond else '  FAIL ') + msg + ('' if cond or detail is None else ' :: ' + str(detail)[:300]))

    def route(self, r):
        u = r.request.url
        if u.startswith(SITE + '/atlas/'):
            return r.fulfill(status=200, content_type='text/html; charset=utf-8', body=self.host)
        if u.startswith(SITE + '/atlas-uses/'):
            return r.fulfill(status=200, content_type='text/html; charset=utf-8', body=self.list_host)
        if u.startswith(PAGES + '/tv.html'):
            return r.fulfill(status=200, content_type='text/html; charset=utf-8', body=self.tv)
        if u.startswith(PAGES + '/atlas-map.html'):
            return r.fulfill(status=200, content_type='text/html; charset=utf-8', body=self.atlas)
        m = re.match(re.escape(PAGES) + r'/basemap/(land|borders)\.json(\?|$)', u)
        if m:  # the land up close and the country lines (Dec 1, 2026)
            return r.fulfill(status=200, content_type='application/json', body=self.basemap[m.group(1)])
        if u.startswith(FONT_HOST):
            body = open(os.path.join(self.args.fonts, u[len(FONT_HOST):]), 'rb').read()
            return r.fulfill(status=200, content_type='font/woff2', body=body, headers={'Access-Control-Allow-Origin': '*'})
        if u.startswith('https://fonts.googleapis.com/') or u.startswith('https://fonts.gstatic.com/'):
            if self.font_css is None:
                return r.continue_()
            return r.fulfill(status=200, content_type='text/css; charset=utf-8', body=self.font_css)
        if u.endswith('/suggest-config'):
            if not self.sg_open:
                return r.abort()  # suggestions read as closed, as when the worker can't be reached
            return r.fulfill(status=200, content_type='application/json', body='{"open": true, "sitekey": "test"}',
                             headers={'Access-Control-Allow-Origin': '*'})
        if u.startswith('https://challenges.cloudflare.com/turnstile/'):
            return r.fulfill(status=200, content_type='text/javascript', body=TURNSTILE)
        if u.endswith('/suggest'):
            cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type'}
            if r.request.method == 'OPTIONS':
                return r.fulfill(status=204, headers=cors)
            self.sent.append(json.loads(r.request.post_data or '{}'))
            return r.fulfill(status=201, content_type='application/json', body='{"ok": true}', headers=cors)
        if 'tv-finds.json' in u:
            return r.fulfill(status=200, content_type='application/json', body=self.live, headers={'Access-Control-Allow-Origin': '*'})
        if 'i.ytimg.com' in u:
            return r.fulfill(status=200, content_type='image/svg+xml', body=POSTER)
        if re.search(r'youtube(-nocookie)?\.com/embed/', u):
            return r.fulfill(status=200, content_type='text/html', body='<body style="margin:0;background:#26302b"></body>')
        return r.abort()

    def open(self, browser, w, h, touch=False, framed=True, state='', shown=True):
        ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if self.args.shots else 1,
                                  has_touch=touch, is_mobile=touch)
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/*', self.route)
        if framed:
            page.goto(SITE + '/atlas/' + ('#' + state if state else ''))
            page.wait_for_selector('#tv-iframe[src]')
            frame = None
            for _ in range(100):
                frame = next((f for f in page.frames if f.url.startswith(PAGES)), None)
                if frame:
                    break
                page.wait_for_timeout(50)
        else:
            page.goto(PAGES + '/tv.html' + ('?state=' + state if state else ''))
            frame = page.main_frame
        frame.wait_for_selector('.card', state='visible' if shown else 'attached')  # the map view covers the cards
        frame.evaluate('document.fonts.ready')
        page.wait_for_timeout(1600)  # the live finds arrive and the host answers with the header height
        return ctx, page, frame, errors

    def say(self, fr):
        """Bennett dropped the line under the title on Nov 30, 2026 ("Maybe we simplify")."""
        s = fr.evaluate(SAY)
        self.ok(s['alone'] and s['whole'] and not s['over'], 'the title stands alone, whole, clear of the buttons', s)

    def shot(self, page, name):
        if self.args.shots:
            os.makedirs(self.args.shots, exist_ok=True)
            page.screenshot(path=os.path.join(self.args.shots, name + '.png'))

    def wide(self, browser, w, h, label, framed=True, state=''):
        """The left column: header, Browse panel, map, entry."""
        print('%s: %dx%d' % (label, w, h))
        ok = self.ok
        slug = re.sub(r'[^a-z0-9]+', '-', label.lower()).strip('-')
        ctx, page, fr, errors = self.open(browser, w, h, framed=framed, state=state)
        m0 = fr.evaluate(MEASURE)
        self.shot(page, slug + '-closed')
        ok(not m0['open'] and m0['browse'] is None, 'Browse starts closed')
        self.say(fr)
        ok(m0['mapClear'], 'closed: the whole map shows')
        sm = self.small_map(page)
        ok(bool(sm) and sm['mini'] and sm['land'] and sm['dots'] > 100 and sm['world'],
           'the small map is the Atlas map: the whole world, its land and its colored dots', sm)
        ok(bool(sm) and not sm['lines'] and not sm['asked'], 'the small map draws no country lines and never loads them (Dec 1, 2026)', sm)
        ok(bool(sm) and sm['fill'] >= 0.97, 'the world fills the small map, edge to edge one way', sm)
        ok(m0['cur'] is None or m0['cur']['w'] <= 1.5, 'no clipped channel label beside the title', m0['cur'])
        ok(m0['curText'] != '', 'the channel label for screen readers has text')
        ok(bool(re.match(r'^All · \d+ of \d+$', m0['pos'])), 'the entry names the channel and the place in line', m0['pos'])
        ns = fr.evaluate(NOSUM)
        ok(ns['card'] and not ns['inCaption'] and ns['sums'] == 0 and (ns['sentence'] != '' or not ns['atlas']),
           "the tradition's sentence sits beside its name, under no video's title", ns)
        if 'v' in m0['cls']:
            # A tall video stands alone on the right. Its caption sits under the map (Nov 29, 2026).
            c = fr.evaluate(CAPTION)
            ok(bool(c['cap']) and c['cap']['y'] >= m0['map']['b'] - 0.5 and c['cap']['r'] <= c['feed']['x'] + 0.5,
               'tall video: its caption sits in the left column, under the map', c)
            ok(c['title'] != '' and c['title'] == c['cardTitle'], "tall video: the caption under the map is the playing video's", c)
            ok(not c['info'] and c['feed']['w'] - c['video'] <= 64, 'tall video: the right column holds the video alone', c)

        fr.click('#o-more'); page.wait_for_timeout(400)
        m1 = fr.evaluate(MEASURE)
        self.shot(page, slug + '-open')
        ok(m1['open'] and m1['expanded'] == 'true' and m1['browse'] is not None, 'Browse opens')
        ok(m1['inLine'], 'open: the panel is in line, not laid over the column')
        ok(m1['mapClear'], 'open: nothing sits on top of the map')
        ok(m1['map'] is not None and m1['browse']['b'] <= m1['map']['y'], 'open: the panel ends above the map')
        ok(m1['map'] is not None and m1['map']['y'] >= 0 and m1['map']['b'] <= m1['view'][1] + 0.5, 'open: the whole map is in the window', (m1['map'], m1['view']))
        ok(m1['video'] == m0['video'], 'open: the video keeps its size', (m0['video'], m1['video']))
        ok(all(p['x'] >= m1['browse']['x'] - 0.5 and p['r'] <= m1['browse']['r'] + 0.5 for p in m1['pills']), 'open: every channel pill fits in the column')
        ok(len(m1['pills']) == 11, 'eleven channels: All and the ten kinds of work', len(m1['pills']))
        ok(all(re.match(r'^\d+$', p['cnt']) for p in m1['pills']), 'every pill ends in a count', [p['cnt'] for p in m1['pills']])
        ok(all(p['title'] for p in m1['pills'][1:]) and not m1['pills'][0]['title'], 'the ten work channels carry their fuller name as a hover title')
        ok(m1['keys'], 'open: the keyboard hints show')

        bad = []
        for p in m1['pills']:
            if p['off']:
                continue
            fr.click('.pill[data-ch="%s"]' % p['ch']); page.wait_for_timeout(250)
            m = fr.evaluate(MEASURE)
            if m['pos'] != '%s · 1 of %s' % (p['name'], p['cnt']) or m['curText'] != p['name'] + p['cnt']:
                bad.append((p['ch'], p['cnt'], m['pos'], m['curText']))
            if m['map'] is not None and not m['mapClear']:
                bad.append((p['ch'], 'map covered'))
        ok(not bad, 'each count matches its channel, and the entry follows', bad)

        fr.click('.pill[data-ch="all"]'); page.wait_for_timeout(250)
        fr.click('#o-work'); page.wait_for_timeout(400)
        m2 = fr.evaluate(MEASURE)
        ok(int(m2['pills'][0]['cnt']) < int(m1['pills'][0]['cnt']), 'At work only lowers the counts')
        ok(all((p['cnt'] == '0') == p['off'] for p in m2['pills']), 'a channel with no videos is switched off')
        ok(m2['map'] is None or m2['mapClear'], 'At work only: the map stays clear')
        fr.click('#o-work'); page.wait_for_timeout(300)

        fr.click('#o-more'); page.wait_for_timeout(400)
        m3 = fr.evaluate(MEASURE)
        ok(not m3['open'] and m3['expanded'] == 'false' and m3['browse'] is None, 'Browse closes')
        fr.focus('#feed'); page.keyboard.press('2'); page.wait_for_timeout(350)
        ok(fr.evaluate(MEASURE)['pos'].startswith('Rowing · 1 of '), 'key 2 with the panel closed: the entry says Rowing')
        page.keyboard.press('0'); page.wait_for_timeout(350)
        ok(fr.evaluate(MEASURE)['pos'].startswith('All · '), 'key 0: back to All')

        fr.click('#o-view'); page.wait_for_timeout(500)
        fr.click('#o-more'); page.wait_for_timeout(400)
        m5 = fr.evaluate(MEASURE)
        self.shot(page, slug + '-mapview-open')
        ok('m' in m5['cls'] and m5['inLine'] and m5['browse']['b'] <= m5['side']['y'] + 0.5, 'Map view: the panel sits above the entry, not over it')
        ok(not errors, 'no script errors', errors)
        ctx.close()

    def tall_list(self, browser, w, h, label):
        """Beside a tall video the tradition's other videos stay in view, so a visitor can go on
        clicking through them (Bennett, Nov 30, 2026: "We need to find a way to keep the options
        visible as you click through"). TALL_IN_TRADITION is a royal barge reel of He ruea."""
        print('%s, tall video in a tradition: %dx%d' % (label, w, h))
        ok = self.ok
        ctx, page, fr, errors = self.open(browser, w, h, state='v=' + TALL_IN_TRADITION)
        try:
            fr.wait_for_function("document.querySelectorAll('#nowlist a[data-watch-v]').length > 1", timeout=8000)
        except Exception:
            pass
        a = fr.evaluate(NOWLIST)
        self.shot(page, re.sub(r'[^a-z0-9]+', '-', label.lower()).strip('-') + '-tall-list')
        ok(a['v'] and a['now'] == TALL_IN_TRADITION, 'tall video in a tradition: the tall layout, playing the reel', a)
        ok(a['rows'] >= 3 and a['under'], "tall video: the tradition's videos are listed under the caption", a)
        ok(a['head'] != '' and a['head'] == a['stop'], "tall video: the list carries the tradition's name", a)
        ok(a['sent'] != '' and not a['sentInCap'], "tall video: the tradition's sentence sits under its name, not in the caption", a)
        ok(a['seen'] >= min(a['rows'], 5), 'tall video: the first rows of the list are in view without scrolling', a)
        nxt = next((i for i in a['ids'] if i != TALL_IN_TRADITION and i.startswith('fb-')), '')
        if nxt:
            fr.click('#nowlist a[data-watch-v="%s"]' % nxt)
            page.wait_for_timeout(1500)
            b = fr.evaluate(NOWLIST)
            ok(b['v'] and b['now'] == nxt and b['rows'] == a['rows'] and b['seen'] >= min(b['rows'], 5),
               'tall video: after a click to the next reel the list stays in view and marks it playing', b)
        else:
            ok(False, 'tall video: the tradition has a second reel to click to', a)
        ok(not errors, 'no page errors', errors)
        ctx.close()

    def share(self, browser, w, h, label, touch=False):
        """Share links and the page's address (Bennett, Dec 2, 2026: "all share links should go to the
        actual post/page/reel/content on the site"). The Ghost page's address follows the playing video
        and the map, and Share hands out the playing video's share page, not the Atlas page."""
        print('%s, share links and the address: %dx%d' % (label, w, h))
        ok = self.ok
        ctx, page, fr, errors = self.open(browser, w, h, touch=touch, state='v=yt-tBuf2x6ZX60')
        fr.evaluate("""() => { window.__shared = [];
            const keep = (u) => { window.__shared.push(u); return Promise.resolve(); };
            try { Object.defineProperty(navigator, 'share', { configurable: true, value: (d) => keep(d.url) }); } catch (e) {}
            try { navigator.clipboard.writeText = keep; } catch (e) {}
            // the test pages are plain http, where a browser has no navigator.clipboard: the page copies
            // from a hidden text box instead
            const exec = document.execCommand.bind(document);
            document.execCommand = (cmd, ...a) => { if (cmd === 'copy') { const el = document.activeElement;
                window.__shared.push(el && 'value' in el ? el.value : String(getSelection())); return true; } return exec(cmd, ...a); }; }""")
        hashv = lambda: page.evaluate('location.hash')

        def shared():
            # the Share button of the playing video: the one in view (a tall video's caption sits in the left column)
            fr.evaluate("""() => { const bs = [...document.querySelectorAll('button[data-a="share"]')].filter((b) => {
                const r = b.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight; });
                if (bs[0]) bs[0].click(); }""")
            page.wait_for_timeout(300)
            got = fr.evaluate('window.__shared')
            return got[-1] if got else None

        h0 = hashv()
        ok(h0 == '#v=yt-tBuf2x6ZX60', 'the address names the video the page opened on', h0)
        s0 = shared()
        ok(s0 == SHARE + 'yt-tBuf2x6ZX60', "Share hands out the playing video's share page", s0)
        if touch:
            fr.focus('#feed')
            page.keyboard.press('j')
        else:
            fr.click('#nextbtn')
        page.wait_for_timeout(1500)
        h1 = hashv()
        ok(h1.startswith('#v=') and h1 != h0, 'the address follows the next video', [h0, h1])
        s1 = shared()
        ok(s1 is not None and s1 == SHARE + h1[3:], "Share follows it too, and matches the address", [h1, s1])
        fr.click('#o-view')  # Map
        page.wait_for_timeout(1500)
        h2 = hashv()
        ok(bool(re.match(r'^#(tradition=[a-z0-9-]+&)?view=map$', h2)), 'the map puts the address on the map, at the playing pin', h2)
        fr.click('#o-view')  # back to the Scroll
        page.wait_for_timeout(1200)
        ok(hashv() == h1, 'closing the map puts the address back on the video', [h1, hashv()])
        ok(not errors, 'no page errors', errors)
        ctx.close()

    def list_popup(self, browser, w, h, label, touch=False):
        """The list pages' popups (Bennett, Dec 3, 2026: "We need share buttons and 'see on map' buttons in
        these popups"). See on map opens the Atlas map at the tradition's dot. Each video's Share hands out
        its share page, as the Scroll's Share does: the phone's share menu, or on a computer the link copied."""
        print('%s, list page popups: %dx%d' % (label, w, h))
        ok = self.ok
        ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if self.args.shots else 1,
                                  has_touch=touch, is_mobile=touch)
        if touch:  # a phone: its share menu
            ctx.add_init_script("""window.__shared = [];
                Object.defineProperty(navigator, 'share', { configurable: true, value: (d) => { window.__shared.push(d.url); return Promise.resolve(); } });""")
        else:  # a computer with no share menu: the link is copied (from a hidden text box on these plain http pages)
            ctx.add_init_script("""window.__shared = []; try { delete Navigator.prototype.share; } catch (e) {}
                const exec = document.execCommand.bind(document);
                document.execCommand = (cmd, ...a) => { if (cmd === 'copy') { const el = document.activeElement;
                    window.__shared.push(el && 'value' in el ? el.value : String(getSelection())); return true; } return exec(cmd, ...a); };""")
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/*', self.route)
        page.goto(SITE + '/atlas-uses/')
        page.wait_for_selector('button.popup-trigger')
        word = 'Share' if touch else 'Copy link'
        read = r"""() => { const c = document.querySelector('.wm-popup-content'), a = c.querySelector('a.wm-map');
            const cr = c.getBoundingClientRect(), r = a ? a.getBoundingClientRect() : null, rows = [...c.querySelectorAll('.vid-item')];
            const sb = (x) => x.querySelector('button.send-share');
            return { href: a ? a.getAttribute('href') : '', text: a ? a.textContent : '', inside: !!r && r.left >= cr.left - 0.5 && r.right <= cr.right + 0.5,
                     ids: rows.map(x => sb(x) ? sb(x).dataset.sid : null), words: rows.map(x => sb(x) ? sb(x).textContent : null),
                     play: rows.map(x => !!x.querySelector('button.send-play')), flat: c.scrollWidth <= c.clientWidth + 1 }; }"""
        for slug, ids, names in LIST_POPUPS:
            page.locator('button.popup-trigger[data-id="%s"]' % slug).first.click()
            page.wait_for_selector('#wm-popup-modal.show')
            st = page.evaluate(read)
            ok(st['href'] == MAP_AT + slug + '&view=map' and st['text'] == 'See on map' and st['inside'],
               "%s: See on map opens the map at the tradition's dot" % slug, st)
            if ids:
                ok(st['ids'] == ids and st['words'] == [word] * len(ids), "%s: every video has its own %s" % (slug, word), st)
                ok(st['play'] == [i.startswith('yt-') for i in ids], '%s: Play in bar stays on the YouTube videos only' % slug, st['play'])
                page.locator('.wm-popup-content button.send-share').first.click()
                page.wait_for_timeout(300)
                got = page.evaluate('window.__shared')
                ok(bool(got) and got[-1] == SHARE + ids[0], "%s: %s hands out the video's share page" % (slug, word), got[-3:])
                if not touch:
                    b = page.locator('.wm-popup-content button.send-share').first.text_content()
                    ok(b == 'Link copied', '%s: the button says the link is copied' % slug, b)
                    page.wait_for_timeout(2300)
                    b = page.locator('.wm-popup-content button.send-share').first.text_content()
                    ok(b == word, '%s: then goes back to %s' % (slug, word), b)
            else:
                ok(st['ids'] == [], '%s: no video yet, so no Share' % slug, st)
            ok(st['flat'], '%s: the popup has no sideways scroll' % slug, st)
            self.shot(page, 'list-popup-%s-%s' % (re.sub(r'[^a-z0-9]+', '-', label.lower()).strip('-'), slug))
            page.keyboard.press('Escape')
            page.wait_for_timeout(200)
        ok(not errors, 'no page errors on the list page', errors)
        ctx.close()
        if touch:
            return
        # See on map lands on the map, at that dot, even for a tradition with no video yet.
        for slug, ids, names in LIST_POPUPS:
            ctx, page, fr, errors = self.open(browser, w, h, state='tradition=%s&view=map' % slug, shown=False)
            mf = self.map_frame(page)
            page.wait_for_timeout(1500)
            t = fr.evaluate("() => [document.getElementById('tv').classList.contains('m'), (document.querySelector('#mapinfo .wi-n') || {}).textContent || '']")
            ok(mf is not None and t[0] and any(n in t[1] for n in names), '%s: the link opens the map on its dot' % slug, t)
            ok(not errors, '%s: no page errors on the map' % slug, errors)
            ctx.close()

    def prev_next(self, browser, w, h, label):
        """Previous, over Next and in its style (Bennett, Nov 30, 2026: "Can we get a 'previous'
        section to match the 'next'?"). A click on it plays the video before; the first video has none."""
        print('%s, previous and next: %dx%d' % (label, w, h))
        ok = self.ok
        ctx, page, fr, errors = self.open(browser, w, h, state='v=yt-tBuf2x6ZX60')
        a = fr.evaluate(PREVNEXT)
        n0 = int(re.search(r'(\d+) of', a['pos']).group(1))
        ok(a['prev'] and a['prevLbl'] == 'Previous' and a['prevText'] != '' and a['next'] and a['nextLbl'] == 'Next' and a['above'],
           'Previous sits over Next and names the video before', a)
        ok('\u2191' in a['arrow'], 'Previous carries an up arrow, as Next carries a down one', a['arrow'])
        fr.click('#prevbtn')
        page.wait_for_timeout(1200)
        b = fr.evaluate(PREVNEXT)
        n1 = int(re.search(r'(\d+) of', b['pos']).group(1))
        ok(n1 == n0 - 1, 'a click on Previous plays the video before', [a['pos'], b['pos']])
        ctx.close()
        ctx, page, fr, errors2 = self.open(browser, w, h)
        c = fr.evaluate(PREVNEXT)
        ok(bool(re.search(r'\u00b7 1 of \d+$', c['pos'])) and not c['prev'] and c['next'], 'the first video has no Previous', c)
        ok(not errors and not errors2, 'no page errors', errors + errors2)
        ctx.close()

    def about(self, browser, w, h, label, touch=False):
        """The title opens the map with a few words on what the Atlas is (Bennett, Nov 30, 2026:
        "not all traditions or songs are represented here, this is a sample of what can be found
        on the internet"). A wide window shows them in the left column, a narrower one in the
        map's own panel. A dot's info takes their place, and the title brings them back."""
        print('about the Atlas, %s: %dx%d' % (label, w, h))
        ok = self.ok
        ctx, page, fr, errors = self.open(browser, w, h, touch=touch, state='v=yt-tBuf2x6ZX60')
        if touch:
            fr.tap('#brand')
        else:
            fr.click('#brand')
        page.wait_for_timeout(1800)
        mf = self.map_frame(page)
        ok(mf is not None, 'the title loads the map')
        if mf is None:
            ctx.close()
            return
        page.wait_for_timeout(600)
        wide = w >= 980
        st = r"""() => {
          const b = document.querySelector('#mapinfo .wi-about');
          return { map: document.getElementById('tv').classList.contains('m'), side: !!b && !document.getElementById('mapinfo').hidden,
                   text: b ? b.textContent : '', title: (document.querySelector('#mapinfo .wi-n') || {}).textContent || '' };
        }"""
        own = r"""() => {
          const p = document.getElementById('info'), b = p && p.querySelector('.wi-about'), r = p.getBoundingClientRect();
          return { shown: !!p && !p.hidden, about: !!b, text: b ? b.textContent : '', title: (p.querySelector('.wi-n') || {}).textContent || '',
                   ring: map.hasLayer(halo), inView: r.top >= -0.5 && r.bottom <= innerHeight + 0.5 };
        }"""
        a, o = fr.evaluate(st), mf.evaluate(own)
        self.shot(page, 'about-' + re.sub(r'[^a-z0-9]+', '-', label.lower()).strip('-'))
        text = a['text'] if wide else o['text']
        ok(a['map'] and (a['side'] and not o['shown'] if wide else o['about'] and o['inView'] and not a['side']),
           'the title opens the map, with the Atlas described in the %s' % ('left column' if wide else "map's panel"), (a, o))
        ok('sample of what can be found on the internet' in text and 'Not every tradition or song is here' in text and not o['ring'],
           'the words say the Atlas is a sample, and no dot is chosen', text[:160])
        where = fr if wide else mf
        lead = where.evaluate(r"""sel => {
          const b = document.querySelector(sel + ' .wi-about'), big = b && b.querySelector('.wi-big'), p = big && big.parentNode;
          if (!b || !big) return null;
          const bs = getComputedStyle(big), ps = getComputedStyle(p);
          return { title: !!b.querySelector('.wi-n'), first: p === b.querySelector('p'), text: big.textContent,
                   weight: +bs.fontWeight, bigger: parseFloat(bs.fontSize) > parseFloat(ps.fontSize) * 1.3,
                   suggest: (b.querySelector('.wi-sg') || {}).textContent || '' };
        }""", '#mapinfo' if wide else '#info')
        ok(bool(lead) and not lead['title'] and lead['first'] and lead['text'] == 'The Atlas' and lead['weight'] >= 700 and lead['bigger'],
           'no title: "The Atlas" starts the first line, bold and large', lead)
        ok(bool(lead) and 'Suggest an improvement' in lead['suggest'], 'a line says how to suggest, by the form on each dot', lead)
        ok(bool(lead) and lead['suggest'].endswith("To add a worksong that isn't here, select Add a song."),
           'and how to add a song that is not on the Atlas (Dec 2, 2026)', lead)
        mf.evaluate("name => select(markers.find(x => x._entry.n === name))", 'Herding songs')
        page.wait_for_timeout(600)
        b, p = fr.evaluate(st), mf.evaluate(own)
        ok((b['title'] == 'Herding songs' and not b['side']) if wide else (p['title'] == 'Herding songs' and not p['about']),
           "a dot's info takes the place of the Atlas's", (b, p))
        if touch:
            fr.tap('#brand')
        else:
            fr.click('#brand')
        page.wait_for_timeout(900)
        c, q = fr.evaluate(st), mf.evaluate(own)
        ok((c['side'] if wide else q['about']) and not q['ring'], 'the title brings the Atlas back and drops the ring', (c, q))
        ok(not errors, 'no page errors', errors)
        ctx.close()

    def small_map(self, page):
        """The Atlas map in the left column of a wide window, measured inside its frame."""
        mf = self.map_frame(page)
        if mf is None:
            return None
        page.wait_for_timeout(300)
        return mf.evaluate("""() => { const img = document.querySelector('.leaflet-image-layer');
          const a = map.latLngToContainerPoint([0, 0]), b = map.latLngToContainerPoint([IMGH, IMGW]), s = map.getSize();
          return { mini: document.documentElement.classList.contains('mini'), land: !!img && img.complete && img.naturalWidth > 0,
                   dots: markers.filter(m => map.hasLayer(m)).length, lines: !!lineLayer && map.hasLayer(lineLayer), asked: linesAsked,
                   world: map.getBounds().contains(L.latLngBounds([[0, 0], [IMGH, IMGW]])),
                   fill: Math.round(100 * Math.max(Math.abs(b.x - a.x) / s.x, Math.abs(b.y - a.y) / s.y)) / 100 }; }""")

    def map_frame(self, page):
        for _ in range(100):
            mf = next((f for f in page.frames if '/atlas-map.html' in f.url), None)
            if mf:
                mf.wait_for_function('typeof markers !== "undefined" && markers.length > 100')
                return mf
            page.wait_for_timeout(50)
        return None

    def mapinfo(self, browser, w, h, label, touch=False):
        """Map view: a clicked dot's info shows in a sidebar, never in a popup (Nov 29, 2026).
        Wide windows show it in the left column. Narrower ones show it in the map's own panel."""
        print('map view, %s: %dx%d' % (label, w, h))
        ok = self.ok
        slug = re.sub(r'[^a-z0-9]+', '-', label.lower()).strip('-')
        wide = w >= 980
        ctx, page, fr, errors = self.open(browser, w, h, touch=touch, state='v=yt-tBuf2x6ZX60')
        if wide:
            # One map, two sizes: small beside the video, where a dot plays its place.
            mf = self.map_frame(page)
            page.wait_for_timeout(600)
            mf.evaluate("name => markers.find(x => x._entry.n === name).fire('click')", 'Herding songs'); page.wait_for_timeout(900)
            c = fr.evaluate("() => [document.getElementById('tv').classList.contains('m'), (document.querySelector('#now h3') || {}).textContent || '', [...document.querySelectorAll('#nowlist a[data-watch-v]')].map(a => a.classList.contains('is-now'))]")
            s0 = mf.evaluate("() => [document.documentElement.classList.contains('mini'), nowM ? nowM._entry.n : '', map.hasLayer(halo)]")
            ok(not c[0] and c[1] == 'Herding songs' and s0 == [True, 'Herding songs', True], 'small map: a dot plays its place beside it, and the ring moves there', (c, s0))
            ok(len(c[2]) >= 2 and c[2].count(True) == 1, "the entry lists the place's videos and marks the one playing", c[2])
            mf.click('.grow'); page.wait_for_timeout(900)
            g = fr.evaluate("() => [document.getElementById('tv').classList.contains('m'), (document.querySelector('#mapinfo .wi-n') || {}).textContent || '']")
            ok(g == [True, 'Herding songs'] and not mf.evaluate("() => document.documentElement.classList.contains('mini')"), 'the grow button opens the same map full size, at the playing place', g)
            mf.wait_for_function('lineLayer !== null', timeout=10000)
            ok(mf.evaluate('() => map.hasLayer(lineLayer)'), 'full size, the map draws the country lines')
            fr.click('#o-view'); page.wait_for_timeout(900)
            ok(not mf.evaluate('() => map.hasLayer(lineLayer)'), 'small again, the country lines go')
            ok(mf.evaluate("() => document.documentElement.classList.contains('mini')") and fr.evaluate("() => !document.getElementById('tv').classList.contains('m')"), 'Scroll puts the map back in the column, small')
        fr.click('#o-view')
        mf = self.map_frame(page)
        ok(mf is not None, 'the map loads in map view')
        if mf is None:
            ctx.close()
            return
        page.wait_for_timeout(900)
        pick = """name => { const m = markers.find(x => x._entry.n === name); m.fire('click'); }"""
        state = r"""() => {
          const q = s => document.querySelector(s), shown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
          const p = q('#info'), r = p.getBoundingClientRect();
          return { own: shown(p), title: (q('#info .wi-n') || {}).textContent || '', popups: document.querySelectorAll('.leaflet-popup').length,
                   halo: map.hasLayer(halo), inView: r.top >= -0.5 && r.left >= -0.5 && r.bottom <= innerHeight + 0.5 && r.right <= innerWidth + 0.5 };
        }"""
        side = r"""() => {
          const q = s => document.querySelector(s), shown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
          return { info: shown(q('#mapinfo')), title: (q('#mapinfo .wi-n') || {}).textContent || '', now: shown(q('#now')), map: q('#tv').classList.contains('m') };
        }"""
        for name in ('Herding songs', 'Kulning, lockrop', 'Sea shanties'):
            mf.evaluate(pick, name); page.wait_for_timeout(500)
            s, c = mf.evaluate(state), fr.evaluate(side)
            ok(s['popups'] == 0 and s['halo'], '%s: no popup, and the dot wears its ring' % name, s)
            if wide:
                ok(c['info'] and c['title'] == name and not c['now'], '%s: the left column shows it, in place of the entry' % name, c)
                ok(not s['own'], '%s: the map keeps its own panel shut' % name, s)
            else:
                ok(s['own'] and s['title'] == name and s['inView'], '%s: the map\'s panel shows it, all in view' % name, s)
        self.shot(page, slug + '-chosen')
        box = '#mapinfo' if wide else '#info'
        where = fr if wide else mf
        ok(where.evaluate("b => !document.querySelector(b + ' iframe')", box), 'the info has no video player of its own: videos play in the Scroll')
        if wide:
            fr.click('#mapinfo .wi-x'); page.wait_for_timeout(400)
            c = fr.evaluate(side)
            ok(not c['info'] and c['now'] and not mf.evaluate(state)['halo'], 'the close button brings the entry back and drops the ring', c)
            mf.evaluate(pick, 'Herding songs'); page.wait_for_timeout(500)
            fr.click('#mapinfo .tv-row .tv-link'); page.wait_for_timeout(700)
            c = fr.evaluate(side)
            ok(not c['map'] and not c['info'] and c['now'], 'Watch in the Scroll closes the map and goes back to the videos', c)
            ok('Herding songs' in fr.evaluate("() => document.querySelector('#now h3').textContent"), 'and the entry is the tradition chosen on the map')
            fr.click('#o-view'); page.wait_for_timeout(700)
            mf.evaluate(pick, 'Herding songs'); page.wait_for_timeout(500)
        else:
            mf.click('#info .wi-x'); page.wait_for_timeout(400)
            s = mf.evaluate(state)
            ok(not s['own'] and not s['halo'], 'the close button shuts the panel and drops the ring', s)
            mf.evaluate(pick, 'Herding songs'); page.wait_for_timeout(500)
        # A video's title plays that video in the Scroll.
        titles = where.evaluate("b => [...document.querySelectorAll(b + ' a.vid-play')].map(a => a.dataset.watchV)", box)
        ok(len(titles) >= 2, 'the titles the Scroll can play carry its video ids', titles)
        if len(titles) >= 2:
            where.click(box + ' a.vid-play >> nth=1'); page.wait_for_timeout(900)
            on = fr.evaluate("() => { const f = document.getElementById('feed'); const c = [...f.children].find(c => Math.abs(c.offsetTop - f.scrollTop) < 4); return [document.getElementById('tv').classList.contains('m'), c ? c.id : '']; }")
            ok(not on[0] and on[1] == 'v-' + titles[1], 'a title closes the map and plays that video in the Scroll', (on, titles[1]))
        ok(not errors, 'no script errors', errors)
        ctx.close()

    def nudge(self, browser, w, h, label, touch=False):
        """The scroll nudge (Nov 30, 2026): a tape names the next video until the visitor moves on
        once. A wide window bobs the left column's Next instead. Every video carries the tradition's
        tape at its top right, and it stays; on a phone it sits in the header, under Map and Browse,
        and changes with the video."""
        print('nudge and tape, %s: %dx%d' % (label, w, h))
        ok = self.ok
        ctx, page, fr, errors = self.open(browser, w, h, touch=touch)
        page.wait_for_timeout(3400)  # the nudge comes 3.5 s after the first video
        n = fr.evaluate(NUDGE)
        if w >= 980:
            ok(not n['shown'] and n['nudging'] and n['bob'] == 'nudge-bob', 'wide: no tape over the video, and the Next arrow bobs', n)
        else:
            ok(n['shown'] and n['on'] and n['text'].startswith('Scroll for the next one'), 'the nudge shows and names the next video', n)
            ok(not n['covers'], 'the nudge covers no button', n['covers'])
        c = fr.evaluate("""() => { const f = document.getElementById('feed'), cur = [...f.children].find(c => Math.abs(c.offsetTop - f.scrollTop) < 4);
          const src = cur.querySelector('.meta a.src');
          return { acts: [...cur.querySelectorAll('.acts .act')].map(b => b.textContent.trim()), href: src ? src.getAttribute('href') : '', credit: src ? src.textContent : '' }; }""")
        ok(len(c['acts']) <= 3 and not any(a.endswith('\u2197') for a in c['acts']) and c['href'].startswith('http') and c['credit'].endswith('\u2197'),
           "a card has three buttons at most, and its credit is the link to the post", c)
        t = fr.evaluate(HTAPE)
        if w <= 700:
            ok(not t['video']['shown'], "on a phone the video's tape moves into the header", t['video'])
            ok(t['shown'] and t['text'] == t['card'], "the header's tape names the video in view", t)
            ok(t['under'] and not t['over'], 'the tape sits under Map and Browse and covers no button or the title', t)
            ok(t['tilt'] > 0, 'the tape leans with its left side higher', t['tilt'])
        else:
            v = t['video']
            ok(not t['shown'], 'no tape in the header', t)
            ok(v and v['shown'] and v['text'] == t['card'] and v['rightGap'] < 30 and 40 <= v['topGap'] <= 70 and v['leftShare'] > 0.3,
               "the video's tape sits at its top right, under the player's sound, captions and settings buttons (Nov 30, 2026)", v)
            ok(v and v['opacity'] == '1', 'the tape stays while the video plays', v)
        self.shot(page, 'nudge-' + re.sub(r'[^a-z0-9]+', '-', label.lower()).strip('-'))
        fr.evaluate("() => { const f = document.getElementById('feed'); f.scrollTo({ top: f.children[1].offsetTop }); }")
        page.wait_for_timeout(1500)
        n = fr.evaluate(NUDGE)
        ok(not n['on'] and not n['nudging'] and n['stored'] == '1', 'one move on, and the nudge goes for good', n)
        t = fr.evaluate(HTAPE)
        if w <= 700:
            ok(t['shown'] and t['text'] == t['card'], "the header's tape follows to the next video", t)
        else:
            ok(t['video'] and t['video']['shown'] and t['video']['text'] == t['card'], 'the next video carries its own tape', t['video'])
        page.reload()
        fr = next((f for f in page.frames if f.url.startswith(PAGES)), page.main_frame)
        fr.wait_for_selector('.card')
        page.wait_for_timeout(4600)
        n = fr.evaluate(NUDGE)
        ok(not n['on'] and not n['nudging'], 'a later visit shows no nudge', n)
        ok(not errors, 'no script errors', errors)
        ctx.close()

    def map_zoom(self, browser):
        """The map zooms to 4.25, 8 times closer than 1.25. Past 1.25 it draws the land from
        Natural Earth in place of the soft picture, lakes kept. Country lines sit over the map,
        under the dots, break at the seam, and show on the full-size map only (Dec 1, 2026)."""
        print('map: deeper zoom, drawn land, country lines')
        ok = self.ok
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/*', self.route)
        page.goto(PAGES + '/atlas-map.html')
        page.wait_for_function('typeof markers !== "undefined" && markers.length > 100 && lineLayer !== null', timeout=20000)
        st = page.evaluate("""() => { const z = n => +getComputedStyle(map.getPane(n)).zIndex, o = lineLayer.options;
          // the widest step any line or ring takes across the map: a step across the seam would span it
          const wide = list => Math.max(...list.map(r => Math.max(0, ...r.slice(1).map((p, i) => Math.abs(p.lng - r[i].lng)))));
          return { top: map.getMaxZoom(), on: map.hasLayer(lineLayer), color: o.color, weight: o.weight, opacity: o.opacity,
                   order: z('picture') < z('land') && z('land') < z('lines') && z('lines') < z('overlayPane'),
                   lineStep: Math.round(wide(lineLayer.getLatLngs())), lines: lineLayer.getLatLngs().length, half: IMGW / 2 }; }""")
        ok(st['top'] == 4.25, 'the map zooms in to 4.25, 8 times closer than before', st['top'])
        ok(st['on'] and (st['color'], st['weight'], st['opacity']) == ('#8f8166', 1, 0.6) and st['order'],
           'the full-size map draws thin pale country lines, over the picture and under the dots', st)
        ok(st['lines'] > 150 and st['lineStep'] < st['half'], 'no country line runs across the seam', st)
        page.evaluate('() => map.setView(project(44.5, -84.5), 1.25, { animate: false })')
        page.wait_for_timeout(400)
        a = page.evaluate("() => ({ land: !!landLayer && map.hasLayer(landLayer), picture: map.getPane('picture').style.visibility })")
        ok(not a['land'] and a['picture'] != 'hidden', 'at 1.25 the map still shows its picture', a)
        page.evaluate('() => map.setZoom(2.25, { animate: false })')
        page.wait_for_function('landLayer !== null && map.hasLayer(landLayer)', timeout=20000)
        page.wait_for_timeout(400)
        b = page.evaluate("""() => { const ls = landLayer.getLayers(), r = ls[1].options.renderer, bb = r._bounds, k = r._ctx.canvas.width / (bb.max.x - bb.min.x);
          const at = (la, lo) => { const p = map.latLngToLayerPoint(project(la, lo)), d = r._ctx.getImageData(Math.round((p.x - bb.min.x) * k), Math.round((p.y - bb.min.y) * k), 1, 1).data; return [d[0], d[1], d[2]]; };
          const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
          const wide = list => Math.max(...list.map(r => Math.max(0, ...r.slice(1).map((p, i) => Math.abs(p.lng - r[i].lng)))));
          return { picture: map.getPane('picture').style.visibility, lake: at(44.0, -87.0), land: at(43.6, -84.6), sea: hex(SEA), ground: hex(LAND),
                   ringStep: Math.round(Math.max(wide(ls[1].getLatLngs()), wide(ls[2].getLatLngs()))), half: IMGW / 2 }; }""")
        near = lambda c, t: all(abs(x - y) <= 3 for x, y in zip(c, t))
        ok(b['picture'] == 'hidden' and near(b['land'], b['ground']), 'past 1.25 the map draws the land in place of the picture', b)
        ok(near(b['lake'], b['sea']), 'the drawn land keeps the lakes: Lake Michigan stays water', b)
        ok(b['ringStep'] < b['half'], 'no shape of land runs across the seam', b)
        c = page.evaluate("""() => { const m = markers.find(x => x._entry.n === 'Gig rowing calls'); return [stackAt(m, 1.25).length, stackAt(m, 4.25).length]; }""")
        ok(c[1] < c[0], "at 4.25 Maine's dots near Belfast come apart", c)
        ok(not errors, 'no script errors', errors)
        ctx.close()

    def map_touch(self, browser):
        """On a phone, dots that share a spot fan out when tapped, and a double tap zooms in
        (Bennett, Nov 30, 2026)."""
        print('map on a phone: stacked dots, double tap')
        ok = self.ok
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/*', self.route)
        page.goto(PAGES + '/atlas-map.html?embed=scroll')
        # The sent videos have arrived once a pin lists them. Since Nov 30, 2026, every sent
        # video with a place sits on a pin, so the count of dots no longer grows when they come.
        page.wait_for_function('typeof markers !== "undefined" && markers.some(m => (m._entry.picks || []).length)')
        page.wait_for_timeout(600)
        spot = """id => { const m = markers.find(x => (x._entry.find ? x._entry.find.id : x._entry.n) === id), p = map.latLngToContainerPoint(m.getLatLng()), r = map.getContainer().getBoundingClientRect(); return [r.left + p.x, r.top + p.y]; }"""
        fanned = """() => {
          const pts = (fan || []).map(m => map.latLngToContainerPoint(m.getLatLng()));
          let near = Infinity;
          pts.forEach((p, i) => pts.forEach((q, j) => { if (i < j) near = Math.min(near, p.distanceTo(q)); }));
          return { n: pts.length, near: Math.round(near), lines: fanLines.getLayers().length, zoom: map.getZoom(), top: map.getMaxZoom(),
                   sel: sel ? (sel._entry.find ? sel._entry.find.id : sel._entry.n) : null, panel: (document.querySelector('#info .wi-n') || {}).textContent || '',
                   ids: (fan || []).map(m => m._entry.find ? m._entry.find.id : m._entry.n) };
        }"""
        key = 'Gig rowing calls'  # near Belfast, Maine: dots that stay stacked at full zoom
        size = "([n, z]) => stackAt(markers.find(x => x._entry.n === n), z == null ? map.getZoom() : z).length"
        stuck, wide = page.evaluate(size, [key, page.evaluate('() => map.getMaxZoom()')]), page.evaluate(size, [key, None])
        ok(stuck >= 2, "Maine's dots near Belfast: two still stack at full zoom", stuck)
        z0 = page.evaluate('() => map.getZoom()')
        page.touchscreen.tap(*page.evaluate(spot, key))
        page.wait_for_timeout(1500)
        f = page.evaluate(fanned)
        zoomed = f['zoom'] > z0
        ok(f['n'] >= 2 and f['near'] >= 24 and f['lines'] == f['n'] + 1 and zoomed == (wide > FAN_CHECK),
           'from the whole world, one tap on the stack fans its dots out, apart, each with its line, zooming in first only when it is big',
           {'stack': wide, 'fanned': f['n'], 'near': f['near'], 'lines': f['lines'], 'zoom': (z0, f['zoom'])})
        page.evaluate("n => { foldFan(); map.setView(markers.find(x => x._entry.n === n).getLatLng(), map.getMaxZoom(), { animate: false }); }", key)
        page.wait_for_timeout(400)
        page.touchscreen.tap(*page.evaluate(spot, key))
        page.wait_for_timeout(900)
        f = page.evaluate(fanned)
        ok(f['zoom'] == f['top'] and f['n'] >= 2 and f['near'] >= 24, 'at full zoom, a tap on the stack fans out its dots', {k: f[k] for k in ('n', 'near', 'zoom')})
        self.shot(page, 'map-fan')
        for pick in (f['ids'][0], f['ids'][-1]):
            page.touchscreen.tap(*page.evaluate(spot, pick))
            page.wait_for_timeout(700)
            g = page.evaluate(fanned)
            ok(g['sel'] == pick and g['n'] == stuck and g['panel'], 'a tap on a fanned dot opens it, and the fan stays', {k: g[k] for k in ('sel', 'n', 'panel')})
        open_spot = """() => {
          const r = map.getContainer().getBoundingClientRect();
          for (let y = 70; y < r.height - 30; y += 9) for (let x = 70; x < r.width - 30; x += 9) {
            const p = L.point(x, y);
            if (markers.every(m => !map.hasLayer(m) || map.latLngToContainerPoint(m.getLatLng()).distanceTo(p) > 48)) return [r.left + x, r.top + y];
          }
        }"""
        page.touchscreen.tap(*page.evaluate(open_spot))
        page.wait_for_timeout(700)
        g = page.evaluate("() => [fan, markers.filter(m => m._home).length, map.hasLayer(fanLines)]")
        ok(g == [None, 0, False], 'a tap on open map folds the dots back to their places', g)
        page.evaluate('() => { deselect(); map.setZoom(-1, { animate: false }); }')
        page.wait_for_timeout(300)
        for gap, kind in ((260, 'slow'), (90, 'quick')):
            z = page.evaluate('() => map.getZoom()')
            at = page.evaluate(open_spot)
            page.touchscreen.tap(*at)
            page.wait_for_timeout(gap)
            page.touchscreen.tap(*at)
            page.wait_for_timeout(900)
            ok(page.evaluate('() => map.getZoom()') == z + 1, 'a %s double tap on open map zooms in one step' % kind, (z, page.evaluate('() => map.getZoom()')))
        z = page.evaluate('() => map.getZoom()')
        page.touchscreen.tap(*page.evaluate(open_spot))
        page.wait_for_timeout(900)
        ok(page.evaluate('() => map.getZoom()') == z, 'a single tap does not zoom')
        # A pin whose only videos are sent ones (Nov 30, 2026): it lists them all, in their color.
        z2 = page.evaluate("""() => { const m = markers.find(x => x._entry.n === 'Zone 2 singing runs (Bangkok)'); select(m, true, true);
          const q = s => document.querySelector('#info ' + s);
          return { color: m.options.fillColor, d: m._entry.d, vids: document.querySelectorAll('#info .wi-vids .wi-v').length,
                   scroll: !!q('.tv-link[data-watch-t]'), ask: !!q('.sg-video'), more: !!q('.find-head') }; }""")
        ok(z2['color'] == '#2A8C82' and z2['d'] == ['at-work'] and z2['vids'] == 18 and z2['scroll'] and not z2['ask'] and not z2['more'],
           'a pin with only sent videos lists all 18 as its videos, in their color, with Watch in the Scroll', z2)
        # One line per video in a panel, and a row's ⋯ for Play in bar and + Queue (Nov 30, 2026).
        rows = page.evaluate("""() => { select(markers.find(x => x._entry.n === 'Tonades de feina'), true, true);
          return [...document.querySelectorAll('#info .wi-v')].map(r => ({ h: Math.round(r.getBoundingClientRect().height), more: !!r.querySelector('.vmore') })); }""")
        ok(len(rows) >= 2 and all(r['h'] < 30 and r['more'] for r in rows), "each video in a panel takes one line, with a ⋯", rows)
        page.touchscreen.tap(*page.evaluate("() => { const b = document.querySelector('#info .wi-v .vmore').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }"))
        page.wait_for_timeout(300)
        shown = page.evaluate("() => [...document.querySelectorAll('#info .wi-v .send-to-player')].map(s => getComputedStyle(s).display)")
        ok(shown[0] != 'none' and all(s == 'none' for s in shown[1:]), "a row's ⋯ shows its Play in bar and + Queue, on that row only", shown)
        ok(not errors, 'no script errors', errors)
        ctx.close()

    def order(self, browser):
        """The Mix and Journey buttons, and the day links that fix which day's Mix shows."""
        print('the order buttons and day links')
        ok = self.ok
        ids = "() => [...document.querySelectorAll('#feed > *')].map(c => c.id)"
        pressed = "() => [document.getElementById('o-mix').getAttribute('aria-pressed'), document.getElementById('o-journey').getAttribute('aria-pressed')]"
        ctx, page, fr, errors = self.open(browser, 1512, 772, state='day=2026-12-01')
        mix = fr.evaluate(ids)
        ok(fr.evaluate(pressed) == ['true', 'false'], 'the page opens on Mix')
        fr.click('#o-more'); page.wait_for_timeout(300)
        fr.click('#o-journey'); page.wait_for_timeout(900)
        trip = fr.evaluate(ids)
        ok(fr.evaluate(pressed) == ['false', 'true'], 'Journey takes over from Mix')
        ok(sorted(trip) == sorted(mix) and trip != mix, 'Journey shows the same videos in another order')
        fr.click('#o-mix'); page.wait_for_timeout(900)
        ok(fr.evaluate(ids) == mix, 'back on Mix, the order is the same as before')
        ok(not errors, 'no script errors', errors)
        ctx.close()
        ctx, page, fr, errors = self.open(browser, 1512, 772, state='day=2026-12-01')
        ok(fr.evaluate(ids) == mix, 'the same day gives the same Mix')
        ctx.close()
        ctx, page, fr, errors = self.open(browser, 1512, 772, state='day=2026-12-02')
        other = fr.evaluate(ids)
        ok(sorted(other) == sorted(mix) and other != mix, 'the next day gives a new Mix of the same videos')
        ok(not errors, 'no script errors', errors)
        ctx.close()

    def add_song(self, browser, w, h, label, touch=False):
        """Add a song (Bennett, Dec 2, 2026). With suggestions open, a third pill follows List By
        Activity on the same row. On a phone, where the place tape covers that spot, it is the
        Browse panel's last pill. It opens the map full size, then the map's form with no dot.
        Send or Cancel closes the map and goes back to the same video. The worker is stubbed."""
        print('%s, add a song: %dx%d' % (label, w, h))
        ok = self.ok
        slug = re.sub(r'[^a-z0-9]+', '-', label.lower()).strip('-')
        phone, wide, start = w <= 700, w >= 980, 'yt-tBuf2x6ZX60'
        tap = (lambda f, sel: f.tap(sel)) if touch else (lambda f, sel: f.click(sel))
        self.sg_open, self.sent = True, []
        ctx = None
        try:
            ctx, page, fr, errors = self.open(browser, w, h, touch=touch, state='v=' + start)
            fr.wait_for_function("document.getElementById('tv').classList.contains('sg-on')", timeout=5000)
            here = lambda: fr.evaluate("""() => { const f = document.getElementById('feed');
                const c = [...f.children].find((x) => Math.abs(x.offsetTop - f.scrollTop) < 4); return c ? c.id : ''; }""")
            hashv = lambda: page.evaluate('location.hash')
            a = fr.evaluate(ADD_SONG)
            if phone:
                ok(not a['head'], 'on a phone the header has no Add a song: the place tape covers that spot', a)
                t = fr.evaluate(HTAPE)
                ok(t['shown'] and t['under'] and not t['over'], 'the tape stays clear of the header pills', t)
                btn = '.browse .addsong'
            else:
                names, tops = [q['t'] for q in a['pills']], {q['top'] for q in a['pills']}
                ok(a['head'] and names == ['List By Place', 'List By Activity', 'Add a song'] and len(tops) == 1
                   and a['pills'][-1]['right'] <= a['listsRight'], 'Add a song follows List By Activity, on the same row', a['pills'])
                ok(not a['menu'], 'the Browse panel has none', a)
                print('       Add a song is %dpx wide' % a['pills'][-1]['w'])
                btn = '.lists .addsong'

            def ask():
                if phone:
                    tap(fr, '#o-more'); page.wait_for_timeout(400)
                    b = fr.evaluate(ADD_SONG)
                    ok(b['menu'] and b['menuLast'], "Add a song is the Browse panel's last pill", b)
                tap(fr, btn)
                mf = self.map_frame(page)
                if mf is None:
                    return None
                mf.wait_for_function("!!document.querySelector('.sg-back') && !document.querySelector('.sg-back').hidden", timeout=8000)
                page.wait_for_timeout(500)
                return mf

            h0 = hashv()
            mf = ask()
            ok(mf is not None, 'Add a song opens the map and its form')
            if mf is None:
                return
            a, f = fr.evaluate(ADD_SONG), mf.evaluate(SG_FORM)
            self.shot(page, 'add-song-' + slug)
            ok(a['map'] and a['mapShown'] and not f['mini'] and not a['open'], 'the map is full size, and the Browse panel shut', (a, f))
            ok(f['open'] and f['inView'] and not f['dot'] and not f['ring'], 'the form is in view, with no dot chosen', f)
            ok(f['h'] == "Know a worksong that isn't on the Atlas?" and f['sub'] == "Send a video of it, yours or one you've found.",
               'its heading, and the line under it', f)
            ok(f['link'] and f['linkLabel'] == 'Link to the video (optional)' and f['textLabel'] == 'Where is it sung, and what work goes with it?',
               'a link if the visitor has one, and where it is sung and the work', f)
            ok(f['name'] and f['email'] and f['check'] and f['fine'], 'name, email, the bot check and the fine print', f)
            mf.fill('#sg-link', 'not a link'); tap(mf, '.sg-send'); page.wait_for_timeout(250)
            m1 = mf.evaluate(SG_FORM)['msg']
            mf.fill('#sg-link', ''); tap(mf, '.sg-send'); page.wait_for_timeout(250)
            m2 = mf.evaluate(SG_FORM)['msg']
            ok('https://' in m1 and 'where it is sung' in m2 and not self.sent, 'a broken link and a missing place are caught before sending', (m1, m2))

            # Cancel. Beside a wide map, Next stays live: the way back is to the video the visitor left.
            moved = False
            if wide:
                moved = fr.evaluate("""() => { const b = document.querySelector('#next button');
                    if (!b || !b.getBoundingClientRect().width) return false; b.click(); return true; }""")
                page.wait_for_timeout(700)
            mf.fill('#sg-text', 'Half typed')
            tap(mf, '.sg-cancel'); page.wait_for_timeout(1000)
            a = fr.evaluate(ADD_SONG)
            ok(not a['map'] and here() == 'v-' + start and hashv() == h0 == '#v=' + start and not self.sent,
               'Cancel closes the map and goes back to the same video' + (', after Next' if moved else ''), (a, here(), hashv()))

            # Send.
            mf = ask()
            f = mf.evaluate(SG_FORM)
            ok(f['open'] and f['text'] == '' and f['msg'] == '', 'the form opens fresh again', f)
            link, text = 'https://www.youtube.com/watch?v=AbCdEfGhIjK', 'Women in Ziguinchor sing while they pound rice.'
            mf.fill('#sg-link', link); mf.fill('#sg-text', text); mf.fill('#sg-name', 'Ana')
            tap(mf, '.sg-send'); page.wait_for_timeout(1200)
            a = fr.evaluate(ADD_SONG)
            t = fr.evaluate("() => { const t = document.getElementById('toast'); return { on: t.classList.contains('on'), text: t.textContent }; }")
            body = self.sent[-1] if self.sent else {}
            ok(len(self.sent) == 1 and body.get('kind') == 'song' and body.get('tradition') == '' and body.get('find') == ''
               and body.get('link') == link and body.get('text') == text and body.get('name') == 'Ana' and body.get('token') == 'test-token',
               'Send posts a new song, with no tradition or find', body)
            ok(not a['map'] and here() == 'v-' + start and hashv() == h0 and t['on'] and t['text'] == 'Thanks. Bennett reads every suggestion.',
               'Send closes the map, goes back to the same video and says thanks', (a, here(), hashv(), t))
            ok(not mf.evaluate(SG_FORM)['open'], "the map's form is shut")

            # The header's Scroll button closes the map, and the form goes with it.
            mf = ask()
            tap(fr, '#o-view'); page.wait_for_timeout(800)
            a = fr.evaluate(ADD_SONG)
            ok(not a['map'] and not mf.evaluate(SG_FORM)['open'], 'the Scroll button closes the map and the form', a)
            tap(fr, '#o-view'); page.wait_for_timeout(800)
            ok(fr.evaluate(ADD_SONG)['map'] and not mf.evaluate(SG_FORM)['open'], 'the map opens again with no form left over')
            ok(len(self.sent) == 1, 'nothing else was sent', self.sent)
            ok(not errors, 'no page errors', errors)
        finally:
            self.sg_open = False
            if ctx:
                ctx.close()

    def narrow(self, browser, w, h, label, touch=False):
        """Below 980px there is no left column. The panel opens over the video."""
        print('%s: %dx%d' % (label, w, h))
        ok = self.ok
        slug = re.sub(r'[^a-z0-9]+', '-', label.lower()).strip('-')
        ctx, page, fr, errors = self.open(browser, w, h, touch=touch)
        m0 = fr.evaluate(MEASURE)
        self.say(fr)
        fr.click('#o-more'); page.wait_for_timeout(400)
        m1 = fr.evaluate(MEASURE)
        self.shot(page, slug + '-open')
        a = fr.evaluate(ADD_SONG)
        ok(not a['on'] and not a['head'] and not a['menu'], 'suggestions closed: no Add a song, in the header or the panel', a)
        ok(m1['open'] and not m1['inLine'], 'the panel opens over the video')
        ok(m1['video'] == m0['video'], 'opening it does not resize the video', (m0['video'], m1['video']))
        ok(m1['side'] is None, 'no side panel at this width')
        ok(all(re.match(r'^\d+$', p['cnt']) for p in m1['pills']), 'every pill ends in a count', [p['cnt'] for p in m1['pills']])
        ok(len(set(round(p['y']) for p in m1['pills'])) == 1, 'the channels stay on one row')
        if m1['view'][0] >= 480:
            fr.click('.pill[data-ch="hauling"]'); page.wait_for_timeout(300)
            m2 = fr.evaluate(MEASURE)
            ok(m2['cur'] is not None and not m2['cur']['clipped'] and bool(re.match(r'^Hauling\d+$', m2['curText'])), 'the header label reads Hauling and a count', m2['curText'])
        else:
            ok(m1['cur'] is None, 'no header label on a phone')
        ok(not errors, 'no script errors', errors)
        ctx.close()


def launch(p):
    tries = ({}, {'channel': 'chrome'}, {'executable_path': '/usr/bin/google-chrome'})
    for extra in tries:
        try:
            return p.chromium.launch(headless=True, args=['--no-sandbox'], **extra)
        except Exception:  # noqa: BLE001  (try the next browser)
            continue
    sys.exit('No browser found. Run: playwright install chromium')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--fonts', help='folder with the @fontsource packages (see the note at the top of this file)')
    ap.add_argument('--shots', help='folder to save screenshots in')
    ap.add_argument('--verbose', action='store_true', help='list every check, not only the failures')
    run = Run(ap.parse_args())
    video = 'v=yt-tBuf2x6ZX60'  # a wide video, so the left column is at its narrowest
    with sync_playwright() as p:
        browser = launch(p)
        run.wide(browser, 1512, 772, 'laptop', state=video)
        run.wide(browser, 1512, 772, 'laptop, tall video')
        run.tall_list(browser, 1512, 772, 'laptop')
        run.tall_list(browser, 1024, 700, 'small laptop')
        run.prev_next(browser, 1512, 772, 'laptop')
        run.share(browser, 1512, 772, 'laptop')
        run.share(browser, 390, 844, 'phone', touch=True)
        run.list_popup(browser, 1512, 772, 'laptop')
        run.list_popup(browser, 390, 844, 'phone', touch=True)
        run.about(browser, 1512, 772, 'laptop')
        run.about(browser, 390, 844, 'phone', touch=True)
        run.add_song(browser, 1190, 800, 'laptop at 1190px')
        run.add_song(browser, 900, 700, 'mid-width window')
        run.add_song(browser, 390, 844, 'phone', touch=True)
        run.wide(browser, 1000, 700, 'narrowest wide window', state=video)
        run.wide(browser, 1920, 1080, 'large monitor', state=video)
        run.wide(browser, 1512, 772, 'page by itself', framed=False, state=video)
        run.narrow(browser, 900, 700, 'mid-width window')
        run.narrow(browser, 390, 844, 'phone', touch=True)
        run.mapinfo(browser, 1512, 772, 'laptop')
        run.mapinfo(browser, 900, 700, 'mid-width window')
        run.mapinfo(browser, 390, 844, 'phone', touch=True)
        run.map_zoom(browser)
        run.map_touch(browser)
        run.nudge(browser, 1512, 772, 'laptop')
        run.nudge(browser, 900, 700, 'mid-width window')
        run.nudge(browser, 390, 844, 'phone', touch=True)
        run.order(browser)
        browser.close()
    print('%d checks passed, %d failed' % (run.passes, len(run.fails)))
    if run.args.shots:
        print('screenshots in ' + run.args.shots)
    return 1 if run.fails else 0


if __name__ == '__main__':
    sys.exit(main())
