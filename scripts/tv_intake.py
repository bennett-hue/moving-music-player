#!/usr/bin/env python3
"""File videos from the movingmusicTV inbox into tv/finds.json.

The Send button puts a bare video on the TV within a minute: the link, plus
Bennett's line if he typed one. The line (the note field) is his commentary and
shows under the video as he wrote it. This script is how Claude files the video
properly: place, coordinates, Atlas tradition, uses, what the video shows, credit.
Once filed on main, the filed copy replaces the inbox copy on the TV and the Atlas.

Usage:
    python3 scripts/tv_intake.py pull
        List inbox videos that are not filed yet (JSON, one per line). A video Bennett added
        from a suggested song (the Scroll's Add a song) carries hint: the visitor's words on
        where it is sung and what work goes with it. Use them to find the place, tradition and
        pin, with those guesses in --check. Never pass the hint as --note: the note is Bennett's line.
    python3 scripts/tv_intake.py add --url URL [--label ...] [--by ...] [--place ...]
            [--la N --lo N] [--tradition SLUG] [--uses a,b] [--shows at-work|shared|concert]
            [--orient v|h] [--wh 500x888] [--note ...] [--added YYYY-MM-DD] [--from ...] [--check field,field]
        Add a find, or update the fields you pass on an existing one. Pass --note only
        when Bennett asks for a line change; it stamps noted, so it beats older sends.
    python3 scripts/tv_intake.py lines
        Copy Bennett's lines from the inbox into tv/finds.json, word for word, for every
        filed video whose sent line is newer than its filed line. Run it after add.
    python3 scripts/tv_intake.py hide --id ID --why "reason"
        Take a video off the TV and the Atlas, Atlas videos included.
    python3 scripts/tv_intake.py suggestions
        How many viewer suggestions from the Atlas wait for Bennett's review, how
        many of them are takedown requests from movingmusic.works/takedown/, and
        the link to his review page. Only the counts are public; Claude never sees them.
    python3 scripts/tv_intake.py checks [--dry]
        Apply Bennett's verdicts from his check page (worker /check.html): Correct
        clears a pick's check list, Fix sets the fields he changed, Hide takes it off.
        A pick whose fields changed after he saw them is skipped and reported.
        Instant fixes (the same word change carried to other queued picks from the
        page) are written first. Each applied verdict is logged in tv/check-log.jsonl: what Claude guessed,
        what Bennett changed, and his reason. That log is how the label rules learn.
    python3 scripts/tv_intake.py lessons
        Summarize tv/check-log.jsonl: per field, how often Claude's guesses were
        right, and every correction with its reason, grouped by field.

After add, lines, or hide: python3 scripts/build_tv.py --check, then commit and push to main.
"""
import argparse
import datetime
import json
import os
import re
import subprocess
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_tv as tv  # noqa: E402

PLATFORM_OF = {'yt': 'youtube', 'ig': 'instagram', 'fb': 'facebook', 'tt': 'tiktok', 'file': 'file'}
# Cloudflare turns Python's default user agent away with a 403 (error 1010, its browser
# integrity check), so every call to the worker names itself.
USER_AGENT = 'movingmusicTV-intake/1.0 (+https://movingmusic.works)'


def load():
    with open(tv.FINDS, encoding='utf-8') as f:
        return json.load(f)


def save(doc):
    slugs = {tv.atlas.slugify(e['n']) for e in tv.atlas.load_entries()}
    problems = tv.validate_finds(doc.get('finds', []), slugs)
    if problems:
        print('Not saved. Problems:')
        for p in problems:
            print('  -', p)
        sys.exit(1)
    with open(tv.FINDS, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, indent=2)
        f.write('\n')


def stamp():
    """ISO time to the second, the form worker/tv.js writes, so the two compare as strings."""
    return datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def clean_line(s):
    """Same rules as cleanLine() in worker/tv.js."""
    s = re.sub(r'\s+', ' ', str(s or ''))
    s = re.sub(r'\s*(?:\u2014|-{2,})\s*', ', ', s)
    return re.sub(r'^[,\s]+|[,\s]+$', '', s)


