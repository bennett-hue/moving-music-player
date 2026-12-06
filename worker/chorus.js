// The Mighty Worksong Community Chorus on movingmusic.works/chorus/ (Dec 2026): joining,
// the calendar, and "I'm coming". Bennett chose all three on Dec 6, 2026: join once and
// RSVP event by event, events from a Google Calendar, and the member board on Ghost's
// own comments (the board needs nothing from this worker).
//
//   GET  /chorus/events   Public. The coming events from the chorus calendar, each with
//                         a count of who is coming.
//   GET  /chorus/me       A member's own state: { joined, leader, rsvps }.
//   POST /chorus/join     Puts the Chorus label on the member in Ghost.
//   POST /chorus/leave    Takes the label off and drops the member's RSVPs.
//   POST /chorus/rsvp     { event, going }. The first "I'm coming" also joins the chorus.
//   GET  /chorus/roster   Leaders only: the names behind each count.
//
// Who is asking. The page sends Ghost's entitlement token: a five-minute, read-only token
// Ghost signs for the signed-in member (GET /members/api/entitlements on the site). This
// worker checks the signature against the site's public keys, so a member can only act
// as themselves, and a leaked token cannot change anything in Ghost. The identity token
// from /members/api/session is refused: it can act as the member, so it never leaves
// the site.
//
// The calendar. Bennett keeps the events on one public Google Calendar, and whatever is
// on it shows on the page. In an event's description:
//   Sign up: https://...   the title links there, and the page shows no "I'm coming"
//   No RSVP                no "I'm coming" button
// Any other words show as a note under the event.
//
// A leader is a member whose Note in Ghost Admin has the line "Chorus leader". Only
// Ghost Admin can write a member's note. A label would not do: Ghost applies whatever
// labels a sign-up request names, so anyone could sign up as a "Chorus leader".
//
// A repeating event shows its next 8 dates. worker/ics.js reads the calendar.
//
// What is stored. KV holds one key per RSVP, chorus:rsvp:<event>:<member uuid>, with no
// name or email in it, and it expires 45 days after the event. A leader's list of names
// comes from Ghost at the moment they ask. chorus:counts is the tally the public list
// reads. chorus:events is the calendar as last read: visitors get that copy at once,
// and a copy older than five minutes is read again from Google after the reply has gone
// out. So the page never waits on Google, and it keeps working when Google is down. The
// reply says when a reading is under way, and the page asks once more a moment later.
//
// Cost. Cloudflare's free plan allows a request 10 ms of processor time, so nothing
// here leans on a heavy library or on Intl. See the top of worker/ics.js.
//
// Settings: GHOST_ADMIN_KEY (already set for the songbook picks), and two rate limits in
// wrangler.toml, CHORUS_READ_LIMIT and CHORUS_WRITE_LIMIT. CHORUS_SITE,
// CHORUS_CALENDAR_ICS and CHORUS_RETRY_MS are only set in tests.

import { readCalendar, dayStart } from './ics.js';
import { ghostAdmin, memberByUuid, saveLabels, GhostError } from './ghost.js';

const SITE = 'https://movingmusic.works';
// The Worksong Project calendar. An address, not a secret: the calendar is public.
export const CALENDAR_ID = 'worksongs.org_6p9i8vs3dh0fanou8n5fj0nkn8@group.calendar.google.com';
const CALENDAR_ICS = 'https://calendar.google.com/calendar/ical/' + encodeURIComponent(CALENDAR_ID) + '/public/basic.ics';
const TOKEN_SCOPE = 'members:entitlements:read';
const UUID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const EVENT_RE = /^ev_[A-Za-z0-9_-]{16}$/;
const RSVP = 'chorus:rsvp:';
const COUNTS = 'chorus:counts';
const EVENTS = 'chorus:events';
const HOUR = 3600000;
const KEEP = 45 * 24 * 3600;       // seconds an RSVP outlives its event
const MAX_ICS = 1000000;
const FRESH = 5 * 60000;           // a copy this young is not read again

export const LABEL = { name: 'Chorus', slug: 'chorus' };
const isChorus = (l) => !!l && (l.slug === 'chorus' || String(l.name || '').toLowerCase() === 'chorus');
// The Note field, not a label: see "A leader" at the top of this file.
const LEADER_LINE = /^[ \t]*chorus leader[ \t]*$/im;
const isLeader = (member) => !!member && LEADER_LINE.test(String(member.note || ''));

