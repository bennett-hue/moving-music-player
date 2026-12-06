// Tests for the chorus routes (worker/chorus.js) and the Ghost helpers (worker/ghost.js).
// The calendar reader has its own tests in ics.test.js. Run: cd worker && npm test
//
// Nothing here touches the network. Ghost, Google Calendar and the site's key list are
// played by fakeFetch below and by fakes.js.

import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { chorus, memberFrom, forget, CALENDAR_ID } from '../chorus.js';
import { ghostJwt } from '../ghost.js';
import worker from '../worker.js';
import { HOUR, stamp, calendar, vevent } from './fixtures.js';
import { fakeKV, fakeGhost, makeKeys, entitlementToken } from './fakes.js';

const SITE = 'https://site.test';
const WORKER = 'https://worker.test';
const ADMIN_KEY = 'abc123:' + '0f'.repeat(32);

// ---------------------------------------------------------------- fakes

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
let keys, jwk;

const token = (claims, opts) => entitlementToken(keys, SITE, { sub: 'ann@example.com', member_uuid: UUID.ann, ...claims }, opts);

const UUID = {
  ann: '11111111-1111-4111-8111-111111111111',
  bo: '22222222-2222-4222-8222-222222222222',
  lead: '33333333-3333-4333-8333-333333333333',
};

// The calendar the route tests use: two events a couple of days out, and one that takes
// sign-ups somewhere else.
function liveCalendar() {
  const t = Date.now() + 48 * HOUR;
  return calendar([
    vevent({ uid: 'wood@google.com', title: 'Wood stacking', where: "Quill's End Farm\\, Penobscot",
      lines: ['DTSTART:' + stamp(t), 'DTEND:' + stamp(t + 2 * HOUR)], desc: 'Bring gloves.' }),
    vevent({ uid: 'walk@google.com', title: 'Song walk', where: 'Footbridge\\, Belfast',
      lines: ['DTSTART:' + stamp(t + 24 * HOUR), 'DTEND:' + stamp(t + 25 * HOUR)] }),
    vevent({ uid: 'row@google.com', title: 'Singing row', where: 'Belfast harbor',
      lines: ['DTSTART:' + stamp(t + 30 * HOUR), 'DTEND:' + stamp(t + 31 * HOUR)],
      desc: 'Sign up: https://www.atlanticchallengeusa.org/harbor-rows.html' }),
  ]);
}

// icsWait, when set, holds Google's answer back until the test lets it go.
let kv, ghost, env, ics, icsStatus, icsWait, calls, limiter;

function fakeFetch(url, init = {}) {
  const u = String(url);
  calls.push((init.method || 'GET') + ' ' + u.split('?')[0]);
  if (u === SITE + '/members/.well-known/jwks.json') return Promise.resolve(Response.json({ keys: [jwk] }));
  if (u === 'https://cal.test/basic.ics') return Promise.resolve(icsWait).then(() => new Response(ics, { status: icsStatus }));
  if (u.startsWith('https://ghost.test/ghost/api/admin/')) return ghost.handle(u, init);
  return Promise.reject(new Error('unexpected fetch ' + u));
}

before(async () => {
  keys = await makeKeys();
  jwk = keys.jwk;
});

beforeEach(() => {
  forget();
  kv = fakeKV();
  ghost = fakeGhost();
  ghost.add(UUID.ann, 'Ann Rower', 'ann@example.com', ['pick:rowing']);
  ghost.add(UUID.bo, 'Bo Stacker', 'bo@example.com');
  ghost.add(UUID.lead, 'Lee Leader', 'lee@example.com', [], 'Leads the Belfast rows.\nChorus leader');
  ics = liveCalendar();
  icsStatus = 200;
  icsWait = null;
  calls = [];
  limiter = { ok: true, seen: [], async limit({ key }) { this.seen.push(key); return { success: this.ok }; } };
  env = { MMP_KV: kv, GHOST_ADMIN_KEY: ADMIN_KEY, GHOST_ADMIN_HOST: 'https://ghost.test', CHORUS_SITE: SITE,
    CHORUS_CALENDAR_ICS: 'https://cal.test/basic.ics', CHORUS_RETRY_MS: 5, CHORUS_READ_LIMIT: limiter, CHORUS_WRITE_LIMIT: limiter };
  globalThis.fetch = fakeFetch;
});