def get_json(url):
    """GET JSON from the worker. curl is the fallback if anything else on the way blocks Python."""
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except Exception as e:  # noqa: BLE001
        try:
            out = subprocess.run(['curl', '-sS', '-f', '-m', '30', url], capture_output=True, check=True)
            return json.loads(out.stdout.decode('utf-8'))
        except Exception as e2:  # noqa: BLE001
            raise RuntimeError('%s; curl: %s' % (e, e2))


def fetch_live():
    try:
        return get_json(tv.TV_LIVE_URL)
    except RuntimeError as e:
        sys.exit('Could not read the live finds at %s: %s' % (tv.TV_LIVE_URL, e))


def cmd_pull(args):
    live = fetch_live()
    filed = {f['id'] for f in load().get('finds', [])}
    waiting = [f for f in live.get('finds', []) if f.get('inbox') and f.get('id') not in filed]
    for f in waiting:
        print(json.dumps(f, ensure_ascii=False))
    print('%d waiting in the inbox' % len(waiting), file=sys.stderr)


def cmd_add(args):
    pv = tv.parse_video(args.url)
    if not pv:
        sys.exit('Not a YouTube, Instagram, Facebook, TikTok, or video-file link: %s' % args.url)
    args.url = tv.canonical(args.url, pv)
    pv = tv.parse_video(args.url)
    fid = tv.item_id(pv)
    doc = load()
    finds = doc.setdefault('finds', [])
    hit = next((f for f in finds if f['id'] == fid), None)
    note = clean_line(args.note) if args.note is not None else None
    given = {
        'label': args.label, 'by': args.by, 'place': args.place, 'la': args.la, 'lo': args.lo,
        'tradition': args.tradition, 'uses': args.uses.split(',') if args.uses else None,
        'shows': args.shows, 'orient': args.orient, 'note': note, 'added': args.added,
        'from': getattr(args, 'from'), 'ok': args.ok,
        'wh': [int(n) for n in args.wh.lower().split('x')] if args.wh else None,
        'check': [c for c in args.check.split(',') if c] if args.check is not None else None,
        'noted': stamp() if note is not None else None,
    }
    if hit:
        for k, v in given.items():
            if v is not None:
                hit[k] = v
        print('updated', fid)
    else:
        f = {
            'id': fid, 'platform': PLATFORM_OF[pv['p']], 'url': args.url, 'by': args.by or '',
            'label': args.label or '', 'place': args.place or '', 'la': args.la, 'lo': args.lo,
            'tradition': args.tradition or '', 'uses': given['uses'] or [], 'shows': args.shows or '',
            'orient': args.orient or pv['o'], 'added': args.added or datetime.date.today().isoformat(),
            'from': getattr(args, 'from') or 'Send button', 'note': note or '',
            'check': given['check'] if given['check'] is not None else [],
        }
        if note:
            f['noted'] = given['noted']
        if given['wh']:
            f['wh'] = given['wh']
        if args.ok:
            f['ok'] = args.ok
        if not f['label']:
            sys.exit('A new find needs --label (one line: who is doing what, and where; then ", featuring NAME" when the post names who is shown).')
        finds.append(f)
        print('added', fid)
    save(doc)


def cmd_lines(args):
    live = fetch_live()
    doc = load()
    filed = {f['id']: f for f in doc.get('finds', [])}
    copied = []
    for lf in live.get('finds', []):
        line, noted = lf.get('note') or '', lf.get('noted') or ''
        f = filed.get(lf.get('id'))
        if not (f and line and noted):
            continue
        if noted > (f.get('noted') or '') and line != f.get('note', ''):
            f['note'], f['noted'] = line, noted
            copied.append(f)
    if copied:
        save(doc)
    for f in copied:
        print('line copied', f['id'], json.dumps(f['note'], ensure_ascii=False))
    print('%d lines copied' % len(copied), file=sys.stderr)


def cmd_suggestions(args):
    url = tv.TV_LIVE_URL.rsplit('/', 1)[0] + '/suggest-count'
    try:
        data = get_json(url)
    except RuntimeError as e:
        sys.exit('Could not read the suggestion count at %s: %s' % (url, e))
    print(json.dumps({'pending': int(data.get('pending') or 0),
                      'takedowns': int(data.get('takedowns') or 0),
                      'review': data.get('review', '')}))


