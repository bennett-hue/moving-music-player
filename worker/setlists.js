// Saved setlists: one document per member, and Bennett's backup read.
//
//   GET /setlists/:uuid     the member's saved setlists as one JSON document, or "null"
//   PUT /setlists/:uuid     stores that document
//   GET /admin/setlists     every stored document, a page at a time, for the backup sheet
//
// KV keys: "setlists:<uuid>" holds a member's document. "setlists-was:<uuid>:<day>" holds
// the document as it stood before the first change of that day (UTC), kept for 35 days,
// so a setlist lost to a mistake can be read back.
//
// /setlists/:uuid is for the member the UUID belongs to, and nobody else. The player
// sends Ghost's signed entitlement token, as the chorus page does, and memberFrom in
// chorus.js checks it. The playlist route trusts the UUID alone; that is not enough here,
// because Ghost puts the UUID in every newsletter's unsubscribe link, and a delete of a
// setlist travels to all of a member's devices.
//
// The Worker stores what the player sends. The player does the merging
// (mergeSetlistDocs in player.js), because two devices can each hold setlists the other
// has not seen: it reads this document, merges, and sends the result back.
//
// The document: { v: 1, lists: { <id>: { id, name, songs: [...], created_at, updated_at,
// shareId? } }, deleted: { <id>: <time in ms> }, savedAt }.
//
// /admin/setlists needs the SETLISTS_ADMIN_TOKEN secret (wrangler secret put
// SETLISTS_ADMIN_TOKEN), sent as "Authorization: Bearer <token>" or as ?token=<token>.
// It only reads. Until the secret is set the route answers 503. docs/setlists.md has the
// set-up, the backup sheet's script and how to put a member's setlists back.

import { safeEqual } from './tv.js';
import { memberFrom } from './chorus.js';

const ALLOWED_ORIGIN = 'https://movingmusic.works';

// A member with 100 setlists of 20 songs sends about 300 KB.
export const SETLISTS_MAX_BYTES = 400 * 1024;
export const SETLISTS_MAX_LISTS = 300;

const PAGE_DEFAULT = 100;
const PAGE_MAX = 500;

const WAS = 'setlists-was:';
const KEEP_WAS_SECONDS = 35 * 24 * 60 * 60;