async function call(method, path, { as, body, origin = SITE, bearer, ctx = null } = {}) {
  const headers = { Origin: origin };
  if (as) headers.Authorization = 'Bearer ' + (await token({ member_uuid: UUID[as], sub: as + '@example.com' }));
  if (bearer) headers.Authorization = 'Bearer ' + bearer;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await chorus(new Request(WORKER + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
  let data = null;
  try { data = await r.clone().json(); } catch (e) {}
  return { r, status: r.status, data };
}

const eventNamed = async (title) => (await call('GET', '/chorus/events')).data.events.find((e) => e.title === title);
const labelsOf = (uuid) => ghost.members.find((m) => m.uuid === uuid).labels.map((l) => l.name);

// ---------------------------------------------------------------- who is asking

const ask = (t) => memberFrom(new Request(WORKER + '/chorus/me', { headers: t ? { Authorization: 'Bearer ' + t } : {} }), env);

test('memberFrom: a good entitlement token names the member', async () => {
  assert.deepEqual(await ask(await token({})), { uuid: UUID.ann, email: 'ann@example.com' });
  // Ghost may write the issuer with a closing slash.
  assert.ok(await ask(await token({ iss: SITE + '/members/api/', aud: [SITE + '/members/api/'] })));
});

test('memberFrom: refuses anything else', async () => {
  const now = Math.floor(Date.now() / 1000);
  assert.equal(await ask(''), null);
  assert.equal(await ask('not-a-token'), null);
  assert.equal(await ask(await token({ exp: now - 120 })), null, 'expired');
  assert.equal(await ask(await token({ scope: 'members:identity' })), null, 'the identity token');
  assert.equal(await ask(await token({ scope: undefined })), null, 'no scope');
  assert.equal(await ask(await token({ iss: 'https://evil.test/members/api' })), null, 'another site');
  assert.equal(await ask(await token({ aud: 'https://evil.test/members/api' })), null, 'another audience');
  assert.equal(await ask(await token({ member_uuid: 'x y' })), null, 'a bad uuid');
  assert.equal(await ask(await token({ member_uuid: undefined })), null, 'no uuid');
  assert.equal(await ask(await token({ iat: now + 3600 })), null, 'from the future');
  assert.equal(await ask(await token({}, { head: { alg: 'none' } })), null, 'alg none');
  assert.equal(await ask(await token({}, { head: { alg: 'HS512' } })), null, 'alg swapped');
  assert.equal(await ask(await token({}, { kid: 'other-key' })), null, 'unknown key');

  // A token changed after signing.
  const [h, p, s] = (await token({})).split('.');
  const forged = b64url(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), member_uuid: UUID.bo }));
  assert.equal(await ask(h + '.' + forged + '.' + s), null, 'payload swapped');

  // Signed by someone else's key under our key id.
  const other = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-512' }, true, ['sign', 'verify']);
  assert.equal(await ask(await token({}, { key: other })), null, 'wrong signer');
});

test('memberFrom: an unknown key id does not refetch the keys more than once a minute', async () => {
  await ask(await token({}));
  const fetched = () => calls.filter((c) => c.endsWith('jwks.json')).length;
  assert.equal(fetched(), 1);
  for (let i = 0; i < 5; i++) await ask(await token({}, { kid: 'made-up-' + i }));
  assert.equal(fetched(), 1);
});

test('memberFrom: when the site stops handing out its keys, the ones already held go on working', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  assert.ok(await ask(await token({})));
  const fetched = () => calls.filter((c) => c.endsWith('jwks.json')).length;
  assert.equal(fetched(), 1);
  // Over an hour later the keys are due again, and the site answers 500.
  t.mock.timers.tick(61 * 60000);
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => (String(url).endsWith('jwks.json')
    ? (calls.push('GET ' + url), Promise.resolve(new Response('no', { status: 500 })))
    : real(url, init));
  assert.deepEqual(await ask(await token({})), { uuid: UUID.ann, email: 'ann@example.com' });
  assert.equal(fetched(), 2);
  // One try a minute, not one a request.
  await ask(await token({}));
  assert.equal(fetched(), 2);
  // The site comes back, and the next try a minute later takes its keys.
  globalThis.fetch = real;
  t.mock.timers.tick(61000);
  assert.ok(await ask(await token({})));
  assert.equal(fetched(), 3);
});

