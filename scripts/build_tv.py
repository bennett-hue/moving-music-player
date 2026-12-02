#!/usr/bin/env python3
"""Build movingmusicTV (tv.html) from the Atlas data and Bennett's finds.

Sources (edit these, never tv.html):
    atlas-map.html          the Atlas: one object per tradition, videos in v[]
    tv/finds.json           Bennett's finds: videos saved from Instagram, Facebook,
                            TikTok, or YouTube that are not on the Atlas yet
    tv/youtube-meta.json    YouTube channel names and frame shapes (a cache)
    tv/land.png             the land shape for the small maps, written by scripts/build_basemap.py
    tv/template.html        the TV page: markup, style, and script

Outputs:
    tv.html                 self-contained page, served by the worker at /tv.html
    ghost/atlas.card.html   body of the HTML card on the Ghost page /atlas/
    ghost/tv.card.html      body of the HTML card on the Ghost page /tv/, which forwards to /atlas/

Usage:
    python3 scripts/build_tv.py                    # validate, then build
    python3 scripts/build_tv.py --check            # validate only
    python3 scripts/build_tv.py --refresh-youtube  # re-check every YouTube video first (needs network)
"""
import base64
import datetime
import hashlib
import html
import json
import math
import os
import re
import struct
import sys
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_atlas_pages as atlas  # noqa: E402  (shares the Atlas loader and labels)

ROOT = atlas.ROOT
TV_DIR = os.path.join(ROOT, 'tv')
FINDS = os.path.join(TV_DIR, 'finds.json')
YT_META = os.path.join(TV_DIR, 'youtube-meta.json')
TEMPLATE = os.path.join(TV_DIR, 'template.html')
LAND_PNG = os.path.join(TV_DIR, 'land.png')
OUT_PAGE = os.path.join(ROOT, 'tv.html')
OUT_CARD = os.path.join(ROOT, 'ghost', 'tv.card.html')
OUT_ATLAS_CARD = os.path.join(ROOT, 'ghost', 'atlas.card.html')

SITE = 'https://movingmusic.works'
# The Ghost Atlas page loads the Scroll from the Cloudflare Pages project movingmusic-atlas
# (Nov 28, 2026). scripts/build_pages.py builds what goes there.
TV_PAGES_URL = 'https://movingmusic-atlas.pages.dev/tv'
TV_LIVE_URL = 'https://mmp-sync.bennett-727.workers.dev/tv-finds.json'  # finds plus the Send button inbox
# Share links (Bennett, Dec 2, 2026: "all share links should go to the actual post/page/reel/content
# on the site"). Each video has a share page with its own title and picture at this address, served
# by pages/_worker.js on the Pages project; it sends people on to movingmusic.works/atlas/#v=<id>.
# Empty means the Scroll shares movingmusic.works/atlas/#v=<id> links instead.
SHARE_URL = 'https://atlas.movingmusic.works/v/'
HOME = (44.43, -69.01)  # Belfast, Maine: the journey starts here
LINE_MAX = 280  # Bennett's line under a video; LINE_MAX in worker/tv.js matches

# Short labels for the channel buttons, in the Atlas order.
CHIP = {
    'hauling': 'Hauling', 'rowing': 'Rowing', 'pounding': 'Pounding', 'carrying': 'Carrying',
    'walking': 'Walking', 'solo-pacing': 'Solo pacing', 'signaling': 'Signaling',
    'animal-directed': 'Animal calls', 'communal-work-party': 'Work parties', 'devotional': 'Devotional',
}
# What a video shows: the name and color come from the Atlas, so the Scroll and the lists agree.
SHOWS = {k: [atlas.DELIVERY_LABEL[k], atlas.DELIVERY_COLOR[k]] for k in ('at-work', 'shared', 'concert')}
SHOWS_ORDER = {'at-work': 0, 'shared': 1, 'concert': 2, '': 3}
PLATFORMS = ('instagram', 'facebook', 'tiktok', 'youtube', 'file')
NO_CREDIT = {'release', 'n/a', ''}