function cors() {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

// The browser asks first, because the requests carry an Authorization header.
export function setlistsPreflight() {
  return new Response(null, { status: 204, headers: cors() });
}

// null when the request comes from the member whose setlists these are. Otherwise the
// answer to send: 401 with no good token, 403 with another member's.
export async function setlistsRefusal(request, env, key) {
  let who;
  try {
    who = await memberFrom(request, env);
  } catch (e) {
    return text(503, 'cannot check who is asking');
  }
  if (!who) return text(401, 'sign in first');
  if ('setlists:' + who.uuid !== key) return text(403, 'not your setlists');
  return null;
}

function text(status, body) {
  return new Response(body, { status, headers: cors() });
}

function adminJson(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}

// "setlists:<uuid>" for /setlists/<uuid>, or null for any other path.
export function setlistsKey(pathname) {
  const m = pathname.match(/^\/setlists\/([A-Za-z0-9_-]{8,64})$/);
  return m ? 'setlists:' + m[1] : null;
}

function isObject(x) {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

export async function setlistsGet(env, key) {
  const value = await env.MMP_KV.get(key);
  return new Response(value ?? 'null', {
    status: 200,
    headers: { ...cors(), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export async function setlistsPut(request, env, key) {
  const body = await request.text();
  if (body.length > SETLISTS_MAX_BYTES) return text(413, 'payload too large');
  let doc;
  try { doc = JSON.parse(body); } catch (e) { return text(400, 'invalid json'); }
  if (!isObject(doc) || !isObject(doc.lists)) return text(400, 'invalid setlists');
  const lists = Object.values(doc.lists);
  if (lists.length > SETLISTS_MAX_LISTS) return text(413, 'too many setlists');
  let songs = 0;
  for (const s of lists) {
    if (!isObject(s) || typeof s.name !== 'string' || !Array.isArray(s.songs)) return text(400, 'invalid setlists');
    songs += s.songs.length;
  }
  // Before the first change of the day lands, keep the document as it stood. A failure
  // here must not stop the save.
  try {
    const old = await env.MMP_KV.get(key);
    if (old && old !== body) {
      const was = WAS + key.slice('setlists:'.length) + ':' + new Date().toISOString().slice(0, 10);
      if (!(await env.MMP_KV.get(was))) await env.MMP_KV.put(was, old, { expirationTtl: KEEP_WAS_SECONDS });
    }
  } catch (e) {}
  // The counts ride along as metadata, so a look at the keys alone shows who has what.
  await env.MMP_KV.put(key, body, {
    metadata: { n: lists.length, songs, at: new Date().toISOString().replace(/\.\d+Z$/, 'Z') },
  });
  return text(200, 'ok');
}

// ---------------------------------------------------------------- the backup read

function tokenFrom(request) {
  const h = request.headers.get('authorization') || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (m) return m[1].trim();
  return new URL(request.url).searchParams.get('token') || '';
}

const slugs = (songs) => (Array.isArray(songs) ? songs.map((t) => (t && t.slug) || '').filter(Boolean) : []);
const iso = (ms) => (Number(ms) > 0 ? new Date(Number(ms)).toISOString().replace(/\.\d+Z$/, 'Z') : '');

function memberItem(name, doc, full) {
  const lists = isObject(doc.lists) ? doc.lists : {};
  // "setlists:<uuid>", or "setlists-was:<uuid>:<day>" for an earlier day's copy.
  const was = name.startsWith(WAS);
  const rest = name.slice(was ? WAS.length : 'setlists:'.length);
  const item = {
    uuid: was ? rest.slice(0, rest.lastIndexOf(':')) : rest,
    ...(was ? { day: rest.slice(rest.lastIndexOf(':') + 1) } : {}),
    saved_at: doc.savedAt || null,
    deleted: isObject(doc.deleted) ? Object.keys(doc.deleted).length : 0,
    setlists: Object.keys(lists).map((id) => {
      const s = lists[id] || {};
      return {
        id,
        name: String(s.name || ''),
        song_count: Array.isArray(s.songs) ? s.songs.length : 0,
        songs: slugs(s.songs),
        created_at: s.created_at || null,
        updated_at: s.updated_at || null,
        share_id: s.shareId || null,
        owner_name: s.owner_name || null,
      };
    }),
  };
  if (full) item.doc = doc;
  return item;
}

function sharedItem(name, doc, full) {
  const item = {
    share_id: name.slice('shared:'.length),
    name: String(doc.name || ''),
    owner_name: doc.owner_name || null,
    shared_at: doc.shared_at || null,
    song_count: Array.isArray(doc.songs) ? doc.songs.length : 0,
    songs: slugs(doc.songs),
  };
  if (full) item.doc = doc;
  return item;
}

// A setlist's name is typed by a member. A spreadsheet would run a cell that starts with
// = + - or @ as a formula, so those get a leading apostrophe.
function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// One row per setlist. A member with no setlists left gets no row.
function toCsv(kind, items) {
  const rows = [['kind', 'owner', 'setlist_id', 'name', 'song_count', 'updated_at', 'share_id', 'songs']];
  for (const it of items) {
    if (kind === 'shared') {
      rows.push(['shared', it.owner_name || '', it.share_id, it.name, it.song_count, iso(it.shared_at), it.share_id, it.songs.join(' ')]);
    } else {
      for (const s of it.setlists) {
        rows.push([it.day ? 'was ' + it.day : 'member', it.uuid, s.id, s.name, s.song_count, iso(s.updated_at || s.created_at), s.share_id || '', s.songs.join(' ')]);
      }
    }
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

// ?kind=members (the default) reads the members' documents, ?kind=shared the shared
// setlists, and ?kind=was the copies kept from earlier days (add &uuid=<uuid> for one
// member's). ?limit=<1-500> and ?cursor=<next from the last answer> page through them.
// ?full=1 adds each stored document whole, for putting one back. ?format=csv answers
// with one row per setlist.
export async function adminSetlists(request, env) {
  if (!env.SETLISTS_ADMIN_TOKEN) {
    return adminJson(503, { ok: false, message: 'The setlist backup token is not set up yet.' });
  }
  if (!safeEqual(tokenFrom(request), env.SETLISTS_ADMIN_TOKEN)) {
    return adminJson(401, { ok: false, message: 'Wrong token.' });
  }
  const q = new URL(request.url).searchParams;
  const kind = q.get('kind') === 'shared' ? 'shared' : q.get('kind') === 'was' ? 'was' : 'members';
  const limit = Math.min(PAGE_MAX, Math.max(1, parseInt(q.get('limit'), 10) || PAGE_DEFAULT));
  const full = q.get('full') === '1';
  const one = /^[A-Za-z0-9_-]{8,64}$/.test(q.get('uuid') || '') ? q.get('uuid') + ':' : '';
  const page = await env.MMP_KV.list({
    prefix: kind === 'shared' ? 'shared:' : kind === 'was' ? WAS + one : 'setlists:',
    cursor: q.get('cursor') || undefined,
    limit,
  });
  const items = [];
  const unreadable = [];
  for (const k of page.keys) {
    const v = await env.MMP_KV.get(k.name);
    if (!v) continue;
    let doc;
    try { doc = JSON.parse(v); } catch (e) { doc = null; }
    if (!isObject(doc)) { unreadable.push(k.name); continue; }
    items.push(kind === 'shared' ? sharedItem(k.name, doc, full) : memberItem(k.name, doc, full));
  }
  const next = page.list_complete ? null : page.cursor;
  if (q.get('format') === 'csv') {
    return new Response(toCsv(kind, items), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
        'X-Next-Cursor': next || '',
      },
    });
  }
  return adminJson(200, {
    ok: true,
    kind,
    at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    count: items.length,
    items,
    unreadable,
    next,
  });
}
