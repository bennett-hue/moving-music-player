#!/usr/bin/env node
// Puts one saved setlist back into a member's document, with a new time on it, so that it
// wins over a delete on any of the member's devices.
//
//     node scripts/restore_setlist.mjs now.json one.json > back.json
//
// now.json  the member's document as the Worker holds it now. An empty file or "null"
//           stands for a member with nothing stored.
// one.json  the setlist to bring back: the "Whole setlist" cell from the backup sheet's
//           Log tab, or one setlist from a kept copy
//           (GET /admin/setlists?kind=was&uuid=<uuid>&full=1).
//
// It only writes back.json. docs/setlists.md, "Put a setlist back", has the steps that
// read now.json from the Worker and send back.json to it.

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function restoreSetlist(doc, one, now) {
  if (!one || typeof one !== 'object' || typeof one.id !== 'string' || !one.id || typeof one.name !== 'string' || !Array.isArray(one.songs)) {
    throw new Error('That is not a setlist. It needs an id, a name and songs.');
  }
  const base = doc && typeof doc === 'object' && !Array.isArray(doc) ? doc : {};
  const lists = { ...(base.lists && typeof base.lists === 'object' ? base.lists : {}) };
  const deleted = { ...(base.deleted && typeof base.deleted === 'object' ? base.deleted : {}) };
  // A time later than any delete mark, so every device keeps the setlist. The line starts
  // just before it, so no device joins its own copy to this one (madeFrom in player.js).
  lists[one.id] = { ...one, line: [now - 1], updated_at: now };
  delete deleted[one.id];
  return { ...base, v: 1, lists, deleted, savedAt: now };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [nowFile, oneFile] = process.argv.slice(2);
  if (!nowFile || !oneFile) {
    console.error('Usage: node scripts/restore_setlist.mjs now.json one.json > back.json');
    process.exit(2);
  }
  const read = (file) => {
    const text = fs.readFileSync(file, 'utf8').trim();
    return text ? JSON.parse(text) : null;
  };
  try {
    process.stdout.write(JSON.stringify(restoreSetlist(read(nowFile), read(oneFile), Date.now())) + '\n');
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