test('memberFrom: with no keys ever read, a site that does not answer is an error, not a yes', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => (String(url).endsWith('jwks.json') ? Promise.resolve(new Response('no', { status: 500 })) : real(url, init));
  await assert.rejects(ask(await token({})));
  assert.equal((await call('GET', '/chorus/me', { as: 'ann' })).status, 503);
});

test('ghostJwt: a five-minute HS256 token for the Admin API', async () => {
  const [h, p, s] = (await ghostJwt(ADMIN_KEY)).split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'HS256', typ: 'JWT', kid: 'abc123' });
  const claims = JSON.parse(Buffer.from(p, 'base64url'));
  assert.equal(claims.aud, '/admin/');
  assert.equal(claims.exp - claims.iat, 300);
  const key = await crypto.subtle.importKey('raw', Buffer.from('0f'.repeat(32), 'hex'), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify('HMAC', key, Buffer.from(s, 'base64url'), new TextEncoder().encode(h + '.' + p)));
});

// ---------------------------------------------------------------- the routes

test('events: public, with counts, subscribe links, and CORS for the site only', async () => {
  const { r, status, data } = await call('GET', '/chorus/events');
  assert.equal(status, 200);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(data.events.map((e) => e.title), ['Wood stacking', 'Song walk', 'Singing row']);
  assert.equal(data.events[0].count, 0);
  assert.equal(data.events[0].where, 'Quill\'s End Farm, Penobscot');
  assert.equal(data.events[0].note, 'Bring gloves.');
  assert.equal(data.events[2].link, 'https://www.atlanticchallengeusa.org/harbor-rows.html');
  assert.equal('count' in data.events[2], false);
  assert.ok(data.subscribe.google.includes(encodeURIComponent(CALENDAR_ID)));
  assert.ok(data.subscribe.ical.startsWith('webcal://calendar.google.com/calendar/ical/'));
  assert.equal(JSON.stringify(data).includes('example.com'), false, 'no member details in the public list');

  const other = await call('GET', '/chorus/events', { origin: 'https://evil.test' });
  assert.equal(other.r.headers.get('Access-Control-Allow-Origin'), null);
});