# Countries by continent, for the Scroll's order: it tries not to show one country, or one
# continent, twice in a row. A bar adds another spelling of the same country. A place name
# is matched by its last part ("Mwanza, Tanzania"), so states and provinces are listed too.
# "Georgia" is the country. The page reads this list as TV.lands.
LANDS = {
    'Africa': '''Algeria; Angola; Benin; Botswana; Burkina Faso; Burundi; Cabo Verde|Cape Verde; Cameroon;
        Central African Republic; Chad; Comoros; Republic of the Congo|Congo|Congo-Brazzaville;
        Democratic Republic of the Congo|DR Congo|DRC|Congo-Kinshasa; Côte d'Ivoire|Cote d'Ivoire|Ivory Coast;
        Djibouti; Egypt; Equatorial Guinea; Eritrea; Eswatini|Swaziland; Ethiopia; Gabon; Gambia|The Gambia;
        Ghana; Guinea; Guinea-Bissau; Kenya; Lesotho; Liberia; Libya; Madagascar; Malawi; Mali; Mauritania;
        Mauritius; Morocco; Mozambique; Namibia; Niger; Nigeria; Réunion|Reunion; Rwanda;
        São Tomé and Príncipe|Sao Tome and Principe; Senegal; Seychelles; Sierra Leone; Somalia; Somaliland;
        South Africa; South Sudan; Sudan; Tanzania|Zanzibar; Togo; Tunisia; Uganda; Western Sahara; Zambia;
        Zimbabwe''',
    'Asia': '''Afghanistan; Armenia; Azerbaijan; Bahrain; Bangladesh; Bhutan; Brunei; Cambodia; China;
        Georgia; Hong Kong; India; Indonesia; Iran; Iraq; Israel; Japan; Jordan; Kazakhstan; Kuwait;
        Kyrgyzstan; Laos; Lebanon; Malaysia; Maldives; Mongolia; Myanmar|Burma; Nepal; North Korea; Oman;
        Pakistan; Palestine; Philippines|The Philippines; Qatar; Saudi Arabia; Singapore;
        South Korea|Korea; Sri Lanka; Syria; Taiwan; Tajikistan; Thailand; Tibet; Timor-Leste|East Timor;
        Turkey|Türkiye|Turkiye; Turkmenistan; United Arab Emirates|UAE; Uzbekistan; Vietnam|Viet Nam;
        Yemen''',
    'Europe': '''Albania; Andorra; Austria; Belarus; Belgium; Bosnia and Herzegovina|Bosnia; Bulgaria;
        Croatia; Cyprus; Czechia|Czech Republic; Denmark; England; Estonia; Faroe Islands; Finland; France|Corsica;
        Germany; Greece; Hungary; Iceland; Ireland; Isle of Man; Italy; Kosovo; Latvia; Liechtenstein; Lithuania;
        Luxembourg; Malta; Moldova; Monaco; Montenegro; Netherlands|The Netherlands|Holland;
        North Macedonia|Macedonia; Northern Ireland; Norway; Poland; Portugal; Romania; Russia; San Marino;
        Scotland; Serbia; Slovakia; Slovenia; Spain; Sweden; Switzerland; Ukraine;
        United Kingdom|UK|Great Britain|Britain; Wales''',
    'North America': '''Antigua and Barbuda; Bahamas|The Bahamas; Barbados; Belize; Bermuda;
        Canada|Alberta|British Columbia|Manitoba|New Brunswick|Newfoundland and Labrador|Newfoundland|Labrador|Northwest Territories|Nova Scotia|Nunavut|Ontario|Prince Edward Island|Quebec|Québec|Saskatchewan|Yukon;
        Costa Rica; Cuba; Dominica; Dominican Republic; El Salvador; Greenland; Grenada; Guadeloupe; Guatemala;
        Haiti; Honduras; Jamaica; Martinique; Mexico|México; Nicaragua; Panama; Puerto Rico;
        St. Kitts and Nevis|Saint Kitts and Nevis; St. Lucia|Saint Lucia;
        St. Vincent and the Grenadines|Saint Vincent and the Grenadines; Trinidad and Tobago;
        United States|USA|US|U.S.|U.S.A.|United States of America|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|District of Columbia|Washington DC|Florida|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming;
        Diné (Navajo Nation)|Navajo Nation; Ahousaht (Nuu-chah-nulth); Huu-ay-aht (Nuu-chah-nulth); Mowachaht/Muchalaht (Nuu-chah-nulth); Haida; Garifuna''',
    'South America': '''Argentina; Bolivia; Brazil|Brasil; Chile; Colombia; Ecuador; French Guiana; Guyana;
        Paraguay; Peru|Perú; Suriname; Uruguay; Venezuela''',
    'Oceania': '''American Samoa; Australia; Cook Islands; Fiji; French Polynesia|Tahiti; Guam; Hawai'i|Hawaii; Kiribati;
        Marshall Islands; Micronesia; Nauru; New Caledonia;
        New Zealand|Aotearoa|Aotearoa New Zealand|Aotearoa (New Zealand); Palau; Papua New Guinea;
        Rapa Nui|Easter Island; Samoa; Solomon Islands; Tonga; Tuvalu; Vanuatu''',
}


# ---------- parsing ----------