function site(env) {
  return String((env && env.CHORUS_SITE) || SITE).replace(/\/+$/, '');
}

// ---------------------------------------------------------------- replies

function cors(request, env) {
  const origin = request.headers.get('Origin');
  const h = { Vary: 'Origin' };
  if (origin && origin === site(env)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}

function reply(request, env, status, body, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(request, env), ...(extra || {}) },
  });
}

// Fails open, as rateLimit() in worker.js does: a limiter problem never blocks a member.
async function allow(limiter, key) {
  if (!limiter || !key) return true;
  try {
    return (await limiter.limit({ key })).success;
  } catch (e) {
    return true;
  }
}

// ---------------------------------------------------------------- who is asking

function fromB64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// The site's public keys, kept for an hour. An unknown key id fetches them again, at
// most once a minute, so a made-up token can't make this worker hammer the site.
let keyCache = { at: 0, url: '', keys: [], made: new Map() };

async function siteKeys(env, fresh) {
  const url = site(env) + '/members/.well-known/jwks.json';
  if (!fresh && keyCache.url === url && Date.now() - keyCache.at < HOUR) return keyCache;
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('site keys ' + r.status);
  const j = await r.json();
  keyCache = { at: Date.now(), url, keys: Array.isArray(j && j.keys) ? j.keys : [], made: new Map() };
  return keyCache;
}

async function verifyKey(cache, kid) {
  if (cache.made.has(kid)) return cache.made.get(kid);
  const jwk = cache.keys.find((k) => k && k.kid === kid && k.kty === 'RSA');
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS512', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' },
    false,
    ['verify']
  );
  cache.made.set(kid, key);
  return key;
}

// The member behind a request: { uuid, email }, or null when the token is missing,
// stale, forged, or the wrong kind. Throws only when the site's keys can't be read.
export async function memberFrom(request, env, now) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer\s+([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
  if (!m || m[0].length > 4200) return null;
  let head, claims, sig;
  try {
    const dec = new TextDecoder();
    head = JSON.parse(dec.decode(fromB64url(m[1])));
    claims = JSON.parse(dec.decode(fromB64url(m[2])));
    sig = fromB64url(m[3]);
  } catch (e) {
    return null;
  }
  if (!head || head.alg !== 'RS512' || typeof head.kid !== 'string' || !claims || typeof claims !== 'object') return null;

  let cache = await siteKeys(env);
  if (!cache.keys.some((k) => k && k.kid === head.kid) && Date.now() - cache.at > 60000) cache = await siteKeys(env, true);
  let ok = false;
  try {
    const key = await verifyKey(cache, head.kid);
    ok = !!key && (await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, new TextEncoder().encode(m[1] + '.' + m[2])));
  } catch (e) {
    ok = false;
  }
  if (!ok) return null;

  const issuer = site(env) + '/members/api';
  const ours = (v) => typeof v === 'string' && v.replace(/\/+$/, '') === issuer;
  const t = (now || Date.now()) / 1000;
  if (!ours(claims.iss)) return null;
  if (!(Array.isArray(claims.aud) ? claims.aud.some(ours) : ours(claims.aud))) return null;
  if (typeof claims.exp !== 'number' || claims.exp < t - 30) return null;
  if (typeof claims.iat === 'number' && claims.iat > t + 300) return null;
  if (claims.scope !== TOKEN_SCOPE) return null;
  if (typeof claims.member_uuid !== 'string' || !UUID_RE.test(claims.member_uuid)) return null;
  return { uuid: claims.member_uuid, email: typeof claims.sub === 'string' ? claims.sub : '' };
}

// ---------------------------------------------------------------- the calendar