test('preflight: the site may send Authorization, nobody else', async () => {
  const ok = await call('OPTIONS', '/chorus/rsvp');
  assert.equal(ok.status, 204);
  assert.equal(ok.r.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.match(ok.r.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  const no = await call('OPTIONS', '/chorus/rsvp', { origin: 'https://evil.test' });
  assert.equal(no.r.headers.get('Access-Control-Allow-Origin'), null);
});

test('member routes need a member', async () => {
  for (const [m, p] of [['GET', '/chorus/me'], ['POST', '/chorus/join'], ['POST', '/chorus/leave'], ['POST', '/chorus/rsvp'], ['GET', '/chorus/roster']]) {
    assert.equal((await call(m, p)).status, 401, m + ' ' + p);
  }
  const identity = await token({ scope: 'members:identity' });
  assert.equal((await call('POST', '/chorus/join', { bearer: identity })).status, 401);
  assert.equal(ghost.puts, 0);
  assert.equal((await call('GET', '/chorus/nope', { as: 'ann' })).status, 404);
  assert.equal((await call('POST', '/chorus/events', { as: 'ann' })).status, 404);
});

test('join and leave: the Chorus label goes on and off, and other labels stay', async () => {
  assert.deepEqual((await call('GET', '/chorus/me', { as: 'ann' })).data, { ok: true, joined: false, leader: false, rsvps: [] });
  assert.deepEqual((await call('POST', '/chorus/join', { as: 'ann' })).data, { ok: true, joined: true });
  assert.deepEqual(labelsOf(UUID.ann), ['pick:rowing', 'Chorus']);
  // Asking twice changes nothing.
  await call('POST', '/chorus/join', { as: 'ann' });
  assert.equal(ghost.puts, 1);
  assert.equal((await call('GET', '/chorus/me', { as: 'ann' })).data.joined, true);
  assert.deepEqual((await call('POST', '/chorus/leave', { as: 'ann' })).data, { ok: true, joined: false });
  assert.deepEqual(labelsOf(UUID.ann), ['pick:rowing']);
  // Nobody else was touched.
  assert.deepEqual(labelsOf(UUID.bo), []);
  assert.deepEqual(labelsOf(UUID.lead), []);
});

test('join: a label Bennett typed by hand, in any case, counts', async () => {
  ghost.members.find((m) => m.uuid === UUID.bo).labels = [ghost.find('chorus')];
  assert.equal((await call('GET', '/chorus/me', { as: 'bo' })).data.joined, true);
  await call('POST', '/chorus/join', { as: 'bo' });
  assert.equal(ghost.puts, 0);
});

test('join: when another save lands right after and wipes the label, it reads again and saves once more', async () => {
  // Ghost has no guard against two saves of one member at once. Here the songbook pick
  // saves the label list it read a moment earlier, which has no Chorus label in it.
  ghost.afterSave = (m) => { m.labels = [ghost.find('pick:rowing')]; };
  assert.equal((await call('POST', '/chorus/join', { as: 'ann' })).status, 200);
  assert.deepEqual(labelsOf(UUID.ann), ['pick:rowing', 'Chorus']);
  assert.equal(ghost.puts, 2);
});

test('join: when the label will not stay, it says so and stops', async () => {
  const wipe = (m) => { m.labels = []; ghost.afterSave = wipe; };
  ghost.afterSave = wipe;
  const r = await call('POST', '/chorus/join', { as: 'bo' });
  assert.equal(r.status, 502);
  assert.equal(ghost.puts, 2, 'two saves, then no more');
});

test('join: a save that drops one of the member\'s other labels is an error', async () => {
  // A label Ghost holds without a name cannot happen in the stand-in, so take one away
  // by hand in the reply: the worker has to notice that "pick:rowing" did not come back.
  const real = ghost.handle;
  ghost.handle = async (url, init) => {
    const r = await real(url, init);
    if (init.method !== 'PUT') return r;
    const body = await r.json();
    body.members[0] = { ...body.members[0], labels: body.members[0].labels.filter((l) => l.name === 'Chorus') };
    return Response.json(body);
  };
  assert.equal((await call('POST', '/chorus/join', { as: 'ann' })).status, 502);
});

test('rsvp: the first "I\'m coming" joins the chorus, and the count follows', async () => {
  const wood = await eventNamed('Wood stacking');
  const yes = await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: wood.key, going: true } });
  assert.deepEqual(yes.data, { ok: true, event: wood.key, going: true, count: 1, joined: true });
  assert.deepEqual(labelsOf(UUID.bo), ['Chorus']);

  // Stored without a name or an email, and set to expire 45 days after the event ends.
  const [key, opts] = kv.puts.find(([k]) => k.startsWith('chorus:rsvp:'));
  assert.equal(key, 'chorus:rsvp:' + wood.key + ':' + UUID.bo);
  assert.equal(opts.expiration, Math.floor(Date.parse(wood.end) / 1000) + 45 * 24 * 3600);
  assert.equal(/Bo|example/.test(kv.m.get(key).v), false);

  await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: wood.key, going: true } });
  assert.equal((await eventNamed('Wood stacking')).count, 2);
  assert.deepEqual((await call('GET', '/chorus/me', { as: 'bo' })).data.rsvps, [wood.key]);

  const no = await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: wood.key, going: false } });
  assert.deepEqual(no.data, { ok: true, event: wood.key, going: false, count: 1 });
  assert.equal((await eventNamed('Wood stacking')).count, 1);
  assert.deepEqual((await call('GET', '/chorus/me', { as: 'bo' })).data.rsvps, []);
  assert.deepEqual(labelsOf(UUID.bo), ['Chorus'], 'still in the chorus');
  // Saying yes twice counts once.
  await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: wood.key, going: true } });
  assert.equal((await eventNamed('Wood stacking')).count, 1);
});

test('rsvp: lists no keys, and a tap that changes nothing writes nothing', async () => {
  const wood = await eventNamed('Wood stacking');
  await call('GET', '/chorus/events');
  const lists = kv.lists;
  const before = kv.puts.length;
  await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: wood.key, going: true } });
  assert.equal(kv.lists, lists, 'KV allows 1,000 lists a day: an RSVP spends none');
  assert.deepEqual(kv.puts.slice(before).map(([k]) => k.replace(/:ev_.*/, '')), ['chorus:rsvp', 'chorus:counts'], 'one write for the RSVP, one for the tally');
  // The same answer again: nothing to write.
  const writes = kv.puts.length;
  const again = await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: wood.key, going: true } });
  assert.deepEqual(again.data, { ok: true, event: wood.key, going: true, count: 1, joined: true });
  assert.equal(kv.puts.length, writes);
  // A no from someone who never said yes: nothing to write either.
  const no = await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: wood.key, going: false } });
  assert.deepEqual(no.data, { ok: true, event: wood.key, going: false, count: 1 });
  assert.equal(kv.puts.length, writes);
  assert.equal(kv.lists, lists);
});

