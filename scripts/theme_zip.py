#!/usr/bin/env python3
"""Make the zip of theme/ that goes into Ghost, and say what is in it.

    python3 scripts/theme_zip.py                                      # what a commit's theme holds
    python3 scripts/theme_zip.py --out /tmp/movingmusic-2026-12-27.zip  # and write the zip

It reads theme/ from a commit (origin/main unless --commit names another), not from the working
folder, so the zip is the theme that was merged.

It prints three things the upload needs (scripts/ghost_admin_theme_upload.js):
  - the commit's full id
  - how many files theme/ holds and their size
  - the sha256 of the manifest. The manifest is one line for each file, in path order: the
    path, a tab, the file's sha256. Two copies of the theme with the same manifest sha256 hold
    the same files, byte for byte.

The zip stores every file as it is, with no compression, in path order, with one fixed date.
The same commit always gives the same bytes, and the upload script builds the same zip in the
browser, so the two have the same sha256. After the upload, give this zip to
scripts/import_theme.py so ghost/theme-lock.json records what went into Ghost. The zip's file
name becomes the theme's name in Ghost.

It writes nothing to Ghost and needs no network.
"""
import argparse
import hashlib
import os
import struct
import subprocess
import sys
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# One fixed date for every file: Dec 21, 2026, 12:00. The upload script uses the same one.
DOS_TIME = 12 << 11
DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 21


def git(*args):
    out = subprocess.run(('git',) + args, cwd=ROOT, capture_output=True)
    if out.returncode:
        sys.exit('theme_zip: git %s failed: %s' % (' '.join(args), out.stderr.decode('utf-8', 'replace').strip()))
    return out.stdout


def main():
    ap = argparse.ArgumentParser(description='Make the zip of theme/ that goes into Ghost.')
    ap.add_argument('--commit', default='origin/main', help='the commit to read theme/ from (default: origin/main)')
    ap.add_argument('--out', help='where to write the zip; its file name becomes the theme name in Ghost')
    args = ap.parse_args()

    commit = git('rev-parse', args.commit + '^{commit}').decode().strip()
    listing = git('ls-tree', '-r', '--name-only', '-z', commit, 'theme/').decode().split('\0')
    paths = sorted(p[len('theme/'):] for p in listing if p)
    if 'package.json' not in paths:
        sys.exit('theme_zip: %s has no theme/package.json' % args.commit)

    lines, parts, central, offset, total = [], [], [], 0, 0
    for path in paths:
        data = git('show', '%s:theme/%s' % (commit, path))
        name = path.encode('utf-8')
        crc, size = zlib.crc32(data) & 0xFFFFFFFF, len(data)
        total += size
        lines.append(path + '\t' + hashlib.sha256(data).hexdigest())
        parts += [struct.pack('<IHHHHHIIIHH', 0x04034b50, 20, 0, 0, DOS_TIME, DOS_DATE, crc, size, size, len(name), 0), name, data]
        central += [struct.pack('<IHHHHHHIIIHHHHHII', 0x02014b50, 20, 20, 0, 0, DOS_TIME, DOS_DATE, crc, size, size, len(name), 0, 0, 0, 0, 0, offset), name]
        offset += 30 + len(name) + size
    directory = b''.join(central)
    end = struct.pack('<IHHHHIIH', 0x06054b50, 0, 0, len(paths), len(paths), len(directory), offset, 0)
    zipped = b''.join(parts) + directory + end
    manifest = '\n'.join(lines) + '\n'

    print('commit    %s' % commit)
    print('files     %d, %d bytes' % (len(paths), total))
    print('manifest  sha256 %s' % hashlib.sha256(manifest.encode('utf-8')).hexdigest())
    print('zip       %d bytes, sha256 %s' % (len(zipped), hashlib.sha256(zipped).hexdigest()))
    if args.out:
        with open(args.out, 'wb') as f:
            f.write(zipped)
        print('wrote     %s' % args.out)


if __name__ == '__main__':
    main()