function plain(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

async function fetchIcs(env) {
  const r = await fetch((env && env.CHORUS_CALENDAR_ICS) || CALENDAR_ICS, {
    cf: { cacheTtl: 60, cacheEverything: true },
    headers: { 'User-Agent': 'movingmusic-chorus/1.0' },
  });
  if (!r.ok) throw new Error('calendar ' + r.status);
  const text = await r.text();
  if (text.length > MAX_ICS) throw new Error('calendar too big');
  return text;
}

// The copy this worker instance holds: { at, tz, zone, events }. at is when Google last
// answered. reading is true while a fresh reading is under way.
let copy = null;
let triedAt = 0;
let reading = false;

// Read the calendar from Google and keep the result. Returns the new copy, or throws
// when Google does not answer with a calendar. KV is written when the events change,
// and once an hour so `at` stays honest. If KV refuses the write, this worker instance
// still has the new copy, and the others read Google for themselves.
async function refresh(env, now, prev) {
  const cal = readCalendar(await fetchIcs(env), now);
  const next = { at: now, tz: cal.tz, zone: cal.zone, events: cal.events };
  const same = !!prev && prev.tz === next.tz && JSON.stringify(prev.zone) === JSON.stringify(next.zone)
    && JSON.stringify(prev.events) === JSON.stringify(next.events);
  copy = next;
  if (!same || now - prev.at > HOUR) {
    try {
      await env.MMP_KV.put(EVENTS, JSON.stringify(next));
    } catch (e) {
      console.error('chorus calendar copy:', e && e.message);
    }
  }
  return next;
}

// The calendar for a reply: { tz, events, stale, refreshing }. The first reading ever
// waits for Google. After that a reply uses the copy, and a copy older than five minutes
// is read again once the reply has gone out, at most one try a minute per worker
// instance. refreshing tells the page that reading is under way, so it asks once more a
// moment later: on a quiet day the first visitor still gets an event Bennett just added.
async function loadEvents(env, ctx, now) {
  let cal = copy;
  if (!cal) {
    try {
      cal = JSON.parse((await env.MMP_KV.get(EVENTS)) || 'null');
    } catch (e) {
      cal = null;
    }
    if (cal && !(Array.isArray(cal.events) && cal.zone && typeof cal.at === 'number')) cal = null;
    copy = cal;
  }
  if (!cal) {
    triedAt = now;
    cal = await refresh(env, now, null);
  } else if (now - cal.at > FRESH && now - triedAt > 60000) {
    triedAt = now;
    reading = true;
    const again = refresh(env, now, cal)
      .catch((e) => console.error('chorus calendar:', e && e.message))
      .then(() => { reading = false; });
    if (ctx && ctx.waitUntil) ctx.waitUntil(again);
    else await again;
    cal = copy || cal;
  }
  // The copy may be from an earlier day: leave out what ended before today began.
  const from = new Date(dayStart(cal.zone, now)).toISOString();
  return {
    tz: cal.tz,
    events: cal.events.filter((e) => e.end > from),
    stale: now - cal.at > 3 * HOUR,
    refreshing: reading && now - cal.at > FRESH,
  };
}

// ---------------------------------------------------------------- who is coming

// Every RSVP key, as event -> set of member uuids.
async function tally(env) {
  const by = new Map();
  let cursor;
  do {
    const page = await env.MMP_KV.list({ prefix: RSVP, cursor, limit: 1000 });
    for (const k of page.keys) {
      const [ev, uuid] = k.name.slice(RSVP.length).split(':');
      if (!ev || !uuid) continue;
      if (!by.has(ev)) by.set(ev, new Set());
      by.get(ev).add(uuid);
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return by;
}

// KV takes one write a second to any one key and refuses the next. These wait out the
// second. CHORUS_RETRY_MS is only set in tests.
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const retryMs = (env) => Number(env.CHORUS_RETRY_MS) || 1100;

// A member's own RSVP key: write it, and if KV refuses (a tap and a second tap inside one
// second), wait and write once more.
async function writeTwice(env, write) {
  try {
    await write();
  } catch (e) {
    await sleep(retryMs(env));
    await write();
  }
}

// Count again and save the tally. changes are the writes that just happened: KV can
// take a moment to list a new key, so the count is told about them directly.
//
// Every RSVP saves the one tally key. When two members answer in the same second KV
// refuses the second save. The count this returns is right all the same, and the tally
// is counted and saved again a second later, behind the reply (last marks that try).
async function recount(env, ctx, now, changes, last) {
  const by = await tally(env);
  for (const ch of changes || []) {
    if (!by.has(ch.event)) by.set(ch.event, new Set());
    if (ch.going) by.get(ch.event).add(ch.uuid);
    else by.get(ch.event).delete(ch.uuid);
  }
  const counts = {};
  for (const [ev, set] of by) if (set.size) counts[ev] = set.size;
  try {
    await env.MMP_KV.put(COUNTS, JSON.stringify({ at: now, counts }));
  } catch (e) {
    if (last) throw e;
    const again = sleep(retryMs(env))
      .then(() => recount(env, null, Date.now(), changes, true))
      .catch((err) => console.error('chorus tally:', err && err.message));
    if (ctx && ctx.waitUntil) ctx.waitUntil(again);
    else await again;
  }
  return counts;
}

// The saved tally. Half an hour old, it is counted again in the background, which mends
// any slip from two people answering in the same second. One try a minute per worker
// instance, so a burst of visitors does not start a burst of counts.
let countedAt = 0;
async function readCounts(env, ctx, now) {
  let saved = null;
  try {
    saved = JSON.parse((await env.MMP_KV.get(COUNTS)) || 'null');
  } catch (e) {
    saved = null;
  }
  if ((!saved || typeof saved.at !== 'number' || now - saved.at > 30 * 60000) && now - countedAt > 60000) {
    countedAt = now;
    const again = recount(env, null, now, null, true).catch((e) => console.error('chorus recount:', e && e.message));
    if (ctx && ctx.waitUntil) ctx.waitUntil(again);
    else await again;
  }
  return (saved && saved.counts) || {};
}

// Put the Chorus label on a member, or take it off. Returns the member as Ghost has it.
async function setJoined(env, uuid, want) {
  for (let attempt = 0; ; attempt++) {
    const member = await memberByUuid(env, uuid);
    if (!member) throw new GhostError('member not found', 404);
    const labels = (member.labels || []).filter((l) => l && l.name);
    if (labels.some(isChorus) === want) return member;
    const kept = labels.filter((l) => !isChorus(l)).map((l) => ({ id: l.id, name: l.name, slug: l.slug }));
    try {
      const saved = await saveLabels(env, member, want ? kept.concat([LABEL]) : kept);
      // Ghost can answer 200 and still drop a label, so look before reporting.
      if (!saved || (saved.labels || []).some(isChorus) !== want) throw new GhostError('the label did not save', 502);
      return saved;
    } catch (e) {
      // 409: someone else saved this member in between. Read it again, once.
      if (e instanceof GhostError && e.status === 409 && attempt === 0) continue;
      throw e;
    }
  }
}

async function myRsvps(env, uuid, events) {
  const open = events.filter((e) => e.rsvp);
  const got = await Promise.all(open.map((e) => env.MMP_KV.get(RSVP + e.key + ':' + uuid)));
  return open.filter((e, i) => got[i] !== null).map((e) => e.key);
}

// ---------------------------------------------------------------- the routes

async function eventsGet(request, env, ctx, now) {
  const cal = await loadEvents(env, ctx, now);
  const counts = await readCounts(env, ctx, now);
  const id = encodeURIComponent(CALENDAR_ID);
  return reply(request, env, 200, {
    ok: true,
    tz: cal.tz,
    stale: !!cal.stale,
    refreshing: !!cal.refreshing,
    events: cal.events.map((e) => (e.rsvp ? { ...e, count: counts[e.key] || 0 } : e)),
    subscribe: {
      google: 'https://calendar.google.com/calendar/render?cid=' + id,
      ical: 'webcal://calendar.google.com/calendar/ical/' + id + '/public/basic.ics',
    },
  });
}

async function meGet(request, env, ctx, me, now) {
  const member = await memberByUuid(env, me.uuid);
  const labels = (member && member.labels) || [];
  const joined = labels.some(isChorus);
  let rsvps = [];
  if (joined) {
    try {
      rsvps = await myRsvps(env, me.uuid, (await loadEvents(env, ctx, now)).events);
    } catch (e) {
      rsvps = [];
    }
  }
  return reply(request, env, 200, { ok: true, joined, leader: isLeader(member), rsvps });
}

async function joinPost(request, env, ctx, me) {
  await setJoined(env, me.uuid, true);
  return reply(request, env, 200, { ok: true, joined: true });
}

async function leavePost(request, env, ctx, me, now) {
  await setJoined(env, me.uuid, false);
  let events = [];
  try {
    events = (await loadEvents(env, ctx, now)).events;
  } catch (e) {
    events = [];
  }
  const mine = await myRsvps(env, me.uuid, events);
  await Promise.all(mine.map((key) => writeTwice(env, () => env.MMP_KV.delete(RSVP + key + ':' + me.uuid))));
  if (mine.length) await recount(env, ctx, now, mine.map((key) => ({ event: key, uuid: me.uuid, going: false })));
  return reply(request, env, 200, { ok: true, joined: false });
}

async function rsvpPost(request, env, ctx, me, now) {
  let body;
  try {
    body = await request.json();
  } catch (e) {
    body = null;
  }
  const key = body && body.event;
  const going = body && body.going;
  if (typeof key !== 'string' || !EVENT_RE.test(key) || typeof going !== 'boolean') {
    return reply(request, env, 400, { ok: false, message: 'Something was missing. Reload the page and try again.' });
  }
  const ev = (await loadEvents(env, ctx, now)).events.find((e) => e.key === key);
  if (!ev) return reply(request, env, 404, { ok: false, message: 'That event is not on the calendar any more.' });
  const end = Date.parse(ev.end);
  if (going) {
    if (!ev.rsvp) return reply(request, env, 400, { ok: false, message: 'That event takes sign-ups somewhere else.' });
    if (end < now) return reply(request, env, 400, { ok: false, message: 'That event is over.' });
    await setJoined(env, me.uuid, true);
    await writeTwice(env, () => env.MMP_KV.put(RSVP + key + ':' + me.uuid, JSON.stringify({ at: new Date(now).toISOString() }), {
      expiration: Math.max(Math.floor(end / 1000) + KEEP, Math.floor(now / 1000) + 3600),
    }));
  } else {
    await writeTwice(env, () => env.MMP_KV.delete(RSVP + key + ':' + me.uuid));
  }
  const counts = await recount(env, ctx, now, [{ event: key, uuid: me.uuid, going }]);
  const out = { ok: true, event: key, going, count: counts[key] || 0 };
  if (going) out.joined = true;
  return reply(request, env, 200, out);
}

async function rosterGet(request, env, ctx, me) {
  const member = await memberByUuid(env, me.uuid);
  if (!isLeader(member)) {
    return reply(request, env, 403, { ok: false, message: 'Only a chorus leader can see names.' });
  }
  const by = await tally(env);
  const uuids = [...new Set([...by.values()].flatMap((set) => [...set]))].filter((u) => UUID_RE.test(u));
  const people = new Map();
  for (let i = 0; i < uuids.length; i += 40) {
    const filter = 'uuid:[' + uuids.slice(i, i + 40).map((u) => "'" + u + "'").join(',') + ']';
    const data = await ghostAdmin(env, 'members/?filter=' + encodeURIComponent(filter) + '&fields=uuid,name,email&limit=100');
    for (const m of data.members || []) people.set(m.uuid, { name: plain(m.name, 120), email: plain(m.email, 200) });
  }
  const events = {};
  for (const [ev, set] of by) {
    events[ev] = [...set].map((u) => people.get(u)).filter(Boolean)
      .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
  }
  return reply(request, env, 200, { ok: true, events });
}

const MEMBER_ROUTES = {
  'GET /chorus/me': meGet,
  'POST /chorus/join': joinPost,
  'POST /chorus/leave': leavePost,
  'POST /chorus/rsvp': rsvpPost,
  'GET /chorus/roster': rosterGet,
};

// Everything under /chorus/. worker.js hands the request over before its own routes.
export async function chorus(request, env, ctx) {
  const path = new URL(request.url).pathname;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request, env) });
  const slow = () => reply(request, env, 429, { ok: false, message: 'Too fast. Wait a minute and try again.' }, { 'Retry-After': '60' });
  const now = Date.now();
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-real-ip') || '';
  try {
    if (!env.MMP_KV) return reply(request, env, 503, { ok: false, message: 'The chorus pages are not set up yet.' });
    if (path === '/chorus/events' && request.method === 'GET') {
      if (!(await allow(env.CHORUS_READ_LIMIT, 'ip:' + ip))) return slow();
      return await eventsGet(request, env, ctx, now);
    }
    const route = MEMBER_ROUTES[request.method + ' ' + path];
    if (!route) return reply(request, env, 404, { ok: false, message: 'Not found.' });
    if (!(await allow(env.CHORUS_READ_LIMIT, 'ip:' + ip))) return slow();
    const me = await memberFrom(request, env, now);
    if (!me) return reply(request, env, 401, { ok: false, message: 'Log in first.' });
    if (request.method === 'POST' && !(await allow(env.CHORUS_WRITE_LIMIT, 'member:' + me.uuid))) return slow();
    return await route(request, env, ctx, me, now);
  } catch (e) {
    // No names, emails or tokens in the log: the path and the error's own words only.
    console.error('chorus', request.method, path, e && e.name, e && e.message);
    return reply(request, env, e instanceof GhostError ? 502 : 503, { ok: false, message: 'That did not work. Try again in a minute.' });
  }
}

// For the tests: start each one with nothing remembered.
export function forget() {
  copy = null;
  triedAt = 0;
  reading = false;
  countedAt = 0;
  keyCache = { at: 0, url: '', keys: [], made: new Map() };
}
