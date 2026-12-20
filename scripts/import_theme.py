#!/usr/bin/env python3
"""Copy a Ghost theme zip into theme/ and record what it held.

The theme on movingmusic.works is uploaded to Ghost as a zip. This puts one such zip into the
repo, byte for byte, so the theme has a home that changes go through:

    python3 scripts/import_theme.py ~/Downloads/movingmusic-2026-11-09-inner.zip

Get the zip from Ghost Admin: Settings, Design & branding, Change theme, the three dots beside
the active theme, Download. The name of the zip is the theme's name in Ghost.

What it does:
  1. Reads the zip without unpacking anything outside theme/. It refuses a zip with absolute
     paths, ".." in a path, or links.
  2. Replaces everything in theme/ with the zip's files.
  3. Writes ghost/theme-lock.json: the theme's name, the zip's size and sha256, and the size
     and sha256 of every file. scripts/check_theme.py reads it.
  4. Looks through the text files for anything that should not sit in a public repo (keys,
     tokens, passwords) and lists what it finds. With --strict it stops before writing when
     it finds any.

It writes nothing to Ghost and needs no network.
"""
import argparse
import datetime
import hashlib
import json
import os
import re
import shutil
import stat
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
THEME = os.path.join(ROOT, 'theme')
LOCK = os.path.join(ROOT, 'ghost', 'theme-lock.json')
TEXT = ('.hbs', '.css', '.js', '.json', '.md', '.txt', '.yaml', '.yml', '.svg', '.html', '')
MAX_FILE = 20 * 1024 * 1024

# The site's Content API key is printed in every page's head. It only reads public content.
PUBLIC = {'4bb24d5f52e1f7397cb4fe24a5'}
SECRETS = [
    ('Ghost Admin API key', re.compile(r'\b[0-9a-f]{24}:[0-9a-f]{64}\b')),
    ('Stripe secret key', re.compile(r'\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}\b')),
    ('Stripe webhook secret', re.compile(r'\bwhsec_[0-9A-Za-z]{16,}\b')),
    ('GitHub token', re.compile(r'\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{30,}\b|\bgithub_pat_[0-9A-Za-z_]{30,}\b')),
    ('AWS access key', re.compile(r'\bAKIA[0-9A-Z]{16}\b')),
    ('Google API key', re.compile(r'\bAIza[0-9A-Za-z_\-]{35}\b')),
    ('Slack token', re.compile(r'\bxox[abprs]-[0-9A-Za-z\-]{10,}\b')),
    ('private key block', re.compile(r'-----BEGIN [A-Z ]*PRIVATE KEY-----')),
    ('bearer token', re.compile(r'\bBearer\s+[0-9A-Za-z_\-\.=]{20,}')),
    ('password or secret set in code', re.compile(
        r'(?i)\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\b["\']?\s*[:=]\s*["\'][^"\'\s]{8,}["\']')),
]


def fail(msg):
    print('import_theme: ' + msg, file=sys.stderr)
    sys.exit(1)


def read_zip(path):
    """Return (files, wrapper). files maps a clean relative path to its bytes."""
    with open(path, 'rb') as fh:
        raw = fh.read()
    try:
        zf = zipfile.ZipFile(path)
    except zipfile.BadZipFile:
        fail('not a zip file: ' + path)
    bad = zf.testzip()
    if bad:
        fail('the zip is damaged at ' + bad)
    names = [i for i in zf.infolist() if not i.is_dir()]
    if not names:
        fail('the zip holds no files')
    for info in names:
        name = info.filename
        if name.startswith('/') or name.startswith('\\') or re.match(r'^[A-Za-z]:', name):
            fail('absolute path in the zip: ' + name)
        if '..' in name.replace('\\', '/').split('/'):
            fail('".." in a path in the zip: ' + name)
        if stat.S_ISLNK(info.external_attr >> 16):
            fail('a link in the zip: ' + name)
        if info.file_size > MAX_FILE:
            fail('a file over 20 MB in the zip: ' + name)
    # A zip made by zipping a folder wraps everything in that folder. Ghost accepts both.
    tops = {i.filename.replace('\\', '/').split('/')[0] for i in names}
    wrapper = ''
    if len(tops) == 1 and all('/' in i.filename.replace('\\', '/') for i in names):
        wrapper = tops.pop() + '/'
    files = {}
    for info in names:
        rel = info.filename.replace('\\', '/')[len(wrapper):]
        if rel.startswith('__MACOSX/') or rel.endswith('.DS_Store'):
            continue
        files[rel] = zf.read(info)
    if 'package.json' not in files:
        fail('no package.json at the top of the theme: this does not look like a Ghost theme')
    return raw, files, wrapper


