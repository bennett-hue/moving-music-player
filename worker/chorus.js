// The Mighty Worksong Community Chorus on movingmusic.works/chorus/ (Dec 2026): joining,
// the calendar, and "I'm coming". Bennett chose all three on Dec 6, 2026: join once and
// RSVP event by event, events from a Google Calendar, and the member board on Ghost's
// own comments (the board needs nothing from this worker).
//
//   GET  /chorus/events   Public. The coming events from the chorus calendar. It says
//                         nothing about who is coming, and gives no number.
//   GET  /chorus/me       A member's own state: { joined, leader, rsvps }.
//   POST /chorus/join     Puts the Chorus label on the member in Ghost.
//   POST /chorus/leave    Takes the label off and drops the member's RSVPs.
//   POST /chorus/rsvp     { event, going }. The first "I'm coming" also joins the chorus.
//   GET  /chorus/roster   Leaders only: who is coming to each event.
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
// comes from those keys and from Ghost at the moment they ask. Nobody else is told who
// is coming, or how many: Bennett chose on Dec 6, 2026 that the page shows no count, so
// this worker keeps none. chorus:events is the calendar as last read: visitors get that
// copy at once, and a copy older than five minutes is read again from Google after the
// reply has gone out. So the page never waits on Google, and it keeps working when
// Google is down. The reply says when a reading is under way, and the page asks once
// more a moment later.
//
// Cost. Cloudflare's free plan allows a request 10 ms of processor time, so nothing
// here leans on a heavy library or on Intl. See the top of worker/ics.js. Free KV allows
// 1,000 writes and 1,000 lists a day, shared with the rest of this worker: an RSVP costs
// one write and no list. See "Limits and costs" in docs/chorus.md.
//
// Settings: GHOST_ADMIN_KEY (already set for the songbook picks), and two rate limits in
// wrangler.toml, CHORUS_READ_LIMIT and CHORUS_WRITE_LIMIT. CHORUS_SITE,
// CHORUS_CALENDAR_ICS and CHORUS_RETRY_MS are only set in tests.

import { readCalendar, dayStart } from './ics.js';
import { ghostAdmin, memberByUuid, saveLabels, GhostError } from './ghost.js';

const SITE = 'https://movingmusic.works';
// The chorus's own calendar, "Mighty Worksong Community Chorus", in Bennett's worksongs.org
// Google account. An address, not a secret: the calendar is public. Bennett chose a new
// calendar on Dec 6, 2026. The Worksong Project calendar holds old entries from 2015 to
// 2020, and a public calendar shows every entry to everyone, so that one stays private.
export const CALENDAR_ID = 'c_5cbd27c4a5b4f43a0c7b81225cc20de7f995f332c81a8258e1ebb2d50b54b28e@group.calendar.google.com';
const CALENDAR_ICS = 'https://calendar.google.com/calendar/ical/' + encodeURIComponent(CALENDAR_ID) + '/public/basic.ics';
const TOKEN_SCOPE = 'members:entitlements:read';
const UUID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const EVENT_RE = /^ev_[A-Za-z0-9_-]{16}$/;
const RSVP = 'chorus:rsvp:';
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

// The site's public keys, kept for an hour. An unknown key id asks for them again. With
// keys in hand the site is asked once a minute at most, whatever the reason, so a made-up
// token can't make this worker hammer the site. When the site does not answer, the keys
// already held go on checking tokens: a site hiccup must not lock every member out.
let keyCache = { at: 0, tried: 0, url: '', keys: [], made: new Map() };