CHECKED = ('label', 'place', 'tradition', 'uses', 'shows')
CHECK_LOG = os.path.join(os.path.dirname(HERE), 'tv', 'check-log.jsonl')


def log_check(entry):
    with open(CHECK_LOG, 'a', encoding='utf-8') as fh:
        fh.write(json.dumps(entry, ensure_ascii=False) + '\n')


def read_check_log():
    if not os.path.exists(CHECK_LOG):
        return []
    with open(CHECK_LOG, encoding='utf-8') as fh:
        return [json.loads(ln) for ln in fh if ln.strip()]


def cmd_checks(args):
    """Apply the verdicts Bennett saved on his check page (worker/check.js)."""
    url = tv.TV_LIVE_URL.rsplit('/', 1)[0] + '/checks'
    try:
        data = get_json(url) or {}
        verdicts, qfixes = data.get('checks') or {}, data.get('qfixes') or {}
    except RuntimeError as e:
        sys.exit('Could not read the verdicts at %s: %s' % (url, e))
    doc = load()
    by_id = {f['id']: f for f in doc.get('finds', [])}
    hide = doc.setdefault('hide', [])
    hidden = {h.get('id') for h in hide}
    done, skipped, regeo, logs = [], [], [], []
    today = datetime.date.today().isoformat()
    # Instant fixes first: the same word change Bennett made, carried to picks in his
    # queue from the check page. Applied only where the label is still the one he saw.
    # The check list stays: a carried fix is not a confirmation.
    for fid, q in sorted(qfixes.items()):
        f = by_id.get(fid)
        if f is None or not q.get('label') or f.get('label') == q['label']:
            continue
        if f.get('label') != q.get('before'):
            skipped.append((fid, 'instant fix: label changed since'))
            continue
        f['label'] = clean_line(q['label'])
        done.append((fid, 'instant fix from %s' % q.get('source', '?')))
    for fid, rec in sorted(verdicts.items()):
        f = by_id.get(fid)
        verdict = rec.get('verdict')
        if f is None:
            skipped.append((fid, 'not in tv/finds.json'))
            continue
        if verdict == 'hide':
            if fid not in hidden:
                hide.append({'id': fid, 'why': 'Bennett: ' + clean_line(rec.get('why', '')), 'checked': today})
                hidden.add(fid)
                done.append((fid, 'hidden'))
                logs.append({'id': fid, 'verdict': 'hide', 'why': rec.get('why', ''), 'guessed': list(f.get('check') or []),
                             'label': f.get('label', ''), 'by': f.get('by', ''), 'at': rec.get('at', ''), 'applied': today})
            continue
        seen = rec.get('seen') or {}
        now = {k: (f.get(k) if f.get(k) is not None else ([] if k == 'uses' else '')) for k in CHECKED}
        fix = rec.get('fix') or {}
        if all(now.get(k) == v for k, v in fix.items()) and (fix or not f.get('check')):
            continue  # applied already (a fixed place keeps la and lo on the check list)
        stale = [k for k in CHECKED if k in seen and seen[k] != now[k] and not (k in fix and fix[k] == now[k])]
        if stale:
            skipped.append((fid, 'changed after Bennett saw it: ' + ', '.join(stale)))
            continue
        if verdict not in ('ok', 'fix'):
            skipped.append((fid, 'unknown verdict %r' % verdict))
            continue
        logs.append({'id': fid, 'verdict': verdict, 'guessed': list(f.get('check') or []),
                     'before': {k: now[k] for k in CHECKED}, 'fix': {k: v for k, v in fix.items() if k in CHECKED},
                     'why': rec.get('why', ''), 'by': f.get('by', ''), 'at': rec.get('at', ''), 'applied': today})
        for k, v in fix.items():
            if k in CHECKED:
                f[k] = clean_line(v) if isinstance(v, str) else v
        if 'place' in fix and fix['place'] != now['place']:
            f['check'] = ['la', 'lo']  # Claude finds the new map spot
            regeo.append(fid)
        else:
            f['check'] = []
        done.append((fid, 'fixed ' + ', '.join(sorted(fix)) if verdict == 'fix' else 'confirmed'))
    if done and not args.dry:
        save(doc)
        for entry in logs:
            log_check(entry)
    for fid, what in done:
        print(('would be ' if args.dry else '') + what, fid)
    for fid, why in skipped:
        print('skipped', fid, '(%s)' % why)
    for fid in regeo:
        print('needs a new map spot', fid)
    print('%d applied, %d skipped, %d need a new map spot%s' % (len(done), len(skipped), len(regeo), ' (dry run)' if args.dry else ''), file=sys.stderr)