test('rsvp: when the tally cannot be read or saved, the RSVP still stands', async () => {
  const wood = await eventNamed('Wood stacking');
  const get = kv.get.bind(kv);
  kv.get = async (k) => { if (k === 'chorus:counts') throw new Error('KV GET failed'); return get(k); };
  const r = await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: wood.key, going: true } });
  assert.equal(r.status, 200);
  assert.equal('count' in r.data, false, 'no count to give, so the page keeps its own');
  assert.ok(kv.m.has('chorus:rsvp:' + wood.key + ':' + UUID.bo));
  kv.get = get;
  // The worker counted the keys in full behind the reply, so the public list has Bo.
  assert.equal((await eventNamed('Wood stacking')).count, 1);
});

test('me: an RSVP shows even when the Chorus label was taken off by hand', async () => {
  const wood = await eventNamed('Wood stacking');
  await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: wood.key, going: true } });
  ghost.members.find((m) => m.uuid === UUID.bo).labels = [];
  assert.deepEqual((await call('GET', '/chorus/me', { as: 'bo' })).data, { ok: true, joined: false, leader: false, rsvps: [wood.key] });
});

test('rsvp: says no to bad asks', async () => {
  const row = await eventNamed('Singing row');
  const wood = await eventNamed('Wood stacking');
  assert.equal((await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: row.key, going: true } })).status, 400, 'signs up elsewhere');
  assert.equal((await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: 'ev_AAAAAAAAAAAAAAAA', going: true } })).status, 404);
  assert.equal((await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: '../x', going: true } })).status, 400);
  assert.equal((await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: wood.key, going: 'yes' } })).status, 400);
  assert.equal((await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: wood.key } })).status, 400);
  assert.equal((await call('POST', '/chorus/rsvp', { as: 'ann' })).status, 400);
  assert.equal((await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: wood.key, going: true, pad: 'x'.repeat(5000) } })).status, 400, 'a body far bigger than the page sends');
  assert.equal(kv.puts.filter(([k]) => k.startsWith('chorus:rsvp:')).length, 0);
  assert.deepEqual(labelsOf(UUID.ann), ['pick:rowing'], 'a refused RSVP joins nobody');
});

test('rsvp: an event that is over takes no new yes, but a no still clears', async () => {
  // Earlier today, by the calendar's clock: still on the list, already over. This test
  // needs a past hour of today, so it steps aside in the first hours after midnight Eastern.
  const t = Date.now() - 3 * HOUR;
  const sameDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
  if (sameDay.format(t) !== sameDay.format(Date.now())) return;
  ics = calendar([vevent({ uid: 'done@google.com', title: 'Morning row', lines: ['DTSTART:' + stamp(t), 'DTEND:' + stamp(t + HOUR)] })]);
  const row = await eventNamed('Morning row');
  assert.ok(row, 'still listed today');
  const yes = await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: row.key, going: true } });
  assert.equal(yes.status, 400);
  assert.equal(yes.data.message, 'That event is over.');
  assert.deepEqual(labelsOf(UUID.bo), []);
  assert.equal((await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: row.key, going: false } })).status, 200);
});

test('leave: drops the member\'s RSVPs and fixes the counts', async () => {
  const wood = await eventNamed('Wood stacking');
  const walk = await eventNamed('Song walk');
  for (const who of ['ann', 'bo']) await call('POST', '/chorus/rsvp', { as: who, body: { event: wood.key, going: true } });
  await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: walk.key, going: true } });
  await call('POST', '/chorus/leave', { as: 'ann' });
  assert.equal((await eventNamed('Wood stacking')).count, 1);
  assert.equal((await eventNamed('Song walk')).count, 0);
  assert.deepEqual([...kv.m.keys()].filter((k) => k.startsWith('chorus:rsvp:')), ['chorus:rsvp:' + wood.key + ':' + UUID.bo]);
});