def parse_video(url):
    """Return {p, k, st, o} for a playable URL, or None. p is the platform code."""
    u = (url or '').strip()
    m = re.search(r'(?:youtube(?:-nocookie)?\.com/(?:watch\?(?:[^#]*?&)?v=|embed/|shorts/|live/)|youtu\.be/)([\w-]{11})', u)
    if m:
        st = re.search(r'[?&#](?:t|start)=(\d+)', u)
        return {'p': 'yt', 'k': m.group(1), 'st': int(st.group(1)) if st else 0,
                'o': 'v' if '/shorts/' in u else 'h'}
    m = re.search(r'instagram\.com/(?:[\w.]+/)?(reels?|p|tv)/([\w-]+)', u)
    if m:
        kind = 'reel' if m.group(1).startswith('reel') else m.group(1)
        return {'p': 'ig', 'k': kind + '/' + m.group(2), 'st': 0, 'o': 'v'}
    m = re.search(r'tiktok\.com/(?:@[\w.-]+/video/|player/v1/|embed/v2/)(\d+)', u)
    if m:
        return {'p': 'tt', 'k': m.group(1), 'st': 0, 'o': 'v'}
    if re.search(r'(?:^|//|\.)(?:facebook\.com|fb\.watch)/', u):
        return {'p': 'fb', 'k': u, 'st': 0, 'o': 'v' if '/reel/' in u else 'h'}
    if re.search(r'\.(?:mp4|webm|m4v)(?:\?|$)', u, re.I):
        return {'p': 'file', 'k': u, 'st': 0, 'o': 'h'}
    return None


# Atlas videos the Scroll cannot play in place get a card with a button that opens them
# where they live (Bennett, Nov 29, 2026: every Atlas video belongs in the Scroll).
# A YouTube playlist, such as an album, plays in place from its first track.
OPENS_ELSEWHERE = {
    # Facebook refuses to embed it: the content belongs to someone else. Checked 2026-11-12.
    'fb-1393022591134185',
}
# What a card calls the site a recording plays on, by host.
SITES = {
    'tobarandualchais.co.uk': 'Tobar an Dualchais',
    'laul.setomaa.ee': 'Seto singing heritage',
    'facebook.com': 'Facebook',
}


def site_name(url):
    host = (urllib.parse.urlsplit(url).hostname or '').lower()
    host = re.sub(r'^(?:www|m)\.', '', host)
    return SITES.get(host, host)


def atlas_video(url):
    """An Atlas video as the Scroll shows it: parse_video() for what plays in place, ytl for
    a YouTube playlist, and link for a recording that opens on its own site."""
    pv = parse_video(url)
    if pv and item_id(pv) not in OPENS_ELSEWHERE:
        return pv
    u = (url or '').strip()
    if not re.match(r'^https://', u):
        return None
    m = re.search(r'youtube\.com/playlist\?(?:[^#]*&)?list=([\w-]+)', u)
    if m and not pv:
        return {'p': 'ytl', 'k': m.group(1), 'st': 0, 'o': 'h'}
    return {'p': 'link', 'k': u, 'st': 0, 'o': 'h', 'id': item_id(pv) if pv else None}


def canonical(url, pv):
    """One URL per video, the same as canonical() in worker/tv.js: share-tracking
    parameters (igsh, si, mibextid, utm_*) go, so a video sent twice gets one id."""
    if pv['p'] == 'yt':
        v = pv['o'] == 'v'
        out = ('https://www.youtube.com/shorts/' if v else 'https://www.youtube.com/watch?v=') + pv['k']
        return out + ((('?t=' if v else '&t=') + str(pv['st'])) if pv['st'] else '')
    if pv['p'] == 'ig':
        return 'https://www.instagram.com/' + pv['k'] + '/'
    if pv['p'] == 'tt':
        return re.split(r'[?#]', url)[0]
    if pv['p'] == 'fb':
        parts = urllib.parse.urlsplit(url)
        # Share links resolve to m.facebook.com; the embed plays www links.
        host = parts.netloc
        if parts.hostname and re.search(r'(?:^|\.)facebook\.com$', parts.hostname):
            host = 'www.facebook.com'
        reel = re.search(r'/reel/(\d+)', parts.path)
        if reel:
            return 'https://www.facebook.com/reel/' + reel.group(1) + '/'
        # Keep only the parameters that name a video or post; the rest is share tracking.
        keep = [(k, v) for k, v in urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
                if re.match(r'^(v|story_fbid|id|fbid|set|type)$', k)]
        return urllib.parse.urlunsplit((parts.scheme, host, parts.path, urllib.parse.urlencode(keep), ''))
    return url


def item_id(pv):
    if pv.get('id'):
        return pv['id']
    if pv['p'] == 'ytl':
        return 'ytl-' + pv['k']
    if pv['p'] == 'link':
        return 'link-' + hashlib.sha1(pv['k'].encode()).hexdigest()[:10]
    if pv['p'] == 'yt':
        return 'yt-' + pv['k'] + ('-' + str(pv['st']) if pv['st'] else '')
    if pv['p'] == 'ig':
        return 'ig-' + pv['k'].split('/')[1]
    if pv['p'] == 'tt':
        return 'tt-' + pv['k']
    if pv['p'] == 'fb':
        nums = re.findall(r'\d{9,}', pv['k'])
        return 'fb-' + (nums[-1] if nums else hashlib.sha1(pv['k'].encode()).hexdigest()[:10])
    return 'file-' + hashlib.sha1(pv['k'].encode()).hexdigest()[:10]