def cmd_lessons(args):
    log = read_check_log()
    if not log:
        print('No checks applied yet.')
        return
    # A field counts when Claude guessed it: right if Bennett kept it, wrong if he changed it.
    names = {'la': 'place', 'lo': 'place'}
    right, wrong = {}, {}
    fixes = {}
    hides = []
    for e in log:
        if e['verdict'] == 'hide':
            hides.append(e)
            continue
        guessed = {names.get(k, k) for k in e.get('guessed', [])}
        changed = set(e.get('fix') or {})
        for k in guessed | changed:
            if k not in CHECKED:
                continue
            (wrong if k in changed else right)[k] = (wrong if k in changed else right).get(k, 0) + 1
        for k, v in (e.get('fix') or {}).items():
            fixes.setdefault(k, []).append((e['id'], e.get('before', {}).get(k), v, e.get('why', '')))
    print('%d picks checked: %d confirmed, %d fixed, %d hidden' % (
        len(log), sum(1 for e in log if e['verdict'] == 'ok'), sum(1 for e in log if e['verdict'] == 'fix'), len(hides)))
    print()
    print('How often Claude guessed right, by field:')
    for k in CHECKED:
        r, w = right.get(k, 0), wrong.get(k, 0)
        if r + w:
            print('  %-10s %3d of %3d right (%d%%)' % (k, r, r + w, round(100 * r / (r + w))))
    for k in CHECKED:
        if fixes.get(k):
            print()
            print('Corrections to %s:' % k)
            for fid, old, new, why in fixes[k]:
                print('  %s' % fid)
                print('    was: %s' % json.dumps(old, ensure_ascii=False))
                print('    now: %s' % json.dumps(new, ensure_ascii=False))
                if why:
                    print('    why: %s' % why)
    if hides:
        print()
        print('Hidden:')
        for e in hides:
            print('  %s  %s  (%s)' % (e['id'], e.get('why', ''), e.get('label', '')))


def cmd_hide(args):
    doc = load()
    hide = doc.setdefault('hide', [])
    if any(h.get('id') == args.id for h in hide):
        print('already hidden', args.id)
        return
    hide.append({'id': args.id, 'why': args.why, 'checked': datetime.date.today().isoformat()})
    save(doc)
    print('hidden', args.id)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('pull')
    sub.add_parser('lines')
    sub.add_parser('suggestions')
    c = sub.add_parser('checks')
    c.add_argument('--dry', action='store_true', help='print what would change, change nothing')
    sub.add_parser('lessons')
    a = sub.add_parser('add')
    a.add_argument('--url', required=True)
    for name in ('label', 'by', 'place', 'tradition', 'uses', 'shows', 'note', 'added', 'from', 'check', 'ok'):
        a.add_argument('--' + name)
    a.add_argument('--la', type=float)
    a.add_argument('--lo', type=float)
    a.add_argument('--orient', choices=('v', 'h'))
    a.add_argument('--wh', help='the video\'s width and height, such as 500x888; the Scroll crops an Instagram embed to this shape')
    h = sub.add_parser('hide')
    h.add_argument('--id', required=True)
    h.add_argument('--why', required=True)
    args = ap.parse_args()
    {'pull': cmd_pull, 'lines': cmd_lines, 'add': cmd_add, 'hide': cmd_hide,
     'suggestions': cmd_suggestions, 'checks': cmd_checks, 'lessons': cmd_lessons}[args.cmd](args)


if __name__ == '__main__':
    main()