async function siteKeys(env, fresh) {
  const url = site(env) + '/members/.well-known/jwks.json';
  const held = keyCache.url === url && keyCache.keys.length > 0;
  const now = Date.now();
  if (held && !fresh && now - keyCache.at < HOUR) return keyCache;
  if (held && now - keyCache.tried < 60000) return keyCache;
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('site keys ' + r.status);
    const j = await r.json();
    const keys = Array.isArray(j && j.keys) ? j.keys : [];
    if (!keys.length) throw new Error('site keys empty');
    keyCache = { at: now, tried: now, url, keys, made: new Map() };
  } catch (e) {
    if (!held) throw e;
    keyCache.tried = now;
    console.error('chorus keys:', e && e.message);
  }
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
  if (!cache.keys.some((k) => k && k.kid === head.kid)) cache = await siteKeys(env, true);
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
  const cal = readCalendar(await fetchIcs(env), now, { organizer: CALENDAR_ID });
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
async function rsvpsByEvent(env) {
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

// Put the Chorus label on a member, or take it off. Returns the member as Ghost has it.
//
// Ghost has no guard against two saves of one member at the same moment: the last one
// wins, whatever updated_at says. The songbook pick (worker.js) writes labels too. So
// this reads the member, saves, and reads again, and saves once more if the label is not
// as asked. A save that drops one of the member's other labels is an error, not a success.
async function setJoined(env, uuid, want) {
  for (let saves = 0; ; saves++) {
    const member = await memberByUuid(env, uuid);
    if (!member) throw new GhostError('member not found', 404);
    const labels = (member.labels || []).filter((l) => l && l.name);
    if (labels.some(isChorus) === want) return member;
    if (saves === 2) throw new GhostError('the label did not save', 502);
    const kept = labels.filter((l) => !isChorus(l)).map((l) => ({ id: l.id, name: l.name, slug: l.slug }));
    const saved = await saveLabels(env, member, want ? kept.concat([LABEL]) : kept);
    // Ghost can answer 200 and still drop a label, so look before going on.
    const names = new Set(((saved && saved.labels) || []).map((l) => String((l && l.name) || '').toLowerCase()));
    if (kept.some((l) => !names.has(l.name.toLowerCase()))) throw new GhostError('a label went missing', 502);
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
  const id = encodeURIComponent(CALENDAR_ID);
  return reply(request, env, 200, {
    ok: true,
    tz: cal.tz,
    stale: !!cal.stale,
    refreshing: !!cal.refreshing,
    events: cal.events,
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
  try {
    rsvps = await myRsvps(env, me.uuid, (await loadEvents(env, ctx, now)).events);
  } catch (e) {
    rsvps = [];
  }
  return reply(request, env, 200, { ok: true, joined, leader: isLeader(member), rsvps });
}

async function joinPost(request, env, ctx, me) {
  await setJoined(env, me.uuid, true);
  return reply(request, env, 200, { ok: true, joined: true });
}

// Leaving takes back every RSVP of the member's: the keys are listed, not guessed from
// the events on the page, so one for an event that has since changed goes too. The list
// comes first. If KV refuses it, nothing has changed yet and the member is told to try
// again.
async function leavePost(request, env, ctx, me) {
  const by = await rsvpsByEvent(env);
  const mine = [...by].filter(([, set]) => set.has(me.uuid)).map(([ev]) => ev);
  await Promise.all(mine.map((ev) => writeTwice(env, () => env.MMP_KV.delete(RSVP + ev + ':' + me.uuid))));
  await setJoined(env, me.uuid, false);
  return reply(request, env, 200, { ok: true, joined: false });
}

// A small JSON body, or null. The page sends about 60 bytes.
async function smallJson(request) {
  if (Number(request.headers.get('Content-Length') || 0) > 2000) return null;
  try {
    const text = await request.text();
    return text.length > 2000 ? null : JSON.parse(text);
  } catch (e) {
    return null;
  }
}

async function rsvpPost(request, env, ctx, me, now) {
  const body = await smallJson(request);
  const key = body && body.event;
  const going = body && body.going;
  if (typeof key !== 'string' || !EVENT_RE.test(key) || typeof going !== 'boolean') {
    return reply(request, env, 400, { ok: false, message: 'Something was missing. Reload the page and try again.' });
  }
  const ev = (await loadEvents(env, ctx, now)).events.find((e) => e.key === key);
  if (!ev) return reply(request, env, 404, { ok: false, message: 'That event is not on the calendar any more.' });
  const end = Date.parse(ev.end);
  if (going && !ev.rsvp) return reply(request, env, 400, { ok: false, message: 'That event takes sign-ups somewhere else.' });
  if (going && end < now) return reply(request, env, 400, { ok: false, message: 'That event is over.' });

  // The member's own key is the record. A tap that changes nothing writes nothing.
  const mine = RSVP + key + ':' + me.uuid;
  const had = (await env.MMP_KV.get(mine)) !== null;
  if (going) {
    await setJoined(env, me.uuid, true);
    if (!had) {
      await writeTwice(env, () => env.MMP_KV.put(mine, JSON.stringify({ at: new Date(now).toISOString() }), {
        expiration: Math.max(Math.floor(end / 1000) + KEEP, Math.floor(now / 1000) + 3600),
      }));
    }
  } else if (had) {
    await writeTwice(env, () => env.MMP_KV.delete(mine));
  }
  const out = { ok: true, event: key, going };
  if (going) out.joined = true;
  return reply(request, env, 200, out);
}

async function rosterGet(request, env, ctx, me) {
  const member = await memberByUuid(env, me.uuid);
  if (!isLeader(member)) {
    return reply(request, env, 403, { ok: false, message: 'Only a chorus leader can see names.' });
  }
  const by = await rsvpsByEvent(env);
  const uuids = [...new Set([...by.values()].flatMap((set) => [...set]))].filter((u) => UUID_RE.test(u));
  const people = new Map();
  for (let i = 0; i < uuids.length; i += 40) {
    const filter = 'uuid:[' + uuids.slice(i, i + 40).map((u) => "'" + u + "'").join(',') + ']';
    const data = await ghostAdmin(env, 'members/?filter=' + encodeURIComponent(filter) + '&limit=100');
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
  keyCache = { at: 0, url: '', keys: [], made: new Map() };
}