def credit(name):
    name = (name or '').strip()
    name = re.sub(r'\s+-\s+Topic$', '', name).strip()
    return '' if name.lower() in NO_CREDIT else name


def has_dash(s):
    return '—' in s or '--' in s


# ---------- projection (same constants and formula as atlas-map.html) ----------

def projection_constants(src):
    nums = {}
    for name in ('IMGW', 'IMGH', 'AX', 'BX', 'AY', 'BY', 'LAM0'):
        m = re.search(r'\b%s\s*=\s*(-?[\d.]+)' % name, src)
        if not m:
            raise SystemExit('atlas-map.html: projection constant %s not found' % name)
        nums[name] = float(m.group(1))
    return nums


def make_project(P):
    def project(lat, lon):
        lon2 = ((lon - P['LAM0'] + 180) % 360) - 180
        lam = math.radians(lon2)
        phi = math.radians(lat)
        a = abs(phi)
        y = phi * (1 + a * a * (0.112579 + a * (-0.107505 + a * 0.0273759)))
        x = math.log(1 + 0.11679 * abs(lam)) / 0.31255
        if a <= 1.36258:
            x *= 1.22172 + math.sqrt(max(0.0, 2.115292 - y * y))
        else:
            t = 4.5848 + abs(y)
            x *= math.sqrt(abs(38.4304449 - t * t))
        if lam < 0:
            x = -x
        return P['AX'] * x + P['BX'], P['AY'] * y + P['BY']  # image px from the left, from the top
    return project


def land_picture(P):
    """tv/land.png as a data URI: the land shape the small maps tint and draw."""
    try:
        png = open(LAND_PNG, 'rb').read()
    except OSError:
        raise SystemExit('tv/land.png not found: run scripts/build_basemap.py')
    if png[:8] != b'\x89PNG\r\n\x1a\n' or png[12:16] != b'IHDR':
        raise SystemExit('tv/land.png is not a PNG: run scripts/build_basemap.py')
    w, h = struct.unpack('>II', png[16:24])
    if abs(w * P['IMGH'] - h * P['IMGW']) > P['IMGW']:
        raise SystemExit('tv/land.png is %dx%d, not the shape of the %dx%d base map' % (w, h, P['IMGW'], P['IMGH']))
    return 'data:image/png;base64,' + base64.b64encode(png).decode(), (w, h)


def outline(P, project, step=1.0):
    """The edge of the world in image px, clockwise from the north pole, one point every `step` degrees."""
    e = 1e-6
    lats = [90 - i * step for i in range(int(round(180 / step)) + 1)]
    right = [project(lat, P['LAM0'] + 180 - e) for lat in lats]
    left = [project(lat, P['LAM0'] - 180 + e) for lat in reversed(lats)]
    return [[round(x, 1), round(y, 1)] for x, y in right + left]


def plain(name):
    """A place name as the page compares it: lower case, straight apostrophes. plain() in tv/template.html matches."""
    return re.sub('[\u2018\u2019\u02bb`]', "'", name or '').strip().lower()


def lands():
    """LANDS as the page reads it: for each continent, a list of 'Country|other spelling|...'."""
    out, seen = {}, {}
    for continent, text in LANDS.items():
        rows = ['|'.join(n.strip() for n in row.split('|')) for row in text.split(';') if row.strip()]
        for row in rows:
            for name in row.split('|'):
                if plain(name) in seen:
                    raise SystemExit('LANDS lists %r twice: under %s and %s' % (name, seen[plain(name)], continent))
                seen[plain(name)] = continent
        out[continent] = rows
    return out


def land_of(place, table):
    """The country a place name ends with, the way landOf() in tv/template.html finds it. None if unknown."""
    end = plain((place or '').split(',')[-1])
    names = {plain(n): row.split('|')[0] for rows in table.values() for row in rows for n in row.split('|')}
    if end in names:
        return names[end]
    fits = [n for n in names if end.endswith(' ' + n)]
    return names[max(fits, key=len)] if fits else None


def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


# ---------- data ----------

