#!/usr/bin/env python3
"""Check that theme/ is the theme the live site runs.

Other chats and Ghost Admin can upload a theme without touching this repo. Run this before
changing anything in theme/, and after any upload:

    python3 scripts/check_theme.py             # all checks
    python3 scripts/check_theme.py --offline   # only theme/ against ghost/theme-lock.json

What it checks:
  1. theme/ holds exactly the files ghost/theme-lock.json lists, each with the recorded
     sha256. The lock is written by scripts/import_theme.py from a zip that came out of Ghost.
  2. Every file under theme/assets/ equals what movingmusic.works serves for it, byte for
     byte. Ghost serves a theme's assets folder as it is, so a difference means the live
     theme is not this one. Each file is asked for with a one-time ?v= value. The site's
     cache keeps a file at its plain address for up to a year, so without that this check
     can read the theme that was live before the last upload (it did on Dec 21, 2026). The
     cache tells addresses apart by ?v= alone and ignores any other query string.
  3. Every theme stylesheet and script the live pages load is in theme/assets/.

The templates (.hbs) and package.json are not public, so only check 1 covers them. If check 2
fails, download the active theme from Ghost Admin and run scripts/import_theme.py on it
before doing anything else: the live site is the source of truth.

It reads public pages and files only. Nothing is written to Ghost. Exits 1 on any failure.
"""
import argparse
import concurrent.futures as cf
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
THEME = os.path.join(ROOT, 'theme')
LOCK = os.path.join(ROOT, 'ghost', 'theme-lock.json')
SITE = 'https://movingmusic.works'
PAGES = ['/', '/walk-along-talk-along/', '/tag/walking/', '/songbooks/', '/about/', '/albums/', '/chorus/', '/garlic/']
UA = 'moving-music-player check_theme.py'
FRESH = '%d' % time.time()  # a new value each run; see get()

count = 0
failures = 0


def check(ok, what):
    global count, failures
    count += 1
    if not ok:
        failures += 1
    print(('  ok    ' if ok else '  FAIL  ') + what)


def note(what):
    print('  note  ' + what)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def get(url):
    # A ?v= value the cache has not seen, so the answer comes from Ghost and not from a stored copy.
    url += ('&' if '?' in url else '?') + 'v=check' + FRESH
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept-Encoding': 'identity'})
    with urllib.request.urlopen(req, timeout=40) as resp:
        return resp.read()


def theme_files():
    out = {}
    for base, _dirs, names in os.walk(THEME):
        for n in names:
            full = os.path.join(base, n)
            rel = os.path.relpath(full, THEME).replace(os.sep, '/')
            with open(full, 'rb') as fh:
                out[rel] = fh.read()
    return out


def against_lock(files):
    print('theme/ against ghost/theme-lock.json')
    if not os.path.isfile(LOCK):
        check(False, 'ghost/theme-lock.json is missing: run scripts/import_theme.py on a zip from Ghost')
        return None
    with open(LOCK, encoding='utf-8') as fh:
        lock = json.load(fh)
    listed = lock.get('files', {})
    note('theme %s, package %s %s, out of Ghost on %s, zip sha256 %s' % (
        lock.get('theme'), lock.get('package', {}).get('name'), lock.get('package', {}).get('version'),
        lock.get('from_ghost'), str(lock.get('zip', {}).get('sha256'))[:16]))
    missing = sorted(set(listed) - set(files))
    extra = sorted(set(files) - set(listed))
    changed = sorted(r for r in files if r in listed and sha256(files[r]) != listed[r]['sha256'])
    check(not missing, 'every file in the lock is in theme/ (%d listed)%s' % (
        len(listed), '; missing: ' + ', '.join(missing[:8]) if missing else ''))
    check(not extra, 'theme/ holds no file the lock does not list%s' % (
        '; extra: ' + ', '.join(extra[:8]) if extra else ''))
    check(not changed, 'every file has the sha256 the lock records%s' % (
        '; changed: ' + ', '.join(changed[:8]) if changed else ''))
    check('package.json' in files and any(r.endswith('.hbs') for r in files),
          'theme/ has a package.json and templates')
    return lock


def against_live(files):
    print('\ntheme/assets/ against ' + SITE)
    assets = sorted(r for r in files if r.startswith('assets/'))

    def one(rel):
        url = SITE + '/' + urllib.parse.quote(rel)
        try:
            return rel, get(url), None
        except urllib.error.HTTPError as e:
            return rel, None, 'HTTP %d' % e.code
        except Exception as e:  # network trouble is a failure to check, reported as such
            return rel, None, type(e).__name__ + ': ' + str(e)[:80]

    different, unread = [], []
    with cf.ThreadPoolExecutor(max_workers=8) as pool:
        for rel, body, err in pool.map(one, assets):
            if err:
                unread.append('%s (%s)' % (rel, err))
            elif body != files[rel]:
                different.append('%s (repo %d bytes, live %d bytes)' % (rel, len(files[rel]), len(body)))
    check(bool(assets), 'theme/assets/ holds %d files' % len(assets))
    check(not unread, 'the live site serves every one of them%s' % (
        '; not served: ' + '; '.join(unread[:6]) if unread else ''))
    check(not different, 'each one equals the live file, byte for byte%s' % (
        '; different: ' + '; '.join(different[:6]) if different else ''))

    print('\nWhat the live pages load from the theme')
    loaded = set()
    for page in PAGES:
        try:
            html = get(SITE + page).decode('utf-8', 'replace')
        except Exception as e:
            check(False, '%s could not be read (%s)' % (page, type(e).__name__))
            continue
        for m in re.finditer(r'(?:href|src)="(?:%s)?/(assets/[^"?#]+)' % re.escape(SITE), html):
            loaded.add(urllib.parse.unquote(m.group(1)))
    absent = sorted(p for p in loaded if p not in files)
    check(bool(loaded) and not absent, '%d theme files are loaded by %d pages, all of them in theme/assets/%s' % (
        len(loaded), len(PAGES), '; not in the repo: ' + ', '.join(absent[:8]) if absent else ''))


def main():
    ap = argparse.ArgumentParser(description='Check that theme/ is the theme the live site runs.')
    ap.add_argument('--offline', action='store_true', help='skip the checks that read the live site')
    args = ap.parse_args()
    if not os.path.isdir(THEME):
        print('  FAIL  there is no theme/ folder')
        sys.exit(1)
    files = theme_files()
    against_lock(files)
    if not args.offline:
        against_live(files)
    print('\n%d checks. %s' % (count, '%d failed.' % failures if failures else 'All passed.'))
    sys.exit(1 if failures else 0)


if __name__ == '__main__':
    main()