test('leave: an RSVP for an event that has since changed goes too', async () => {
  const wood = await eventNamed('Wood stacking');
  await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: wood.key, going: true } });
  // Bennett adds a sign-up link, so the event no longer takes RSVPs here.
  ics = ics.replace('DESCRIPTION:Bring gloves.', 'DESCRIPTION:Sign up: https://example.org/wood');
  await age(6 * 60000);
  assert.equal((await eventNamed('Wood stacking')).rsvp, false);
  await call('POST', '/chorus/leave', { as: 'ann' });
  assert.deepEqual([...kv.m.keys()].filter((k) => k.startsWith('chorus:rsvp:')), []);
  assert.deepEqual((await call('GET', '/chorus/roster', { as: 'lead' })).data.events, {});
});

test('leave: when KV cannot list the keys, nothing changes and the member is told', async () => {
  const wood = await eventNamed('Wood stacking');
  await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: wood.key, going: true } });
  kv.list = async () => { throw new Error('KV LIST failed: daily limit'); };
  const r = await call('POST', '/chorus/leave', { as: 'ann' });
  assert.equal(r.status, 503);
  assert.equal(r.data.message, 'That did not work. Try again in a minute.');
  assert.ok(labelsOf(UUID.ann).includes('Chorus'), 'still in the chorus');
  assert.ok(kv.m.has('chorus:rsvp:' + wood.key + ':' + UUID.ann), 'still coming');
});

test('roster: names for a leader, and for nobody else', async () => {
  const wood = await eventNamed('Wood stacking');
  for (const who of ['bo', 'ann']) await call('POST', '/chorus/rsvp', { as: who, body: { event: wood.key, going: true } });
  assert.equal((await call('GET', '/chorus/roster', { as: 'ann' })).status, 403);
  const { status, data } = await call('GET', '/chorus/roster', { as: 'lead' });
  assert.equal(status, 200);
  assert.deepEqual(data.events[wood.key], [{ name: 'Ann Rower', email: 'ann@example.com' }, { name: 'Bo Stacker', email: 'bo@example.com' }]);
  assert.equal((await call('GET', '/chorus/me', { as: 'lead' })).data.leader, true);
  // Joining and leaving leave the Note alone.
  await call('POST', '/chorus/join', { as: 'lead' });
  await call('POST', '/chorus/leave', { as: 'lead' });
  assert.equal((await call('GET', '/chorus/me', { as: 'lead' })).data.leader, true);
});

test('roster: a "Chorus leader" label makes nobody a leader', async () => {
  // Ghost applies the labels a sign-up request names, so anyone can arrive wearing this
  // one. Only the Note, which Ghost Admin alone can write, counts.
  ghost.members.find((m) => m.uuid === UUID.bo).labels = [ghost.find('Chorus leader'), ghost.find('Chorus')];
  assert.equal((await call('GET', '/chorus/me', { as: 'bo' })).data.leader, false);
  assert.equal((await call('GET', '/chorus/roster', { as: 'bo' })).status, 403);
  // The Note has to carry the words on a line of their own.
  const ann = ghost.members.find((m) => m.uuid === UUID.ann);
  for (const note of ['Not a chorus leader.', 'Asked about being chorus leader next year', '', null]) {
    ann.note = note;
    assert.equal((await call('GET', '/chorus/me', { as: 'ann' })).data.leader, false, String(note));
  }
  for (const note of ['Chorus leader', '  chorus leader  ', 'Rows on Tuesdays.\r\nChorus Leader\r\nPlays fiddle.']) {
    ann.note = note;
    assert.equal((await call('GET', '/chorus/me', { as: 'ann' })).data.leader, true, note);
  }
});

test('when Ghost is down: a plain message, and nothing half-saved', async () => {
  const wood = await eventNamed('Wood stacking');
  ghost.down = true;
  const r = await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: wood.key, going: true } });
  assert.equal(r.status, 502);
  assert.equal(r.data.message, 'That did not work. Try again in a minute.');
  assert.equal(kv.puts.filter(([k]) => k.startsWith('chorus:rsvp:')).length, 0);
  assert.equal((await call('POST', '/chorus/join', { as: 'bo' })).status, 502);
});

// Make the stored copy look as if Google last answered this long ago.
async function age(ms) {
  const saved = JSON.parse(kv.m.get('chorus:events').v);
  saved.at -= ms;
  await kv.put('chorus:events', JSON.stringify(saved));
  forget();
}