def load_json(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def validate_finds(finds, slugs):
    problems = []
    seen = set()
    for f in finds:
        fid = f.get('id', '?')
        for k in ('id', 'platform', 'url', 'label', 'place', 'la', 'lo', 'tradition', 'uses', 'shows', 'orient', 'added'):
            if k not in f:
                problems.append('%s: missing field %s' % (fid, k))
        if fid in seen:
            problems.append('%s: duplicate id' % fid)
        seen.add(fid)
        if f.get('platform') not in PLATFORMS:
            problems.append('%s: platform must be one of %s' % (fid, ', '.join(PLATFORMS)))
        pv = parse_video(f.get('url', ''))
        if not pv:
            problems.append('%s: cannot play this URL: %s' % (fid, f.get('url')))
        elif item_id(pv) != fid:
            problems.append('%s: id should be %s (from the URL)' % (fid, item_id(pv)))
        if f.get('tradition') and f['tradition'] not in slugs:
            problems.append('%s: no Atlas tradition with slug %s' % (fid, f['tradition']))
        for u in f.get('uses', []):
            if u not in atlas.USE_LABEL_D:
                problems.append('%s: unknown use %s' % (fid, u))
        if f.get('shows', '') not in SHOWS_ORDER:
            problems.append('%s: shows must be at-work, shared, concert, or empty' % fid)
        if f.get('orient') not in ('v', 'h'):
            problems.append('%s: orient must be v or h' % fid)
        la, lo = f.get('la'), f.get('lo')
        if (la is None) != (lo is None):
            problems.append('%s: give both la and lo, or neither' % fid)
        elif la is not None and not (-90 <= la <= 90 and -180 <= lo <= 180):
            problems.append('%s: coordinates out of range' % fid)
        if not re.match(r'^\d{4}-\d{2}-\d{2}$', f.get('added', '')):
            problems.append('%s: added must be YYYY-MM-DD' % fid)
        for k in ('label', 'place', 'note', 'by', 'ok'):
            if has_dash(str(f.get(k, ''))):
                problems.append('%s: em dash or double hyphen in %s' % (fid, k))
        if len(str(f.get('note', ''))) > LINE_MAX:
            problems.append('%s: note is over %d characters' % (fid, LINE_MAX))
        if f.get('noted') and not re.match(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$', str(f['noted'])):
            problems.append('%s: noted must be YYYY-MM-DDTHH:MM:SSZ' % fid)
    return problems


def clean_label(t):
    """Atlas labels say where a video opens. In the Scroll a video plays in place, or its card
    says where it plays."""
    return re.sub(r'\s*\((?:(?:Facebook|Instagram|TikTok) video, )?opens elsewhere\)', '', t).strip()


def slim_find(f):
    """The fields the page needs; check, from, and the rest stay in the repo."""
    keep = ('id', 'platform', 'url', 'by', 'label', 'place', 'la', 'lo', 'tradition', 'uses', 'shows',
            'orient', 'added', 'note', 'wh')
    return {k: f[k] for k in keep if k in f and f[k] not in ('', None, [])}


def build_data(entries, finds, ytmeta, src, hide=()):
    """Atlas stops and videos, plus the finds as they are. The page merges the finds
    (and the live inbox) and works out the order, so the same code serves both."""
    P = projection_constants(src)
    project = make_project(P)
    hide = set(hide)
    stops, items, notes, seen = [], [], [], {}

    # Every Atlas tradition is a stop, so a find can join any of them.
    for e in entries:
        slug = atlas.slugify(e['n'])
        si = len(stops)
        x, y = project(e['la'], e['lo'])
        stops.append({'id': slug, 'n': e['n'], 'p': e['p'], 'g': html.unescape(e.get('g', '')), 'la': e['la'], 'lo': e['lo'],
                      'x': round(x, 1), 'y': round(y, 1), 's': e.get('s', ''), 'u': e['u'], 'atlas': 1,
                      # what its first video shows: the color of its dot, as on the Atlas map
                      'd': (e.get('d') or [''])[0]})
        for v in e['v']:
            pv = atlas_video(v['u'])
            if not pv:
                notes.append('%s: the Scroll cannot show this Atlas video (not an https link)' % v['u'])
                continue
            if item_id(pv) in hide:
                continue
            iid = item_id(pv)
            if iid in seen:
                notes.append('video %s is on two traditions (%s, %s); TV shows it once' % (
                    iid, stops[seen[iid]['s']]['id'], slug))
                continue
            by, ar, extra = '', '16:9', {}
            if pv['p'] in ('yt', 'ytl'):
                meta = ytmeta.get(pv['k'])
                if not meta:
                    notes.append('%s: not in tv/youtube-meta.json; run --refresh-youtube' % iid)
                else:
                    by = credit(meta[0])
                    ar = '4:3' if meta[2] and meta[1] and meta[2] / meta[1] > 0.66 else '16:9'
                    if pv['p'] == 'ytl' and len(meta) > 3 and meta[3]:
                        extra['th'] = meta[3]  # the first track's picture, for the card
            elif pv['p'] == 'link':
                extra['site'] = site_name(v['u'])
                m = re.search(r'facebook\.com/([^/?#]+)/', v['u'])
                by = m.group(1) if m and m.group(1) not in ('watch', 'reel', 'share', 'plugins') else ''
            elif pv['p'] == 'fb':
                m = re.search(r'facebook\.com/([^/?#]+)/', v['u'])
                by = m.group(1) if m and m.group(1) not in ('watch', 'reel', 'share', 'plugins') else ''
            elif pv['p'] == 'file':
                by = re.sub(r'^www\.', '', urllib.parse.urlparse(v['u']).hostname or '')
            if pv['o'] == 'v':
                ar = '9:16'
            it = {'id': iid, 'p': pv['p'], 'k': pv['k'], 'u': v['u'], 't': clean_label(v['t']), 'by': by,
                  'st': pv['st'], 'ar': ar, 'sh': v.get('d', ''), 's': si, 'f': 0}
            it.update(extra)
            seen[iid] = it
            items.append(it)

    kept = []
    for f in finds:
        if f['id'] in hide:
            continue
        if f['id'] in seen:
            notes.append('%s is already on the Atlas (%s); the TV shows the Atlas copy' % (
                f['id'], stops[seen[f['id']]['s']]['id']))
            continue
        kept.append(slim_find(f))

    # Places the Scroll cannot give a country: it then cannot keep their country or continent apart.
    table = lands()
    lost = sorted({s['g'] for s in stops if not land_of(s['g'], table)} |
                  {f['place'] for f in kept if f.get('place') and not land_of(f['place'], table)
                   and not (f.get('tradition') and any(s['id'] == f['tradition'] for s in stops))})
    if lost:
        notes.append('no country in LANDS for: ' + '; '.join(lost))

    land, land_size = land_picture(P)
    data = {
        'built': datetime.date.today().isoformat(),
        'site': SITE,
        'share': SHARE_URL,
        'live': TV_LIVE_URL,
        'home': list(HOME),
        'proj': P,
        'uses': [[slug, CHIP[slug], label] for slug, label in atlas.USE_LABEL],
        'shows': SHOWS,
        'stops': stops,
        'items': items,
        'finds': kept,
        'hide': sorted(hide),
        'img': [P['IMGW'], P['IMGH']],
        'land': land,
        'lands': table,
        'outline': outline(P, project),
    }
    used = {it['s'] for it in items}
    stats = {'stops': len(used), 'items': len(items) + len(kept), 'finds': len(kept),
             'unplaced': sum(1 for f in kept if f.get('la') is None), 'land': '%dx%d' % land_size,
             'platforms': {p: sum(1 for it in items if it['p'] == p) for p in ('yt', 'ytl', 'ig', 'fb', 'tt', 'file', 'link')}}
    for f in kept:
        code = (parse_video(f['url']) or {}).get('p')
        if code:
            stats['platforms'][code] += 1
    return data, stats, notes


# ---------- outputs ----------

def build_page(data):
    tpl = open(TEMPLATE, encoding='utf-8').read()
    if '__TV_DATA__' not in tpl:
        raise SystemExit('tv/template.html: placeholder __TV_DATA__ not found')
    blob = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    blob = blob.replace('</', '<\\/')  # never close the script tag from inside the data
    return tpl.replace('__TV_DATA__', blob)


def build_card():
    """The Ghost page /atlas/: one HTML card. The mm theme puts page content on a paper card at most
    820px wide, which squeezed the TV into its phone layout. On this page the card loses its paper
    and width limit, the footer goes, and the TV fills the window between the site header and the
    player bar. The page then has nothing to scroll, so the header stays put."""
    return ('<style>\n'
            '  body:is(.page-tv,.page-atlas) .mm-pagewrap{padding:10px 0 0!important}\n'
            '  body:is(.page-tv,.page-atlas) .mm-pagewrap .mm-wrap{max-width:1460px;'
            'padding-left:max(10px,env(safe-area-inset-left,0px));padding-right:max(10px,env(safe-area-inset-right,0px))}\n'
            '  body:is(.page-tv,.page-atlas) .mm-page-island{max-width:none;padding:0;background:none;box-shadow:none}\n'
            '  body:is(.page-tv,.page-atlas) .gh-content.mm-prose > .tv-embed-wrap{margin:0}\n'
            '  body:is(.page-tv,.page-atlas) .mm-foot{display:none}\n'
            '  body:is(.page-tv,.page-atlas) .mm-pagehead,body:is(.page-tv,.page-atlas) .mm-band{display:none}\n'
            '  body:is(.page-tv,.page-atlas){padding-bottom:0!important}\n'
            '  body:is(.page-tv,.page-atlas) .site{min-height:0!important}\n'
            '  #tv-iframe{display:block;width:100%;height:calc(100vh - 190px);height:calc(100svh - 190px);'
            'min-height:360px;border:0;border-radius:6px;background:#1b1814}\n'
            '  @media (max-width:700px){body:is(.page-tv,.page-atlas) .mm-pagewrap .mm-wrap{padding-left:0;padding-right:0}'
            '#tv-iframe{border-radius:0}}\n'
            # Wide windows: the TV covers the window down to the player bar, and the site header is
            # laid over the TV's left column, whose width the TV reports (--tv-left).
            '  body.tv-wide #tv-iframe{position:fixed;top:0;left:0;width:100vw;border-radius:0;z-index:10}\n'
            # The site's player bar stays out of the way on this page until it is asked for: the Scroll's
            # Browse panel has a Music player button, and Play in bar opens it.
            '  body:is(.page-tv,.page-atlas):not(.mm-bar-open) .mmp-bar{transform:translateY(120%)!important;visibility:hidden}\n'
            # Phones: the Scroll covers the screen down to the player bar, and the site header steps aside.
            # The Scroll's Browse panel carries the site's links.
            '  body.tv-full #tv-iframe{position:fixed;top:0;left:0;width:100vw;border-radius:0;z-index:10}\n'
            '  body.tv-full .mm-head{display:none}\n'
            '  body.tv-full{background:#0f0d0b}\n'
            '  body.tv-wide .mm-head{position:fixed;top:0;left:0;width:var(--tv-left,340px);z-index:11;'
            'margin:0;padding:10px 16px 0;background:none;border:0;box-shadow:none;box-sizing:border-box}\n'
            '  body.tv-wide .mm-head-inner{display:flex!important;flex-wrap:wrap;align-items:center;gap:5px 12px;'
            'max-width:none;margin:0;padding:0}\n'
            '  body.tv-wide .mm-brand{flex:1 1 100%;gap:1px}\n'
            '  body.tv-wide .mm-lockup{gap:8px}\n'
            '  body.tv-wide .mm-lockup .l1{font-size:16px;letter-spacing:.12em}\n'
            '  body.tv-wide .mm-lockup .l2{font-size:14.5px}\n'
            '  body.tv-wide .mm-strap{font-size:12.5px;gap:0 6px}\n'
            '  body.tv-wide .mm-nav{flex:0 1 auto;margin:0;gap:3px 12px;justify-content:flex-start}\n'
            '  body.tv-wide .mm-head-inner .mm-nav{margin-top:0}\n'
            '  body.tv-wide .mm-nav a.menu{font-size:12px}\n'
            '  body.tv-wide .mm-login,body.tv-wide .mm-sub{padding:3px 9px;font-size:12px;border-width:1px}\n'
            '</style>\n'
            '<div class="tv-embed-wrap">\n'
            '  <iframe id="tv-iframe" data-src="__TV_URL__" title="Worksong Atlas"'
            ' allow="autoplay; fullscreen; encrypted-media; picture-in-picture; clipboard-write; web-share"'
            ' allowfullscreen></iframe>\n'
            '</div>\n'
            '<script data-mark="tv-iframe-forward">(function(){var i=document.getElementById("tv-iframe");if(!i)return;'
            'var s=i.getAttribute("data-src");if(location.hash){var sep=s.indexOf("?")>-1?"&":"?";'
            's+=sep+"state="+encodeURIComponent(location.hash.substring(1));}i.setAttribute("src",s);})();</script>\n'
            # Fit the TV between the header and the player bar, at any header height. The page loses
            # its footer and the padding it keeps for the bar, so it is no taller than the window and
            # has nothing to scroll.
            '<script data-mark="tv-iframe-fit">(function(){var i=document.getElementById("tv-iframe");if(!i)return;'
            'var raf=0,B=document.body,H=document.querySelector(".mm-head");'
            'function wide(){return B.classList.contains("tv-wide")||B.classList.contains("tv-full");}'
            'function fit(){raf=0;var top=wide()?0:i.getBoundingClientRect().top+(window.scrollY||0);'
            'var bar=B.classList.contains("mm-bar-open")?document.querySelector(".mmp-bar.is-visible"):null;var b=(bar?bar.getBoundingClientRect().height:0)+(wide()?0:10);'
            'i.style.height=Math.max(360,Math.floor(window.innerHeight-top-b))+"px";head();}'
            'function head(){try{i.contentWindow.postMessage({source:"mmtv-host",action:"head",'
            'h:B.classList.contains("tv-wide")&&H?Math.ceil(H.getBoundingClientRect().height):0},"*");}catch(e){}}'
            'function bar(open){B.classList.toggle("mm-bar-open",open);fit();'
            'try{i.contentWindow.postMessage({source:"mmtv-host",action:"bar",open:open},"*");}catch(e){}}'
            'addEventListener("message",function(ev){var d=ev.data;if(ev.source!==i.contentWindow||!d)return;'
            'if(d.source==="mmtv"&&d.action==="bar"){bar(!B.classList.contains("mm-bar-open"));return;}'
            'if(d.source==="mmp-atlas"&&d.action==="play"){bar(true);return;}'
            # The address follows what the Scroll shows (Dec 2, 2026), so the browser's own Share and a
            # copied address open the same video or pin. It leaves Ghost's Portal (#/portal/...) alone.
            'if(d.source==="mmtv"&&d.action==="where"){var h=String(d.hash||"");'
            'if(/^#\\/portal/.test(location.hash))return;'
            'if(/^(v=[A-Za-z0-9_-]{4,64}|(tradition=[a-z0-9-]{1,160}&)?view=map)$/.test(h)&&location.hash!=="#"+h){'
            'try{history.replaceState(history.state,"",location.pathname+location.search+"#"+h);}catch(e){}}return;}'
            'if(d.source!=="mmtv"||d.action!=="layout")return;'
            'var l=Math.max(0,Math.min(4000,Math.round(+d.left||0)));'
            'B.classList.toggle("tv-wide",l>0&&!!H);B.classList.toggle("tv-full",!!d.full);B.style.setProperty("--tv-left",l+"px");fit();});'
            'if(window.ResizeObserver&&H)new ResizeObserver(head).observe(H);'
            'function soon(){if(!raf)raf=requestAnimationFrame(fit);}'
            'fit();addEventListener("resize",soon);addEventListener("orientationchange",soon);'
            'setTimeout(soon,600);setTimeout(soon,2000);'
            'if(window.MutationObserver)new MutationObserver(soon).observe(document.body,{childList:true});})();</script>'
            ).replace('__TV_URL__', TV_PAGES_URL)


def build_forward_card():
    """The Ghost page /tv/, the Scroll's old address: it sends the visitor on to /atlas/ with the same link."""
    return ('<script data-mark="tv-forward">location.replace("/atlas/"+location.hash);</script>\n'
            '<p><a href="/atlas/">The Worksong Atlas has moved here.</a></p>')


def refresh_youtube(entries, meta):
    """Ask YouTube's oEmbed endpoint about every Atlas video: 200 playable, 401 embedding off, 404 gone."""
    ids = []
    for e in entries:
        for v in e['v']:
            pv = atlas_video(v['u'])
            if pv and pv['p'] in ('yt', 'ytl') and pv['k'] not in ids:
                ids.append(pv['k'])
    bad = []
    for n, vid in enumerate(ids, 1):
        # An 11-character id is a video; a longer one is a playlist, such as an album.
        page = ('https://www.youtube.com/watch?v=' if len(vid) == 11 else 'https://www.youtube.com/playlist?list=') + vid
        url = 'https://www.youtube.com/oembed?format=json&url=' + urllib.parse.quote(page, safe='')
        try:
            with urllib.request.urlopen(url, timeout=15) as r:
                j = json.load(r)
                row = [j.get('author_name', ''), j.get('width'), j.get('height')]
                th = re.search(r'/vi/([\w-]{11})/', j.get('thumbnail_url', ''))
                if len(vid) != 11 and th:
                    row.append(th.group(1))
                meta['videos'][vid] = row
        except urllib.error.HTTPError as err:
            bad.append((vid, err.code))
        except Exception as err:  # network trouble: keep the cached entry
            bad.append((vid, str(err)[:60]))
        if n % 25 == 0:
            print('  checked %d of %d' % (n, len(ids)))
    meta['_checked'] = datetime.date.today().isoformat()
    with open(YT_META, 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
        f.write('\n')
    for vid, code in bad:
        print('  YouTube %s: %s (401 = embedding off, 404 = gone or private)' % (vid, code))
    return bad


def main():
    src = open(atlas.MAP, encoding='utf-8').read()
    entries = atlas.load_entries()
    finds_doc = load_json(FINDS)
    meta = load_json(YT_META)
    if '--refresh-youtube' in sys.argv:
        refresh_youtube(entries, meta)
    slugs = {atlas.slugify(e['n']) for e in entries}
    problems = validate_finds(finds_doc.get('finds', []), slugs)
    if problems:
        print('Problems in tv/finds.json (%d):' % len(problems))
        for p in problems:
            print('  -', p)
        sys.exit(1)
    hidden = [h['id'] for h in finds_doc.get('hide', [])]
    data, stats, notes = build_data(entries, finds_doc['finds'], meta.get('videos', {}), src, hidden)
    if hidden:
        print('  hidden on the TV: ' + ', '.join(hidden))
    for n in notes:
        print('  note:', n)
    print('TV: %(items)d videos (%(finds)d finds, %(unplaced)d without a place), Atlas videos at %(stops)d '
          'traditions, land shape %(land)s px' % stats)
    print('    by platform: ' + ', '.join('%s %d' % kv for kv in stats['platforms'].items()))
    if '--check' in sys.argv:
        return
    page = build_page(data)
    with open(OUT_PAGE, 'w', encoding='utf-8') as f:
        f.write(page)
    with open(OUT_ATLAS_CARD, 'w', encoding='utf-8') as f:
        f.write(build_card() + '\n')
    with open(OUT_CARD, 'w', encoding='utf-8') as f:
        f.write(build_forward_card() + '\n')
    print('wrote tv.html (%d bytes), ghost/atlas.card.html and ghost/tv.card.html' % len(page.encode('utf-8')))


if __name__ == '__main__':
    main()