def scan(files):
    found = []
    for rel in sorted(files):
        if os.path.splitext(rel)[1].lower() not in TEXT:
            continue
        try:
            text = files[rel].decode('utf-8')
        except UnicodeDecodeError:
            continue
        for n, line in enumerate(text.split('\n'), 1):
            for label, pat in SECRETS:
                for m in pat.finditer(line):
                    if any(p in m.group(0) for p in PUBLIC):
                        continue
                    found.append((rel, n, label, m.group(0)[:12] + '...'))
    return found


def main():
    ap = argparse.ArgumentParser(description='Copy a Ghost theme zip into theme/.')
    ap.add_argument('zip', help='the theme zip downloaded from Ghost Admin')
    ap.add_argument('--name', help="the theme's name in Ghost (default: the zip's file name)")
    ap.add_argument('--date', help='the day the zip came out of Ghost, YYYY-MM-DD (default: today)')
    ap.add_argument('--strict', action='store_true', help='stop before writing if the scan finds anything')
    ap.add_argument('--dry-run', action='store_true', help='read and scan the zip, write nothing')
    args = ap.parse_args()

    raw, files, wrapper = read_zip(args.zip)
    name = args.name or re.sub(r'( \(\d+\))?\.zip$', '', os.path.basename(args.zip))
    date = args.date or datetime.date.today().isoformat()
    try:
        pkg = json.loads(files['package.json'].decode('utf-8'))
    except (ValueError, UnicodeDecodeError):
        fail('package.json in the zip is not valid JSON')

    found = scan(files)
    total = sum(len(b) for b in files.values())
    kinds = {}
    for rel, data in files.items():
        ext = os.path.splitext(rel)[1].lower() or '(none)'
        kinds.setdefault(ext, [0, 0])
        kinds[ext][0] += 1
        kinds[ext][1] += len(data)

    print('Theme %s: package %s %s' % (name, pkg.get('name'), pkg.get('version')))
    print('Zip: %d bytes, sha256 %s' % (len(raw), hashlib.sha256(raw).hexdigest()))
    print('Files: %d, %d bytes%s' % (len(files), total, ', inside the folder ' + wrapper if wrapper else ''))
    for ext, (n, size) in sorted(kinds.items(), key=lambda kv: -kv[1][1]):
        print('  %-8s %3d files %9d bytes' % (ext, n, size))
    if found:
        print('The scan found %d thing(s) to look at before this goes in a public repo:' % len(found))
        for rel, n, label, head in found:
            print('  %s:%d  %s  (%s)' % (rel, n, label, head))
    else:
        print('The scan found no keys, tokens or passwords.')
    if found and args.strict:
        fail('stopped by --strict; nothing written')
    if args.dry_run:
        print('Dry run: nothing written.')
        return

    if os.path.isdir(THEME):
        shutil.rmtree(THEME)
    for rel in sorted(files):
        dest = os.path.join(THEME, *rel.split('/'))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, 'wb') as fh:
            fh.write(files[rel])
        os.chmod(dest, 0o644)

    lock = {
        'theme': name,
        'package': {'name': pkg.get('name'), 'version': pkg.get('version')},
        'from_ghost': date,
        'zip': {'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()},
        'files': {rel: {'bytes': len(files[rel]), 'sha256': hashlib.sha256(files[rel]).hexdigest()}
                  for rel in sorted(files)},
    }
    os.makedirs(os.path.dirname(LOCK), exist_ok=True)
    with open(LOCK, 'w', encoding='utf-8') as fh:
        json.dump(lock, fh, indent=1, sort_keys=False)
        fh.write('\n')
    print('Wrote theme/ (%d files) and ghost/theme-lock.json.' % len(files))


if __name__ == '__main__':
    main()