test('the calendar: read from Google once, then served from the copy', async () => {
  for (let i = 0; i < 5; i++) await call('GET', '/chorus/events');
  assert.equal(calls.filter((c) => c.endsWith('basic.ics')).length, 1);
  assert.equal(kv.puts.filter(([k]) => k === 'chorus:events').length, 1);
  // A new worker instance starts from the copy in KV, not from Google.
  forget();
  assert.equal((await call('GET', '/chorus/events')).data.events.length, 3);
  assert.equal(calls.filter((c) => c.endsWith('basic.ics')).length, 1);
});

test('the calendar: a copy older than five minutes is read again, and a new event shows', async () => {
  await call('GET', '/chorus/events');
  await age(6 * 60000);
  const t = Date.now() + 72 * HOUR;
  ics = calendar([vevent({ uid: 'new@google.com', title: 'Balsam tipping', lines: ['DTSTART:' + stamp(t)] })]);
  // With no ctx.waitUntil in these tests the refresh finishes before the reply.
  assert.deepEqual((await call('GET', '/chorus/events')).data.events.map((e) => e.title), ['Balsam tipping']);
  assert.equal(kv.puts.filter(([k]) => k === 'chorus:events').length, 2 + 1, 'the aged copy, then the new events');
  // Unchanged text a few minutes later: fetched, not saved again.
  const saves = kv.puts.length;
  await age(6 * 60000);
  await call('GET', '/chorus/events');
  assert.equal(kv.puts.length, saves + 1, 'only the test\'s own aging write');
});

test('the calendar: with the reply already sent, the reading goes on behind it and the reply says so', async () => {
  // As on Cloudflare: ctx.waitUntil keeps the worker going after the reply.
  const after = [];
  const ctx = { waitUntil(p) { after.push(p); } };
  const first = await call('GET', '/chorus/events', { ctx });
  assert.equal(first.data.refreshing, false, 'the first reading ever is waited for');
  await age(6 * 60000);
  const t = Date.now() + 72 * HOUR;
  ics = calendar([vevent({ uid: 'new@google.com', title: 'Balsam tipping', lines: ['DTSTART:' + stamp(t)] })]);
  let google;
  icsWait = new Promise((go) => { google = go; });
  // The reply comes from the copy and tells the page to ask again.
  const old = await call('GET', '/chorus/events', { ctx });
  assert.equal(old.data.events.length, 3);
  assert.equal(old.data.refreshing, true);
  // A second visitor in the same moment starts no second reading, and is told the same.
  const fetched = () => calls.filter((c) => c.endsWith('basic.ics')).length;
  const n = fetched();
  assert.equal((await call('GET', '/chorus/events', { ctx })).data.refreshing, true);
  assert.equal(fetched(), n);
  google();
  await Promise.all(after);
  const fresh = await call('GET', '/chorus/events', { ctx });
  assert.deepEqual(fresh.data.events.map((e) => e.title), ['Balsam tipping']);
  assert.equal(fresh.data.refreshing, false);
});

test('when Google is down: the copy keeps the page going, and is marked stale after three hours', async () => {
  assert.equal((await call('GET', '/chorus/events')).data.stale, false);
  icsStatus = 500;
  await age(10 * 60000);
  let r = await call('GET', '/chorus/events');
  assert.equal(r.status, 200);
  assert.equal(r.data.events.length, 3);
  assert.equal(r.data.stale, false);
  await age(4 * HOUR);
  r = await call('GET', '/chorus/events');
  assert.equal(r.data.events.length, 3);
  assert.equal(r.data.stale, true);
  // An error page from Google is not a calendar either.
  icsStatus = 200;
  ics = '<html>Sorry</html>';
  await age(10 * 60000);
  assert.equal((await call('GET', '/chorus/events')).data.events.length, 3);
  // Google comes back.
  ics = liveCalendar();
  await age(10 * 60000);
  assert.equal((await call('GET', '/chorus/events')).data.stale, false);
});

test('the calendar: when KV refuses the copy, the visitor still gets the events', async () => {
  kv.refuse.add('chorus:events');
  const r = await call('GET', '/chorus/events');
  assert.equal(r.status, 200);
  assert.equal(r.data.events.length, 3);
  assert.equal(kv.m.has('chorus:events'), false);
});

test('when the calendar has never been read: 503, and the page says so', async () => {
  icsStatus = 404;
  const r = await call('GET', '/chorus/events');
  assert.equal(r.status, 503);
  assert.equal(r.data.ok, false);
});

test('an old copy drops the days that have passed', async () => {
  await call('GET', '/chorus/events');
  const saved = JSON.parse(kv.m.get('chorus:events').v);
  saved.events.unshift({ ...saved.events[0], key: 'ev_oldoldoldoldoldo', title: 'Last week', start: new Date(Date.now() - 170 * HOUR).toISOString(), end: new Date(Date.now() - 168 * HOUR).toISOString() });
  await kv.put('chorus:events', JSON.stringify(saved));
  forget();
  assert.deepEqual((await call('GET', '/chorus/events')).data.events.map((e) => e.title), ['Wood stacking', 'Song walk', 'Singing row']);
});

test('rate limits: reads by address, changes by member', async () => {
  limiter.ok = false;
  const read = await call('GET', '/chorus/events');
  assert.equal(read.status, 429);
  assert.equal(read.r.headers.get('Retry-After'), '60');
  assert.equal((await call('POST', '/chorus/join', { as: 'ann' })).status, 429);
  assert.equal(ghost.puts, 0);
  limiter.ok = true;
  await call('POST', '/chorus/join', { as: 'ann' });
  assert.ok(limiter.seen.includes('member:' + UUID.ann));
  // A broken limiter never locks members out.
  env.CHORUS_WRITE_LIMIT = { async limit() { throw new Error('down'); } };
  assert.equal((await call('POST', '/chorus/leave', { as: 'ann' })).status, 200);
});

test('two members answer in the same second: KV refuses the second tally, and both still count', async () => {
  const wood = await eventNamed('Wood stacking');
  await call('POST', '/chorus/rsvp', { as: 'ann', body: { event: wood.key, going: true } });
  // KV takes one write a second to a key. Bo's save of the tally is the one turned away.
  kv.refuse.add('chorus:counts');
  const bo = await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: wood.key, going: true } });
  assert.equal(bo.status, 200);
  assert.equal(bo.data.count, 2, 'the reply counts both');
  assert.deepEqual(kv.refused, ['chorus:counts']);
  assert.equal((await eventNamed('Wood stacking')).count, 2, 'and the saved tally caught up');
});

test('a tap and a second tap inside one second: the member\'s own RSVP is written on the second try', async () => {
  const wood = await eventNamed('Wood stacking');
  const key = 'chorus:rsvp:' + wood.key + ':' + UUID.bo;
  kv.refuse.add(key);
  assert.equal((await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: wood.key, going: true } })).status, 200);
  assert.ok(kv.m.has(key));
  kv.refuse.add(key);
  const no = await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: wood.key, going: false } });
  assert.equal(no.status, 200);
  assert.equal(no.data.count, 0);
  assert.equal(kv.m.has(key), false);
});

test('counts mend themselves: a stale tally is counted again', async () => {
  const wood = await eventNamed('Wood stacking');
  await call('POST', '/chorus/rsvp', { as: 'bo', body: { event: wood.key, going: true } });
  // A tally that lost Bo, saved 31 minutes ago.
  await kv.put('chorus:counts', JSON.stringify({ at: Date.now() - 31 * 60000, counts: {} }));
  forget();
  await call('GET', '/chorus/events'); // serves the old tally and counts again
  assert.equal((await eventNamed('Wood stacking')).count, 1);
});

// ---------------------------------------------------------------- inside the whole worker

test('worker.js hands /chorus/ to the chorus routes and leaves the rest alone', async () => {
  const ctx = { waitUntil() {} };
  const r = await worker.fetch(new Request(WORKER + '/chorus/events', { headers: { Origin: SITE } }), env, ctx);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).events.length, 3);
  const pre = await worker.fetch(new Request(WORKER + '/chorus/join', { method: 'OPTIONS', headers: { Origin: SITE } }), env, ctx);
  assert.match(pre.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  // An older route still answers as before.
  const list = await worker.fetch(new Request(WORKER + '/playlist/' + UUID.ann), env, ctx);
  assert.equal(list.status, 200);
  assert.equal(await list.text(), 'null');
  assert.equal(list.headers.get('Access-Control-Allow-Origin'), 'https://movingmusic.works');
  const old = await worker.fetch(new Request(WORKER + '/pick', { method: 'OPTIONS' }), env, ctx);
  assert.equal(old.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
});
